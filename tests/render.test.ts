import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COMMENT_MARKER,
  renderAgentPrompt,
  renderConsole,
  renderJson,
  renderMarkdownReport,
  scopeString,
} from '../src/render';
import type { Entitlements, RunResult, ScoreResult, Span } from '../src/types';

const FREE: Entitlements = { plan: 'free', pro: false, team: false, source: 'none' };
const SOLO: Entitlements = { plan: 'solo', pro: true, team: false, source: 'polar' };

function makeScore(overrides: Partial<ScoreResult> = {}): ScoreResult {
  return {
    score: 33.3,
    detected: 1,
    undetected: 2,
    total: 3,
    counts: { Killed: 1, Survived: 1, NoCoverage: 1 },
    survivors: [
      {
        file: 'src/pricing.ts',
        line: 5,
        column: 20,
        endLine: 5,
        status: 'Survived',
        mutator: 'EqualityOperator',
        replacement: '>=',
      },
      {
        file: 'src/pricing.ts',
        line: 6,
        column: 3,
        endLine: 6,
        status: 'NoCoverage',
        mutator: 'BlockStatement',
        replacement: '{} | "pipe"',
      },
    ],
    scoredFiles: ['src/pricing.ts'],
    missingReportFiles: [],
    ...overrides,
  };
}

function makeResult(overrides: Partial<RunResult> = {}): RunResult {
  const spans: Span[] = [{ path: 'src/pricing.ts', start: 5, end: 6 }];
  return {
    version: '0.1.0',
    license: SOLO,
    base: 'origin/main',
    head: 'HEAD',
    rangeMode: 'three-dot',
    scope: { files: ['src/pricing.ts'], spans, mutateArgs: 'src/pricing.ts:5-6', totalChangedLines: 2, skippedFiles: [] },
    score: makeScore(),
    gate: { passed: false, verdict: 'weak', message: 'below', exitCode: 1, threshold: 70, mode: 'block' },
    warnings: [],
    durationMs: 1234,
    skipped: false,
    threshold: 70,
    mode: 'block',
    ...overrides,
  };
}

test('markdown: starts with the hidden marker so the comment can be updated in place', () => {
  const markdown = renderMarkdownReport(makeResult());
  assert.ok(markdown.startsWith(COMMENT_MARKER));
  assert.match(markdown, /diff mutation score: \*\*33\.3%\*\*/);
  assert.match(markdown, /\*\*1 of 3\*\* injected bugs/);
  assert.match(markdown, /Surviving mutants \(2\)/);
  assert.match(markdown, /src\/pricing\.ts:5/);
  assert.match(markdown, /threshold 70% · mode block/);
});

test('markdown: pipes in a mutation are escaped so the table cannot break', () => {
  const markdown = renderMarkdownReport(makeResult());
  assert.match(markdown, /\\\| "pipe"/);
});

test('markdown: a passing run says pass and has no survivors table', () => {
  const markdown = renderMarkdownReport(
    makeResult({
      score: makeScore({ score: 100, undetected: 0, survivors: [] }),
      gate: { passed: true, verdict: 'pass', message: 'ok', exitCode: 0, threshold: 70, mode: 'block' },
    }),
  );
  assert.match(markdown, /✅ pass/);
  assert.match(markdown, /No surviving mutants/);
});

test('markdown: free fallback explains what Pro adds', () => {
  const markdown = renderMarkdownReport(makeResult({ license: FREE }), { freeFallback: true });
  assert.match(markdown, /Pro adds the agent fix prompt/);
});

test('markdown: file links use the repository url and commit', () => {
  const markdown = renderMarkdownReport(makeResult(), {
    repositoryUrl: 'https://github.com/acme/app',
    commitSha: 'abcdef1234567890',
  });
  assert.match(markdown, /https:\/\/github\.com\/acme\/app\/blob\/abcdef1234567890\/src\/pricing\.ts#L5/);
});

test('markdown: skipped run explains why instead of showing a score', () => {
  const markdown = renderMarkdownReport(makeResult({ skipped: true, score: null, skipReason: 'no mutable files' }));
  assert.match(markdown, /nothing to score/);
  assert.match(markdown, /no mutable files/);
});

test('agent prompt: names every survivor and forbids cosmetic fixes', () => {
  const prompt = renderAgentPrompt(makeResult(), { repository: 'acme/app' });
  assert.match(prompt, /# MutantGate fix prompt/);
  assert.match(prompt, /acme\/app/);
  assert.match(prompt, /### 1\. src\/pricing\.ts:5:20 — EqualityOperator/);
  assert.match(prompt, /Do not change production code just to raise the score/);
  assert.match(prompt, /equivalent/);
  assert.match(prompt, /## Re-run/);
});

test('console: shows score, survivors and plan', () => {
  const text = renderConsole(makeResult());
  assert.match(text, /MutantGate 0\.1\.0/);
  assert.match(text, /Score:\s+33\.3% \(threshold 70%, mode block\)\s+FAIL/);
  assert.match(text, /1 detected, 2 undetected, 3 in scope/);
  assert.match(text, /src\/pricing\.ts:5:20/);
  assert.match(text, /Plan:\s+Solo Pro/);
  assert.match(text, /Verdict: weak \(exit 1\)/);
});

test('console: free plan prints the upgrade note and the JSON stays parseable', () => {
  const text = renderConsole(makeResult({ license: FREE }));
  assert.match(text, /Free mode:/);
  assert.match(text, /polar\.sh\/mutantgate/);

  const parsed = JSON.parse(renderJson(makeResult())) as RunResult;
  assert.equal(parsed.score?.score, 33.3);
});

test('scopeString: truncates long scopes', () => {
  const spans: Span[] = Array.from({ length: 10 }, (_, index) => ({ path: `src/f${index}.ts`, start: 1, end: 2 }));
  assert.match(scopeString(spans, 3), /\+7 more/);
});
