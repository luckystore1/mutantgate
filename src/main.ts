/** GitHub Action entry point: maps action inputs to the CLI, then writes outputs. */

import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runProgram } from './cli';
import { MutantGateError } from './errors';
import { ConsoleLogger } from './log';
import type { RunResult } from './types';

function input(name: string): string {
  return (process.env[`INPUT_${name.replace(/-/g, '_').toUpperCase()}`] ?? '').trim();
}

function flag(name: string, defaultValue = false): boolean {
  const raw = input(name).toLowerCase();
  if (raw === '') return defaultValue;
  return raw === 'true' || raw === '1' || raw === 'yes';
}

function setOutput(name: string, value: string): void {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) {
    process.stdout.write(`::set-output name=${name}::${value.replace(/\r?\n/g, ' ')}\n`);
    return;
  }
  const delimiter = `ghadelimiter_${randomUUID()}`;
  appendFileSync(file, `${name}<<${delimiter}\n${value}\n${delimiter}\n`, { encoding: 'utf8' });
}

function annotate(level: 'error' | 'warning' | 'notice', message: string): void {
  const escaped = message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  process.stdout.write(`::${level}::${escaped}\n`);
}

function stepSummary(markdown: string): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file) return;
  appendFileSync(file, `${markdown}\n`, { encoding: 'utf8' });
}

function buildArgv(): { argv: string[]; artifacts: { report: string; comment: string; prompt: string } } {
  const argv: string[] = [];
  const push = (name: string, value: string): void => {
    if (value) argv.push(`--${name}`, value);
  };

  push('cwd', input('working-directory') || '.');
  push('base', input('base'));
  push('head', input('head') || 'HEAD');
  push('threshold', input('threshold') || '70');
  push('mode', input('mode') || 'block');
  push('report', input('report-path'));
  push('stryker-config', input('stryker-config'));
  push('stryker-timeout', input('stryker-timeout-seconds') || '900');
  push('include', input('include'));
  push('exclude', input('exclude'));
  push('config', input('config'));
  push('format', input('format') || 'console');
  push('license-org', input('license-organization-id'));
  push('polar-url', input('polar-url'));
  push('cache-dir', input('cache-dir'));
  push('repository-url', input('repository-url'));

  if (!flag('incremental', true)) argv.push('--no-incremental');
  if (!flag('use-default-excludes', true)) argv.push('--no-default-excludes');
  if (!flag('run-stryker', true)) argv.push('--no-run-stryker');
  if (flag('offline-license')) argv.push('--offline-license');
  if (flag('fail-on-error')) argv.push('--fail-on-error');
  if (flag('fail-on-no-mutants')) argv.push('--fail-on-no-mutants');
  if (flag('comment', true)) argv.push('--comment');
  else argv.push('--no-comment');
  if (flag('verbose')) argv.push('--verbose');

  const tempRoot = join(process.env.RUNNER_TEMP || process.cwd(), 'mutantgate');
  const artifacts = {
    report: join(tempRoot, 'mutantgate-report.json'),
    comment: join(tempRoot, 'mutantgate-comment.md'),
    prompt: input('fix-prompt-out') || join(tempRoot, 'mutantgate-fix-prompt.md'),
  };

  argv.push('--json-out', artifacts.report);
  if (flag('comment', true)) argv.push('--comment-out', artifacts.comment);
  // Only ask for the fix prompt when a path was pinned. Otherwise a Free run
  // would warn about a Pro feature on every pull request; run() writes the
  // prompt below once the license turns out to be Pro.
  if (input('fix-prompt-out')) argv.push('--fix-prompt-out', artifacts.prompt);

  return { argv, artifacts };
}

function summarise(result: RunResult): void {
  const score = result.score;
  setOutput('score', score && score.score !== null ? String(score.score) : '');
  setOutput('detected', String(score?.detected ?? 0));
  setOutput('undetected', String(score?.undetected ?? 0));
  setOutput('verdict', result.gate.verdict);
  setOutput('passed', result.gate.passed ? 'true' : 'false');
  setOutput('plan', result.license.plan);
  setOutput('scope', result.scope.mutateArgs);
}

async function run(): Promise<number> {
  const logger = new ConsoleLogger(input('verbose') === 'true');

  // Secrets travel through the environment, not argv: command lines are visible
  // to every process on a self-hosted runner.
  const licenseKey = input('license-key');
  if (licenseKey) process.env.MUTANTGATE_LICENSE_KEY = licenseKey;
  const githubToken = input('github-token');
  if (githubToken) process.env.GITHUB_TOKEN = githubToken;

  const { argv, artifacts } = buildArgv();

  let exitCode = 0;
  try {
    const outcome = await runProgram(argv, process.env, logger);
    exitCode = outcome.exitCode;
    const result = outcome.result;

    if (outcome.output) process.stdout.write(`${outcome.output}\n`);

    if (result) {
      summarise(result);
      if (result.fixPrompt && !existsSync(artifacts.prompt)) {
        try {
          mkdirSync(dirname(artifacts.prompt), { recursive: true });
          writeFileSync(artifacts.prompt, result.fixPrompt, 'utf8');
        } catch {
          annotate('warning', `Could not write the agent fix prompt to ${artifacts.prompt}`);
        }
      }
      setOutput('report-path', artifacts.report);
      setOutput('comment-path', existsSync(artifacts.comment) ? artifacts.comment : '');
      setOutput('fix-prompt-path', existsSync(artifacts.prompt) ? artifacts.prompt : '');

      for (const warning of result.warnings) annotate('warning', warning);
      for (const warning of result.license.warnings ?? []) annotate('warning', `license: ${warning}`);

      stepSummary(
        result.markdown ??
          [
            `## MutantGate — ${result.score?.score ?? 'n/a'}%`,
            '',
            result.gate.message,
          ].join('\n'),
      );

      if (!result.gate.passed) {
        annotate(
          'error',
          `Diff mutation score ${result.score?.score ?? 'n/a'}% is below the ${result.threshold}% threshold (${result.score?.undetected ?? 0} surviving mutants).`,
        );
      }
    }
  } catch (error) {
    const mg = MutantGateError.from(error);
    annotate('error', `${mg.code}: ${mg.message}${mg.hint ? ` — ${mg.hint}` : ''}`);
    process.stderr.write(`mutantgate: ${mg.message}\n`);
    if (mg.hint) process.stderr.write(`hint: ${mg.hint}\n`);
    setOutput('passed', 'false');
    setOutput('verdict', 'error');
    exitCode = mg.exitCode;
  }

  return exitCode;
}

if (require.main === module) {
  run()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      annotate('error', `MutantGate crashed: ${(error as Error)?.message ?? String(error)}`);
      process.exitCode = 3;
    });
}
