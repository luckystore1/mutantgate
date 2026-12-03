#!/usr/bin/env node
/** CLI entry point. `runProgram` is reused by the GitHub Action entry (main.ts). */

import { HELP_TEXT, parseArgs } from './args';
import { MutantGateError } from './errors';
import { execute, type RunOutcome } from './execute';
import { ConsoleLogger, type Logger } from './log';
import { resolveOptions } from './options';
import { renderConsole, renderJson } from './render';
import type { RunResult } from './types';
import { VERSION } from './version';

export interface ProgramOutcome {
  exitCode: number;
  output: string;
  result?: RunResult;
  help?: boolean;
  version?: boolean;
}

/**
 * Parses argv, resolves options, runs the pipeline and renders the requested
 * format. Writes nothing to stdout: the caller decides (CLI prints, the Action
 * sends it to the step summary).
 */
export async function runProgram(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
  logger: Logger = new ConsoleLogger(),
): Promise<ProgramOutcome> {
  const parsed = parseArgs(argv);
  if (parsed.help) return { exitCode: 0, output: HELP_TEXT, help: true };
  if (parsed.version) return { exitCode: 0, output: `${VERSION}\n`, version: true };

  const options = resolveOptions(parsed.overrides, env);
  if (options.verbose) {
    logger.debug(`options: ${JSON.stringify({ ...options, licenseKey: options.licenseKey ? '***' : undefined })}`);
  }

  const outcome: RunOutcome = await execute(options, { env, logger });
  const result = outcome.result;

  let output: string;
  if (options.mutateArgsOnly) {
    output = result.scope.mutateArgs;
  } else if (options.format === 'json') {
    output = renderJson(result);
  } else if (options.format === 'markdown' && result.markdown) {
    output = result.markdown;
  } else {
    output = renderConsole(result, { color: options.color && Boolean(process.stdout.isTTY) });
  }

  return { exitCode: outcome.exitCode, output, result };
}

function formatError(error: unknown): { code: number; text: string } {
  const mg = MutantGateError.from(error);
  const lines = [`mutantgate: ${mg.message}`];
  if (mg.hint) lines.push(`hint: ${mg.hint}`);
  lines.push(`error code: ${mg.code}`);
  return { code: mg.exitCode, text: lines.join('\n') };
}

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  // `mutantgate mcp` runs the MCP stdio server, so the same package works for
  // `npx -y mutantgate mcp` without a second npm package or a global install.
  if (argv[0] === 'mcp') {
    const { mcpHelpText, serve } = await import('./mcp');
    if (argv.includes('--help') || argv.includes('-h')) {
      process.stdout.write(mcpHelpText());
      return 0;
    }
    if (argv.includes('--version')) {
      process.stdout.write(`${VERSION}\n`);
      return 0;
    }
    await serve();
    return 0;
  }
  try {
    const outcome = await runProgram(argv);
    if (outcome.output) {
      process.stdout.write(outcome.output.endsWith('\n') ? outcome.output : `${outcome.output}\n`);
    }
    return outcome.exitCode;
  } catch (error) {
    const { code, text } = formatError(error);
    process.stderr.write(`${text}\n`);
    return code;
  }
}

if (require.main === module) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      process.stderr.write(`mutantgate: ${(error as Error)?.message ?? String(error)}\n`);
      process.exitCode = 3;
    });
}
