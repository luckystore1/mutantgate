"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_test_1 = require("node:test");
const config_1 = require("../src/config");
const errors_1 = require("../src/errors");
const yaml_1 = require("../src/yaml");
const helpers_1 = require("./helpers");
function expectConfigError(fn, pattern) {
    strict_1.default.throws(fn, (error) => {
        strict_1.default.ok(error instanceof errors_1.MutantGateError);
        strict_1.default.equal(error.code, 'MG_E_CONFIG');
        strict_1.default.match(error.message, pattern);
        return true;
    });
}
(0, node_test_1.test)('config: validates the documented keys and defaults', () => {
    const config = (0, config_1.validateConfig)((0, yaml_1.parseYaml)('version: 1\nthreshold: 80\nmode: warning\n'), 'test');
    strict_1.default.equal(config.threshold, 80);
    strict_1.default.equal(config.mode, 'warning');
});
(0, node_test_1.test)('config: unknown keys are rejected with a suggestion', () => {
    expectConfigError(() => (0, config_1.validateConfig)({ threshhold: 80 }, 'config.yml'), /threshhold|unknown config key/);
});
(0, node_test_1.test)('config: threshold range is enforced', () => {
    expectConfigError(() => (0, config_1.validateConfig)({ threshold: 150 }, 'config.yml'), /between 0 and 100/);
    expectConfigError(() => (0, config_1.validateConfig)({ threshold: '80' }, 'config.yml'), /must be a number/);
});
(0, node_test_1.test)('config: invalid mode and format are rejected', () => {
    expectConfigError(() => (0, config_1.validateConfig)({ mode: 'soft' }, 'config.yml'), /block, warning/);
    expectConfigError(() => (0, config_1.validateConfig)({ format: 'xml' }, 'config.yml'), /console, json, markdown/);
});
(0, node_test_1.test)('config: strings can be given as comma separated lists', () => {
    const config = (0, config_1.validateConfig)({ exclude: 'dist/**, *.min.js' }, 'config.yml');
    strict_1.default.deepEqual(config.exclude, ['dist/**', '*.min.js']);
});
(0, node_test_1.test)('config: profiles are validated and must be defined when selected', () => {
    const config = (0, config_1.validateConfig)({ profiles: { api: { paths: ['services/api/**'], threshold: 90 } }, profile: 'api' }, 'config.yml');
    strict_1.default.equal(config.profiles?.api.threshold, 90);
    expectConfigError(() => (0, config_1.validateConfig)({ profiles: { api: {} }, profile: 'web' }, 'config.yml'), /profile "web" is not defined/);
});
(0, node_test_1.test)('config: unknown keys inside a profile are rejected', () => {
    expectConfigError(() => (0, config_1.validateConfig)({ profiles: { api: { thrshold: 90 } } }, 'config.yml'), /profiles\.api/);
});
(0, node_test_1.test)('config: loadConfigFile reads YAML and JSON', () => {
    const dir = (0, helpers_1.tmpDir)('mg-config-');
    const yml = (0, node_path_1.join)(dir, '.mutantgate.yml');
    (0, node_fs_1.writeFileSync)(yml, 'threshold: 55\nmode: warning\n', 'utf8');
    const loaded = (0, config_1.loadConfigFile)(yml);
    strict_1.default.equal(loaded.config.threshold, 55);
    strict_1.default.equal(loaded.config.mode, 'warning');
    const json = (0, node_path_1.join)(dir, 'mutantgate.config.json');
    (0, node_fs_1.writeFileSync)(json, JSON.stringify({ threshold: 65 }), 'utf8');
    strict_1.default.equal((0, config_1.loadConfigFile)(json).config.threshold, 65);
    strict_1.default.equal((0, config_1.findConfigFile)(dir), yml);
});
(0, node_test_1.test)('config: loadConfigFile reports invalid JSON precisely', () => {
    const dir = (0, helpers_1.tmpDir)('mg-config-');
    const json = (0, node_path_1.join)(dir, '.mutantgate.json');
    (0, node_fs_1.writeFileSync)(json, '{ "threshold": ', 'utf8');
    expectConfigError(() => (0, config_1.loadConfigFile)(json), /not valid JSON/);
});
(0, node_test_1.test)('config: selectProfile picks the profile with the most matching files', () => {
    const config = {
        profiles: {
            api: { paths: ['services/api/**'], threshold: 90 },
            web: { paths: ['services/web/**'], threshold: 60 },
        },
    };
    const selected = (0, config_1.selectProfile)(config, ['services/web/a.ts', 'services/web/b.ts', 'services/api/c.ts']);
    strict_1.default.equal(selected?.name, 'web');
    strict_1.default.equal(selected?.profile.threshold, 60);
    const forced = (0, config_1.selectProfile)({ ...config, profile: 'api' }, ['services/web/a.ts']);
    strict_1.default.equal(forced?.name, 'api');
    strict_1.default.equal((0, config_1.selectProfile)({ profiles: {} }, ['src/a.ts']), undefined);
    strict_1.default.equal((0, config_1.selectProfile)(config, ['docs/readme.md']), undefined);
});
(0, node_test_1.test)('config: mergeConfig replaces lists and keeps unrelated keys', () => {
    const merged = (0, config_1.mergeConfig)({ exclude: ['a/**'], threshold: 70 }, { exclude: ['b/**'], mode: 'warning' });
    strict_1.default.deepEqual(merged.exclude, ['b/**']);
    strict_1.default.equal(merged.threshold, 70);
    strict_1.default.equal(merged.mode, 'warning');
});
