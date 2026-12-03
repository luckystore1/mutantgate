/**
 * Span merging and Stryker `--mutate` construction.
 *
 * Stryker accepts a comma separated list of `path:startLine-endLine` ranges as
 * the value of `--mutate`. Passing the CLI value *replaces* the ranges from the
 * config file, which is exactly what we want: only the diff is mutated.
 */

import type { Span } from './types';

/** Sorts and merges overlapping or adjacent spans (same file only). */
export function mergeSpans(spans: readonly Span[]): Span[] {
  const byFile = new Map<string, Span[]>();
  for (const span of spans) {
    if (!Number.isFinite(span.start) || !Number.isFinite(span.end) || span.end < span.start) continue;
    const list = byFile.get(span.path) ?? [];
    list.push(span);
    byFile.set(span.path, list);
  }

  const merged: Span[] = [];
  for (const path of [...byFile.keys()].sort()) {
    const list = byFile.get(path)!;
    const sorted = [...list].sort((a, b) => a.start - b.start || a.end - b.end);
    for (const span of sorted) {
      const last = merged[merged.length - 1];
      if (last && last.path === path && span.start <= last.end + 1) {
        merged[merged.length - 1] = { path, start: last.start, end: Math.max(last.end, span.end) };
      } else {
        merged.push({ path, start: span.start, end: span.end });
      }
    }
  }
  return merged;
}

export function spansForFile(spans: readonly Span[], path: string): Span[] {
  return spans.filter((span) => span.path === path);
}

export function formatSpanArg(span: Span): string {
  return `${span.path}:${span.start}-${span.end}`;
}

/**
 * The value for `stryker run --mutate`.
 * Returns an empty string when there is nothing to mutate.
 */
export function buildMutateArgs(spans: readonly Span[]): string {
  return mergeSpans(spans).map(formatSpanArg).join(',');
}

/** Same ranges as an array, for logging and for per-file reporting. */
export function buildMutateArgList(spans: readonly Span[]): string[] {
  return mergeSpans(spans).map(formatSpanArg);
}

/** Total number of changed lines covered by the spans. */
export function countChangedLines(spans: readonly Span[]): number {
  return mergeSpans(spans).reduce((sum, span) => sum + (span.end - span.start + 1), 0);
}
