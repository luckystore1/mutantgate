/** Threshold gate: the only place that decides exit code 0 vs 1. */

import type { GateResult, Mode, ScoreResult } from './types';

export interface GateOptions {
  threshold: number;
  mode: Mode;
  /** Throw a red build when the diff contains no mutants at all. */
  failOnNoMutants?: boolean;
}

export function evaluateGate(score: ScoreResult | null, options: GateOptions): GateResult {
  const { threshold, mode } = options;

  if (score === null || score.total === 0) {
    const fail = Boolean(options.failOnNoMutants);
    return {
      passed: !fail,
      verdict: 'no-mutants',
      message: fail
        ? 'No mutants fall inside the changed lines (fail-on-no-mutants is enabled).'
        : 'No mutants fall inside the changed lines, so there is nothing to score. Pass.',
      exitCode: fail ? 1 : 0,
      threshold,
      mode,
    };
  }

  const rounded = score.score ?? 0;
  if (rounded >= threshold) {
    return {
      passed: true,
      verdict: 'pass',
      message: `Diff mutation score ${formatScore(rounded)} is at or above the ${threshold}% threshold.`,
      exitCode: 0,
      threshold,
      mode,
    };
  }

  if (mode === 'warning') {
    return {
      passed: true,
      verdict: 'weak',
      message: `Diff mutation score ${formatScore(rounded)} is below the ${threshold}% threshold (mode=warning, not blocking).`,
      exitCode: 0,
      threshold,
      mode,
    };
  }

  return {
    passed: false,
    verdict: 'weak',
    message: `Diff mutation score ${formatScore(rounded)} is below the ${threshold}% threshold.`,
    exitCode: 1,
    threshold,
    mode,
  };
}

export function formatScore(score: number | null): string {
  if (score === null) return 'n/a';
  return `${score.toFixed(1)}%`;
}
