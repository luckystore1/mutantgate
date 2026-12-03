import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runProgram } from '../src/cli';
import { MutantGateError } from '../src/errors';
import { execute } from '../src/execute';
import type { FetchLike } from '../src/license';
import { MemoryLogger } from '../src/log';
import { resolveOptions } from '../src/options';
import { COMMENT_MARKER } from '../src/render';
import { cleanEnv, createRepo, fixture, futureDate, mintOfflineLicense, TEST_PUBLIC_PEM, tmpDir } from './helpers';

const BEFORE = `export function shippingFee(subtotal: number): number {
  if (subtotal >= 50) {
    return 0;
  }
  return 5;
}

export function discountRate(tier: string): number {
  return tier === 'gold' ? 0.1 : 0;
}
`;

const AFTER = `export function shippingFee(subtotal: number): number {
  if (subtotal >= 50) {
    return 0;
  }
  const base = subtotal > 20 ? 5 : 8;
  return base;
}

export function discountRate(tier: string): number {
  return tier === 'gold' ? 0.1 : 0;
}
`;

function repo(): { dir: string; base: string; head: string; report: string } {
  const created = createRepo(
    {
      'src/pricing.ts': BEFORE,
      'src/pricing.test.ts': 'import "./pricing";\n',
    },
    {
      'src/pricing.ts': AFTER,
      'src/pricing.test.ts': 'import "./pricing";\n// tightened test\n',
    },
  );
  const report = join(tmpDir('mg-report-'), 'mutation.json');
  writeFileSync(report, readFileSync(fixture('mutation-report.json'), 'utf8'), 'utf8');
  return { dir: created.dir, base: 'HEAD~1', head: 'HEAD', report };
}

const LICENSE = mintOfflineLicense({ v: 1, plan: 'solo', exp: futureDate(90), org: 'org_test' });

function licensedEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return cleanEnv({ MUTANTGATE_LICENSE_PUBLIC_KEY: TEST_PUBLIC_PEM, ...extra });
}

test('integration: Free run scores the diff, fails below the threshold and explains Free', async () => {
  const { dir, base, report } = repo();
  const outcome = await runProgram(
    ['--cwd', dir, '--base', base, '--report', report, '--no-run-stryker', '--threshold', '70'],
    cleanEnv(),
    new MemoryLogger(),
  );
  assert.equal(outcome.exitCode, 1);
  assert.match(outcome.output, /Score:\s+33\.3% \(threshold 70%, mode block\)\s+FAIL/);
  assert.match(outcome.output, /1 detected, 2 undetected, 3 in scope/);
  assert.match(outcome.output, /Free mode:/);
  assert.equal(outcome.result?.scope.mutateArgs, 'src/pricing.ts:5-6');
  assert.equal(outcome.result?.license.plan, 'free');
});

test('integration: the threshold is honoured (pass above it)', async () => {
  const { dir, base, report } = repo();
  const outcome = await runProgram(
    ['--cwd', dir, '--base', base, '--report', report, '--no-run-stryker', '--threshold', '30'],
    cleanEnv(),
    new MemoryLogger(),
  );
  assert.equal(outcome.exitCode, 0);
  assert.match(outcome.output, /PASS/);
  assert.equal(outcome.result?.gate.verdict, 'pass');
});

test('integration: warning mode reports a weak score without blocking', async () => {
  const { dir, base, report } = repo();
  const outcome = await runProgram(
    ['--cwd', dir, '--base', base, '--report', report, '--no-run-stryker', '--mode', 'warning'],
    cleanEnv(),
    new MemoryLogger(),
  );
  assert.equal(outcome.exitCode, 0);
  assert.equal(outcome.result?.gate.verdict, 'weak');
  assert.match(outcome.output, /mode=warning, not blocking/);
});

test('integration: --mutate-args prints only the Stryker scope', async () => {
  const { dir, base } = repo();
  const outcome = await runProgram(['--cwd', dir, '--base', base, '--mutate-args'], cleanEnv(), new MemoryLogger());
  assert.equal(outcome.exitCode, 0);
  assert.equal(outcome.output.trim(), 'src/pricing.ts:5-6');
});

test('integration: JSON output is machine readable and carries the gate result', async () => {
  const { dir, base, report } = repo();
  const outcome = await runProgram(
    ['--cwd', dir, '--base', base, '--report', report, '--no-run-stryker', '--format', 'json'],
    cleanEnv(),
    new MemoryLogger(),
  );
  const parsed = JSON.parse(outcome.output) as {
    score: { score: number; detected: number; undetected: number };
    gate: { passed: boolean; exitCode: number };
    scope: { mutateArgs: string };
    license: { plan: string };
  };
  assert.equal(parsed.score.score, 33.3);
  assert.equal(parsed.score.detected, 1);
  assert.equal(parsed.score.undetected, 2);
  assert.equal(parsed.gate.passed, false);
  assert.equal(parsed.gate.exitCode, 1);
  assert.equal(parsed.scope.mutateArgs, 'src/pricing.ts:5-6');
  assert.equal(parsed.license.plan, 'free');
  assert.equal(outcome.exitCode, 1);
});

test('integration: a Pro run renders the PR comment and writes the fix prompt', async () => {
  const { dir, base, report } = repo();
  const outDir = tmpDir('mg-out-');
  const commentPath = join(outDir, 'comment.md');
  const promptPath = join(outDir, 'fix-prompt.md');
  const jsonPath = join(outDir, 'report.json');

  const outcome = await runProgram(
    [
      '--cwd', dir,
      '--base', base,
      '--report', report,
      '--no-run-stryker',
      '--license-key', LICENSE,
      '--offline-license',
      '--comment-out', commentPath,
      '--fix-prompt-out', promptPath,
      '--print-fix-prompt',
      '--json-out', jsonPath,
      '--format', 'markdown',
    ],
    licensedEnv(),
    new MemoryLogger(),
  );

  assert.equal(outcome.exitCode, 1);
  assert.equal(outcome.result?.license.plan, 'solo');
  assert.ok(outcome.output.startsWith(COMMENT_MARKER));
  assert.match(outcome.output, /diff mutation score: \*\*33\.3%\*\*/);

  assert.ok(existsSync(commentPath));
  const comment = readFileSync(commentPath, 'utf8');
  assert.match(comment, /src\/pricing\.ts:5/);

  assert.ok(existsSync(promptPath));
  const prompt = readFileSync(promptPath, 'utf8');
  assert.match(prompt, /# MutantGate fix prompt/);
  assert.match(prompt, /EqualityOperator/);

  const json = JSON.parse(readFileSync(jsonPath, 'utf8')) as { fixPrompt?: string; markdown?: string };
  assert.match(json.fixPrompt ?? '', /MutantGate fix prompt/);
  assert.match(json.markdown ?? '', /mutantgate:comment/);
});

test('integration: Free mode refuses to generate Pro artifacts and says why', async () => {
  const { dir, base, report } = repo();
  const outDir = tmpDir('mg-out-');
  const promptPath = join(outDir, 'fix-prompt.md');
  const outcome = await runProgram(
    ['--cwd', dir, '--base', base, '--report', report, '--no-run-stryker', '--fix-prompt-out', promptPath],
    cleanEnv(),
    new MemoryLogger(),
  );
  assert.equal(existsSync(promptPath), false);
  assert.match((outcome.result?.warnings ?? []).join(' '), /agent fix prompt is a Pro feature/);
});

test('integration: no changed source files is a graceful skip', async () => {
  const created = createRepo({ 'docs/readme.md': '# a\n' }, { 'docs/readme.md': '# b\n' });
  const outcome = await runProgram(['--cwd', created.dir, '--base', 'HEAD~1'], cleanEnv(), new MemoryLogger());
  assert.equal(outcome.exitCode, 0);
  assert.match(outcome.output, /nothing to score/);
  assert.equal(outcome.result?.skipped, true);
  assert.equal(outcome.result?.gate.verdict, 'no-mutants');
});

test('integration: a missing report warns and stays green, or fails with --fail-on-error', async () => {
  const { dir, base } = repo();
  const missing = join(tmpDir('mg-missing-'), 'nope.json');

  const soft = await runProgram(
    ['--cwd', dir, '--base', base, '--no-run-stryker', '--report', missing],
    cleanEnv(),
    new MemoryLogger(),
  );
  assert.equal(soft.exitCode, 0);
  assert.equal(soft.result?.skipped, true);
  assert.match((soft.result?.warnings ?? []).join(' '), /MG_E_REPORT_MISSING/);

  await assert.rejects(
    () =>
      runProgram(
        ['--cwd', dir, '--base', base, '--no-run-stryker', '--report', missing, '--fail-on-error'],
        cleanEnv(),
        new MemoryLogger(),
      ),
    (error: unknown) => {
      assert.ok(error instanceof MutantGateError);
      assert.equal(error.code, 'MG_E_REPORT_MISSING');
      assert.equal(error.exitCode, 3);
      return true;
    },
  );
});

test('integration: a wrong base ref fails loudly — the gate did not run', async () => {
  const { dir } = repo();
  await assert.rejects(
    () => runProgram(['--cwd', dir, '--base', 'origin/nope'], cleanEnv(), new MemoryLogger()),
    (error: unknown) => {
      assert.ok(error instanceof MutantGateError);
      assert.equal(error.exitCode, 2);
      assert.match(error.hint ?? '', /fetch-depth|git fetch/);
      return true;
    },
  );
});

test('integration: outside a git repository the run fails instead of passing silently', async () => {
  const dir = tmpDir('mg-nogit-');
  await assert.rejects(
    () => runProgram(['--cwd', dir], cleanEnv(), new MemoryLogger()),
    (error: unknown) => {
      assert.ok(error instanceof MutantGateError);
      assert.equal(error.code, 'MG_E_GIT');
      assert.equal(error.exitCode, 2);
      return true;
    },
  );
});

test('integration: Pro posting creates one comment through the GitHub API', async () => {
  const { dir, base, report } = repo();
  const calls: { method: string; url: string; body?: string }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: init?.body });
    if (method === 'GET') return { ok: true, status: 200, text: async () => '[]' };
    return {
      ok: true,
      status: 201,
      text: async () => JSON.stringify({ id: 1, html_url: 'https://github.com/acme/app/pull/3#issuecomment-1' }),
    };
  };

  const env = licensedEnv({
    GITHUB_REPOSITORY: 'acme/app',
    GITHUB_REF: 'refs/pull/3/merge',
    GITHUB_SHA: 'abcdef1234567890',
    GITHUB_TOKEN: 'token',
    GITHUB_SERVER_URL: 'https://github.com',
  });

  const options = resolveOptions(
    {
      cwd: dir,
      base,
      head: 'HEAD',
      reportPath: report,
      runStryker: false,
      licenseKey: LICENSE,
      offlineLicense: true,
      comment: true,
    },
    env,
  );

  const outcome = await execute(options, { env, logger: new MemoryLogger(), fetchImpl });
  assert.equal(outcome.exitCode, 1);
  assert.equal(outcome.result.commentUrl, 'https://github.com/acme/app/pull/3#issuecomment-1');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].method, 'POST');
  assert.match(calls[1].url, /repos\/acme\/app\/issues\/3\/comments$/);
  assert.match(calls[1].body ?? '', /mutantgate:comment/);
});
