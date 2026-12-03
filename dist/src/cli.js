#!/usr/bin/env node
"use strict";
/** CLI entry point. `runProgram` is reused by the GitHub Action entry (main.ts). */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.runProgram = runProgram;
exports.main = main;
const args_1 = require("./args");
const errors_1 = require("./errors");
const execute_1 = require("./execute");
const log_1 = require("./log");
const options_1 = require("./options");
const render_1 = require("./render");
const version_1 = require("./version");
/**
 * Parses argv, resolves options, runs the pipeline and renders the requested
 * format. Writes nothing to stdout: the caller decides (CLI prints, the Action
 * sends it to the step summary).
 */
async function runProgram(argv, env = process.env, logger = new log_1.ConsoleLogger()) {
    const parsed = (0, args_1.parseArgs)(argv);
    if (parsed.help)
        return { exitCode: 0, output: args_1.HELP_TEXT, help: true };
    if (parsed.version)
        return { exitCode: 0, output: `${version_1.VERSION}\n`, version: true };
    const options = (0, options_1.resolveOptions)(parsed.overrides, env);
    if (options.verbose) {
        logger.debug(`options: ${JSON.stringify({ ...options, licenseKey: options.licenseKey ? '***' : undefined })}`);
    }
    const outcome = await (0, execute_1.execute)(options, { env, logger });
    const result = outcome.result;
    let output;
    if (options.mutateArgsOnly) {
        output = result.scope.mutateArgs;
    }
    else if (options.format === 'json') {
        output = (0, render_1.renderJson)(result);
    }
    else if (options.format === 'markdown' && result.markdown) {
        output = result.markdown;
    }
    else {
        output = (0, render_1.renderConsole)(result, { color: options.color && Boolean(process.stdout.isTTY) });
    }
    return { exitCode: outcome.exitCode, output, result };
}
function formatError(error) {
    const mg = errors_1.MutantGateError.from(error);
    const lines = [`mutantgate: ${mg.message}`];
    if (mg.hint)
        lines.push(`hint: ${mg.hint}`);
    lines.push(`error code: ${mg.code}`);
    return { code: mg.exitCode, text: lines.join('\n') };
}
async function main(argv = process.argv.slice(2)) {
    // `mutantgate mcp` runs the MCP stdio server, so the same package works for
    // `npx -y mutantgate mcp` without a second npm package or a global install.
    if (argv[0] === 'mcp') {
        const { mcpHelpText, serve } = await Promise.resolve().then(() => __importStar(require('./mcp')));
        if (argv.includes('--help') || argv.includes('-h')) {
            process.stdout.write(mcpHelpText());
            return 0;
        }
        if (argv.includes('--version')) {
            process.stdout.write(`${version_1.VERSION}\n`);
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
    }
    catch (error) {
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
        .catch((error) => {
        process.stderr.write(`mutantgate: ${error?.message ?? String(error)}\n`);
        process.exitCode = 3;
    });
}
