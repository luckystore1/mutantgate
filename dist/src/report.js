"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseReport = parseReport;
exports.inSpan = inSpan;
exports.resolveReportKey = resolveReportKey;
exports.scoreDiff = scoreDiff;
exports.statusBreakdown = statusBreakdown;
exports.isExcludedStatus = isExcludedStatus;
const errors_1 = require("./errors");
const glob_1 = require("./glob");
const DETECTED = new Set(['Killed', 'Timeout']);
const UNDETECTED = new Set(['Survived', 'NoCoverage']);
const EXCLUDED_FROM_SCORE = new Set(['Ignored', 'Pending', 'CompileError', 'RuntimeError']);
function parseReport(text, source = 'report') {
    let parsed;
    try {
        parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    }
    catch (error) {
        throw new errors_1.MutantGateError('MG_E_REPORT_PARSE', `Stryker report ${source} is not valid JSON: ${error.message}`, {
            hint: 'Make sure the json reporter is enabled (`--reporters json --jsonReporterFile reports/mutation/mutation.json`).',
            cause: error,
        });
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new errors_1.MutantGateError('MG_E_REPORT_PARSE', `Stryker report ${source} is not an object.`);
    }
    const report = parsed;
    const warnings = [];
    if (!report.files || typeof report.files !== 'object') {
        throw new errors_1.MutantGateError('MG_E_REPORT_PARSE', `Stryker report ${source} has no "files" map.`, { hint: 'This does not look like a Stryker JSON mutation report. Enable the json reporter.' });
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
function positionOf(mutant, side) {
    const location = (mutant.location ?? {});
    const position = location[side];
    const line = typeof position?.line === 'number' ? position.line : side === 'start' ? 0 : Number.MAX_SAFE_INTEGER;
    const fallbackColumn = side === 'start' ? 0 : Number.MAX_SAFE_INTEGER;
    const column = typeof position?.column === 'number' ? position.column : fallbackColumn;
    return { line, column };
}
/** True when the mutant's location lies completely inside the span. */
function inSpan(mutant, span) {
    const start = positionOf(mutant, 'start');
    const end = positionOf(mutant, 'end');
    const afterStart = start.line > span.start || (start.line === span.start && start.column >= 0);
    const beforeEnd = end.line < span.end || (end.line === span.end && end.column <= Number.MAX_SAFE_INTEGER);
    return afterStart && beforeEnd;
}
function normalizeKey(path) {
    return (0, glob_1.normalizePath)(path);
}
/**
 * Resolves the report key for a repository path. Stryker writes paths relative
 * to its project root, which is not always the repository root (monorepos,
 * `working-directory`), so we also accept a prefix and a unique suffix match.
 */
function resolveReportKey(repoPath, reportKeys, prefix) {
    const target = normalizeKey(repoPath);
    const keyByPath = new Map();
    for (const key of reportKeys)
        keyByPath.set(normalizeKey(key), key);
    // Stryker writes keys relative to its project root. The repository path may
    // carry that root as a prefix (monorepo), or the report may be nested under it.
    const candidates = [];
    if (prefix) {
        const normalizedPrefix = normalizeKey(prefix);
        if (target.startsWith(`${normalizedPrefix}/`))
            candidates.push(target.slice(normalizedPrefix.length + 1));
        candidates.push(`${normalizedPrefix}/${target}`);
    }
    candidates.push(target);
    for (const candidate of candidates) {
        const key = keyByPath.get(candidate);
        if (key)
            return key;
    }
    const suffixMatches = reportKeys.filter((key) => normalizeKey(key).endsWith(`/${target}`));
    if (suffixMatches.length === 1)
        return suffixMatches[0];
    return undefined;
}
/** Aggregates mutants inside the spans into a score. */
function scoreDiff(report, spans, options = {}) {
    const files = report.files ?? {};
    const reportKeys = Object.keys(files);
    const ignore = new Set([...(options.ignoreStatuses ?? [])]);
    const counts = {
        Killed: 0,
        Timeout: 0,
        Survived: 0,
        NoCoverage: 0,
        CompileError: 0,
        RuntimeError: 0,
        Ignored: 0,
        Pending: 0,
    };
    const survivors = [];
    const scoredFiles = [];
    const missingReportFiles = [];
    const seenFiles = new Set();
    for (const span of spans) {
        if (seenFiles.has(span.path))
            continue;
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
            if (!mutant || typeof mutant !== 'object')
                continue;
            if (!fileSpans.some((candidate) => inSpan(mutant, candidate)))
                continue;
            const rawStatus = typeof mutant.status === 'string' ? mutant.status : 'Pending';
            if (ignore.has(rawStatus))
                continue;
            counts[rawStatus] = (counts[rawStatus] ?? 0) + 1;
            if (!UNDETECTED.has(rawStatus))
                continue;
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
function statusBreakdown(counts) {
    return Object.entries(counts)
        .filter(([, value]) => value > 0)
        .map(([status, value]) => `${status} ${value}`)
        .join(', ');
}
function isExcludedStatus(status) {
    return EXCLUDED_FROM_SCORE.has(status);
}
