/**
 * Stryker runner.
 *
 * MutantGate does not re-implement mutation testing: it scopes Stryker to the
 * diff and then re-reads the JSON report with diff-accurate filtering. Stryker
 * exiting with code 1 (its own break threshold) is expected and ignored; a
 * missing report, a crash or a timeout is an infrastructure error.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join, resolve as resolvePath } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MutantGateError } from './errors';
import type { Logger } from './log';

export interface StrykerRequest {
  cwd: string;
  mutateArgs: string;
  reportPath: string;
  configPath?: string;
  instanceName?: string;
  incremental?: boolean;
  timeoutMs?: number;
  logger?: Logger;
  env?: NodeJS.ProcessEnv;
  /** Overrides version detection (tests, or a pinned Stryker binary). */
  strykerMajor?: number;
}

/** Files Stryker itself discovers when --configFile is not passed. */
export const STRYKER_CONFIG_CANDIDATES = [
  'stryker.conf.json',
  'stryker.conf.js',
  'stryker.conf.mjs',
  'stryker.conf.cjs',
  'stryker.conf.ts',
  '.strykerrc.json',
  '.strykerrc.js',
];

/**
 * Stryker major version of the copy that will actually run, or undefined when it
 * cannot be read (for example a global or npx-installed binary).
 */
export function detectStrykerMajor(cwd: string): number | undefined {
  const packageJson = join(cwd, 'node_modules', '@stryker-mutator', 'core', 'package.json');
  try {
    const parsed = JSON.parse(readFileSync(packageJson, 'utf8')) as { version?: string };
    const major = Number.parseInt(String(parsed.version ?? '').split('.')[0], 10);
    return Number.isFinite(major) ? major : undefined;
  } catch {
    return undefined;
  }
}

export interface StrykerConfigOverlay {
  /** Value for --configFile (the user's config, or a generated overlay). */
  configPath?: string;
  warnings: string[];
  cleanup: () => void;
}

/**
 * Stryker 10 moved the JSON reporter path from the `--jsonReporterFile` flag to
 * the `jsonReporter.fileName` config option and rejects the old flag. MutantGate
 * still has to put the report where the run expects it, so on Stryker >= 10 it
 * generates a small overlay config that inherits everything from the user's own
 * config and only overrides the JSON reporter file name.
 */
export function prepareStrykerConfig(request: StrykerRequest, major: number | undefined): StrykerConfigOverlay {
  const noop = (): void => {};
  if (major === undefined || major < 10) {
    return { configPath: request.configPath, warnings: [], cleanup: noop };
  }

  const warnings: string[] = [];
  const absoluteReport = resolvePath(request.cwd, request.reportPath);
  const userConfigRelative =
    request.configPath ?? STRYKER_CONFIG_CANDIDATES.find((candidate) => existsSync(join(request.cwd, candidate)));
  const userConfig = userConfigRelative ? resolvePath(request.cwd, userConfigRelative) : undefined;
  const overlayDir = join(request.cwd, '.mutantgate');
  const overlayBase = join(overlayDir, `stryker-overlay-${process.pid}-${Date.now()}`);
  const written: string[] = [];
  const cleanup = (): void => {
    for (const file of written) {
      try {
        rmSync(file, { force: true });
      } catch {
        /* best effort: a leftover overlay file is harmless (gitignored) */
      }
    }
    try {
      rmSync(overlayDir, { force: true }); // rmdir, only when empty
    } catch {
      /* the directory is shared with other concurrent runs; leave it */
    }
  };

  const write = (path: string, content: string): string => {
    mkdirSync(overlayDir, { recursive: true });
    writeFileSync(path, content, 'utf8');
    written.push(path);
    return path;
  };

  const jsonOverlay = (base: Record<string, unknown>): string => {
    const jsonReporter = { ...((base.jsonReporter as Record<string, unknown> | undefined) ?? {}), fileName: absoluteReport };
    return write(`${overlayBase}.json`, `${JSON.stringify({ ...base, jsonReporter }, null, 2)}\n`);
  };

  if (!userConfig) {
    return { configPath: jsonOverlay({}), warnings, cleanup };
  }

  const extension = userConfig.slice(userConfig.lastIndexOf('.') + 1).toLowerCase();
  if (extension === 'json') {
    try {
      const base = JSON.parse(readFileSync(userConfig, 'utf8')) as Record<string, unknown>;
      return { configPath: jsonOverlay(base), warnings, cleanup };
    } catch {
      warnings.push(`Could not merge ${userConfigRelative} into the Stryker 10 overlay; passing it through unchanged.`);
      return { configPath: userConfig, warnings, cleanup };
    }
  }

  if (extension === 'ts' || extension === 'mts' || extension === 'cts') {
    warnings.push(
      `Stryker 10 reads jsonReporter.fileName only from the config file. Add "jsonReporter": { "fileName": "${request.reportPath}" } to ${userConfigRelative}, or let MutantGate use the default path reports/mutation/mutation.json.`,
    );
    return { configPath: userConfig, warnings, cleanup };
  }

  if (extension === 'js' || extension === 'cjs') {
    // require() is fine for CJS and for ESM configs on Node >= 22 (require(esm));
    // a config that exports a function cannot be merged, so it is passed through.
    const content = [
      '// Generated by MutantGate: Stryker 10 needs jsonReporter.fileName in the config.',
      `const base = require(${JSON.stringify(userConfig)});`,
      'if (typeof base === "function") {',
      '  module.exports = base;',
      '} else {',
      '  module.exports = {',
      '    ...base,',
      '    jsonReporter: { ...(base && base.jsonReporter), fileName: ' + JSON.stringify(absoluteReport) + ' },',
      '  };',
      '}',
      '',
    ].join('\n');
    return { configPath: write(`${overlayBase}.cjs`, content), warnings, cleanup };
  }

  if (extension === 'mjs') {
    const content = [
      '// Generated by MutantGate: Stryker 10 needs jsonReporter.fileName in the config.',
      `import base from ${JSON.stringify(pathToFileURL(userConfig).href)};`,
      'export default {',
      '  ...base,',
      `  jsonReporter: { ...(base && base.jsonReporter), fileName: ${JSON.stringify(absoluteReport)} },`,
      '};',
      '',
    ].join('\n');
    return { configPath: write(`${overlayBase}.mjs`, content), warnings, cleanup };
  }

  warnings.push(`Unrecognized Stryker config extension for ${userConfigRelative}; passing it through unchanged.`);
  return { configPath: userConfig, warnings, cleanup };
}

export interface StrykerCommand {
  command: string;
  args: string[];
  /** Human readable form for logs and error messages. */
  display: string;
}

export interface StrykerOutcome {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
  command: string;
  warnings: string[];
  /** Stryker major version used, when it could be detected. */
  strykerMajor?: number;
}

/** Finds the Stryker binary: explicit override, local dependency, then npx. */
export function resolveStrykerCommand(request: StrykerRequest, major?: number): StrykerCommand {
  const resolvedMajor = major ?? request.strykerMajor ?? detectStrykerMajor(request.cwd);
  const modern = resolvedMajor !== undefined && resolvedMajor >= 10;
  const args = ['run'];
  // Stryker 10 breaking changes: the config file is a positional argument (the
  // --configFile flag is gone), and --jsonReporterFile moved to jsonReporter.fileName.
  if (modern && request.configPath) args.push(request.configPath);
  args.push('--mutate', request.mutateArgs, '--reporters', 'json');
  if (!modern) args.push('--jsonReporterFile', request.reportPath);
  if (request.incremental) args.push('--incremental');
  if (request.configPath && !modern) args.push('--configFile', request.configPath);
  if (request.instanceName && !modern) args.push('--instanceName', request.instanceName);

  const explicit = process.env.MUTANTGATE_STRYKER_BIN;
  if (explicit) {
    return { command: explicit, args, display: `${explicit} ${args.join(' ')}` };
  }

  const coreBin = join(request.cwd, 'node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js');
  if (existsSync(coreBin)) {
    return {
      command: process.execPath,
      args: [coreBin, ...args],
      display: `node node_modules/@stryker-mutator/core/bin/stryker.js ${args.join(' ')}`,
    };
  }

  const binName = process.platform === 'win32' ? 'stryker.cmd' : 'stryker';
  const localBin = join(request.cwd, 'node_modules', '.bin', binName);
  if (existsSync(localBin)) {
    return { command: localBin, args, display: `${localBin} ${args.join(' ')}` };
  }

  // Last resort: npx with --no-install so a missing dependency fails fast and
  // with a clear message instead of a hidden network install.
  return {
    command: process.platform === 'win32' ? 'npx.cmd' : 'npx',
    args: ['--no-install', 'stryker', ...args],
    display: `npx --no-install stryker ${args.join(' ')}`,
  };
}

export async function runStryker(request: StrykerRequest): Promise<StrykerOutcome> {
  const outcome = await runStrykerOnce(request);
  const legacyFlagRejected =
    request.strykerMajor === undefined &&
    outcome.strykerMajor === undefined &&
    !outcome.timedOut &&
    outcome.exitCode !== 0 &&
    /unknown option '--(?:jsonReporterFile|configFile|instanceName)'/.test(outcome.stderr);
  if (!legacyFlagRejected) return outcome;
  // A global Stryker 10 install has no local package.json to detect; retry once
  // with the current interface instead of reporting a confusing missing report.
  const retried = await runStrykerOnce({ ...request, strykerMajor: 10 });
  retried.warnings.unshift('Installed Stryker rejected the legacy CLI flags; retried with the Stryker 10 interface.');
  return retried;
}

function runStrykerOnce(request: StrykerRequest): Promise<StrykerOutcome> {
  const major = request.strykerMajor ?? detectStrykerMajor(request.cwd);
  const overlay = prepareStrykerConfig(request, major);
  const { command, args, display } = resolveStrykerCommand({ ...request, configPath: overlay.configPath }, major);
  const timeoutMs = request.timeoutMs ?? 900_000;
  const logger = request.logger;
  const started = Date.now();
  if (major !== undefined) logger?.debug(`stryker: detected major version ${major}`);
  for (const warning of overlay.warnings) logger?.debug(`stryker: ${warning}`);

  return new Promise<StrykerOutcome>((resolve, reject) => {
    logger?.debug(`stryker: ${display}`);
    const child = spawn(command, args, {
      cwd: request.cwd,
      env: {
        ...process.env,
        ...(request.env ?? {}),
        // Keep Stryker's own progress output readable in CI logs.
        FORCE_COLOR: '0',
        PATH: [join(request.cwd, 'node_modules', '.bin'), process.env.PATH].filter(Boolean).join(delimiter),
      },
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      logger?.debug(`stryker: timeout after ${timeoutMs}ms, sending SIGTERM`);
      child.kill('SIGTERM');
      setTimeout(() => {
        if (!settled) child.kill('SIGKILL');
      }, 5000).unref();
    }, timeoutMs);
    timer.unref();

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
      if (stdout.length > 4 * 1024 * 1024) stdout = stdout.slice(-2 * 1024 * 1024);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 4 * 1024 * 1024) stderr = stderr.slice(-2 * 1024 * 1024);
    });

    const finish = (outcome: Omit<StrykerOutcome, 'warnings' | 'strykerMajor'>): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      overlay.cleanup();
      resolve({ ...outcome, warnings: overlay.warnings, strykerMajor: major });
    };

    child.on('error', (error: NodeJS.ErrnoException) => {
      settled = true;
      clearTimeout(timer);
      overlay.cleanup();
      reject(
        new MutantGateError('MG_E_STRYKER', `Could not start Stryker (${command}): ${error.message}`, {
          hint: 'Install Stryker in the repository (npm i -D @stryker-mutator/core) or set MUTANTGATE_STRYKER_BIN.',
          cause: error,
        }),
      );
    });

    child.on('close', (code) => {
      if (timedOut) {
        finish({
          exitCode: code ?? -1,
          stdout,
          stderr,
          timedOut: true,
          durationMs: Date.now() - started,
          command: display,
        });
        return;
      }
      finish({
        exitCode: code ?? -1,
        stdout,
        stderr,
        timedOut: false,
        durationMs: Date.now() - started,
        command: display,
      });
    });
  });
}
