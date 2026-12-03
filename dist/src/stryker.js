"use strict";
/**
 * Stryker runner.
 *
 * MutantGate does not re-implement mutation testing: it scopes Stryker to the
 * diff and then re-reads the JSON report with diff-accurate filtering. Stryker
 * exiting with code 1 (its own break threshold) is expected and ignored; a
 * missing report, a crash or a timeout is an infrastructure error.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.STRYKER_CONFIG_CANDIDATES = void 0;
exports.detectStrykerMajor = detectStrykerMajor;
exports.prepareStrykerConfig = prepareStrykerConfig;
exports.resolveStrykerCommand = resolveStrykerCommand;
exports.runStryker = runStryker;
const node_child_process_1 = require("node:child_process");
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_url_1 = require("node:url");
const errors_1 = require("./errors");
/** Files Stryker itself discovers when --configFile is not passed. */
exports.STRYKER_CONFIG_CANDIDATES = [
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
function detectStrykerMajor(cwd) {
    const packageJson = (0, node_path_1.join)(cwd, 'node_modules', '@stryker-mutator', 'core', 'package.json');
    try {
        const parsed = JSON.parse((0, node_fs_1.readFileSync)(packageJson, 'utf8'));
        const major = Number.parseInt(String(parsed.version ?? '').split('.')[0], 10);
        return Number.isFinite(major) ? major : undefined;
    }
    catch {
        return undefined;
    }
}
/**
 * Stryker 10 moved the JSON reporter path from the `--jsonReporterFile` flag to
 * the `jsonReporter.fileName` config option and rejects the old flag. MutantGate
 * still has to put the report where the run expects it, so on Stryker >= 10 it
 * generates a small overlay config that inherits everything from the user's own
 * config and only overrides the JSON reporter file name.
 */
function prepareStrykerConfig(request, major) {
    const noop = () => { };
    if (major === undefined || major < 10) {
        return { configPath: request.configPath, warnings: [], cleanup: noop };
    }
    const warnings = [];
    const absoluteReport = (0, node_path_1.resolve)(request.cwd, request.reportPath);
    const userConfigRelative = request.configPath ?? exports.STRYKER_CONFIG_CANDIDATES.find((candidate) => (0, node_fs_1.existsSync)((0, node_path_1.join)(request.cwd, candidate)));
    const userConfig = userConfigRelative ? (0, node_path_1.resolve)(request.cwd, userConfigRelative) : undefined;
    const overlayDir = (0, node_path_1.join)(request.cwd, '.mutantgate');
    const overlayBase = (0, node_path_1.join)(overlayDir, `stryker-overlay-${process.pid}-${Date.now()}`);
    const written = [];
    const cleanup = () => {
        for (const file of written) {
            try {
                (0, node_fs_1.rmSync)(file, { force: true });
            }
            catch {
                /* best effort: a leftover overlay file is harmless (gitignored) */
            }
        }
        try {
            (0, node_fs_1.rmSync)(overlayDir, { force: true }); // rmdir, only when empty
        }
        catch {
            /* the directory is shared with other concurrent runs; leave it */
        }
    };
    const write = (path, content) => {
        (0, node_fs_1.mkdirSync)(overlayDir, { recursive: true });
        (0, node_fs_1.writeFileSync)(path, content, 'utf8');
        written.push(path);
        return path;
    };
    const jsonOverlay = (base) => {
        const jsonReporter = { ...(base.jsonReporter ?? {}), fileName: absoluteReport };
        return write(`${overlayBase}.json`, `${JSON.stringify({ ...base, jsonReporter }, null, 2)}\n`);
    };
    if (!userConfig) {
        return { configPath: jsonOverlay({}), warnings, cleanup };
    }
    const extension = userConfig.slice(userConfig.lastIndexOf('.') + 1).toLowerCase();
    if (extension === 'json') {
        try {
            const base = JSON.parse((0, node_fs_1.readFileSync)(userConfig, 'utf8'));
            return { configPath: jsonOverlay(base), warnings, cleanup };
        }
        catch {
            warnings.push(`Could not merge ${userConfigRelative} into the Stryker 10 overlay; passing it through unchanged.`);
            return { configPath: userConfig, warnings, cleanup };
        }
    }
    if (extension === 'ts' || extension === 'mts' || extension === 'cts') {
        warnings.push(`Stryker 10 reads jsonReporter.fileName only from the config file. Add "jsonReporter": { "fileName": "${request.reportPath}" } to ${userConfigRelative}, or let MutantGate use the default path reports/mutation/mutation.json.`);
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
            `import base from ${JSON.stringify((0, node_url_1.pathToFileURL)(userConfig).href)};`,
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
/** Finds the Stryker binary: explicit override, local dependency, then npx. */
function resolveStrykerCommand(request, major) {
    const resolvedMajor = major ?? request.strykerMajor ?? detectStrykerMajor(request.cwd);
    const modern = resolvedMajor !== undefined && resolvedMajor >= 10;
    const args = ['run'];
    // Stryker 10 breaking changes: the config file is a positional argument (the
    // --configFile flag is gone), and --jsonReporterFile moved to jsonReporter.fileName.
    if (modern && request.configPath)
        args.push(request.configPath);
    args.push('--mutate', request.mutateArgs, '--reporters', 'json');
    if (!modern)
        args.push('--jsonReporterFile', request.reportPath);
    if (request.incremental)
        args.push('--incremental');
    if (request.configPath && !modern)
        args.push('--configFile', request.configPath);
    if (request.instanceName && !modern)
        args.push('--instanceName', request.instanceName);
    const explicit = process.env.MUTANTGATE_STRYKER_BIN;
    if (explicit) {
        return { command: explicit, args, display: `${explicit} ${args.join(' ')}` };
    }
    const coreBin = (0, node_path_1.join)(request.cwd, 'node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js');
    if ((0, node_fs_1.existsSync)(coreBin)) {
        return {
            command: process.execPath,
            args: [coreBin, ...args],
            display: `node node_modules/@stryker-mutator/core/bin/stryker.js ${args.join(' ')}`,
        };
    }
    const binName = process.platform === 'win32' ? 'stryker.cmd' : 'stryker';
    const localBin = (0, node_path_1.join)(request.cwd, 'node_modules', '.bin', binName);
    if ((0, node_fs_1.existsSync)(localBin)) {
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
async function runStryker(request) {
    const outcome = await runStrykerOnce(request);
    const legacyFlagRejected = request.strykerMajor === undefined &&
        outcome.strykerMajor === undefined &&
        !outcome.timedOut &&
        outcome.exitCode !== 0 &&
        /unknown option '--(?:jsonReporterFile|configFile|instanceName)'/.test(outcome.stderr);
    if (!legacyFlagRejected)
        return outcome;
    // A global Stryker 10 install has no local package.json to detect; retry once
    // with the current interface instead of reporting a confusing missing report.
    const retried = await runStrykerOnce({ ...request, strykerMajor: 10 });
    retried.warnings.unshift('Installed Stryker rejected the legacy CLI flags; retried with the Stryker 10 interface.');
    return retried;
}
function runStrykerOnce(request) {
    const major = request.strykerMajor ?? detectStrykerMajor(request.cwd);
    const overlay = prepareStrykerConfig(request, major);
    const { command, args, display } = resolveStrykerCommand({ ...request, configPath: overlay.configPath }, major);
    const timeoutMs = request.timeoutMs ?? 900_000;
    const logger = request.logger;
    const started = Date.now();
    if (major !== undefined)
        logger?.debug(`stryker: detected major version ${major}`);
    for (const warning of overlay.warnings)
        logger?.debug(`stryker: ${warning}`);
    return new Promise((resolve, reject) => {
        logger?.debug(`stryker: ${display}`);
        const child = (0, node_child_process_1.spawn)(command, args, {
            cwd: request.cwd,
            env: {
                ...process.env,
                ...(request.env ?? {}),
                // Keep Stryker's own progress output readable in CI logs.
                FORCE_COLOR: '0',
                PATH: [(0, node_path_1.join)(request.cwd, 'node_modules', '.bin'), process.env.PATH].filter(Boolean).join(node_path_1.delimiter),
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
                if (!settled)
                    child.kill('SIGKILL');
            }, 5000).unref();
        }, timeoutMs);
        timer.unref();
        child.stdout?.on('data', (chunk) => {
            stdout += chunk.toString();
            if (stdout.length > 4 * 1024 * 1024)
                stdout = stdout.slice(-2 * 1024 * 1024);
        });
        child.stderr?.on('data', (chunk) => {
            stderr += chunk.toString();
            if (stderr.length > 4 * 1024 * 1024)
                stderr = stderr.slice(-2 * 1024 * 1024);
        });
        const finish = (outcome) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            overlay.cleanup();
            resolve({ ...outcome, warnings: overlay.warnings, strykerMajor: major });
        };
        child.on('error', (error) => {
            settled = true;
            clearTimeout(timer);
            overlay.cleanup();
            reject(new errors_1.MutantGateError('MG_E_STRYKER', `Could not start Stryker (${command}): ${error.message}`, {
                hint: 'Install Stryker in the repository (npm i -D @stryker-mutator/core) or set MUTANTGATE_STRYKER_BIN.',
                cause: error,
            }));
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
