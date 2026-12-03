"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_test_1 = require("node:test");
const errors_1 = require("../src/errors");
const stryker_1 = require("../src/stryker");
const helpers_1 = require("./helpers");
/** Installs a fake Stryker binary that prints a report and exits with `exitCode`. */
function fakeStryker(script) {
    const dir = (0, helpers_1.tmpDir)('mg-stryker-');
    const bin = (0, node_path_1.join)(dir, 'node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js');
    (0, node_fs_1.mkdirSync)((0, node_path_1.join)(dir, 'node_modules', '@stryker-mutator', 'core', 'bin'), { recursive: true });
    (0, node_fs_1.writeFileSync)(bin, script, 'utf8');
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
(0, node_test_1.test)('stryker: resolves the local @stryker-mutator/core binary', () => {
    const dir = fakeStryker('process.exit(0);');
    const command = (0, stryker_1.resolveStrykerCommand)({
        cwd: dir,
        mutateArgs: 'src/a.ts:1-2',
        reportPath: 'reports/mutation/mutation.json',
        configPath: 'stryker.conf.json',
        incremental: true,
    });
    strict_1.default.equal(command.command, process.execPath);
    strict_1.default.ok(command.args[0].endsWith((0, node_path_1.join)('node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js')));
    strict_1.default.deepEqual(command.args.slice(1, 7), [
        'run',
        '--mutate',
        'src/a.ts:1-2',
        '--reporters',
        'json',
        '--jsonReporterFile',
    ]);
    strict_1.default.ok(command.args.includes('--incremental'));
    strict_1.default.deepEqual(command.args.slice(-2), ['--configFile', 'stryker.conf.json']);
});
(0, node_test_1.test)('stryker: Stryker 10 drops --jsonReporterFile and uses a config overlay instead', () => {
    const dir = fakeStryker('process.exit(0);');
    (0, helpers_1.writeFiles)(dir, { 'node_modules/@stryker-mutator/core/package.json': '{"version":"10.1.1"}' });
    strict_1.default.equal((0, stryker_1.detectStrykerMajor)(dir), 10);
    const command = (0, stryker_1.resolveStrykerCommand)({
        cwd: dir,
        mutateArgs: 'src/a.ts:1-2',
        reportPath: 'reports/mutation/mutation.json',
    });
    strict_1.default.equal(command.args.includes('--jsonReporterFile'), false);
    const runArgs = command.args.slice(command.args.indexOf('run'));
    strict_1.default.deepEqual(runArgs.slice(0, 5), ['run', '--mutate', 'src/a.ts:1-2', '--reporters', 'json']);
});
(0, node_test_1.test)('stryker: the Stryker 10 overlay inherits the user config and pins the report path', () => {
    const dir = (0, helpers_1.tmpDir)('mg-overlay-');
    (0, helpers_1.writeFiles)(dir, {
        'node_modules/@stryker-mutator/core/package.json': '{"version":"10.1.1"}',
        'stryker.conf.json': JSON.stringify({ testRunner: 'vitest', mutate: ['src/**/*.ts'], reporters: ['clear-text'] }),
    });
    const overlay = (0, stryker_1.prepareStrykerConfig)({ cwd: dir, mutateArgs: '', reportPath: 'out/mutation.json' }, 10);
    try {
        strict_1.default.ok(overlay.configPath);
        strict_1.default.notEqual(overlay.configPath, (0, node_path_1.join)(dir, 'stryker.conf.json'));
        const merged = JSON.parse((0, node_fs_1.readFileSync)(overlay.configPath, 'utf8'));
        strict_1.default.equal(merged.testRunner, 'vitest');
        strict_1.default.deepEqual(merged.mutate, ['src/**/*.ts']);
        strict_1.default.deepEqual(merged.jsonReporter, { fileName: (0, node_path_1.join)(dir, 'out', 'mutation.json') });
    }
    finally {
        overlay.cleanup();
    }
    strict_1.default.equal(overlay.warnings.length, 0);
});
(0, node_test_1.test)('stryker: Stryker <= 9 keeps the flag and an untouched config', () => {
    const dir = (0, helpers_1.tmpDir)('mg-v9-');
    const overlay = (0, stryker_1.prepareStrykerConfig)({ cwd: dir, mutateArgs: '', reportPath: 'r.json', configPath: 'stryker.conf.js' }, 9);
    strict_1.default.equal(overlay.configPath, 'stryker.conf.js');
    strict_1.default.equal((0, node_fs_1.existsSync)((0, node_path_1.join)(dir, '.mutantgate')), false);
    const command = (0, stryker_1.resolveStrykerCommand)({ cwd: dir, mutateArgs: 'a.ts:1-1', reportPath: 'r.json' }, 9);
    strict_1.default.ok(command.args.includes('--jsonReporterFile'));
});
(0, node_test_1.test)('stryker: a TypeScript config on Stryker 10 warns instead of silently losing the report', () => {
    const dir = (0, helpers_1.tmpDir)('mg-ts-config-');
    (0, helpers_1.writeFiles)(dir, {
        'node_modules/@stryker-mutator/core/package.json': '{"version":"10.0.0"}',
        'stryker.conf.ts': 'export default {};',
    });
    const overlay = (0, stryker_1.prepareStrykerConfig)({ cwd: dir, mutateArgs: '', reportPath: 'out/mutation.json' }, 10);
    try {
        strict_1.default.equal(overlay.configPath, (0, node_path_1.join)(dir, 'stryker.conf.ts'));
        strict_1.default.equal(overlay.warnings.length, 1);
        strict_1.default.match(overlay.warnings[0], /jsonReporter\.fileName/);
    }
    finally {
        overlay.cleanup();
    }
});
(0, node_test_1.test)('stryker: a Stryker 10 fake writes through the overlay config', async () => {
    const dir = (0, helpers_1.tmpDir)('mg-v10-run-');
    const reportPath = 'reports/mutation/mutation.json';
    (0, helpers_1.writeFiles)(dir, {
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
    const outcome = await (0, stryker_1.runStryker)({ cwd: dir, mutateArgs: 'src/a.ts:1-2', reportPath, timeoutMs: 20_000 });
    strict_1.default.equal(outcome.exitCode, 0);
    strict_1.default.equal(outcome.strykerMajor, 10);
    strict_1.default.equal((0, node_fs_1.existsSync)((0, node_path_1.join)(dir, reportPath)), true);
});
(0, node_test_1.test)('stryker: npx --no-install is the last resort so a missing dependency fails fast', () => {
    const dir = (0, helpers_1.tmpDir)('mg-empty-');
    const command = (0, stryker_1.resolveStrykerCommand)({ cwd: dir, mutateArgs: 'a.ts:1-1', reportPath: 'r.json' });
    strict_1.default.match(command.command, /npx/);
    strict_1.default.deepEqual(command.args.slice(0, 3), ['--no-install', 'stryker', 'run']);
});
(0, node_test_1.test)('stryker: exit code 1 with a report is a normal run, not an error', async () => {
    const dir = fakeStryker(WRITES_REPORT);
    const outcome = await (0, stryker_1.runStryker)({
        cwd: dir,
        mutateArgs: 'src/pricing.ts:5-6',
        reportPath: 'reports/mutation/mutation.json',
        timeoutMs: 30_000,
    });
    strict_1.default.equal(outcome.timedOut, false);
    strict_1.default.equal(outcome.exitCode, 1);
    strict_1.default.match(outcome.stdout, /Stryker done/);
    const reportPath = (0, node_path_1.join)(dir, 'reports', 'mutation', 'mutation.json');
    strict_1.default.equal((0, node_fs_1.existsSync)(reportPath), true);
    const parsed = JSON.parse((0, node_fs_1.readFileSync)(reportPath, 'utf8'));
    strict_1.default.ok(parsed.files['src/pricing.ts']);
});
(0, node_test_1.test)('stryker: a hanging process is killed and reported as a timeout', async () => {
    const dir = fakeStryker('setTimeout(() => {}, 60000);');
    const started = Date.now();
    const outcome = await (0, stryker_1.runStryker)({
        cwd: dir,
        mutateArgs: 'src/a.ts:1-1',
        reportPath: 'r.json',
        timeoutMs: 300,
    });
    strict_1.default.equal(outcome.timedOut, true);
    strict_1.default.ok(Date.now() - started < 5000);
});
(0, node_test_1.test)('stryker: an unstartable binary produces MG_E_STRYKER with an install hint', async () => {
    const dir = (0, helpers_1.tmpDir)('mg-empty-');
    const previous = process.env.MUTANTGATE_STRYKER_BIN;
    process.env.MUTANTGATE_STRYKER_BIN = (0, node_path_1.join)(dir, 'does-not-exist');
    try {
        await strict_1.default.rejects(() => (0, stryker_1.runStryker)({
            cwd: dir,
            mutateArgs: 'a.ts:1-1',
            reportPath: 'r.json',
            timeoutMs: 5000,
        }), (error) => {
            strict_1.default.ok(error instanceof errors_1.MutantGateError);
            strict_1.default.equal(error.code, 'MG_E_STRYKER');
            strict_1.default.match(error.hint ?? '', /@stryker-mutator\/core/);
            return true;
        });
    }
    finally {
        if (previous === undefined)
            delete process.env.MUTANTGATE_STRYKER_BIN;
        else
            process.env.MUTANTGATE_STRYKER_BIN = previous;
    }
});
