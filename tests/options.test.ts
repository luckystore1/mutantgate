import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { MutantGateError } from '../src/errors';
import { configFromEnv, resolveOptions } from '../src/options';
import { cleanEnv, tmpDir } from './helpers';

test('options: defaults when nothing is configured', () => {
  const dir = tmpDir('mg-opt-');
  const options = resolveOptions({ cwd: dir }, cleanEnv());
  assert.equal(options.threshold, 70);
  assert.equal(options.mode, 'block');
  assert.equal(options.format, 'console');
  assert.equal(options.base, 'origin/main');
  assert.equal(options.head, 'HEAD');
  assert.equal(options.runStryker, true);
  assert.equal(options.incremental, true);
  assert.equal(options.useDefaultExcludes, true);
  assert.equal(options.failOnError, false);
  assert.equal(options.comment, false);
  assert.equal(options.offlineLicense, false);
});

test('options: the pull request base ref becomes origin/<branch>', () => {
  const dir = tmpDir('mg-opt-');
  const options = resolveOptions({ cwd: dir }, cleanEnv({ GITHUB_BASE_REF: 'develop' }));
  assert.equal(options.base, 'origin/develop');
});

test('options: an explicit base beats GITHUB_BASE_REF', () => {
  const dir = tmpDir('mg-opt-');
  const options = resolveOptions({ cwd: dir, base: 'HEAD~3' }, cleanEnv({ GITHUB_BASE_REF: 'develop' }));
  assert.equal(options.base, 'HEAD~3');
});

test('options: config file < environment < CLI flag', () => {
  const dir = tmpDir('mg-opt-');
  writeFileSync(join(dir, '.mutantgate.yml'), 'threshold: 80\nmode: warning\n', 'utf8');

  const fromFile = resolveOptions({ cwd: dir }, cleanEnv());
  assert.equal(fromFile.threshold, 80);
  assert.equal(fromFile.configPath, join(dir, '.mutantgate.yml'));

  const fromEnv = resolveOptions({ cwd: dir }, cleanEnv({ MUTANTGATE_THRESHOLD: '65' }));
  assert.equal(fromEnv.threshold, 65);
  assert.equal(fromEnv.mode, 'warning', 'keys not overridden keep the file value');

  const fromFlag = resolveOptions({ cwd: dir, threshold: 55 }, cleanEnv({ MUTANTGATE_THRESHOLD: '65' }));
  assert.equal(fromFlag.threshold, 55);
});

test('options: lists are replaced, not appended', () => {
  const dir = tmpDir('mg-opt-');
  writeFileSync(join(dir, '.mutantgate.yml'), 'exclude:\n  - "**/generated/**"\n', 'utf8');
  const options = resolveOptions({ cwd: dir, exclude: ['src/vendor/**'] }, cleanEnv());
  assert.deepEqual(options.exclude, ['src/vendor/**']);
});

test('options: GITHUB_TOKEN and --no-comment are honoured', () => {
  const dir = tmpDir('mg-opt-');
  const options = resolveOptions({ cwd: dir, comment: true, disableComment: true }, cleanEnv({ GITHUB_TOKEN: 'tok' }));
  assert.equal(options.comment, false);
  assert.equal(options.githubToken, 'tok');
});

test('options: an invalid threshold is a usage error', () => {
  const dir = tmpDir('mg-opt-');
  assert.throws(
    () => resolveOptions({ cwd: dir, threshold: 140 }, cleanEnv()),
    (error: unknown) => (error as MutantGateError).code === 'MG_E_USAGE',
  );
});

test('options: a missing config file is a config error', () => {
  const dir = tmpDir('mg-opt-');
  assert.throws(
    () => resolveOptions({ cwd: dir, configPath: join(dir, 'nope.yml') }, cleanEnv()),
    (error: unknown) => (error as MutantGateError).code === 'MG_E_CONFIG',
  );
});

test('options: configFromEnv maps the documented variables', () => {
  const config = configFromEnv({
    MUTANTGATE_THRESHOLD: '55',
    MUTANTGATE_MODE: 'warning',
    MUTANTGATE_INCLUDE: 'src/**,!src/vendor/**',
    MUTANTGATE_FAIL_ON_ERROR: 'true',
    MUTANTGATE_OFFLINE_LICENSE: 'yes',
    MUTANTGATE_LICENSE_KEY: 'mg1.x.y',
  } as NodeJS.ProcessEnv);
  assert.equal(config.threshold, 55);
  assert.equal(config.mode, 'warning');
  assert.deepEqual(config.include, ['src/**', '!src/vendor/**']);
  assert.equal(config.failOnError, true);
  assert.equal(config.offlineLicense, true);
  assert.equal(config.licenseKey, 'mg1.x.y');
});

test('options: a malformed environment boolean is rejected, not guessed', () => {
  assert.throws(() => configFromEnv({ MUTANTGATE_FAIL_ON_ERROR: 'maybe' } as NodeJS.ProcessEnv), /true or false/);
});
