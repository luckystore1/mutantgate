import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateGate, formatScore } from '../src/gate';
import type { ScoreResult } from '../src/types';

function score(value: number | null, detected = 1, undetected = 1): ScoreResult {
  return {
    score: value,
    detected,
    undetected,
    total: detected + undetected,
    counts: { Killed: detected, Survived: undetected },
    survivors: [],
    scoredFiles: ['src/a.ts'],
    missingReportFiles: [],
  };
}

test('gate: at or above the threshold passes', () => {
  const gate = evaluateGate(score(70), { threshold: 70, mode: 'block' });
  assert.equal(gate.passed, true);
  assert.equal(gate.exitCode, 0);
  assert.equal(gate.verdict, 'pass');
});

test('gate: below the threshold fails in block mode with exit 1', () => {
  const gate = evaluateGate(score(33.3), { threshold: 70, mode: 'block' });
  assert.equal(gate.passed, false);
  assert.equal(gate.exitCode, 1);
  assert.equal(gate.verdict, 'weak');
  assert.match(gate.message, /33\.3%/);
});

test('gate: below the threshold warns in warning mode and exits 0', () => {
  const gate = evaluateGate(score(10), { threshold: 70, mode: 'warning' });
  assert.equal(gate.passed, true);
  assert.equal(gate.exitCode, 0);
  assert.equal(gate.verdict, 'weak');
  assert.match(gate.message, /mode=warning/);
});

test('gate: no mutants passes by default', () => {
  const gate = evaluateGate(null, { threshold: 70, mode: 'block' });
  assert.equal(gate.passed, true);
  assert.equal(gate.exitCode, 0);
  assert.equal(gate.verdict, 'no-mutants');
});

test('gate: no mutants fails when failOnNoMutants is set', () => {
  const gate = evaluateGate(score(null, 0, 0), { threshold: 70, mode: 'block', failOnNoMutants: true });
  assert.equal(gate.passed, false);
  assert.equal(gate.exitCode, 1);
});

test('formatScore: one decimal, n/a for null', () => {
  assert.equal(formatScore(33.34), '33.3%');
  assert.equal(formatScore(100), '100.0%');
  assert.equal(formatScore(null), 'n/a');
});
