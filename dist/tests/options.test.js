"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_test_1 = require("node:test");
const options_1 = require("../src/options");
const helpers_1 = require("./helpers");
(0, node_test_1.test)('options: defaults when nothing is configured', () => {
    const dir = (0, helpers_1.tmpDir)('mg-opt-');
    const options = (0, options_1.resolveOptions)({ cwd: dir }, (0, helpers_1.cleanEnv)());
    strict_1.default.equal(options.threshold, 70);
    strict_1.default.equal(options.mode, 'block');
    strict_1.default.equal(options.format, 'console');
    strict_1.default.equal(options.base, 'origin/main');
    strict_1.default.equal(options.head, 'HEAD');
    strict_1.default.equal(options.runStryker, true);
    strict_1.default.equal(options.incremental, true);
    strict_1.default.equal(options.useDefaultExcludes, true);
    strict_1.default.equal(options.failOnError, false);
    strict_1.default.equal(options.comment, false);
    strict_1.default.equal(options.offlineLicense, false);
});
(0, node_test_1.test)('options: the pull request base ref becomes origin/<branch>', () => {
    const dir = (0, helpers_1.tmpDir)('mg-opt-');
    const options = (0, options_1.resolveOptions)({ cwd: dir }, (0, helpers_1.cleanEnv)({ GITHUB_BASE_REF: 'develop' }));
    strict_1.default.equal(options.base, 'origin/develop');
});
(0, node_test_1.test)('options: an explicit base beats GITHUB_BASE_REF', () => {
    const dir = (0, helpers_1.tmpDir)('mg-opt-');
    const options = (0, options_1.resolveOptions)({ cwd: dir, base: 'HEAD~3' }, (0, helpers_1.cleanEnv)({ GITHUB_BASE_REF: 'develop' }));
    strict_1.default.equal(options.base, 'HEAD~3');
});
(0, node_test_1.test)('options: config file < environment < CLI flag', () => {
    const dir = (0, helpers_1.tmpDir)('mg-opt-');
    (0, node_fs_1.writeFileSync)((0, node_path_1.join)(dir, '.mutantgate.yml'), 'threshold: 80\nmode: warning\n', 'utf8');
    const fromFile = (0, options_1.resolveOptions)({ cwd: dir }, (0, helpers_1.cleanEnv)());
    strict_1.default.equal(fromFile.threshold, 80);
    strict_1.default.equal(fromFile.configPath, (0, node_path_1.join)(dir, '.mutantgate.yml'));
    const fromEnv = (0, options_1.resolveOptions)({ cwd: dir }, (0, helpers_1.cleanEnv)({ MUTANTGATE_THRESHOLD: '65' }));
    strict_1.default.equal(fromEnv.threshold, 65);
    strict_1.default.equal(fromEnv.mode, 'warning', 'keys not overridden keep the file value');
    const fromFlag = (0, options_1.resolveOptions)({ cwd: dir, threshold: 55 }, (0, helpers_1.cleanEnv)({ MUTANTGATE_THRESHOLD: '65' }));
    strict_1.default.equal(fromFlag.threshold, 55);
});
(0, node_test_1.test)('options: lists are replaced, not appended', () => {
    const dir = (0, helpers_1.tmpDir)('mg-opt-');
    (0, node_fs_1.writeFileSync)((0, node_path_1.join)(dir, '.mutantgate.yml'), 'exclude:\n  - "**/generated/**"\n', 'utf8');
    const options = (0, options_1.resolveOptions)({ cwd: dir, exclude: ['src/vendor/**'] }, (0, helpers_1.cleanEnv)());
    strict_1.default.deepEqual(options.exclude, ['src/vendor/**']);
});
(0, node_test_1.test)('options: GITHUB_TOKEN and --no-comment are honoured', () => {
    const dir = (0, helpers_1.tmpDir)('mg-opt-');
    const options = (0, options_1.resolveOptions)({ cwd: dir, comment: true, disableComment: true }, (0, helpers_1.cleanEnv)({ GITHUB_TOKEN: 'tok' }));
    strict_1.default.equal(options.comment, false);
    strict_1.default.equal(options.githubToken, 'tok');
});
(0, node_test_1.test)('options: an invalid threshold is a usage error', () => {
    const dir = (0, helpers_1.tmpDir)('mg-opt-');
    strict_1.default.throws(() => (0, options_1.resolveOptions)({ cwd: dir, threshold: 140 }, (0, helpers_1.cleanEnv)()), (error) => error.code === 'MG_E_USAGE');
});
(0, node_test_1.test)('options: a missing config file is a config error', () => {
    const dir = (0, helpers_1.tmpDir)('mg-opt-');
    strict_1.default.throws(() => (0, options_1.resolveOptions)({ cwd: dir, configPath: (0, node_path_1.join)(dir, 'nope.yml') }, (0, helpers_1.cleanEnv)()), (error) => error.code === 'MG_E_CONFIG');
});
(0, node_test_1.test)('options: configFromEnv maps the documented variables', () => {
    const config = (0, options_1.configFromEnv)({
        MUTANTGATE_THRESHOLD: '55',
        MUTANTGATE_MODE: 'warning',
        MUTANTGATE_INCLUDE: 'src/**,!src/vendor/**',
        MUTANTGATE_FAIL_ON_ERROR: 'true',
        MUTANTGATE_OFFLINE_LICENSE: 'yes',
        MUTANTGATE_LICENSE_KEY: 'mg1.x.y',
    });
    strict_1.default.equal(config.threshold, 55);
    strict_1.default.equal(config.mode, 'warning');
    strict_1.default.deepEqual(config.include, ['src/**', '!src/vendor/**']);
    strict_1.default.equal(config.failOnError, true);
    strict_1.default.equal(config.offlineLicense, true);
    strict_1.default.equal(config.licenseKey, 'mg1.x.y');
});
(0, node_test_1.test)('options: a malformed environment boolean is rejected, not guessed', () => {
    strict_1.default.throws(() => (0, options_1.configFromEnv)({ MUTANTGATE_FAIL_ON_ERROR: 'maybe' }), /true or false/);
});
