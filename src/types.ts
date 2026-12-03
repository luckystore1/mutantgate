/**
 * Shared types for MutantGate.
 *
 * A "span" is an inclusive range of lines in the *new* version of a file, as
 * produced by `git diff -U0`. MutantGate only scores mutants whose source
 * location lies completely inside one of these spans.
 */

export interface Span {
  /** Repository-relative path, forward slashes, no leading "./" or "b/". */
  readonly path: string;
  /** First line of the range (1-based, inclusive). */
  readonly start: number;
  /** Last line of the range (1-based, inclusive). */
  readonly end: number;
}

export interface MutantPosition {
  readonly line: number;
  readonly column?: number;
}

export interface MutantLocation {
  readonly start: MutantPosition;
  readonly end: MutantPosition;
}

export type MutantStatus =
  | 'Killed'
  | 'Survived'
  | 'NoCoverage'
  | 'Timeout'
  | 'CompileError'
  | 'RuntimeError'
  | 'Ignored'
  | 'Pending';

export interface Mutant {
  readonly id?: string;
  readonly mutatorName?: string;
  readonly replacement?: string;
  readonly status?: MutantStatus | string;
  readonly location: MutantLocation;
  readonly [key: string]: unknown;
}

export interface FileReport {
  readonly language?: string;
  readonly source?: string;
  readonly mutants?: Mutant[];
  readonly [key: string]: unknown;
}

export interface MutationReport {
  readonly schemaVersion?: string;
  readonly projectRoot?: string;
  readonly thresholds?: { high?: number; low?: number; break?: number | null };
  readonly files?: Record<string, FileReport>;
  readonly [key: string]: unknown;
}

export interface Survivor {
  readonly file: string;
  readonly line: number;
  readonly column?: number;
  readonly endLine?: number;
  readonly status: string;
  readonly mutator: string;
  readonly replacement: string;
  readonly id?: string;
}

export interface ScoreResult {
  /** Percentage 0-100 with one decimal, or null when no mutant is in scope. */
  readonly score: number | null;
  readonly detected: number;
  readonly undetected: number;
  readonly total: number;
  readonly counts: Record<string, number>;
  readonly survivors: Survivor[];
  /** Report paths that were actually scored. */
  readonly scoredFiles: string[];
  /** Changed files that had no entry in the report (stale or partial report). */
  readonly missingReportFiles: string[];
}

export type Plan = 'free' | 'solo' | 'team' | 'self-hosted';

export interface Entitlements {
  readonly plan: Plan;
  /** True for solo, team and self-hosted. */
  readonly pro: boolean;
  /** True for team and self-hosted (shared policy, profiles). */
  readonly team: boolean;
  readonly source: 'none' | 'polar' | 'offline' | 'cache';
  readonly expiresAt?: string;
  readonly organizationId?: string;
  readonly detail?: string;
  /** Human readable warnings produced while resolving the license. */
  readonly warnings?: string[];
}

export type Mode = 'block' | 'warning';
export type Format = 'console' | 'json' | 'markdown';

export interface ProfileConfig {
  /** Globs that select the profile from the changed files. */
  readonly paths?: string[];
  readonly threshold?: number;
  readonly mode?: Mode;
  readonly include?: string[];
  readonly exclude?: string[];
  readonly useDefaultExcludes?: boolean;
  readonly reportPath?: string;
}

export interface PolicyConfig {
  /** Floor applied to every threshold (Team). */
  readonly minThreshold?: number;
  /** Force mode=block regardless of local config (Team). */
  readonly requireBlockMode?: boolean;
}

export interface FileConfig {
  version?: number;
  threshold?: number;
  mode?: Mode;
  include?: string[];
  exclude?: string[];
  useDefaultExcludes?: boolean;
  runStryker?: boolean;
  strykerConfig?: string;
  strykerBin?: string;
  strykerTimeoutSeconds?: number;
  incremental?: boolean;
  reportPath?: string;
  reportPathPrefix?: string;
  failOnError?: boolean;
  failOnNoMutants?: boolean;
  format?: Format;
  comment?: boolean;
  fixPromptOut?: string;
  printFixPrompt?: boolean;
  jsonOut?: string;
  commentOut?: string;
  licenseKey?: string;
  organizationId?: string;
  polarUrl?: string;
  offlineLicense?: boolean;
  cacheDir?: string;
  licenseCache?: boolean;
  defaultBranch?: string;
  profile?: string;
  profiles?: Record<string, ProfileConfig>;
  policy?: PolicyConfig;
  ignoreStatuses?: string[];
}

export interface GateResult {
  readonly passed: boolean;
  readonly verdict: 'pass' | 'weak' | 'no-mutants' | 'skipped';
  readonly message: string;
  readonly exitCode: number;
  readonly threshold: number;
  readonly mode: Mode;
}

export interface ScopeSummary {
  readonly files: string[];
  readonly spans: Span[];
  readonly mutateArgs: string;
  readonly totalChangedLines: number;
  readonly skippedFiles: { path: string; reason: string }[];
}

export interface RunResult {
  readonly version: string;
  readonly license: Entitlements;
  readonly base: string;
  readonly head: string;
  readonly rangeMode: 'three-dot' | 'two-dot';
  readonly scope: ScopeSummary;
  readonly score: ScoreResult | null;
  readonly gate: GateResult;
  readonly warnings: string[];
  readonly markdown?: string;
  readonly fixPrompt?: string;
  readonly durationMs: number;
  readonly skipped: boolean;
  readonly skipReason?: string;
  readonly threshold: number;
  readonly mode: Mode;
  readonly profile?: string;
  readonly commentUrl?: string;
}
