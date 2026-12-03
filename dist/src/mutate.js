"use strict";
/**
 * Span merging and Stryker `--mutate` construction.
 *
 * Stryker accepts a comma separated list of `path:startLine-endLine` ranges as
 * the value of `--mutate`. Passing the CLI value *replaces* the ranges from the
 * config file, which is exactly what we want: only the diff is mutated.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.mergeSpans = mergeSpans;
exports.spansForFile = spansForFile;
exports.formatSpanArg = formatSpanArg;
exports.buildMutateArgs = buildMutateArgs;
exports.buildMutateArgList = buildMutateArgList;
exports.countChangedLines = countChangedLines;
/** Sorts and merges overlapping or adjacent spans (same file only). */
function mergeSpans(spans) {
    const byFile = new Map();
    for (const span of spans) {
        if (!Number.isFinite(span.start) || !Number.isFinite(span.end) || span.end < span.start)
            continue;
        const list = byFile.get(span.path) ?? [];
        list.push(span);
        byFile.set(span.path, list);
    }
    const merged = [];
    for (const path of [...byFile.keys()].sort()) {
        const list = byFile.get(path);
        const sorted = [...list].sort((a, b) => a.start - b.start || a.end - b.end);
        for (const span of sorted) {
            const last = merged[merged.length - 1];
            if (last && last.path === path && span.start <= last.end + 1) {
                merged[merged.length - 1] = { path, start: last.start, end: Math.max(last.end, span.end) };
            }
            else {
                merged.push({ path, start: span.start, end: span.end });
            }
        }
    }
    return merged;
}
function spansForFile(spans, path) {
    return spans.filter((span) => span.path === path);
}
function formatSpanArg(span) {
    return `${span.path}:${span.start}-${span.end}`;
}
/**
 * The value for `stryker run --mutate`.
 * Returns an empty string when there is nothing to mutate.
 */
function buildMutateArgs(spans) {
    return mergeSpans(spans).map(formatSpanArg).join(',');
}
/** Same ranges as an array, for logging and for per-file reporting. */
function buildMutateArgList(spans) {
    return mergeSpans(spans).map(formatSpanArg);
}
/** Total number of changed lines covered by the spans. */
function countChangedLines(spans) {
    return mergeSpans(spans).reduce((sum, span) => sum + (span.end - span.start + 1), 0);
}
