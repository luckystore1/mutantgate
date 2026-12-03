#!/usr/bin/env node
"use strict";
/**
 * MutantGate MCP server (stdio).
 *
 * A coding agent that can call tools should not have to read a mutation-testing
 * log to find out which behaviours its new tests miss. This server exposes the
 * same engine as the CLI and the Action:
 *
 *   mutantgate_scope        (Free)  which lines the diff covers, no test run
 *   mutantgate_scan         (Free)  diff mutation score + surviving mutants
 *   mutantgate_fix_prompt   (Pro)   a ready-to-paste repair prompt for the agent,
 *                                   unlocked only by a verified license
 *
 * Protocol: JSON-RPC 2.0 over stdin/stdout, one message per line (MCP stdio
 * transport). No dependencies, no network at startup; diagnostics go to stderr
 * so stdout stays a clean protocol channel.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MCP_SERVER_INFO = exports.MCP_PROTOCOL_VERSION = void 0;
exports.buildScanArgv = buildScanArgv;
exports.formatScan = formatScan;
exports.toolsListResult = toolsListResult;
exports.callTool = callTool;
exports.handleMessage = handleMessage;
exports.serve = serve;
exports.mcpHelpText = mcpHelpText;
const node_readline_1 = require("node:readline");
const cli_1 = require("./cli");
const render_1 = require("./render");
const version_1 = require("./version");
exports.MCP_PROTOCOL_VERSION = '2025-06-18';
const SUPPORTED_PROTOCOL_VERSIONS = new Set(['2024-11-05', '2025-03-26', '2025-06-18']);
exports.MCP_SERVER_INFO = { name: 'mutantgate', title: 'MutantGate', version: version_1.VERSION };
const TOOLS = [
    {
        name: 'mutantgate_scope',
        title: 'List the changed lines MutantGate would mutate',
        description: 'Computes the git diff against the merge base and returns the exact Stryker --mutate value for the changed lines. Free, fast (no tests run). Use it before a mutation run, or to check that the diff base is right.',
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            properties: {
                repoPath: { type: 'string', description: 'Repository directory (default: server working directory).' },
                base: { type: 'string', description: 'Base ref (default: origin/$GITHUB_BASE_REF, else origin/main).' },
                head: { type: 'string', description: 'Head ref (default: HEAD).' },
                include: { type: 'string', description: 'Globs of files that may be mutated, e.g. "src/**".' },
                exclude: { type: 'string', description: 'Extra globs to skip.' },
            },
        },
    },
    {
        name: 'mutantgate_scan',
        title: 'Diff mutation score for the changed lines',
        description: 'Runs Stryker scoped to the lines this branch changed, then reports the diff mutation score, the threshold verdict, and every surviving mutant (file, line, mutator, replacement). A high coverage number is not evidence; this is. Free plan.',
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            properties: {
                repoPath: { type: 'string', description: 'Repository directory (default: server working directory).' },
                base: { type: 'string', description: 'Base ref (default: origin/main).' },
                head: { type: 'string', description: 'Head ref (default: HEAD).' },
                threshold: { type: 'number', description: 'Minimum diff mutation score 0-100 (default 70).' },
                mode: { type: 'string', enum: ['block', 'warning'], description: 'block fails the verdict below the threshold.' },
                include: { type: 'string', description: 'Globs of files that may be mutated.' },
                exclude: { type: 'string', description: 'Extra globs to skip.' },
                strykerConfig: { type: 'string', description: 'Path to stryker.conf.json.' },
                timeoutSeconds: { type: 'number', description: 'Hard timeout for the Stryker run (default 600).' },
                reportPath: { type: 'string', description: 'Score an existing Stryker JSON report instead of running Stryker.' },
                runStryker: { type: 'boolean', description: 'Set false together with reportPath to skip the Stryker run.' },
                licenseKey: { type: 'string', description: 'Optional license key (or set MUTANTGATE_LICENSE_KEY).' },
            },
        },
    },
    {
        name: 'mutantgate_fix_prompt',
        title: 'Agent fix prompt for surviving mutants (Pro)',
        description: 'Returns a task-by-task repair prompt for the surviving mutants in the changed lines: one survivor per item, the exact mutated expression, and a definition of done. Requires a verified Pro license (mg1. Ed25519 offline token or Polar key); without one it explains what the Pro plan unlocks and still returns the Free survivor list.',
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            properties: {
                repoPath: { type: 'string', description: 'Repository directory (default: server working directory).' },
                base: { type: 'string', description: 'Base ref (default: origin/main).' },
                head: { type: 'string', description: 'Head ref (default: HEAD).' },
                threshold: { type: 'number', description: 'Threshold used in the prompt (default 70).' },
                include: { type: 'string', description: 'Globs of files that may be mutated.' },
                exclude: { type: 'string', description: 'Extra globs to skip.' },
                strykerConfig: { type: 'string', description: 'Path to stryker.conf.json.' },
                timeoutSeconds: { type: 'number', description: 'Hard timeout for the Stryker run (default 600).' },
                reportPath: { type: 'string', description: 'Score an existing Stryker JSON report.' },
                runStryker: { type: 'boolean', description: 'Set false with reportPath to skip the Stryker run.' },
                licenseKey: { type: 'string', description: 'Pro license key (or set MUTANTGATE_LICENSE_KEY).' },
            },
        },
    },
];
function stringArg(args, name) {
    const value = args[name];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
}
function numberArg(args, name) {
    const value = args[name];
    if (typeof value === 'number' && Number.isFinite(value))
        return value;
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))
        return Number(value);
    return undefined;
}
function booleanArg(args, name) {
    const value = args[name];
    if (typeof value === 'boolean')
        return value;
    if (value === 'true')
        return true;
    if (value === 'false')
        return false;
    return undefined;
}
/** Builds CLI argv for a tool call; only flags that were actually passed. */
function buildScanArgv(args, extra = []) {
    const argv = [];
    const repoPath = stringArg(args, 'repoPath');
    if (repoPath)
        argv.push('--cwd', repoPath);
    const base = stringArg(args, 'base');
    if (base)
        argv.push('--base', base);
    const head = stringArg(args, 'head');
    if (head)
        argv.push('--head', head);
    const threshold = numberArg(args, 'threshold');
    if (threshold !== undefined)
        argv.push('--threshold', String(threshold));
    const mode = stringArg(args, 'mode');
    if (mode)
        argv.push('--mode', mode);
    const include = stringArg(args, 'include');
    if (include)
        argv.push('--include', include);
    const exclude = stringArg(args, 'exclude');
    if (exclude)
        argv.push('--exclude', exclude);
    const strykerConfig = stringArg(args, 'strykerConfig');
    if (strykerConfig)
        argv.push('--stryker-config', strykerConfig);
    const timeout = numberArg(args, 'timeoutSeconds');
    if (timeout !== undefined)
        argv.push('--stryker-timeout-seconds', String(timeout));
    const reportPath = stringArg(args, 'reportPath');
    if (reportPath)
        argv.push('--report', reportPath);
    if (booleanArg(args, 'runStryker') === false || (reportPath && booleanArg(args, 'runStryker') === undefined)) {
        argv.push('--no-run-stryker');
    }
    const licenseKey = stringArg(args, 'licenseKey');
    if (licenseKey)
        argv.push('--license-key', licenseKey);
    argv.push(...extra);
    return argv;
}
function scopeLine(result) {
    if (result.scope.spans.length === 0)
        return 'Scope:   no mutable TypeScript/JavaScript lines changed';
    return `Scope:   ${result.scope.mutateArgs} (${result.scope.totalChangedLines} changed line(s), ${result.scope.files.length} file(s))`;
}
function survivorLines(result, limit = 40) {
    const survivors = result.score?.survivors ?? [];
    if (survivors.length === 0)
        return [];
    const rows = survivors.slice(0, limit).map((survivor) => {
        const column = survivor.column !== undefined ? `:${survivor.column}` : '';
        const replacement = survivor.replacement.length > 60 ? `${survivor.replacement.slice(0, 60)}…` : survivor.replacement;
        return `  ${survivor.file}:${survivor.line}${column}  ${survivor.mutator} → ${replacement.replace(/\n/g, ' ')}  [${survivor.status}]`;
    });
    if (survivors.length > limit)
        rows.push(`  … and ${survivors.length - limit} more`);
    return rows;
}
function formatScan(result) {
    const lines = [];
    if (result.skipped || !result.score) {
        lines.push(`MutantGate: not scored — ${result.skipReason ?? result.gate.message}`);
        lines.push(scopeLine(result));
        return lines.join('\n');
    }
    const score = result.score;
    const verdict = result.gate.passed ? 'PASS' : result.gate.verdict.toUpperCase();
    lines.push(`MutantGate: ${score.score ?? 0}% diff mutation score (${score.detected}/${score.total} mutants detected) — ${verdict} (threshold ${result.threshold}%, mode ${result.mode})`);
    lines.push(scopeLine(result));
    lines.push(`Mutants: ${score.counts.Killed ?? 0} killed, ${score.counts.Timeout ?? 0} timeout, ${score.counts.Survived ?? 0} survived, ${score.counts.NoCoverage ?? 0} no coverage`);
    const survivors = survivorLines(result);
    if (survivors.length > 0) {
        lines.push(`Surviving mutants (${score.survivors.length}) — behaviours your tests do not notice:`);
        lines.push(...survivors);
        lines.push(result.license.pro
            ? 'Next: call mutantgate_fix_prompt to get a repair task per survivor.'
            : `Next: mutantgate_fix_prompt (Pro) turns this list into repair tasks. ${render_1.PRO_URL}`);
    }
    else if (score.total > 0) {
        lines.push('No surviving mutants in the changed lines.');
    }
    if (result.warnings.length > 0) {
        lines.push(`Warnings: ${result.warnings.slice(0, 5).join(' | ')}`);
    }
    return lines.join('\n');
}
async function runToolScan(args) {
    const outcome = await (0, cli_1.runProgram)(buildScanArgv(args, ['--format', 'json']));
    return formatScanWithFallback(outcome.result, outcome.output);
}
function formatScanWithFallback(result, rawOutput) {
    if (!result)
        return rawOutput || 'MutantGate returned no result.';
    return formatScan(result);
}
async function runToolScope(args) {
    const outcome = await (0, cli_1.runProgram)(buildScanArgv(args, ['--mutate-args']));
    const result = outcome.result;
    if (!result)
        return outcome.output;
    if (result.scope.spans.length === 0)
        return `No mutable TypeScript/JavaScript lines changed.\n${scopeLine(result)}`;
    return `Stryker --mutate value for the changed lines:\n${result.scope.mutateArgs}\n${scopeLine(result)}`;
}
async function runToolFixPrompt(args) {
    const outcome = await (0, cli_1.runProgram)(buildScanArgv(args, ['--print-fix-prompt', '--format', 'json']));
    const result = outcome.result;
    if (!result)
        return { text: outcome.output || 'MutantGate returned no result.', isError: true };
    if (result.license.pro && result.fixPrompt) {
        return { text: result.fixPrompt, isError: false };
    }
    const survivors = survivorLines(result, 20).join('\n');
    const reason = result.license.plan === 'free'
        ? result.license.detail ?? 'No Pro license was accepted.'
        : `Plan ${result.license.plan} could not be verified.`;
    const text = [
        'The agent fix prompt is a Pro feature, so no prompt was generated.',
        `License: ${reason}`,
        '',
        'Free alternative — the survivor list you can act on now:',
        survivors || '(none in the changed lines)',
        '',
        `Pro (Solo $12/repo/month or $99/year) adds the repair prompt, PR comments and private repos: ${render_1.PRO_URL}`,
        'Set MUTANTGATE_LICENSE_KEY to an mg1. Ed25519 token (offline) or a Polar key to unlock this tool.',
    ].join('\n');
    return { text, isError: false };
}
function toolsListResult() {
    return { tools: TOOLS };
}
async function callTool(name, args) {
    switch (name) {
        case 'mutantgate_scope':
            return { text: await runToolScope(args), isError: false };
        case 'mutantgate_scan':
            return { text: await runToolScan(args), isError: false };
        case 'mutantgate_fix_prompt':
            return runToolFixPrompt(args);
        default:
            return { text: `Unknown tool "${name}". Available: ${TOOLS.map((tool) => tool.name).join(', ')}.`, isError: true };
    }
}
/** Handles one JSON-RPC message. Returns null for notifications. */
async function handleMessage(message) {
    const id = message.id ?? null;
    const isNotification = message.id === undefined;
    const method = message.method ?? '';
    const params = message.params ?? {};
    if (isNotification) {
        // notifications/initialized, notifications/cancelled: nothing to do.
        return null;
    }
    switch (method) {
        case 'initialize': {
            const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : exports.MCP_PROTOCOL_VERSION;
            return {
                jsonrpc: '2.0',
                id,
                result: {
                    protocolVersion: SUPPORTED_PROTOCOL_VERSIONS.has(requested) ? requested : exports.MCP_PROTOCOL_VERSION,
                    capabilities: { tools: { listChanged: false } },
                    serverInfo: exports.MCP_SERVER_INFO,
                    instructions: 'MutantGate measures whether the tests in a diff actually catch bugs. Call mutantgate_scan after changing code and before opening a PR; treat surviving mutants as untested behaviour, not as a score to game.',
                },
            };
        }
        case 'ping':
            return { jsonrpc: '2.0', id, result: {} };
        case 'tools/list':
            return { jsonrpc: '2.0', id, result: toolsListResult() };
        case 'tools/call': {
            const name = typeof params.name === 'string' ? params.name : '';
            const args = params.arguments ?? {};
            try {
                const { text, isError } = await callTool(name, args);
                return {
                    jsonrpc: '2.0',
                    id,
                    result: {
                        content: [{ type: 'text', text }],
                        ...(isError ? { isError: true } : {}),
                    },
                };
            }
            catch (error) {
                const text = `MutantGate tool "${name}" failed: ${error?.message ?? String(error)}`;
                return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError: true } };
            }
        }
        case 'resources/list':
            return { jsonrpc: '2.0', id, result: { resources: [] } };
        case 'resources/templates/list':
            return { jsonrpc: '2.0', id, result: { resourceTemplates: [] } };
        case 'prompts/list':
            return { jsonrpc: '2.0', id, result: { prompts: [] } };
        case 'logging/setLevel':
            return { jsonrpc: '2.0', id, result: {} };
        default:
            return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
    }
}
/** Starts the stdio server. Resolves when stdin closes. */
async function serve(input = process.stdin, output = process.stdout) {
    const rl = (0, node_readline_1.createInterface)({ input, crlfDelay: Infinity, terminal: false });
    for await (const line of rl) {
        const trimmed = line.trim();
        if (!trimmed)
            continue;
        let message;
        try {
            message = JSON.parse(trimmed);
        }
        catch (error) {
            output.write(`${JSON.stringify({
                jsonrpc: '2.0',
                id: null,
                error: { code: -32700, message: `Parse error: ${error.message}` },
            })}\n`);
            continue;
        }
        const response = await handleMessage(message);
        if (response)
            output.write(`${JSON.stringify(response)}\n`);
    }
}
function mcpHelpText() {
    return [
        'Usage: mutantgate-mcp [--help] [--version]',
        '',
        'Runs the MutantGate MCP server on stdio. Add it to Claude Code:',
        '  claude mcp add mutantgate -- npx -y mutantgate mcp',
        '',
        'Tools: mutantgate_scope, mutantgate_scan, mutantgate_fix_prompt (Pro).',
        'Environment: MUTANTGATE_LICENSE_KEY (Pro), MUTANTGATE_STRYKER_BIN.',
        '',
    ].join('\n');
}
if (require.main === module) {
    const argv = process.argv.slice(2);
    if (argv.includes('--version')) {
        process.stdout.write(`${version_1.VERSION}\n`);
    }
    else if (argv.includes('--help') || argv.includes('-h')) {
        process.stdout.write(mcpHelpText());
    }
    else {
        serve().catch((error) => {
            process.stderr.write(`mutantgate-mcp: ${error?.message ?? String(error)}\n`);
            process.exitCode = 1;
        });
    }
}
