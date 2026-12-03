/**
 * Orchestration: diff → scope → Stryker → report → score → gate → outputs.
 *
 * Error policy (the reason this file has a single try/catch):
 *  - usage and configuration errors always throw (exit 2): the caller must fix them
 *  - infrastructure errors (git, Stryker, report, network) throw only when
 *    fail-on-error is set; otherwise the run degrades to a "skipped" result with
 *    a warning, so a mutation-testing service being down never blocks a merge
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve as resolvePath } from 'node:path';
import { selectProfile } from './config';
import { changedSpans, filterSpans, type DiffOutcome, type GitRunner } from './diff';
import { MutantGateError } from './errors';
import { evaluateGate } from './gate';
import { parseRepository, readPullRequestNumber, upsertComment } from './github';
import { resolveLicense, type FetchLike } from './license';
import type { Logger } from './log';
import { buildMutateArgs } from './mutate';
import type { ResolvedOptions } from './options';
import { parseReport, scoreDiff } from './report';
import { PRO_URL, renderAgentPrompt, renderJson, renderMarkdownReport } from './render';
import { runStryker } from './stryker';
import type { GateResult, Mode, RunResult, ScopeSummary } from './types';
import { VERSION } from './version';

export const DEFAULT_REPORT_PATH = 'reports/mutation/mutation.json';

export interface ExecuteDeps {
  env?: NodeJS.ProcessEnv;
  logger: Logger;
  git?: GitRunner;
  fetchImpl?: FetchLike;
  now?: Date;
}

export interface RunOutcome {
  exitCode: number;
  result: RunResult;
  commentBody?: string;
  fixPrompt?: string;
}

function absPath(cwd: string, path: string): string {
  return isAbsolute(path) ? path : resolvePath(cwd, path);
}

async function writeOutput(cwd: string, path: string, content: string): Promise<string> {
  const absolute = absPath(cwd, path);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, content, 'utf8');
  return absolute;
}

function emptyScope(): ScopeSummary {
  return { files: [], spans: [], mutateArgs: '', totalChangedLines: 0, skippedFiles: [] };
}

export async function execute(options: ResolvedOptions, deps: ExecuteDeps): Promise<RunOutcome> {
  const env = deps.env ?? process.env;
  const logger = deps.logger;
  const startedAt = Date.now();
  const now = deps.now ?? new Date();
  const warnings: string[] = [...options.configWarnings];
  const base = options.base;
  const head = options.head;

  const license = await resolveLicense({
    key: options.licenseKey,
    organizationId: options.organizationId,
    polarUrl: options.polarUrl,
    offline: options.offlineLicense,
    cacheDir: options.cacheDir,
    useCache: options.licenseCache,
    // Pass the runtime environment's key explicitly so a run is not affected by
    // the ambient process environment (tests, embedded runners, forked workers).
    publicKeyPem: env.MUTANTGATE_LICENSE_PUBLIC_KEY,
    fetchImpl: deps.fetchImpl,
    now,
    logger,
  });
  for (const warning of license.warnings ?? []) logger.debug(`license: ${warning}`);

  let threshold = options.threshold;
  let mode = options.mode;
  let profileName: string | undefined;

  const buildSkipped = (error: MutantGateError): RunOutcome => {
    const gate: GateResult = {
      passed: true,
      verdict: 'skipped',
      message: `Not scored: ${error.message}`,
      exitCode: 0,
      threshold,
      mode,
    };
    const allWarnings = [
      ...warnings,
      `${error.code}: ${error.message}`,
      ...(error.hint ? [error.hint] : []),
    ];
    const result: RunResult = {
      version: VERSION,
      license,
      base,
      head,
      rangeMode: 'three-dot',
      scope: emptyScope(),
      score: null,
      gate,
      warnings: allWarnings,
      durationMs: Date.now() - startedAt,
      skipped: true,
      skipReason: error.message,
      threshold,
      mode,
      profile: profileName,
    };
    return { exitCode: 0, result };
  };

  try {
    const diff: DiffOutcome = changedSpans({
      cwd: options.cwd,
      base,
      head,
      include: options.include,
      exclude: options.exclude,
      useDefaultExcludes: options.useDefaultExcludes,
      git: deps.git,
      logger,
    });
    warnings.push(...diff.warnings);
    logger.debug(`diff: ${diff.files.length} file(s), ${diff.spans.length} span(s), mode ${diff.rangeMode}`);

    let spanSet = {
      spans: diff.spans,
      files: diff.files,
      skippedFiles: diff.skippedFiles,
      totalChangedLines: diff.totalChangedLines,
    };

    const selected = selectProfile({ profiles: options.profiles, profile: options.profile }, diff.changedPaths);
    if (selected) {
      profileName = selected.name;
      threshold = selected.profile.threshold ?? threshold;
      mode = selected.profile.mode ?? mode;
      const hasFilters =
        selected.profile.include !== undefined ||
        selected.profile.exclude !== undefined ||
        selected.profile.useDefaultExcludes !== undefined;
      if (hasFilters) {
        spanSet = filterSpans(diff.rawSpans, {
          include: selected.profile.include ?? options.include,
          exclude: selected.profile.exclude ?? options.exclude,
          useDefaultExcludes: selected.profile.useDefaultExcludes ?? options.useDefaultExcludes,
        });
      }
      logger.debug(`profile: ${selected.name} (threshold ${threshold}%, mode ${mode})`);
    }

    const policy = options.policy;
    if (policy.minThreshold !== undefined || policy.requireBlockMode) {
      if (license.team) {
        if (policy.minThreshold !== undefined && threshold < policy.minThreshold) {
          warnings.push(`Policy floor raised the threshold from ${threshold}% to ${policy.minThreshold}%.`);
          threshold = policy.minThreshold;
        }
        if (policy.requireBlockMode && mode !== 'block') {
          warnings.push('Policy requires block mode; mode changed from warning to block.');
          mode = 'block';
        }
      } else {
        warnings.push('policy is enforced on the Team plan only; this run ignored it.');
      }
    }

    if (options.failOnError && diff.shallow) {
      warnings.push('Shallow clone detected; the diff was computed against the available base commit.');
    }

    const scope: ScopeSummary = {
      files: spanSet.files,
      spans: spanSet.spans,
      mutateArgs: buildMutateArgs(spanSet.spans),
      totalChangedLines: spanSet.totalChangedLines,
      skippedFiles: spanSet.skippedFiles,
    };

    if (spanSet.spans.length === 0) {
      const gate = evaluateGate(null, { threshold, mode, failOnNoMutants: options.failOnNoMutants });
      const result: RunResult = {
        version: VERSION,
        license,
        base,
        head,
        rangeMode: diff.rangeMode,
        scope,
        score: null,
        gate,
        warnings,
        durationMs: Date.now() - startedAt,
        skipped: true,
        skipReason: 'no mutable TypeScript/JavaScript file changed in this range',
        threshold,
        mode,
        profile: profileName,
      };
      return { exitCode: gate.exitCode, result };
    }

    if (options.mutateArgsOnly) {
      const gate: GateResult = {
        passed: true,
        verdict: 'skipped',
        message: 'Printed the Stryker --mutate value only.',
        exitCode: 0,
        threshold,
        mode,
      };
      const result: RunResult = {
        version: VERSION,
        license,
        base,
        head,
        rangeMode: diff.rangeMode,
        scope,
        score: null,
        gate,
        warnings,
        durationMs: Date.now() - startedAt,
        skipped: true,
        skipReason: 'mutate-args only',
        threshold,
        mode,
        profile: profileName,
      };
      return { exitCode: 0, result };
    }

    const configuredReport = selected?.profile.reportPath ?? options.reportPath;
    let reportText: string;
    let reportLabel = configuredReport ?? DEFAULT_REPORT_PATH;

    if (options.runStryker) {
      if (options.strykerTimeoutSeconds * 1000 > 0 && options.strykerTimeoutSeconds < 5) {
        warnings.push(`strykerTimeoutSeconds=${options.strykerTimeoutSeconds} is very small; Stryker will probably time out.`);
      }
      const outputPath = configuredReport ?? DEFAULT_REPORT_PATH;
      reportLabel = outputPath;
      const outcome = await runStryker({
        cwd: options.cwd,
        mutateArgs: scope.mutateArgs,
        reportPath: outputPath,
        configPath: options.strykerConfigPath,
        incremental: options.incremental,
        timeoutMs: options.strykerTimeoutSeconds * 1000,
        logger,
      });
      logger.debug(`stryker: exit ${outcome.exitCode} in ${outcome.durationMs}ms`);
      warnings.push(...outcome.warnings);

      if (outcome.timedOut) {
        throw new MutantGateError(
          'MG_E_TIMEOUT',
          `Stryker did not finish within ${options.strykerTimeoutSeconds}s.`,
          {
            hint: 'Narrow the scope (--include), raise --stryker-timeout, or lower Stryker concurrency. Reusing --incremental helps after the first run.',
          },
        );
      }

      let reportFile = absPath(options.cwd, outputPath);
      const defaultReportFile = absPath(options.cwd, DEFAULT_REPORT_PATH);
      if (!existsSync(reportFile) && outcome.strykerMajor !== undefined && outcome.strykerMajor >= 10 && existsSync(defaultReportFile)) {
        warnings.push(
          `Stryker ${outcome.strykerMajor} wrote the report to the default path ${DEFAULT_REPORT_PATH} instead of ${outputPath}; scoring that file. Set jsonReporter.fileName in your Stryker config to silence this.`,
        );
        reportFile = defaultReportFile;
      }
      if (!existsSync(reportFile)) {
        const tail = outcome.stderr.trim().split(/\r?\n/).slice(-15).join('\n');
        throw new MutantGateError(
          'MG_E_REPORT_MISSING',
          `Stryker exited with code ${outcome.exitCode} and wrote no report at ${outputPath}.`,
          {
            hint: tail
              ? `Last Stryker output:\n${tail}`
              : 'Check that @stryker-mutator/core is installed, that a Stryker config exists, and that the json reporter is enabled.',
          },
        );
      }
      reportText = await readFile(reportFile, 'utf8');
    } else {
      if (!configuredReport) {
        throw new MutantGateError('MG_E_USAGE', 'runStryker=false requires reportPath (--report <path>).');
      }
      const reportFile = absPath(options.cwd, configuredReport);
      try {
        reportText = await readFile(reportFile, 'utf8');
      } catch (error) {
        throw new MutantGateError('MG_E_REPORT_MISSING', `Could not read the Stryker report at ${configuredReport}: ${(error as Error).message}`, {
          hint: 'Run Stryker with the json reporter first, or let MutantGate run it (--run-stryker).',
          cause: error,
        });
      }
    }

    const parsed = parseReport(reportText, reportLabel);
    warnings.push(...parsed.warnings);

    const score = scoreDiff(parsed.report, spanSet.spans, {
      reportPathPrefix: options.reportPathPrefix,
      ignoreStatuses: options.ignoreStatuses,
    });

    if (score.scoredFiles.length === 0) {
      warnings.push(
        `None of the changed files appear in the Stryker report (${reportLabel}). The report is probably stale or written from a different project root; set reportPathPrefix if it is relative to a subdirectory.`,
      );
    } else if (score.missingReportFiles.length > 0) {
      const missing = score.missingReportFiles;
      warnings.push(
        `No report entry for ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ` (+${missing.length - 5} more)` : ''}; those files were not scored.`,
      );
    }

    const gate = evaluateGate(score, { threshold, mode, failOnNoMutants: options.failOnNoMutants });

    const repositoryUrl =
      options.repositoryUrl ??
      (env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}` : undefined);

    const wantsComment = options.comment || Boolean(options.commentOut);
    const wantsPrompt = options.printFixPrompt || Boolean(options.fixPromptOut);
    if (wantsComment && !license.pro) {
      warnings.push(`PR comments are a Pro feature (current plan: ${license.plan}); no comment was generated. ${PRO_URL}`);
    }
    if (wantsPrompt && !license.pro) {
      warnings.push(`The agent fix prompt is a Pro feature (current plan: ${license.plan}); no prompt was generated. ${PRO_URL}`);
    }

    let markdown: string | undefined;
    let fixPrompt: string | undefined;

    if (license.pro) {
      const pullRequest = readPullRequestNumber(env, options.pullRequest);
      if (wantsComment) {
        markdown = renderMarkdownReport(
          {
            version: VERSION,
            license,
            base,
            head,
            rangeMode: diff.rangeMode,
            scope,
            score,
            gate,
            warnings,
            durationMs: Date.now() - startedAt,
            skipped: false,
            threshold,
            mode,
            profile: profileName,
          },
          {
            repositoryUrl,
            commitSha: env.GITHUB_SHA,
            repository: env.GITHUB_REPOSITORY,
            pullRequest,
          },
        );
      }
      if (wantsPrompt) {
        fixPrompt = renderAgentPrompt(
          {
            version: VERSION,
            license,
            base,
            head,
            rangeMode: diff.rangeMode,
            scope,
            score,
            gate,
            warnings,
            durationMs: Date.now() - startedAt,
            skipped: false,
            threshold,
            mode,
            profile: profileName,
          },
          {
            repository: env.GITHUB_REPOSITORY,
            runCommand: `npx mutantgate --base ${base} --head ${head} --threshold ${threshold} --report ${reportLabel}`,
          },
        );
      }
    }

    let commentUrl: string | undefined;
    if (license.pro && options.comment && markdown) {
      const repo = parseRepository(env.GITHUB_REPOSITORY);
      const pullRequest = readPullRequestNumber(env, options.pullRequest);
      if (!repo || !pullRequest) {
        warnings.push('comment: no pull request context (GITHUB_REPOSITORY or pull_request event); posting skipped.');
      } else if (!options.githubToken) {
        warnings.push('comment: no GitHub token available; posting skipped.');
      } else {
        try {
          const posted = await upsertComment({
            token: options.githubToken,
            repo,
            issueNumber: pullRequest,
            body: markdown,
            fetchImpl: deps.fetchImpl,
            apiUrl: env.GITHUB_API_URL,
            logger,
          });
          commentUrl = posted.url;
          logger.info(`comment ${posted.action}${posted.url ? `: ${posted.url}` : ''}`);
        } catch (error) {
          const mg = MutantGateError.from(error, 'MG_E_NETWORK');
          if (options.failOnError) throw mg;
          warnings.push(`Could not post the PR comment: ${mg.message}`);
        }
      }
    }

    const result: RunResult = {
      version: VERSION,
      license,
      base,
      head,
      rangeMode: diff.rangeMode,
      scope,
      score,
      gate,
      warnings,
      markdown,
      fixPrompt,
      durationMs: Date.now() - startedAt,
      skipped: false,
      threshold,
      mode,
      profile: profileName,
      commentUrl,
    };

    if (options.jsonOut) {
      await writeOutput(options.cwd, options.jsonOut, renderJson(result));
    }
    if (markdown && options.commentOut) {
      await writeOutput(options.cwd, options.commentOut, markdown);
    }
    if (fixPrompt && options.fixPromptOut) {
      await writeOutput(options.cwd, options.fixPromptOut, fixPrompt);
    }

    return { exitCode: gate.exitCode, result, commentBody: markdown, fixPrompt };
  } catch (error) {
    const mg = MutantGateError.from(error);
    if (!mg.infrastructure) throw mg;
    if (options.failOnError) throw mg;
    logger.warn(`${mg.code}: ${mg.message}`);
    if (mg.hint) logger.warn(mg.hint);
    return buildSkipped(mg);
  }
}
