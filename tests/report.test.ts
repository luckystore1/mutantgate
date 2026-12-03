import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MutantGateError } from '../src/errors';
import { inSpan, parseReport, resolveReportKey, scoreDiff, statusBreakdown } from '../src/report';
import type { Mutant, MutationReport, Span } from '../src/types';
import { fixture } from './helpers';

const RAW = readFileSync(fixture('mutation-report.json'), 'utf8');
const report: MutationReport = parseReport(RAW, 'fixture').report;

function mutant(overrides: Partial<Mutant> & { start: [number, number]; end: [number, number] }): Mutant {
  return {
    mutatorName: 'Test',
    status: 'Survived',
    location: {
      start: { line: overrides.start[0], column: overrides.start[1] },
      end: { line: overrides.end[0], column: overrides.end[1] },
    },
  } as Mutant;
}

test('scoreDiff: only mutants inside the changed span are scored', () => {
  const spans: Span[] = [{ path: 'src/pricing.ts', start: 5, end: 6 }];
  const score = scoreDiff(report, spans);
  assert.equal(score.score, 33.3);
  assert.equal(score.detected, 1);
  assert.equal(score.undetected, 2);
  assert.equal(score.total, 3);
  assert.deepEqual(
    score.survivors.map((survivor) => `${survivor.line}:${survivor.mutator}:${survivor.status}`),
    ['5:EqualityOperator:Survived', '6:BlockStatement:NoCoverage'],
  );
  assert.deepEqual(score.scoredFiles, ['src/pricing.ts']);
});

test('scoreDiff: mutants outside the changed lines do not move the score', () => {
  const all: Span[] = [
    { path: 'src/pricing.ts', start: 5, end: 6 },
    { path: 'src/pricing.ts', start: 10, end: 11 },
  ];
  const wide = scoreDiff(report, all);
  assert.equal(wide.detected, 2);
  assert.equal(wide.undetected, 3);
  assert.equal(wide.score, 40);
});

test('scoreDiff: a mutant that ends outside the span is excluded', () => {
  const spans: Span[] = [{ path: 'src/checkout.ts', start: 13, end: 13 }];
  const score = scoreDiff(report, spans);
  assert.equal(score.detected, 1);
  assert.equal(score.undetected, 0);
  assert.equal(score.score, 100);
  assert.equal(score.counts.CompileError, 1, 'compile errors are counted but not scored');
});

test('scoreDiff: files absent from the report are reported, not silently ignored', () => {
  const spans: Span[] = [
    { path: 'src/pricing.ts', start: 5, end: 6 },
    { path: 'src/unknown.ts', start: 1, end: 2 },
  ];
  const score = scoreDiff(report, spans);
  assert.deepEqual(score.missingReportFiles, ['src/unknown.ts']);
});

test('scoreDiff: ignoreStatuses removes a status from the denominator', () => {
  const spans: Span[] = [{ path: 'src/pricing.ts', start: 5, end: 6 }];
  const score = scoreDiff(report, spans, { ignoreStatuses: ['Survived'] });
  assert.equal(score.detected, 1);
  assert.equal(score.undetected, 1);
  assert.equal(score.score, 50);
});

test('scoreDiff: no mutants in scope yields a null score', () => {
  const score = scoreDiff(report, [{ path: 'src/pricing.ts', start: 99, end: 120 }]);
  assert.equal(score.score, null);
  assert.equal(score.total, 0);
});

test('inSpan: Stryker range comparison, including the boundaries', () => {
  const span: Span = { path: 'a.ts', start: 5, end: 7 };
  assert.equal(inSpan(mutant({ start: [5, 0], end: [5, 10] }), span), true);
  assert.equal(inSpan(mutant({ start: [5, 40], end: [6, 1] }), span), true);
  assert.equal(inSpan(mutant({ start: [7, 0], end: [7, 9] }), span), true);
  assert.equal(inSpan(mutant({ start: [4, 0], end: [5, 3] }), span), false, 'starts before the span');
  assert.equal(inSpan(mutant({ start: [7, 0], end: [8, 0] }), span), false, 'ends after the span');
  assert.equal(
    inSpan({ ...mutant({ start: [5, 0], end: [6, 0] }), location: { start: { line: 5 }, end: { line: 7 } } }, span),
    true,
    'a missing column is treated as the widest possible range',
  );
});

test('parseReport: invalid JSON gives a helpful, coded error', () => {
  assert.throws(
    () => parseReport('{"files": ', 'mutation.json'),
    (error: unknown) => {
      assert.ok(error instanceof MutantGateError);
      assert.equal(error.code, 'MG_E_REPORT_PARSE');
      assert.match(error.hint ?? '', /json reporter/);
      return true;
    },
  );
});

test('parseReport: a report without files is rejected', () => {
  assert.throws(
    () => parseReport('{"schemaVersion":"2"}', 'mutation.json'),
    (error: unknown) => (error as MutantGateError).code === 'MG_E_REPORT_PARSE',
  );
});

test('parseReport: missing schemaVersion is a warning, not a failure', () => {
  const parsed = parseReport('{"files":{}}', 'mutation.json');
  assert.equal(parsed.warnings.length, 1);
  assert.match(parsed.warnings[0], /schemaVersion/);
});

test('resolveReportKey: exact, prefixed and unique suffix matches', () => {
  const keys = ['src/a.ts', 'src/b.ts', 'packages/web/src/c.ts'];
  assert.equal(resolveReportKey('src/a.ts', keys), 'src/a.ts');
  assert.equal(resolveReportKey('src/a.ts', keys, 'services/api'), 'src/a.ts', 'exact keys still win when a prefix is configured');
  assert.equal(resolveReportKey('packages/web/src/c.ts', keys), 'packages/web/src/c.ts');
  assert.equal(resolveReportKey('c.ts', keys), 'packages/web/src/c.ts');
  assert.equal(resolveReportKey('missing.ts', keys), undefined);
});

test('resolveReportKey: prefix resolves monorepo report roots', () => {
  const keys = ['src/a.ts'];
  assert.equal(resolveReportKey('services/api/src/a.ts', keys, 'services/api'), 'src/a.ts');
});

test('statusBreakdown: only non-zero statuses', () => {
  assert.equal(statusBreakdown({ Killed: 2, Survived: 0, NoCoverage: 1 }), 'Killed 2, NoCoverage 1');
});
