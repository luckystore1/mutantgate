"use strict";
/** Minimal logger so the CLI, the Action and the tests share one output format. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.silentLogger = exports.MemoryLogger = exports.ConsoleLogger = void 0;
class ConsoleLogger {
    verbose;
    out;
    err;
    constructor(verbose = false, out = process.stdout, err = process.stderr) {
        this.verbose = verbose;
        this.out = out;
        this.err = err;
    }
    debug(message) {
        if (this.verbose)
            this.err.write(`[debug] ${message}\n`);
    }
    info(message) {
        this.out.write(`${message}\n`);
    }
    warn(message) {
        this.err.write(`warning: ${message}\n`);
    }
    error(message) {
        this.err.write(`${message}\n`);
    }
}
exports.ConsoleLogger = ConsoleLogger;
/** Captures output instead of writing it, for tests and for the Action's step summary. */
class MemoryLogger {
    verbose;
    lines = [];
    warnings = [];
    errors = [];
    constructor(verbose = false) {
        this.verbose = verbose;
    }
    debug(message) {
        if (this.verbose)
            this.lines.push(`[debug] ${message}`);
    }
    info(message) {
        this.lines.push(message);
    }
    warn(message) {
        this.warnings.push(message);
    }
    error(message) {
        this.errors.push(message);
    }
    get text() {
        return this.lines.join('\n');
    }
}
exports.MemoryLogger = MemoryLogger;
exports.silentLogger = {
    debug() { },
    info() { },
    warn() { },
    error() { },
};
