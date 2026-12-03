"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_fs_1 = require("node:fs");
const node_test_1 = require("node:test");
const errors_1 = require("../src/errors");
const report_1 = require("../src/report");
const helpers_1 = require("./helpers");
const RAW = (0, node_fs_1.readFileSync)((0, helpers_1.fixture)('mutation-report.json'), 'utf8');
const report = (0, report_1.parseReport)(RAW, 'fixture').report;
function mutant(overrides) {
    return {
        mutatorName: 'Test',
        status: 'Survived',
        location: {
            start: { line: overrides.start[0], column: overrides.start[1] },
            end: { line: overrides.end[0], column: overrides.end[1] },
        },
    };
}
(0, node_test_1.test)('scoreDiff: only mutants inside the changed span are scored', () => {
    const spans = [{ path: 'src/pricing.ts', start: 5, end: 6 }];
    const score = (0, report_1.scoreDiff)(report, spans);
    strict_1.default.equal(score.score, 33.3);
    strict_1.default.equal(score.detected, 1);
    strict_1.default.equal(score.undetected, 2);
    strict_1.default.equal(score.total, 3);
    strict_1.default.deepEqual(score.survivors.map((survivor) => `${survivor.line}:${survivor.mutator}:${survivor.status}`), ['5:EqualityOperator:Survived', '6:BlockStatement:NoCoverage']);
    strict_1.default.deepEqual(score.scoredFiles, ['src/pricing.ts']);
});
(0, node_test_1.test)('scoreDiff: mutants outside the changed lines do not move the score', () => {
    const all = [
        { path: 'src/pricing.ts', start: 5, end: 6 },
        { path: 'src/pricing.ts', start: 10, end: 11 },
    ];
    const wide = (0, report_1.scoreDiff)(report, all);
    strict_1.default.equal(wide.detected, 2);
    strict_1.default.equal(wide.undetected, 3);
    strict_1.default.equal(wide.score, 40);
});
(0, node_test_1.test)('scoreDiff: a mutant that ends outside the span is excluded', () => {
    const spans = [{ path: 'src/checkout.ts', start: 13, end: 13 }];
    const score = (0, report_1.scoreDiff)(report, spans);
    strict_1.default.equal(score.detected, 1);
    strict_1.default.equal(score.undetected, 0);
    strict_1.default.equal(score.score, 100);
    strict_1.default.equal(score.counts.CompileError, 1, 'compile errors are counted but not scored');
});
(0, node_test_1.test)('scoreDiff: files absent from the report are reported, not silently ignored', () => {
    const spans = [
        { path: 'src/pricing.ts', start: 5, end: 6 },
        { path: 'src/unknown.ts', start: 1, end: 2 },
    ];
    const score = (0, report_1.scoreDiff)(report, spans);
    strict_1.default.deepEqual(score.missingReportFiles, ['src/unknown.ts']);
});
(0, node_test_1.test)('scoreDiff: ignoreStatuses removes a status from the denominator', () => {
    const spans = [{ path: 'src/pricing.ts', start: 5, end: 6 }];
    const score = (0, report_1.scoreDiff)(report, spans, { ignoreStatuses: ['Survived'] });
    strict_1.default.equal(score.detected, 1);
    strict_1.default.equal(score.undetected, 1);
    strict_1.default.equal(score.score, 50);
});
(0, node_test_1.test)('scoreDiff: no mutants in scope yields a null score', () => {
    const score = (0, report_1.scoreDiff)(report, [{ path: 'src/pricing.ts', start: 99, end: 120 }]);
    strict_1.default.equal(score.score, null);
    strict_1.default.equal(score.total, 0);
});
(0, node_test_1.test)('inSpan: Stryker range comparison, including the boundaries', () => {
    const span = { path: 'a.ts', start: 5, end: 7 };
    strict_1.default.equal((0, report_1.inSpan)(mutant({ start: [5, 0], end: [5, 10] }), span), true);
    strict_1.default.equal((0, report_1.inSpan)(mutant({ start: [5, 40], end: [6, 1] }), span), true);
    strict_1.default.equal((0, report_1.inSpan)(mutant({ start: [7, 0], end: [7, 9] }), span), true);
    strict_1.default.equal((0, report_1.inSpan)(mutant({ start: [4, 0], end: [5, 3] }), span), false, 'starts before the span');
    strict_1.default.equal((0, report_1.inSpan)(mutant({ start: [7, 0], end: [8, 0] }), span), false, 'ends after the span');
    strict_1.default.equal((0, report_1.inSpan)({ ...mutant({ start: [5, 0], end: [6, 0] }), location: { start: { line: 5 }, end: { line: 7 } } }, span), true, 'a missing column is treated as the widest possible range');
});
(0, node_test_1.test)('parseReport: invalid JSON gives a helpful, coded error', () => {
    strict_1.default.throws(() => (0, report_1.parseReport)('{"files": ', 'mutation.json'), (error) => {
        strict_1.default.ok(error instanceof errors_1.MutantGateError);
        strict_1.default.equal(error.code, 'MG_E_REPORT_PARSE');
        strict_1.default.match(error.hint ?? '', /json reporter/);
        return true;
    });
});
(0, node_test_1.test)('parseReport: a report without files is rejected', () => {
    strict_1.default.throws(() => (0, report_1.parseReport)('{"schemaVersion":"2"}', 'mutation.json'), (error) => error.code === 'MG_E_REPORT_PARSE');
});
(0, node_test_1.test)('parseReport: missing schemaVersion is a warning, not a failure', () => {
    const parsed = (0, report_1.parseReport)('{"files":{}}', 'mutation.json');
    strict_1.default.equal(parsed.warnings.length, 1);
    strict_1.default.match(parsed.warnings[0], /schemaVersion/);
});
(0, node_test_1.test)('resolveReportKey: exact, prefixed and unique suffix matches', () => {
    const keys = ['src/a.ts', 'src/b.ts', 'packages/web/src/c.ts'];
    strict_1.default.equal((0, report_1.resolveReportKey)('src/a.ts', keys), 'src/a.ts');
    strict_1.default.equal((0, report_1.resolveReportKey)('src/a.ts', keys, 'services/api'), 'src/a.ts', 'exact keys still win when a prefix is configured');
    strict_1.default.equal((0, report_1.resolveReportKey)('packages/web/src/c.ts', keys), 'packages/web/src/c.ts');
    strict_1.default.equal((0, report_1.resolveReportKey)('c.ts', keys), 'packages/web/src/c.ts');
    strict_1.default.equal((0, report_1.resolveReportKey)('missing.ts', keys), undefined);
});
(0, node_test_1.test)('resolveReportKey: prefix resolves monorepo report roots', () => {
    const keys = ['src/a.ts'];
    strict_1.default.equal((0, report_1.resolveReportKey)('services/api/src/a.ts', keys, 'services/api'), 'src/a.ts');
});
(0, node_test_1.test)('statusBreakdown: only non-zero statuses', () => {
    strict_1.default.equal((0, report_1.statusBreakdown)({ Killed: 2, Survived: 0, NoCoverage: 1 }), 'Killed 2, NoCoverage 1');
});
