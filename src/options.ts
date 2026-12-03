/**
 * Option resolution: defaults ← config file ← environment ← CLI/Action inputs.
 *
 * Later layers win; list values replace instead of concatenating so a single
 * `--exclude` on the command line cannot accidentally widen or narrow a list in
 * an unexpected way.
 */

import { findConfigFile, loadConfigFile, mergeConfig } from './config';
import { MutantGateError } from './errors';
import type { FileConfig, Format, Mode, PolicyConfig, ProfileConfig } from './types';
import { defaultCacheDir } from './license';

export interface Overrides extends FileConfig {
  cwd?: string;
  base?: string;
  head?: string;
  configPath?: string;
  githubToken?: string;
  pullRequest?: number;
  mutateArgsOnly?: boolean;
  verbose?: boolean;
  color?: boolean;
  repositoryUrl?: string;
  disableComment?: boolean;
  disableLicenseCache?: boolean;
}

export interface ResolvedOptions {
  cwd: string;
  base: string;
  head: string;
  threshold: number;
  mode: Mode;
  include: string[];
  exclude: string[];
  useDefaultExcludes: boolean;
  runStryker: boolean;
  strykerConfigPath?: string;
  strykerTimeoutSeconds: number;
  incremental: boolean;
  reportPath?: string;
  reportPathPrefix?: string;
  failOnError: boolean;
  failOnNoMutants: boolean;
  format: Format;
  comment: boolean;
  githubToken?: string;
  pullRequest?: number;
  fixPromptOut?: string;
  printFixPrompt: boolean;
  jsonOut?: string;
  commentOut?: string;
  mutateArgsOnly: boolean;
  licenseKey?: string;
  organizationId?: string;
  polarUrl?: string;
  offlineLicense: boolean;
  cacheDir: string;
  licenseCache: boolean;
  configPath?: string;
  configWarnings: string[];
  policy: PolicyConfig;
  profiles: Record<string, ProfileConfig>;
  profile?: string;
  defaultBranch: string;
  verbose: boolean;
  color: boolean;
  ignoreStatuses: string[];
  repositoryUrl?: string;
}

function parseEnvNumber(value: string, key: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new MutantGateError('MG_E_CONFIG', `${key} must be a number (got "${value}").`);
  }
  return parsed;
}

function parseEnvBoolean(value: string, key: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off', ''].includes(normalized)) return false;
  throw new MutantGateError('MG_E_CONFIG', `${key} must be true or false (got "${value}").`);
}

function parseEnvList(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Maps MUTANTGATE_* environment variables onto the config shape. */
export function configFromEnv(env: NodeJS.ProcessEnv): FileConfig {
  const config: FileConfig = {};
  const set = <K extends keyof FileConfig>(key: K, value: FileConfig[K] | undefined): void => {
    if (value !== undefined) config[key] = value;
  };

  if (env.MUTANTGATE_THRESHOLD) set('threshold', parseEnvNumber(env.MUTANTGATE_THRESHOLD, 'MUTANTGATE_THRESHOLD'));
  if (env.MUTANTGATE_MODE) set('mode', env.MUTANTGATE_MODE as Mode);
  if (env.MUTANTGATE_INCLUDE) set('include', parseEnvList(env.MUTANTGATE_INCLUDE));
  if (env.MUTANTGATE_EXCLUDE) set('exclude', parseEnvList(env.MUTANTGATE_EXCLUDE));
  if (env.MUTANTGATE_USE_DEFAULT_EXCLUDES) set('useDefaultExcludes', parseEnvBoolean(env.MUTANTGATE_USE_DEFAULT_EXCLUDES, 'MUTANTGATE_USE_DEFAULT_EXCLUDES'));
  if (env.MUTANTGATE_RUN_STRYKER) set('runStryker', parseEnvBoolean(env.MUTANTGATE_RUN_STRYKER, 'MUTANTGATE_RUN_STRYKER'));
  if (env.MUTANTGATE_STRYKER_CONFIG) set('strykerConfig', env.MUTANTGATE_STRYKER_CONFIG);
  if (env.MUTANTGATE_STRYKER_TIMEOUT_SECONDS) set('strykerTimeoutSeconds', parseEnvNumber(env.MUTANTGATE_STRYKER_TIMEOUT_SECONDS, 'MUTANTGATE_STRYKER_TIMEOUT_SECONDS'));
  if (env.MUTANTGATE_INCREMENTAL) set('incremental', parseEnvBoolean(env.MUTANTGATE_INCREMENTAL, 'MUTANTGATE_INCREMENTAL'));
  if (env.MUTANTGATE_REPORT_PATH) set('reportPath', env.MUTANTGATE_REPORT_PATH);
  if (env.MUTANTGATE_REPORT_PATH_PREFIX) set('reportPathPrefix', env.MUTANTGATE_REPORT_PATH_PREFIX);
  if (env.MUTANTGATE_FAIL_ON_ERROR) set('failOnError', parseEnvBoolean(env.MUTANTGATE_FAIL_ON_ERROR, 'MUTANTGATE_FAIL_ON_ERROR'));
  if (env.MUTANTGATE_FAIL_ON_NO_MUTANTS) set('failOnNoMutants', parseEnvBoolean(env.MUTANTGATE_FAIL_ON_NO_MUTANTS, 'MUTANTGATE_FAIL_ON_NO_MUTANTS'));
  if (env.MUTANTGATE_FORMAT) set('format', env.MUTANTGATE_FORMAT as Format);
  if (env.MUTANTGATE_COMMENT) set('comment', parseEnvBoolean(env.MUTANTGATE_COMMENT, 'MUTANTGATE_COMMENT'));
  if (env.MUTANTGATE_FIX_PROMPT_OUT) set('fixPromptOut', env.MUTANTGATE_FIX_PROMPT_OUT);
  if (env.MUTANTGATE_JSON_OUT) set('jsonOut', env.MUTANTGATE_JSON_OUT);
  if (env.MUTANTGATE_COMMENT_OUT) set('commentOut', env.MUTANTGATE_COMMENT_OUT);
  if (env.MUTANTGATE_LICENSE_KEY) set('licenseKey', env.MUTANTGATE_LICENSE_KEY);
  if (env.MUTANTGATE_POLAR_ORGANIZATION_ID) set('organizationId', env.MUTANTGATE_POLAR_ORGANIZATION_ID);
  if (env.MUTANTGATE_POLAR_URL) set('polarUrl', env.MUTANTGATE_POLAR_URL);
  if (env.MUTANTGATE_OFFLINE_LICENSE) set('offlineLicense', parseEnvBoolean(env.MUTANTGATE_OFFLINE_LICENSE, 'MUTANTGATE_OFFLINE_LICENSE'));
  if (env.MUTANTGATE_CACHE_DIR) set('cacheDir', env.MUTANTGATE_CACHE_DIR);
  if (env.MUTANTGATE_LICENSE_CACHE) set('licenseCache', parseEnvBoolean(env.MUTANTGATE_LICENSE_CACHE, 'MUTANTGATE_LICENSE_CACHE'));
  if (env.MUTANTGATE_DEFAULT_BRANCH) set('defaultBranch', env.MUTANTGATE_DEFAULT_BRANCH);
  if (env.MUTANTGATE_IGNORE_STATUSES) set('ignoreStatuses', parseEnvList(env.MUTANTGATE_IGNORE_STATUSES));
  return config;
}

export function resolveOptions(overrides: Overrides, env: NodeJS.ProcessEnv = process.env): ResolvedOptions {
  const cwd = overrides.cwd ?? process.cwd();
  const configWarnings: string[] = [];

  let fileConfig: FileConfig = {};
  let configPath = overrides.configPath ?? env.MUTANTGATE_CONFIG;
  if (!configPath) configPath = findConfigFile(cwd);
  if (configPath) {
    const loaded = loadConfigFile(configPath);
    fileConfig = loaded.config;
    configWarnings.push(...loaded.warnings);
  }

  const envConfig = configFromEnv(env);
  const merged = mergeConfig(mergeConfig(fileConfig, envConfig), overrides as FileConfig);

  const threshold = merged.threshold ?? 70;
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
    throw new MutantGateError('MG_E_USAGE', `threshold must be between 0 and 100 (got ${String(merged.threshold)}).`);
  }
  const mode = merged.mode ?? 'block';
  if (mode !== 'block' && mode !== 'warning') {
    throw new MutantGateError('MG_E_USAGE', `mode must be block or warning (got ${String(mode)}).`);
  }
  const format = merged.format ?? 'console';
  if (!['console', 'json', 'markdown'].includes(format)) {
    throw new MutantGateError('MG_E_USAGE', `format must be console, json or markdown (got ${String(format)}).`);
  }

  const baseRef = env.GITHUB_BASE_REF?.trim();
  const base = overrides.base ?? env.MUTANTGATE_BASE ?? (baseRef ? `origin/${baseRef}` : `origin/${merged.defaultBranch ?? 'main'}`);

  return {
    cwd,
    base,
    head: overrides.head ?? env.MUTANTGATE_HEAD ?? 'HEAD',
    threshold,
    mode,
    include: merged.include ?? [],
    exclude: merged.exclude ?? [],
    useDefaultExcludes: merged.useDefaultExcludes ?? true,
    runStryker: merged.runStryker ?? true,
    strykerConfigPath: merged.strykerConfig,
    strykerTimeoutSeconds: merged.strykerTimeoutSeconds ?? 900,
    incremental: merged.incremental ?? true,
    reportPath: merged.reportPath,
    reportPathPrefix: merged.reportPathPrefix,
    failOnError: merged.failOnError ?? false,
    failOnNoMutants: merged.failOnNoMutants ?? false,
    format,
    comment: overrides.disableComment ? false : (merged.comment ?? false),
    githubToken: overrides.githubToken ?? env.GITHUB_TOKEN,
    pullRequest: overrides.pullRequest,
    fixPromptOut: merged.fixPromptOut,
    printFixPrompt: merged.printFixPrompt ?? false,
    jsonOut: merged.jsonOut,
    commentOut: merged.commentOut,
    mutateArgsOnly: overrides.mutateArgsOnly ?? false,
    licenseKey: merged.licenseKey ?? env.MUTANTGATE_LICENSE_KEY,
    organizationId: merged.organizationId,
    polarUrl: merged.polarUrl,
    offlineLicense: merged.offlineLicense ?? false,
    cacheDir: merged.cacheDir ?? defaultCacheDir(),
    licenseCache: overrides.disableLicenseCache ? false : (merged.licenseCache ?? true),
    configPath,
    configWarnings,
    policy: merged.policy ?? {},
    profiles: merged.profiles ?? {},
    profile: merged.profile,
    defaultBranch: merged.defaultBranch ?? 'main',
    verbose: overrides.verbose ?? false,
    color: overrides.color ?? false,
    ignoreStatuses: merged.ignoreStatuses ?? [],
    repositoryUrl: overrides.repositoryUrl,
  };
}
