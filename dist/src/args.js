"use strict";
/** CLI argument parsing (no dependencies, no subcommands). */
Object.defineProperty(exports, "__esModule", { value: true });
exports.HELP_TEXT = void 0;
exports.parseArgs = parseArgs;
const errors_1 = require("./errors");
exports.HELP_TEXT = `MutantGate — diff mutation score for pull requests

Usage
  mutantgate [options]
  mutantgate mcp             Run the MCP stdio server (Claude Code, Cursor, Codex)

Core
  --base <ref>              Base of the diff (default: origin/$GITHUB_BASE_REF, else origin/main)
  --head <ref>              Head of the diff (default: HEAD)
  --cwd <dir>               Repository directory (default: current directory)
  --threshold <0-100>       Minimum diff mutation score (default: 70)
  --mode <block|warning>    Fail the run below the threshold, or only report it (default: block)
  --report <path>           Read an existing Stryker JSON report instead of running Stryker
  --run-stryker             Run Stryker with --mutate scoped to the diff (default)
  --no-run-stryker          Never run Stryker; --report is required
  --stryker-config <path>   Stryker config file to pass through
  --stryker-timeout <sec>   Hard timeout for the Stryker process (default: 900)
  --no-incremental          Do not pass --incremental to Stryker
  --mutate-args             Print the Stryker --mutate value for the diff and exit

Scope
  --include <glob[,glob]>   Only mutate matching files (repeatable, "!" negates)
  --exclude <glob[,glob]>   Skip matching files (repeatable, "!" negates)
  --no-default-excludes     Do not skip tests, fixtures, generated code and build output
  --report-path-prefix <p>  Prefix for report keys (monorepos / working-directory)

Output
  --format <console|json|markdown>   Primary output format (default: console)
  --json-out <path>         Write the machine-readable result JSON
  --comment                 Post or update the PR comment (Pro; needs GITHUB_TOKEN and a PR event)
  --no-comment              Never post a comment
  --comment-out <path>      Write the PR comment markdown without posting it (Pro)
  --fix-prompt-out <path>   Write the agent fix prompt (Pro)
  --print-fix-prompt        Print the agent fix prompt to stdout (Pro)
  --repository-url <url>    Repository URL used for file links in the comment
  --color / --no-color      ANSI colors in the console summary

Reliability
  --fail-on-error           Exit 3 when the score cannot be computed (git/Stryker/report problems)
  --no-fail-on-error        Report the problem, stay green (default)
  --fail-on-no-mutants      Exit 1 when the changed lines contain no mutants

License
  --license-key <key>       Polar license key, or an mg1. signed offline license
  --license-org <id>        Polar organization id
  --polar-url <url>         Override the Polar validation endpoint (sandbox/proxy)
  --offline-license         Never call the network; accept only mg1. signed licenses
  --cache-dir <dir>         License cache directory
  --no-license-cache        Ignore and do not write the license cache

Config
  --config <path>           Config file (default: .mutantgate.yml|.yaml|.json in the repo)
  --profile <name>          Force a profile from the config file
  --default-branch <name>   Branch used when no base ref is available (default: main)
  --ignore-status <status>  Leave a mutant status out of the score (repeatable)

Other
  --verbose                 Debug output on stderr
  --help, -h                This help
  --version                 Print the version

Exit codes
  0  pass (or warning mode, or nothing to score)
  1  score below the threshold in block mode
  2  usage or configuration error
  3  infrastructure error (git, Stryker, report, network)
`;
const NUMBER_FLAGS = new Set(['--threshold', '--stryker-timeout']);
function usageError(message) {
    return new errors_1.MutantGateError('MG_E_USAGE', message, { hint: 'Run "mutantgate --help" for the full list of options.' });
}
function parseNumber(value, flag) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed))
        throw usageError(`${flag} expects a number (got "${value}").`);
    return parsed;
}
function parseArgs(argv) {
    const overrides = {};
    let help = false;
    let version = false;
    const include = [];
    const exclude = [];
    const ignoreStatuses = [];
    const tokens = [...argv];
    for (let index = 0; index < tokens.length; index += 1) {
        const token = tokens[index];
        if (token === '')
            continue;
        if (token === '--')
            continue;
        if (!token.startsWith('-')) {
            throw usageError(`Unexpected argument "${token}". MutantGate takes options only; see --help.`);
        }
        let name = token;
        let inline;
        const equals = token.indexOf('=');
        if (equals > 0) {
            name = token.slice(0, equals);
            inline = token.slice(equals + 1);
        }
        const takeValue = (flag) => {
            if (inline !== undefined)
                return inline;
            const next = tokens[index + 1];
            if (next === undefined || (next.startsWith('--') && !NUMBER_FLAGS.has(flag))) {
                throw usageError(`${flag} needs a value.`);
            }
            index += 1;
            return next;
        };
        switch (name) {
            case '--help':
            case '-h':
                help = true;
                break;
            case '--version':
                version = true;
                break;
            case '--base':
                overrides.base = takeValue(name);
                break;
            case '--head':
                overrides.head = takeValue(name);
                break;
            case '--cwd':
            case '--working-directory':
                overrides.cwd = takeValue(name);
                break;
            case '--threshold':
                overrides.threshold = parseNumber(takeValue(name), name);
                break;
            case '--mode': {
                const value = takeValue(name);
                if (value !== 'block' && value !== 'warning')
                    throw usageError(`--mode must be block or warning (got "${value}").`);
                overrides.mode = value;
                break;
            }
            case '--report':
            case '--report-path':
                overrides.reportPath = takeValue(name);
                break;
            case '--report-path-prefix':
                overrides.reportPathPrefix = takeValue(name);
                break;
            case '--run-stryker':
                overrides.runStryker = true;
                break;
            case '--no-run-stryker':
                overrides.runStryker = false;
                break;
            case '--stryker-config':
                overrides.strykerConfig = takeValue(name);
                break;
            case '--stryker-timeout':
                overrides.strykerTimeoutSeconds = parseNumber(takeValue(name), name);
                break;
            case '--incremental':
                overrides.incremental = true;
                break;
            case '--no-incremental':
                overrides.incremental = false;
                break;
            case '--mutate-args':
                overrides.mutateArgsOnly = true;
                break;
            case '--include':
                include.push(...splitList(takeValue(name)));
                break;
            case '--exclude':
                exclude.push(...splitList(takeValue(name)));
                break;
            case '--no-default-excludes':
                overrides.useDefaultExcludes = false;
                break;
            case '--format': {
                const value = takeValue(name);
                if (value !== 'console' && value !== 'json' && value !== 'markdown') {
                    throw usageError(`--format must be console, json or markdown (got "${value}").`);
                }
                overrides.format = value;
                break;
            }
            case '--json-out':
                overrides.jsonOut = takeValue(name);
                break;
            case '--comment':
                overrides.comment = true;
                break;
            case '--no-comment':
                overrides.disableComment = true;
                break;
            case '--comment-out':
                overrides.commentOut = takeValue(name);
                break;
            case '--fix-prompt-out':
                overrides.fixPromptOut = takeValue(name);
                break;
            case '--print-fix-prompt':
                overrides.printFixPrompt = true;
                break;
            case '--repository-url':
                overrides.repositoryUrl = takeValue(name);
                break;
            case '--github-token':
                overrides.githubToken = takeValue(name);
                break;
            case '--pr':
            case '--pull-request':
                overrides.pullRequest = parseNumber(takeValue(name), name);
                break;
            case '--color':
                overrides.color = true;
                break;
            case '--no-color':
                overrides.color = false;
                break;
            case '--fail-on-error':
                overrides.failOnError = true;
                break;
            case '--no-fail-on-error':
                overrides.failOnError = false;
                break;
            case '--fail-on-no-mutants':
                overrides.failOnNoMutants = true;
                break;
            case '--no-fail-on-no-mutants':
                overrides.failOnNoMutants = false;
                break;
            case '--license-key':
                overrides.licenseKey = takeValue(name);
                break;
            case '--license-org':
            case '--license-organization-id':
                overrides.organizationId = takeValue(name);
                break;
            case '--polar-url':
                overrides.polarUrl = takeValue(name);
                break;
            case '--offline-license':
                overrides.offlineLicense = true;
                break;
            case '--cache-dir':
                overrides.cacheDir = takeValue(name);
                break;
            case '--no-license-cache':
                overrides.disableLicenseCache = true;
                break;
            case '--config':
                overrides.configPath = takeValue(name);
                break;
            case '--profile':
                overrides.profile = takeValue(name);
                break;
            case '--default-branch':
                overrides.defaultBranch = takeValue(name);
                break;
            case '--ignore-status':
                ignoreStatuses.push(...splitList(takeValue(name)));
                break;
            case '--verbose':
                overrides.verbose = true;
                break;
            default:
                throw usageError(`Unknown option "${name}".`);
        }
    }
    if (include.length > 0)
        overrides.include = include;
    if (exclude.length > 0)
        overrides.exclude = exclude;
    if (ignoreStatuses.length > 0)
        overrides.ignoreStatuses = ignoreStatuses;
    return { overrides, help, version };
}
function splitList(value) {
    return value
        .split(/[,\n]/)
        .map((part) => part.trim())
        .filter(Boolean);
}
