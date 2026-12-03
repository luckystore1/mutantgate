/**
 * Error model.
 *
 * Exit codes are part of the public contract of the CLI and the Action:
 *   0  gate passed (or mode=warning, or nothing to score)
 *   1  diff mutation score below the threshold in mode=block
 *   2  usage / configuration problem (bad flag, unreadable config, unknown base
 *      ref, shallow clone without a merge base)
 *   3  infrastructure problem (Stryker crash or timeout, unreadable report, network)
 *
 * The split matters: a wrong base ref means the gate did not run at all, so it
 * must fail loudly even in the default lenient mode. A flaky Stryker run should
 * not block a merge, so those stay behind fail-on-error.
 */

export type ErrorCode =
  | 'MG_E_USAGE'
  | 'MG_E_CONFIG'
  | 'MG_E_GIT'
  | 'MG_E_SHALLOW'
  | 'MG_E_NO_SPANS'
  | 'MG_E_REPORT_MISSING'
  | 'MG_E_REPORT_PARSE'
  | 'MG_E_STRYKER'
  | 'MG_E_TIMEOUT'
  | 'MG_E_NETWORK'
  | 'MG_E_LICENSE'
  | 'MG_E_INTERNAL';

const EXIT_CODES: Record<ErrorCode, number> = {
  MG_E_USAGE: 2,
  MG_E_CONFIG: 2,
  MG_E_GIT: 2,
  MG_E_SHALLOW: 2,
  MG_E_NO_SPANS: 0,
  MG_E_REPORT_MISSING: 3,
  MG_E_REPORT_PARSE: 3,
  MG_E_STRYKER: 3,
  MG_E_TIMEOUT: 3,
  MG_E_NETWORK: 3,
  MG_E_LICENSE: 2,
  MG_E_INTERNAL: 3,
};

export interface MutantGateErrorOptions {
  hint?: string;
  cause?: unknown;
  exitCode?: number;
}

export class MutantGateError extends Error {
  readonly code: ErrorCode;
  readonly exitCode: number;
  readonly hint?: string;

  constructor(code: ErrorCode, message: string, options: MutantGateErrorOptions = {}) {
    super(message);
    this.name = 'MutantGateError';
    this.code = code;
    this.exitCode = options.exitCode ?? EXIT_CODES[code] ?? 3;
    this.hint = options.hint;
    if (options.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
  }

  static from(error: unknown, fallback: ErrorCode = 'MG_E_INTERNAL'): MutantGateError {
    if (error instanceof MutantGateError) return error;
    if (error instanceof Error) {
      return new MutantGateError(fallback, error.message, { cause: error });
    }
    return new MutantGateError(fallback, String(error));
  }

  /** True for problems that are about the environment, not about the code under test. */
  get infrastructure(): boolean {
    return this.exitCode === 3;
  }
}

export function isMutantGateError(error: unknown): error is MutantGateError {
  return error instanceof MutantGateError;
}
