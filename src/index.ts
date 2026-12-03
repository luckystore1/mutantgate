/**
 * Public API. The CLI and the Action are thin wrappers around these functions,
 * and the tests exercise exactly the same code paths.
 */

export { VERSION } from './version';
export { MutantGateError, isMutantGateError, type ErrorCode } from './errors';
export { parseArgs, HELP_TEXT, type ParsedArgs } from './args';
export { resolveOptions, configFromEnv, type Overrides, type ResolvedOptions } from './options';
export {
  loadConfigFile,
  validateConfig,
  findConfigFile,
  selectProfile,
  mergeConfig,
  CONFIG_FILENAMES,
} from './config';
export { parseYaml, type YamlValue } from './yaml';
export {
  changedSpans,
  parseDiff,
  filterSpans,
  isMutablePath,
  unquoteGitPath,
  formatSpan,
  DEFAULT_EXCLUDES,
  DEFAULT_MUTABLE_EXTENSIONS,
  defaultGitRunner,
  type DiffOutcome,
  type DiffRequest,
  type GitRunner,
} from './diff';
export { mergeSpans, buildMutateArgs, buildMutateArgList, countChangedLines } from './mutate';
export {
  parseReport,
  scoreDiff,
  inSpan,
  resolveReportKey,
  statusBreakdown,
} from './report';
export { evaluateGate, formatScore, type GateOptions } from './gate';
export {
  renderConsole,
  renderJson,
  renderMarkdownReport,
  renderAgentPrompt,
  COMMENT_MARKER,
} from './render';
export {
  resolveLicense,
  freeEntitlements,
  hashLicenseKey,
  assertPro,
  defaultCacheDir,
  DEFAULT_POLAR_VALIDATE_URL,
  type LicenseRequest,
  type FetchLike,
} from './license';
export {
  verifyOfflineLicense,
  decodeOfflineLicense,
  buildSigningInput,
  isOfflineLicenseKey,
  EMBEDDED_PUBLIC_KEY_PEM,
  type OfflineLicensePayload,
} from './license-key';
export { runStryker, resolveStrykerCommand, type StrykerOutcome } from './stryker';
export { upsertComment, parseRepository, readPullRequestNumber } from './github';
export { execute, type ExecuteDeps, type RunOutcome, DEFAULT_REPORT_PATH } from './execute';
export { runProgram, type ProgramOutcome } from './cli';
export { ConsoleLogger, MemoryLogger, silentLogger, type Logger } from './log';
export type * from './types';
