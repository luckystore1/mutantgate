import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MutantGateError } from '../src/errors';
import { parseYaml } from '../src/yaml';

const SAMPLE = `# MutantGate configuration
version: 1
threshold: 80
mode: block
include:
  - src/**
  - "!**/*.test.ts"
exclude: [dist/**, "*.min.js"]
useDefaultExcludes: true
incremental: false
reportPath: reports/mutation/mutation.json
profile: api
profiles:
  api:
    paths:
      - services/api/**
    threshold: 90
    mode: warning
  web:
    paths: [services/web/**]
    include:
      - services/web/src/**
policy:
  minThreshold: 60
  requireBlockMode: true
ignoreStatuses:
  - Ignored
  - Pending
`;

test('yaml: parses the documented config shape', () => {
  assert.deepEqual(parseYaml(SAMPLE), {
    version: 1,
    threshold: 80,
    mode: 'block',
    include: ['src/**', '!**/*.test.ts'],
    exclude: ['dist/**', '*.min.js'],
    useDefaultExcludes: true,
    incremental: false,
    reportPath: 'reports/mutation/mutation.json',
    profile: 'api',
    profiles: {
      api: { paths: ['services/api/**'], threshold: 90, mode: 'warning' },
      web: { paths: ['services/web/**'], include: ['services/web/src/**'] },
    },
    policy: { minThreshold: 60, requireBlockMode: true },
    ignoreStatuses: ['Ignored', 'Pending'],
  });
});

test('yaml: comments inside quoted strings are preserved', () => {
  assert.deepEqual(parseYaml('title: "a # b" # trailing\ntag: \'#1\''), { title: 'a # b', tag: '#1' });
});

test('yaml: null, empty keys and inline maps', () => {
  assert.deepEqual(parseYaml('empty:\nvalue: null\ninline: {a: 1, b: false}\n'), {
    empty: null,
    value: null,
    inline: { a: 1, b: false },
  });
});

test('yaml: sequences of mappings', () => {
  assert.deepEqual(parseYaml('items:\n  - name: a\n    size: 1\n  - name: b\n    size: 2\n'), {
    items: [
      { name: 'a', size: 1 },
      { name: 'b', size: 2 },
    ],
  });
});

test('yaml: empty document is an empty object', () => {
  assert.deepEqual(parseYaml(''), {});
  assert.deepEqual(parseYaml('# only a comment\n'), {});
});

test('yaml: tab indentation is rejected with a line number', () => {
  assert.throws(
    () => parseYaml('a:\n\tb: 1\n'),
    (error: unknown) => {
      assert.ok(error instanceof MutantGateError);
      assert.equal(error.code, 'MG_E_CONFIG');
      assert.match(error.message, /line 2/);
      return true;
    },
  );
});

test('yaml: a scalar with an indented block is an error, not silently dropped', () => {
  assert.throws(
    () => parseYaml('threshold: 80\n  extra: 1\n'),
    (error: unknown) => (error as MutantGateError).code === 'MG_E_CONFIG',
  );
});

test('yaml: numbers, booleans and bare strings keep their types', () => {
  assert.deepEqual(parseYaml('a: 70\nb: 33.5\nc: true\nd: yes\ne: main\nf: "70"'), {
    a: 70,
    b: 33.5,
    c: true,
    d: 'yes',
    e: 'main',
    f: '70',
  });
});
