import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { MutantGateError } from '../src/errors';
import { detectStrykerMajor, prepareStrykerConfig, resolveStrykerCommand, runStryker } from '../src/stryker';
import { tmpDir, writeFiles } from './helpers';

/** Installs a fake Stryker binary that prints a report and exits with `exitCode`. */
function fakeStryker(script: string): string {
  const dir = tmpDir('mg-stryker-');
  const bin = join(dir, 'node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js');
  mkdirSync(join(dir, 'node_modules', '@stryker-mutator', 'core', 'bin'), { recursive: true });
  writeFileSync(bin, script, 'utf8');
  return dir;
}

const WRITES_REPORT = `
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const index = args.indexOf('--jsonReporterFile');
const target = index >= 0 ? args[index + 1] : 'reports/mutation/mutation.json';
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify({
  schemaVersion: '2',
  files: { 'src/pricing.ts': { language: 'typescript', mutants: [
    { id: '0', mutatorName: 'EqualityOperator', replacement: '>=', status: 'Survived',
      location: { start: { line: 5, column: 4 }, end: { line: 5, column: 5 } } }
  ] } }
}));
process.stdout.write('Stryker done\\n');
process.exit(1);
`;

test('stryker: resolves the local @stryker-mutator/core binary', () => {
  const dir = fakeStryker('process.exit(0);');
  const command = resolveStrykerCommand({
    cwd: dir,
    mutateArgs: 'src/a.ts:1-2',
    reportPath: 'reports/mutation/mutation.json',
    configPath: 'stryker.conf.json',
    incremental: true,
  });
  assert.equal(command.command, process.execPath);
  assert.ok(command.args[0].endsWith(join('node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js')));
  assert.deepEqual(command.args.slice(1, 7), [
    'run',
    '--mutate',
    'src/a.ts:1-2',
    '--reporters',
    'json',
    '--jsonReporterFile',
  ]);
  assert.ok(command.args.includes('--incremental'));
  assert.deepEqual(command.args.slice(-2), ['--configFile', 'stryker.conf.json']);
});

test('stryker: Stryker 10 drops --jsonReporterFile and uses a config overlay instead', () => {
  const dir = fakeStryker('process.exit(0);');
  writeFiles(dir, { 'node_modules/@stryker-mutator/core/package.json': '{"version":"10.1.1"}' });
  assert.equal(detectStrykerMajor(dir), 10);

  const command = resolveStrykerCommand({
    cwd: dir,
    mutateArgs: 'src/a.ts:1-2',
    reportPath: 'reports/mutation/mutation.json',
  });
  assert.equal(command.args.includes('--jsonReporterFile'), false);
  const runArgs = command.args.slice(command.args.indexOf('run'));
  assert.deepEqual(runArgs.slice(0, 5), ['run', '--mutate', 'src/a.ts:1-2', '--reporters', 'json']);
});

test('stryker: the Stryker 10 overlay inherits the user config and pins the report path', () => {
  const dir = tmpDir('mg-overlay-');
  writeFiles(dir, {
    'node_modules/@stryker-mutator/core/package.json': '{"version":"10.1.1"}',
    'stryker.conf.json': JSON.stringify({ testRunner: 'vitest', mutate: ['src/**/*.ts'], reporters: ['clear-text'] }),
  });
  const overlay = prepareStrykerConfig({ cwd: dir, mutateArgs: '', reportPath: 'out/mutation.json' }, 10);
  try {
    assert.ok(overlay.configPath);
    assert.notEqual(overlay.configPath, join(dir, 'stryker.conf.json'));
    const merged = JSON.parse(readFileSync(overlay.configPath!, 'utf8')) as Record<string, unknown>;
    assert.equal(merged.testRunner, 'vitest');
    assert.deepEqual(merged.mutate, ['src/**/*.ts']);
    assert.deepEqual(merged.jsonReporter, { fileName: join(dir, 'out', 'mutation.json') });
  } finally {
    overlay.cleanup();
  }
  assert.equal(overlay.warnings.length, 0);
});

test('stryker: Stryker <= 9 keeps the flag and an untouched config', () => {
  const dir = tmpDir('mg-v9-');
  const overlay = prepareStrykerConfig({ cwd: dir, mutateArgs: '', reportPath: 'r.json', configPath: 'stryker.conf.js' }, 9);
  assert.equal(overlay.configPath, 'stryker.conf.js');
  assert.equal(existsSync(join(dir, '.mutantgate')), false);
  const command = resolveStrykerCommand({ cwd: dir, mutateArgs: 'a.ts:1-1', reportPath: 'r.json' }, 9);
  assert.ok(command.args.includes('--jsonReporterFile'));
});

test('stryker: a TypeScript config on Stryker 10 warns instead of silently losing the report', () => {
  const dir = tmpDir('mg-ts-config-');
  writeFiles(dir, {
    'node_modules/@stryker-mutator/core/package.json': '{"version":"10.0.0"}',
    'stryker.conf.ts': 'export default {};',
  });
  const overlay = prepareStrykerConfig({ cwd: dir, mutateArgs: '', reportPath: 'out/mutation.json' }, 10);
  try {
    assert.equal(overlay.configPath, join(dir, 'stryker.conf.ts'));
    assert.equal(overlay.warnings.length, 1);
    assert.match(overlay.warnings[0], /jsonReporter\.fileName/);
  } finally {
    overlay.cleanup();
  }
});

test('stryker: a Stryker 10 fake writes through the overlay config', async () => {
  const dir = tmpDir('mg-v10-run-');
  const reportPath = 'reports/mutation/mutation.json';
  writeFiles(dir, {
    'node_modules/@stryker-mutator/core/package.json': '{"version":"10.1.1"}',
    'node_modules/@stryker-mutator/core/bin/stryker.js': `
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
if (args.includes('--jsonReporterFile')) { console.error("error: unknown option '--jsonReporterFile'"); process.exit(2); }
const configArg = args.find((arg) => arg.endsWith('.json'));
const config = JSON.parse(fs.readFileSync(configArg, 'utf8'));
const target = config.jsonReporter.fileName;
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify({ schemaVersion: '2', files: {} }));
process.exit(0);
`,
  });
  const outcome = await runStryker({ cwd: dir, mutateArgs: 'src/a.ts:1-2', reportPath, timeoutMs: 20_000 });
  assert.equal(outcome.exitCode, 0);
  assert.equal(outcome.strykerMajor, 10);
  assert.equal(existsSync(join(dir, reportPath)), true);
});

test('stryker: npx --no-install is the last resort so a missing dependency fails fast', () => {
  const dir = tmpDir('mg-empty-');
  const command = resolveStrykerCommand({ cwd: dir, mutateArgs: 'a.ts:1-1', reportPath: 'r.json' });
  assert.match(command.command, /npx/);
  assert.deepEqual(command.args.slice(0, 3), ['--no-install', 'stryker', 'run']);
});

test('stryker: exit code 1 with a report is a normal run, not an error', async () => {
  const dir = fakeStryker(WRITES_REPORT);
  const outcome = await runStryker({
    cwd: dir,
    mutateArgs: 'src/pricing.ts:5-6',
    reportPath: 'reports/mutation/mutation.json',
    timeoutMs: 30_000,
  });
  assert.equal(outcome.timedOut, false);
  assert.equal(outcome.exitCode, 1);
  assert.match(outcome.stdout, /Stryker done/);
  const reportPath = join(dir, 'reports', 'mutation', 'mutation.json');
  assert.equal(existsSync(reportPath), true);
  const parsed = JSON.parse(readFileSync(reportPath, 'utf8')) as { files: Record<string, unknown> };
  assert.ok(parsed.files['src/pricing.ts']);
});

test('stryker: a hanging process is killed and reported as a timeout', async () => {
  const dir = fakeStryker('setTimeout(() => {}, 60000);');
  const started = Date.now();
  const outcome = await runStryker({
    cwd: dir,
    mutateArgs: 'src/a.ts:1-1',
    reportPath: 'r.json',
    timeoutMs: 300,
  });
  assert.equal(outcome.timedOut, true);
  assert.ok(Date.now() - started < 5000);
});

test('stryker: an unstartable binary produces MG_E_STRYKER with an install hint', async () => {
  const dir = tmpDir('mg-empty-');
  const previous = process.env.MUTANTGATE_STRYKER_BIN;
  process.env.MUTANTGATE_STRYKER_BIN = join(dir, 'does-not-exist');
  try {
    await assert.rejects(
      () =>
        runStryker({
          cwd: dir,
          mutateArgs: 'a.ts:1-1',
          reportPath: 'r.json',
          timeoutMs: 5000,
        }),
      (error: unknown) => {
        assert.ok(error instanceof MutantGateError);
        assert.equal(error.code, 'MG_E_STRYKER');
        assert.match(error.hint ?? '', /@stryker-mutator\/core/);
        return true;
      },
    );
  } finally {
    if (previous === undefined) delete process.env.MUTANTGATE_STRYKER_BIN;
    else process.env.MUTANTGATE_STRYKER_BIN = previous;
  }
});
