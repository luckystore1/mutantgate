/** Minimal logger so the CLI, the Action and the tests share one output format. */

export interface Logger {
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

type Writable = { write(chunk: string): boolean };

export class ConsoleLogger implements Logger {
  constructor(
    private readonly verbose: boolean = false,
    private readonly out: Writable = process.stdout,
    private readonly err: Writable = process.stderr,
  ) {}

  debug(message: string): void {
    if (this.verbose) this.err.write(`[debug] ${message}\n`);
  }

  info(message: string): void {
    this.out.write(`${message}\n`);
  }

  warn(message: string): void {
    this.err.write(`warning: ${message}\n`);
  }

  error(message: string): void {
    this.err.write(`${message}\n`);
  }
}

/** Captures output instead of writing it, for tests and for the Action's step summary. */
export class MemoryLogger implements Logger {
  readonly lines: string[] = [];
  readonly warnings: string[] = [];
  readonly errors: string[] = [];

  constructor(private readonly verbose: boolean = false) {}

  debug(message: string): void {
    if (this.verbose) this.lines.push(`[debug] ${message}`);
  }

  info(message: string): void {
    this.lines.push(message);
  }

  warn(message: string): void {
    this.warnings.push(message);
  }

  error(message: string): void {
    this.errors.push(message);
  }

  get text(): string {
    return this.lines.join('\n');
  }
}

export const silentLogger: Logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
};
