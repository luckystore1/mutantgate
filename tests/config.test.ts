import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { findConfigFile, loadConfigFile, mergeConfig, selectProfile, validateConfig } from '../src/config';
import { MutantGateError } from '../src/errors';
import { parseYaml } from '../src/yaml';
import type { FileConfig } from '../src/types';
import { tmpDir } from './helpers';

function expectConfigError(fn: () => unknown, pattern: RegExp): void {
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof MutantGateError);
    assert.equal(error.code, 'MG_E_CONFIG');
    assert.match(error.message, pattern);
    return true;
  });
}

test('config: validates the documented keys and defaults', () => {
  const config = validateConfig(parseYaml('version: 1\nthreshold: 80\nmode: warning\n'), 'test');
  assert.equal(config.threshold, 80);
  assert.equal(config.mode, 'warning');
});

test('config: unknown keys are rejected with a suggestion', () => {
  expectConfigError(() => validateConfig({ threshhold: 80 }, 'config.yml'), /threshhold|unknown config key/);
});

test('config: threshold range is enforced', () => {
  expectConfigError(() => validateConfig({ threshold: 150 }, 'config.yml'), /between 0 and 100/);
  expectConfigError(() => validateConfig({ threshold: '80' }, 'config.yml'), /must be a number/);
});

test('config: invalid mode and format are rejected', () => {
  expectConfigError(() => validateConfig({ mode: 'soft' }, 'config.yml'), /block, warning/);
  expectConfigError(() => validateConfig({ format: 'xml' }, 'config.yml'), /console, json, markdown/);
});

test('config: strings can be given as comma separated lists', () => {
  const config = validateConfig({ exclude: 'dist/**, *.min.js' }, 'config.yml');
  assert.deepEqual(config.exclude, ['dist/**', '*.min.js']);
});

test('config: profiles are validated and must be defined when selected', () => {
  const config = validateConfig(
    { profiles: { api: { paths: ['services/api/**'], threshold: 90 } }, profile: 'api' },
    'config.yml',
  );
  assert.equal(config.profiles?.api.threshold, 90);
  expectConfigError(
    () => validateConfig({ profiles: { api: {} }, profile: 'web' }, 'config.yml'),
    /profile "web" is not defined/,
  );
});

test('config: unknown keys inside a profile are rejected', () => {
  expectConfigError(
    () => validateConfig({ profiles: { api: { thrshold: 90 } } }, 'config.yml'),
    /profiles\.api/,
  );
});

test('config: loadConfigFile reads YAML and JSON', () => {
  const dir = tmpDir('mg-config-');
  const yml = join(dir, '.mutantgate.yml');
  writeFileSync(yml, 'threshold: 55\nmode: warning\n', 'utf8');
  const loaded = loadConfigFile(yml);
  assert.equal(loaded.config.threshold, 55);
  assert.equal(loaded.config.mode, 'warning');

  const json = join(dir, 'mutantgate.config.json');
  writeFileSync(json, JSON.stringify({ threshold: 65 }), 'utf8');
  assert.equal(loadConfigFile(json).config.threshold, 65);

  assert.equal(findConfigFile(dir), yml);
});

test('config: loadConfigFile reports invalid JSON precisely', () => {
  const dir = tmpDir('mg-config-');
  const json = join(dir, '.mutantgate.json');
  writeFileSync(json, '{ "threshold": ', 'utf8');
  expectConfigError(() => loadConfigFile(json), /not valid JSON/);
});

test('config: selectProfile picks the profile with the most matching files', () => {
  const config = {
    profiles: {
      api: { paths: ['services/api/**'], threshold: 90 },
      web: { paths: ['services/web/**'], threshold: 60 },
    },
  };
  const selected = selectProfile(config, ['services/web/a.ts', 'services/web/b.ts', 'services/api/c.ts']);
  assert.equal(selected?.name, 'web');
  assert.equal(selected?.profile.threshold, 60);

  const forced = selectProfile({ ...config, profile: 'api' }, ['services/web/a.ts']);
  assert.equal(forced?.name, 'api');

  assert.equal(selectProfile({ profiles: {} }, ['src/a.ts']), undefined);
  assert.equal(selectProfile(config, ['docs/readme.md']), undefined);
});

test('config: mergeConfig replaces lists and keeps unrelated keys', () => {
  const merged = mergeConfig<FileConfig>({ exclude: ['a/**'], threshold: 70 }, { exclude: ['b/**'], mode: 'warning' });
  assert.deepEqual(merged.exclude, ['b/**']);
  assert.equal(merged.threshold, 70);
  assert.equal(merged.mode, 'warning');
});
