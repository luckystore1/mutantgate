"use strict";
/**
 * Config file loading and validation (`.mutantgate.yml` / `.mutantgate.json`).
 *
 * Config is a convenience layer, not a second source of truth: every key can be
 * overridden by an environment variable or a CLI flag, and unknown keys are a
 * hard error so a typo cannot silently disable a gate.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CONFIG_FILENAMES = void 0;
exports.findConfigFile = findConfigFile;
exports.validateConfig = validateConfig;
exports.loadConfigFile = loadConfigFile;
exports.selectProfile = selectProfile;
exports.mergeConfig = mergeConfig;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const errors_1 = require("./errors");
const glob_1 = require("./glob");
const yaml_1 = require("./yaml");
exports.CONFIG_FILENAMES = ['.mutantgate.yml', '.mutantgate.yaml', '.mutantgate.json', 'mutantgate.config.json'];
const TOP_LEVEL_KEYS = new Set([
    'version',
    'threshold',
    'mode',
    'include',
    'exclude',
    'useDefaultExcludes',
    'runStryker',
    'strykerConfig',
    'strykerBin',
    'strykerTimeoutSeconds',
    'incremental',
    'reportPath',
    'reportPathPrefix',
    'failOnError',
    'failOnNoMutants',
    'format',
    'comment',
    'fixPromptOut',
    'printFixPrompt',
    'jsonOut',
    'commentOut',
    'licenseKey',
    'organizationId',
    'polarUrl',
    'offlineLicense',
    'cacheDir',
    'licenseCache',
    'defaultBranch',
    'profile',
    'profiles',
    'policy',
    'ignoreStatuses',
]);
const PROFILE_KEYS = new Set(['paths', 'threshold', 'mode', 'include', 'exclude', 'useDefaultExcludes', 'reportPath']);
const POLICY_KEYS = new Set(['minThreshold', 'requireBlockMode']);
const MODES = ['block', 'warning'];
const FORMATS = ['console', 'json', 'markdown'];
function findConfigFile(cwd) {
    for (const name of exports.CONFIG_FILENAMES) {
        const candidate = (0, node_path_1.join)(cwd, name);
        if ((0, node_fs_1.existsSync)(candidate))
            return candidate;
    }
    return undefined;
}
function fail(source, message) {
    throw new errors_1.MutantGateError('MG_E_CONFIG', `${source}: ${message}`);
}
function assertObject(value, source, what) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        fail(source, `${what} must be a mapping of keys to values.`);
    }
    return value;
}
function unknownKeys(object, allowed, source, where) {
    const unknown = Object.keys(object).filter((key) => !allowed.has(key));
    if (unknown.length === 0)
        return;
    const suggestion = unknown
        .map((key) => {
        const close = [...allowed].find((candidate) => candidate.toLowerCase() === key.toLowerCase());
        return close ? `${key} (did you mean ${close}?)` : key;
    })
        .join(', ');
    fail(source, `unknown ${where} key(s): ${suggestion}. Allowed: ${[...allowed].join(', ')}.`);
}
function readNumber(value, source, key, min, max) {
    if (typeof value !== 'number' || !Number.isFinite(value))
        fail(source, `${key} must be a number.`);
    if (value < min || value > max)
        fail(source, `${key} must be between ${min} and ${max} (got ${value}).`);
    return value;
}
function readBoolean(value, source, key) {
    if (typeof value !== 'boolean')
        fail(source, `${key} must be true or false.`);
    return value;
}
function readString(value, source, key) {
    if (typeof value !== 'string' || value.trim() === '')
        fail(source, `${key} must be a non-empty string.`);
    return value.trim();
}
function readStringArray(value, source, key) {
    if (typeof value === 'string')
        return value.split(/[,\n]/).map((part) => part.trim()).filter(Boolean);
    if (!Array.isArray(value))
        fail(source, `${key} must be a list of globs.`);
    return value.map((entry) => {
        if (typeof entry !== 'string' || entry.trim() === '')
            fail(source, `${key} entries must be non-empty strings.`);
        return entry.trim();
    });
}
function readEnum(value, source, key, allowed) {
    if (typeof value !== 'string' || !allowed.includes(value)) {
        fail(source, `${key} must be one of ${allowed.join(', ')} (got ${JSON.stringify(value)}).`);
    }
    return value;
}
function readProfile(value, source, name) {
    const raw = assertObject(value, source, `profiles.${name}`);
    unknownKeys(raw, PROFILE_KEYS, source, `profiles.${name}`);
    const profile = {};
    if (raw.paths !== undefined)
        profile.paths = readStringArray(raw.paths, source, `profiles.${name}.paths`);
    if (raw.threshold !== undefined)
        profile.threshold = readNumber(raw.threshold, source, `profiles.${name}.threshold`, 0, 100);
    if (raw.mode !== undefined)
        profile.mode = readEnum(raw.mode, source, `profiles.${name}.mode`, MODES);
    if (raw.include !== undefined)
        profile.include = readStringArray(raw.include, source, `profiles.${name}.include`);
    if (raw.exclude !== undefined)
        profile.exclude = readStringArray(raw.exclude, source, `profiles.${name}.exclude`);
    if (raw.useDefaultExcludes !== undefined)
        profile.useDefaultExcludes = readBoolean(raw.useDefaultExcludes, source, `profiles.${name}.useDefaultExcludes`);
    if (raw.reportPath !== undefined)
        profile.reportPath = readString(raw.reportPath, source, `profiles.${name}.reportPath`);
    return profile;
}
function readPolicy(value, source) {
    const raw = assertObject(value, source, 'policy');
    unknownKeys(raw, POLICY_KEYS, source, 'policy');
    const policy = {};
    if (raw.minThreshold !== undefined)
        policy.minThreshold = readNumber(raw.minThreshold, source, 'policy.minThreshold', 0, 100);
    if (raw.requireBlockMode !== undefined)
        policy.requireBlockMode = readBoolean(raw.requireBlockMode, source, 'policy.requireBlockMode');
    return policy;
}
/** Validates an already-parsed config object. Throws MG_E_CONFIG with the exact key. */
function validateConfig(raw, source) {
    const object = assertObject(raw, source, 'config');
    unknownKeys(object, TOP_LEVEL_KEYS, source, 'config');
    const config = {};
    if (object.version !== undefined) {
        if (object.version !== 1 && object.version !== '1')
            fail(source, 'version must be 1.');
        config.version = 1;
    }
    if (object.threshold !== undefined)
        config.threshold = readNumber(object.threshold, source, 'threshold', 0, 100);
    if (object.mode !== undefined)
        config.mode = readEnum(object.mode, source, 'mode', MODES);
    if (object.include !== undefined)
        config.include = readStringArray(object.include, source, 'include');
    if (object.exclude !== undefined)
        config.exclude = readStringArray(object.exclude, source, 'exclude');
    if (object.useDefaultExcludes !== undefined)
        config.useDefaultExcludes = readBoolean(object.useDefaultExcludes, source, 'useDefaultExcludes');
    if (object.runStryker !== undefined)
        config.runStryker = readBoolean(object.runStryker, source, 'runStryker');
    if (object.strykerConfig !== undefined)
        config.strykerConfig = readString(object.strykerConfig, source, 'strykerConfig');
    if (object.strykerBin !== undefined)
        config.strykerBin = readString(object.strykerBin, source, 'strykerBin');
    if (object.strykerTimeoutSeconds !== undefined)
        config.strykerTimeoutSeconds = readNumber(object.strykerTimeoutSeconds, source, 'strykerTimeoutSeconds', 1, 86_400);
    if (object.incremental !== undefined)
        config.incremental = readBoolean(object.incremental, source, 'incremental');
    if (object.reportPath !== undefined)
        config.reportPath = readString(object.reportPath, source, 'reportPath');
    if (object.reportPathPrefix !== undefined)
        config.reportPathPrefix = readString(object.reportPathPrefix, source, 'reportPathPrefix');
    if (object.failOnError !== undefined)
        config.failOnError = readBoolean(object.failOnError, source, 'failOnError');
    if (object.failOnNoMutants !== undefined)
        config.failOnNoMutants = readBoolean(object.failOnNoMutants, source, 'failOnNoMutants');
    if (object.format !== undefined)
        config.format = readEnum(object.format, source, 'format', FORMATS);
    if (object.comment !== undefined)
        config.comment = readBoolean(object.comment, source, 'comment');
    if (object.fixPromptOut !== undefined)
        config.fixPromptOut = readString(object.fixPromptOut, source, 'fixPromptOut');
    if (object.printFixPrompt !== undefined)
        config.printFixPrompt = readBoolean(object.printFixPrompt, source, 'printFixPrompt');
    if (object.jsonOut !== undefined)
        config.jsonOut = readString(object.jsonOut, source, 'jsonOut');
    if (object.commentOut !== undefined)
        config.commentOut = readString(object.commentOut, source, 'commentOut');
    if (object.licenseKey !== undefined)
        config.licenseKey = readString(object.licenseKey, source, 'licenseKey');
    if (object.organizationId !== undefined)
        config.organizationId = readString(object.organizationId, source, 'organizationId');
    if (object.polarUrl !== undefined)
        config.polarUrl = readString(object.polarUrl, source, 'polarUrl');
    if (object.offlineLicense !== undefined)
        config.offlineLicense = readBoolean(object.offlineLicense, source, 'offlineLicense');
    if (object.cacheDir !== undefined)
        config.cacheDir = readString(object.cacheDir, source, 'cacheDir');
    if (object.licenseCache !== undefined)
        config.licenseCache = readBoolean(object.licenseCache, source, 'licenseCache');
    if (object.defaultBranch !== undefined)
        config.defaultBranch = readString(object.defaultBranch, source, 'defaultBranch');
    if (object.profile !== undefined)
        config.profile = readString(object.profile, source, 'profile');
    if (object.ignoreStatuses !== undefined)
        config.ignoreStatuses = readStringArray(object.ignoreStatuses, source, 'ignoreStatuses');
    if (object.policy !== undefined)
        config.policy = readPolicy(object.policy, source);
    if (object.profiles !== undefined) {
        const profilesRaw = assertObject(object.profiles, source, 'profiles');
        const profiles = {};
        for (const [name, value] of Object.entries(profilesRaw)) {
            profiles[name] = readProfile(value, source, name);
        }
        config.profiles = profiles;
    }
    if (config.profile && !config.profiles?.[config.profile]) {
        fail(source, `profile "${config.profile}" is not defined under profiles.`);
    }
    return config;
}
function loadConfigFile(path) {
    let text;
    try {
        text = (0, node_fs_1.readFileSync)(path, 'utf8');
    }
    catch (error) {
        throw new errors_1.MutantGateError('MG_E_CONFIG', `Could not read config file ${path}: ${error.message}`, {
            cause: error,
        });
    }
    const warnings = [];
    let raw;
    if (path.endsWith('.json')) {
        try {
            raw = JSON.parse(text.replace(/^\uFEFF/, ''));
        }
        catch (error) {
            throw new errors_1.MutantGateError('MG_E_CONFIG', `${path} is not valid JSON: ${error.message}`, { cause: error });
        }
    }
    else {
        raw = (0, yaml_1.parseYaml)(text);
    }
    const config = validateConfig(raw, path);
    return { config, source: path, warnings };
}
/** Picks the profile whose `paths` match the most changed files. */
function selectProfile(config, changedPaths) {
    const profiles = config.profiles;
    if (!profiles || Object.keys(profiles).length === 0)
        return undefined;
    if (config.profile) {
        const profile = profiles[config.profile];
        return profile ? { name: config.profile, profile } : undefined;
    }
    let best;
    for (const [name, profile] of Object.entries(profiles)) {
        const patterns = profile.paths ?? [];
        if (patterns.length === 0)
            continue;
        const matches = changedPaths.filter((path) => patterns.some((pattern) => (0, glob_1.matchGlob)(path, pattern))).length;
        if (matches > 0 && (!best || matches > best.matches))
            best = { name, profile, matches };
    }
    return best ? { name: best.name, profile: best.profile } : undefined;
}
/** Overlays defined keys of `overlay` on `base` (arrays replace, never concatenate). */
function mergeConfig(base, overlay) {
    const merged = { ...base };
    for (const [key, value] of Object.entries(overlay)) {
        if (value === undefined)
            continue;
        merged[key] = value;
    }
    return merged;
}
