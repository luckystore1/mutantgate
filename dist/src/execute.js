"use strict";
/**
 * Orchestration: diff → scope → Stryker → report → score → gate → outputs.
 *
 * Error policy (the reason this file has a single try/catch):
 *  - usage and configuration errors always throw (exit 2): the caller must fix them
 *  - infrastructure errors (git, Stryker, report, network) throw only when
 *    fail-on-error is set; otherwise the run degrades to a "skipped" result with
 *    a warning, so a mutation-testing service being down never blocks a merge
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_REPORT_PATH = void 0;
exports.execute = execute;
const node_fs_1 = require("node:fs");
const promises_1 = require("node:fs/promises");
const node_path_1 = require("node:path");
const config_1 = require("./config");
const diff_1 = require("./diff");
const errors_1 = require("./errors");
const gate_1 = require("./gate");
const github_1 = require("./github");
const license_1 = require("./license");
const mutate_1 = require("./mutate");
const report_1 = require("./report");
const render_1 = require("./render");
const stryker_1 = require("./stryker");
const version_1 = require("./version");
exports.DEFAULT_REPORT_PATH = 'reports/mutation/mutation.json';
function absPath(cwd, path) {
    return (0, node_path_1.isAbsolute)(path) ? path : (0, node_path_1.resolve)(cwd, path);
}
async function writeOutput(cwd, path, content) {
    const absolute = absPath(cwd, path);
    await (0, promises_1.mkdir)((0, node_path_1.dirname)(absolute), { recursive: true });
    await (0, promises_1.writeFile)(absolute, content, 'utf8');
    return absolute;
}
function emptyScope() {
    return { files: [], spans: [], mutateArgs: '', totalChangedLines: 0, skippedFiles: [] };
}
async function execute(options, deps) {
    const env = deps.env ?? process.env;
    const logger = deps.logger;
    const startedAt = Date.now();
    const now = deps.now ?? new Date();
    const warnings = [...options.configWarnings];
    const base = options.base;
    const head = options.head;
    const license = await (0, license_1.resolveLicense)({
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
    for (const warning of license.warnings ?? [])
        logger.debug(`license: ${warning}`);
    let threshold = options.threshold;
    let mode = options.mode;
    let profileName;
    const buildSkipped = (error) => {
        const gate = {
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
        const result = {
            version: version_1.VERSION,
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
        const diff = (0, diff_1.changedSpans)({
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
        const selected = (0, config_1.selectProfile)({ profiles: options.profiles, profile: options.profile }, diff.changedPaths);
        if (selected) {
            profileName = selected.name;
            threshold = selected.profile.threshold ?? threshold;
            mode = selected.profile.mode ?? mode;
            const hasFilters = selected.profile.include !== undefined ||
                selected.profile.exclude !== undefined ||
                selected.profile.useDefaultExcludes !== undefined;
            if (hasFilters) {
                spanSet = (0, diff_1.filterSpans)(diff.rawSpans, {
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
            }
            else {
                warnings.push('policy is enforced on the Team plan only; this run ignored it.');
            }
        }
        if (options.failOnError && diff.shallow) {
            warnings.push('Shallow clone detected; the diff was computed against the available base commit.');
        }
        const scope = {
            files: spanSet.files,
            spans: spanSet.spans,
            mutateArgs: (0, mutate_1.buildMutateArgs)(spanSet.spans),
            totalChangedLines: spanSet.totalChangedLines,
            skippedFiles: spanSet.skippedFiles,
        };
        if (spanSet.spans.length === 0) {
            const gate = (0, gate_1.evaluateGate)(null, { threshold, mode, failOnNoMutants: options.failOnNoMutants });
            const result = {
                version: version_1.VERSION,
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
            const gate = {
                passed: true,
                verdict: 'skipped',
                message: 'Printed the Stryker --mutate value only.',
                exitCode: 0,
                threshold,
                mode,
            };
            const result = {
                version: version_1.VERSION,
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
        let reportText;
        let reportLabel = configuredReport ?? exports.DEFAULT_REPORT_PATH;
        if (options.runStryker) {
            if (options.strykerTimeoutSeconds * 1000 > 0 && options.strykerTimeoutSeconds < 5) {
                warnings.push(`strykerTimeoutSeconds=${options.strykerTimeoutSeconds} is very small; Stryker will probably time out.`);
            }
            const outputPath = configuredReport ?? exports.DEFAULT_REPORT_PATH;
            reportLabel = outputPath;
            const outcome = await (0, stryker_1.runStryker)({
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
                throw new errors_1.MutantGateError('MG_E_TIMEOUT', `Stryker did not finish within ${options.strykerTimeoutSeconds}s.`, {
                    hint: 'Narrow the scope (--include), raise --stryker-timeout, or lower Stryker concurrency. Reusing --incremental helps after the first run.',
                });
            }
            let reportFile = absPath(options.cwd, outputPath);
            const defaultReportFile = absPath(options.cwd, exports.DEFAULT_REPORT_PATH);
            if (!(0, node_fs_1.existsSync)(reportFile) && outcome.strykerMajor !== undefined && outcome.strykerMajor >= 10 && (0, node_fs_1.existsSync)(defaultReportFile)) {
                warnings.push(`Stryker ${outcome.strykerMajor} wrote the report to the default path ${exports.DEFAULT_REPORT_PATH} instead of ${outputPath}; scoring that file. Set jsonReporter.fileName in your Stryker config to silence this.`);
                reportFile = defaultReportFile;
            }
            if (!(0, node_fs_1.existsSync)(reportFile)) {
                const tail = outcome.stderr.trim().split(/\r?\n/).slice(-15).join('\n');
                throw new errors_1.MutantGateError('MG_E_REPORT_MISSING', `Stryker exited with code ${outcome.exitCode} and wrote no report at ${outputPath}.`, {
                    hint: tail
                        ? `Last Stryker output:\n${tail}`
                        : 'Check that @stryker-mutator/core is installed, that a Stryker config exists, and that the json reporter is enabled.',
                });
            }
            reportText = await (0, promises_1.readFile)(reportFile, 'utf8');
        }
        else {
            if (!configuredReport) {
                throw new errors_1.MutantGateError('MG_E_USAGE', 'runStryker=false requires reportPath (--report <path>).');
            }
            const reportFile = absPath(options.cwd, configuredReport);
            try {
                reportText = await (0, promises_1.readFile)(reportFile, 'utf8');
            }
            catch (error) {
                throw new errors_1.MutantGateError('MG_E_REPORT_MISSING', `Could not read the Stryker report at ${configuredReport}: ${error.message}`, {
                    hint: 'Run Stryker with the json reporter first, or let MutantGate run it (--run-stryker).',
                    cause: error,
                });
            }
        }
        const parsed = (0, report_1.parseReport)(reportText, reportLabel);
        warnings.push(...parsed.warnings);
        const score = (0, report_1.scoreDiff)(parsed.report, spanSet.spans, {
            reportPathPrefix: options.reportPathPrefix,
            ignoreStatuses: options.ignoreStatuses,
        });
        if (score.scoredFiles.length === 0) {
            warnings.push(`None of the changed files appear in the Stryker report (${reportLabel}). The report is probably stale or written from a different project root; set reportPathPrefix if it is relative to a subdirectory.`);
        }
        else if (score.missingReportFiles.length > 0) {
            const missing = score.missingReportFiles;
            warnings.push(`No report entry for ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ` (+${missing.length - 5} more)` : ''}; those files were not scored.`);
        }
        const gate = (0, gate_1.evaluateGate)(score, { threshold, mode, failOnNoMutants: options.failOnNoMutants });
        const repositoryUrl = options.repositoryUrl ??
            (env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}` : undefined);
        const wantsComment = options.comment || Boolean(options.commentOut);
        const wantsPrompt = options.printFixPrompt || Boolean(options.fixPromptOut);
        if (wantsComment && !license.pro) {
            warnings.push(`PR comments are a Pro feature (current plan: ${license.plan}); no comment was generated. ${render_1.PRO_URL}`);
        }
        if (wantsPrompt && !license.pro) {
            warnings.push(`The agent fix prompt is a Pro feature (current plan: ${license.plan}); no prompt was generated. ${render_1.PRO_URL}`);
        }
        let markdown;
        let fixPrompt;
        if (license.pro) {
            const pullRequest = (0, github_1.readPullRequestNumber)(env, options.pullRequest);
            if (wantsComment) {
                markdown = (0, render_1.renderMarkdownReport)({
                    version: version_1.VERSION,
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
                }, {
                    repositoryUrl,
                    commitSha: env.GITHUB_SHA,
                    repository: env.GITHUB_REPOSITORY,
                    pullRequest,
                });
            }
            if (wantsPrompt) {
                fixPrompt = (0, render_1.renderAgentPrompt)({
                    version: version_1.VERSION,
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
                }, {
                    repository: env.GITHUB_REPOSITORY,
                    runCommand: `npx mutantgate --base ${base} --head ${head} --threshold ${threshold} --report ${reportLabel}`,
                });
            }
        }
        let commentUrl;
        if (license.pro && options.comment && markdown) {
            const repo = (0, github_1.parseRepository)(env.GITHUB_REPOSITORY);
            const pullRequest = (0, github_1.readPullRequestNumber)(env, options.pullRequest);
            if (!repo || !pullRequest) {
                warnings.push('comment: no pull request context (GITHUB_REPOSITORY or pull_request event); posting skipped.');
            }
            else if (!options.githubToken) {
                warnings.push('comment: no GitHub token available; posting skipped.');
            }
            else {
                try {
                    const posted = await (0, github_1.upsertComment)({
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
                }
                catch (error) {
                    const mg = errors_1.MutantGateError.from(error, 'MG_E_NETWORK');
                    if (options.failOnError)
                        throw mg;
                    warnings.push(`Could not post the PR comment: ${mg.message}`);
                }
            }
        }
        const result = {
            version: version_1.VERSION,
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
            await writeOutput(options.cwd, options.jsonOut, (0, render_1.renderJson)(result));
        }
        if (markdown && options.commentOut) {
            await writeOutput(options.cwd, options.commentOut, markdown);
        }
        if (fixPrompt && options.fixPromptOut) {
            await writeOutput(options.cwd, options.fixPromptOut, fixPrompt);
        }
        return { exitCode: gate.exitCode, result, commentBody: markdown, fixPrompt };
    }
    catch (error) {
        const mg = errors_1.MutantGateError.from(error);
        if (!mg.infrastructure)
            throw mg;
        if (options.failOnError)
            throw mg;
        logger.warn(`${mg.code}: ${mg.message}`);
        if (mg.hint)
            logger.warn(mg.hint);
        return buildSkipped(mg);
    }
}
