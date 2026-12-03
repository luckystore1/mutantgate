"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = require("node:test");
const errors_1 = require("../src/errors");
const yaml_1 = require("../src/yaml");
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
(0, node_test_1.test)('yaml: parses the documented config shape', () => {
    strict_1.default.deepEqual((0, yaml_1.parseYaml)(SAMPLE), {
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
(0, node_test_1.test)('yaml: comments inside quoted strings are preserved', () => {
    strict_1.default.deepEqual((0, yaml_1.parseYaml)('title: "a # b" # trailing\ntag: \'#1\''), { title: 'a # b', tag: '#1' });
});
(0, node_test_1.test)('yaml: null, empty keys and inline maps', () => {
    strict_1.default.deepEqual((0, yaml_1.parseYaml)('empty:\nvalue: null\ninline: {a: 1, b: false}\n'), {
        empty: null,
        value: null,
        inline: { a: 1, b: false },
    });
});
(0, node_test_1.test)('yaml: sequences of mappings', () => {
    strict_1.default.deepEqual((0, yaml_1.parseYaml)('items:\n  - name: a\n    size: 1\n  - name: b\n    size: 2\n'), {
        items: [
            { name: 'a', size: 1 },
            { name: 'b', size: 2 },
        ],
    });
});
(0, node_test_1.test)('yaml: empty document is an empty object', () => {
    strict_1.default.deepEqual((0, yaml_1.parseYaml)(''), {});
    strict_1.default.deepEqual((0, yaml_1.parseYaml)('# only a comment\n'), {});
});
(0, node_test_1.test)('yaml: tab indentation is rejected with a line number', () => {
    strict_1.default.throws(() => (0, yaml_1.parseYaml)('a:\n\tb: 1\n'), (error) => {
        strict_1.default.ok(error instanceof errors_1.MutantGateError);
        strict_1.default.equal(error.code, 'MG_E_CONFIG');
        strict_1.default.match(error.message, /line 2/);
        return true;
    });
});
(0, node_test_1.test)('yaml: a scalar with an indented block is an error, not silently dropped', () => {
    strict_1.default.throws(() => (0, yaml_1.parseYaml)('threshold: 80\n  extra: 1\n'), (error) => error.code === 'MG_E_CONFIG');
});
(0, node_test_1.test)('yaml: numbers, booleans and bare strings keep their types', () => {
    strict_1.default.deepEqual((0, yaml_1.parseYaml)('a: 70\nb: 33.5\nc: true\nd: yes\ne: main\nf: "70"'), {
        a: 70,
        b: 33.5,
        c: true,
        d: 'yes',
        e: 'main',
        f: '70',
    });
});
