"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.MutantGateError = void 0;
exports.isMutantGateError = isMutantGateError;
const EXIT_CODES = {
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
class MutantGateError extends Error {
    code;
    exitCode;
    hint;
    constructor(code, message, options = {}) {
        super(message);
        this.name = 'MutantGateError';
        this.code = code;
        this.exitCode = options.exitCode ?? EXIT_CODES[code] ?? 3;
        this.hint = options.hint;
        if (options.cause !== undefined) {
            this.cause = options.cause;
        }
    }
    static from(error, fallback = 'MG_E_INTERNAL') {
        if (error instanceof MutantGateError)
            return error;
        if (error instanceof Error) {
            return new MutantGateError(fallback, error.message, { cause: error });
        }
        return new MutantGateError(fallback, String(error));
    }
    /** True for problems that are about the environment, not about the code under test. */
    get infrastructure() {
        return this.exitCode === 3;
    }
}
exports.MutantGateError = MutantGateError;
function isMutantGateError(error) {
    return error instanceof MutantGateError;
}
