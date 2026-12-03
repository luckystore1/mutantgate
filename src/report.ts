/**
 * Stryker JSON report parsing and diff filtering.
 *
 * The report shape (schema `mutation-report`) is:
 *
 * {
 *   "schemaVersion": "2",
 *   "files": {
 *     "src/pricing.ts": {
 *       "language": "typescript",
 *       "mutants": [
 *         { "id": "0", "mutatorName": "EqualityOperator",
 *           "location": { "start": {"line": 5, "column": 16},
 *                         "end":   {"line": 5, "column": 17} },
 *           "replacement": ">=", "status": "Survived" }
 *       ]
 *     }
 *   }
 * }
 *
 * A mutant counts for the diff score when its whole location is inside one of
 * the changed spans, using the same comparison Stryker uses for `--mutate`
 * ranges: start position >= (span.start, column 0) and end position <=
 * (span.end, column +infinity). Getting this wrong is the difference between a
 * number that matches Stryker and a number nobody trusts.
 */

import { MutantGateError } from './errors';
import { normalizePath } from './glob';
import type { Mutant, MutationReport, ScoreResult, Span, Survivor } from './types';

const DETECTED = new Set(['Killed', 'Timeout']);
const UNDETECTED = new Set(['Survived', 'NoCoverage']);
const EXCLUDED_FROM_SCORE = new Set(['Ignored', 'Pending', 'CompileError', 'RuntimeError']);

export interface ParseReportResult {
  report: MutationReport;
  warnings: string[];
}

export function parseReport(text: string, source = 'report'): ParseReportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new MutantGateError('MG_E_REPORT_PARSE', `Stryker report ${source} is not valid JSON: ${(error as Error).message}`, {
      hint: 'Make sure the json reporter is enabled (`--reporters json --jsonReporterFile reports/mutation/mutation.json`).',
      cause: error,
    });
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new MutantGateError('MG_E_REPORT_PARSE', `Stryker report ${source} is not an object.`);
  }

  const report = parsed as MutationReport;
  const warnings: string[] = [];

  if (!report.files || typeof report.files !== 'object') {
    throw new MutantGateError(
      'MG_E_REPORT_PARSE',
      `Stryker report ${source} has no "files" map.`,
      { hint: 'This does not look like a Stryker JSON mutation report. Enable the json reporter.' },
    );
  }
  if (!report.schemaVersion) {
    warnings.push(`Report ${source} has no schemaVersion; assuming the Stryker mutation-report schema.`);
  }

  for (const [path, file] of Object.entries(report.files)) {
    if (!file || typeof file !== 'object') {
      warnings.push(`Report entry for ${path} is not an object; skipped.`);
      continue;
    }
    if (!Array.isArray(file.mutants)) {
      warnings.push(`Report entry for ${path} has no mutants array; skipped.`);
    }
  }

  return { report, warnings };
}

export interface ScoreOptions {
  /** Report paths are relative to this prefix (e.g. "services/api" for a monorepo). */
  reportPathPrefix?: string;
  /** Extra statuses to leave out of the denominator. */
  ignoreStatuses?: string[];
}

function positionOf(mutant: Mutant, side: 'start' | 'end'): { line: number; column: number } {
  const location = (mutant.location ?? {}) as unknown as Record<string, { line?: number; column?: number } | undefined>;
  const position = location[side];
  const line = typeof position?.line === 'number' ? position.line : side === 'start' ? 0 : Number.MAX_SAFE_INTEGER;
  const fallbackColumn = side === 'start' ? 0 : Number.MAX_SAFE_INTEGER;
  const column = typeof position?.column === 'number' ? position.column : fallbackColumn;
  return { line, column };
}

/** True when the mutant's location lies completely inside the span. */
export function inSpan(mutant: Mutant, span: Span): boolean {
  const start = positionOf(mutant, 'start');
  const end = positionOf(mutant, 'end');
  const afterStart = start.line > span.start || (start.line === span.start && start.column >= 0);
  const beforeEnd = end.line < span.end || (end.line === span.end && end.column <= Number.MAX_SAFE_INTEGER);
  return afterStart && beforeEnd;
}

function normalizeKey(path: string): string {
  return normalizePath(path);
}

/**
 * Resolves the report key for a repository path. Stryker writes paths relative
 * to its project root, which is not always the repository root (monorepos,
 * `working-directory`), so we also accept a prefix and a unique suffix match.
 */
export function resolveReportKey(
  repoPath: string,
  reportKeys: readonly string[],
  prefix?: string,
): string | undefined {
  const target = normalizeKey(repoPath);
  const keyByPath = new Map<string, string>();
  for (const key of reportKeys) keyByPath.set(normalizeKey(key), key);

  // Stryker writes keys relative to its project root. The repository path may
  // carry that root as a prefix (monorepo), or the report may be nested under it.
  const candidates: string[] = [];
  if (prefix) {
    const normalizedPrefix = normalizeKey(prefix);
    if (target.startsWith(`${normalizedPrefix}/`)) candidates.push(target.slice(normalizedPrefix.length + 1));
    candidates.push(`${normalizedPrefix}/${target}`);
  }
  candidates.push(target);

  for (const candidate of candidates) {
    const key = keyByPath.get(candidate);
    if (key) return key;
  }

  const suffixMatches = reportKeys.filter((key) => normalizeKey(key).endsWith(`/${target}`));
  if (suffixMatches.length === 1) return suffixMatches[0];
  return undefined;
}

/** Aggregates mutants inside the spans into a score. */
export function scoreDiff(report: MutationReport, spans: readonly Span[], options: ScoreOptions = {}): ScoreResult {
  const files = report.files ?? {};
  const reportKeys = Object.keys(files);
  const ignore = new Set([...(options.ignoreStatuses ?? [])]);
  const counts: Record<string, number> = {
    Killed: 0,
    Timeout: 0,
    Survived: 0,
    NoCoverage: 0,
    CompileError: 0,
    RuntimeError: 0,
    Ignored: 0,
    Pending: 0,
  };
  const survivors: Survivor[] = [];
  const scoredFiles: string[] = [];
  const missingReportFiles: string[] = [];
  const seenFiles = new Set<string>();

  for (const span of spans) {
    if (seenFiles.has(span.path)) continue;
    seenFiles.add(span.path);
    const key = resolveReportKey(span.path, reportKeys, options.reportPathPrefix);
    if (!key) {
      missingReportFiles.push(span.path);
      continue;
    }
    const fileSpans = spans.filter((candidate) => candidate.path === span.path);
    const mutants = files[key]?.mutants ?? [];
    scoredFiles.push(key);
    for (const mutant of mutants) {
      if (!mutant || typeof mutant !== 'object') continue;
      if (!fileSpans.some((candidate) => inSpan(mutant, candidate))) continue;
      const rawStatus = typeof mutant.status === 'string' ? mutant.status : 'Pending';
      if (ignore.has(rawStatus)) continue;
      counts[rawStatus] = (counts[rawStatus] ?? 0) + 1;
      if (!UNDETECTED.has(rawStatus)) continue;
      const start = positionOf(mutant, 'start');
      const end = positionOf(mutant, 'end');
      survivors.push({
        file: span.path,
        line: start.line,
        column: start.column === Number.MAX_SAFE_INTEGER ? undefined : start.column,
        endLine: end.line,
        status: rawStatus,
        mutator: typeof mutant.mutatorName === 'string' ? mutant.mutatorName : 'unknown',
        replacement: typeof mutant.replacement === 'string' ? mutant.replacement : '',
        id: typeof mutant.id === 'string' ? mutant.id : undefined,
      });
    }
  }

  const detected = counts.Killed + counts.Timeout;
  const undetected = counts.Survived + counts.NoCoverage;
  const total = detected + undetected;
  const score = total === 0 ? null : Math.round((detected / total) * 1000) / 10;

  survivors.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || (a.column ?? 0) - (b.column ?? 0));

  return { score, detected, undetected, total, counts, survivors, scoredFiles, missingReportFiles };
}

export function statusBreakdown(counts: Record<string, number>): string {
  return Object.entries(counts)
    .filter(([, value]) => value > 0)
    .map(([status, value]) => `${status} ${value}`)
    .join(', ');
}

export function isExcludedStatus(status: string): boolean {
  return EXCLUDED_FROM_SCORE.has(status);
}
