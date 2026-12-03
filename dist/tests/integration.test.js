"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_test_1 = require("node:test");
const cli_1 = require("../src/cli");
const errors_1 = require("../src/errors");
const execute_1 = require("../src/execute");
const log_1 = require("../src/log");
const options_1 = require("../src/options");
const render_1 = require("../src/render");
const helpers_1 = require("./helpers");
const BEFORE = `export function shippingFee(subtotal: number): number {
  if (subtotal >= 50) {
    return 0;
  }
  return 5;
}

export function discountRate(tier: string): number {
  return tier === 'gold' ? 0.1 : 0;
}
`;
const AFTER = `export function shippingFee(subtotal: number): number {
  if (subtotal >= 50) {
    return 0;
  }
  const base = subtotal > 20 ? 5 : 8;
  return base;
}

export function discountRate(tier: string): number {
  return tier === 'gold' ? 0.1 : 0;
}
`;
function repo() {
    const created = (0, helpers_1.createRepo)({
        'src/pricing.ts': BEFORE,
        'src/pricing.test.ts': 'import "./pricing";\n',
    }, {
        'src/pricing.ts': AFTER,
        'src/pricing.test.ts': 'import "./pricing";\n// tightened test\n',
    });
    const report = (0, node_path_1.join)((0, helpers_1.tmpDir)('mg-report-'), 'mutation.json');
    (0, node_fs_1.writeFileSync)(report, (0, node_fs_1.readFileSync)((0, helpers_1.fixture)('mutation-report.json'), 'utf8'), 'utf8');
    return { dir: created.dir, base: 'HEAD~1', head: 'HEAD', report };
}
const LICENSE = (0, helpers_1.mintOfflineLicense)({ v: 1, plan: 'solo', exp: (0, helpers_1.futureDate)(90), org: 'org_test' });
function licensedEnv(extra = {}) {
    return (0, helpers_1.cleanEnv)({ MUTANTGATE_LICENSE_PUBLIC_KEY: helpers_1.TEST_PUBLIC_PEM, ...extra });
}
(0, node_test_1.test)('integration: Free run scores the diff, fails below the threshold and explains Free', async () => {
    const { dir, base, report } = repo();
    const outcome = await (0, cli_1.runProgram)(['--cwd', dir, '--base', base, '--report', report, '--no-run-stryker', '--threshold', '70'], (0, helpers_1.cleanEnv)(), new log_1.MemoryLogger());
    strict_1.default.equal(outcome.exitCode, 1);
    strict_1.default.match(outcome.output, /Score:\s+33\.3% \(threshold 70%, mode block\)\s+FAIL/);
    strict_1.default.match(outcome.output, /1 detected, 2 undetected, 3 in scope/);
    strict_1.default.match(outcome.output, /Free mode:/);
    strict_1.default.equal(outcome.result?.scope.mutateArgs, 'src/pricing.ts:5-6');
    strict_1.default.equal(outcome.result?.license.plan, 'free');
});
(0, node_test_1.test)('integration: the threshold is honoured (pass above it)', async () => {
    const { dir, base, report } = repo();
    const outcome = await (0, cli_1.runProgram)(['--cwd', dir, '--base', base, '--report', report, '--no-run-stryker', '--threshold', '30'], (0, helpers_1.cleanEnv)(), new log_1.MemoryLogger());
    strict_1.default.equal(outcome.exitCode, 0);
    strict_1.default.match(outcome.output, /PASS/);
    strict_1.default.equal(outcome.result?.gate.verdict, 'pass');
});
(0, node_test_1.test)('integration: warning mode reports a weak score without blocking', async () => {
    const { dir, base, report } = repo();
    const outcome = await (0, cli_1.runProgram)(['--cwd', dir, '--base', base, '--report', report, '--no-run-stryker', '--mode', 'warning'], (0, helpers_1.cleanEnv)(), new log_1.MemoryLogger());
    strict_1.default.equal(outcome.exitCode, 0);
    strict_1.default.equal(outcome.result?.gate.verdict, 'weak');
    strict_1.default.match(outcome.output, /mode=warning, not blocking/);
});
(0, node_test_1.test)('integration: --mutate-args prints only the Stryker scope', async () => {
    const { dir, base } = repo();
    const outcome = await (0, cli_1.runProgram)(['--cwd', dir, '--base', base, '--mutate-args'], (0, helpers_1.cleanEnv)(), new log_1.MemoryLogger());
    strict_1.default.equal(outcome.exitCode, 0);
    strict_1.default.equal(outcome.output.trim(), 'src/pricing.ts:5-6');
});
(0, node_test_1.test)('integration: JSON output is machine readable and carries the gate result', async () => {
    const { dir, base, report } = repo();
    const outcome = await (0, cli_1.runProgram)(['--cwd', dir, '--base', base, '--report', report, '--no-run-stryker', '--format', 'json'], (0, helpers_1.cleanEnv)(), new log_1.MemoryLogger());
    const parsed = JSON.parse(outcome.output);
    strict_1.default.equal(parsed.score.score, 33.3);
    strict_1.default.equal(parsed.score.detected, 1);
    strict_1.default.equal(parsed.score.undetected, 2);
    strict_1.default.equal(parsed.gate.passed, false);
    strict_1.default.equal(parsed.gate.exitCode, 1);
    strict_1.default.equal(parsed.scope.mutateArgs, 'src/pricing.ts:5-6');
    strict_1.default.equal(parsed.license.plan, 'free');
    strict_1.default.equal(outcome.exitCode, 1);
});
(0, node_test_1.test)('integration: a Pro run renders the PR comment and writes the fix prompt', async () => {
    const { dir, base, report } = repo();
    const outDir = (0, helpers_1.tmpDir)('mg-out-');
    const commentPath = (0, node_path_1.join)(outDir, 'comment.md');
    const promptPath = (0, node_path_1.join)(outDir, 'fix-prompt.md');
    const jsonPath = (0, node_path_1.join)(outDir, 'report.json');
    const outcome = await (0, cli_1.runProgram)([
        '--cwd', dir,
        '--base', base,
        '--report', report,
        '--no-run-stryker',
        '--license-key', LICENSE,
        '--offline-license',
        '--comment-out', commentPath,
        '--fix-prompt-out', promptPath,
        '--print-fix-prompt',
        '--json-out', jsonPath,
        '--format', 'markdown',
    ], licensedEnv(), new log_1.MemoryLogger());
    strict_1.default.equal(outcome.exitCode, 1);
    strict_1.default.equal(outcome.result?.license.plan, 'solo');
    strict_1.default.ok(outcome.output.startsWith(render_1.COMMENT_MARKER));
    strict_1.default.match(outcome.output, /diff mutation score: \*\*33\.3%\*\*/);
    strict_1.default.ok((0, node_fs_1.existsSync)(commentPath));
    const comment = (0, node_fs_1.readFileSync)(commentPath, 'utf8');
    strict_1.default.match(comment, /src\/pricing\.ts:5/);
    strict_1.default.ok((0, node_fs_1.existsSync)(promptPath));
    const prompt = (0, node_fs_1.readFileSync)(promptPath, 'utf8');
    strict_1.default.match(prompt, /# MutantGate fix prompt/);
    strict_1.default.match(prompt, /EqualityOperator/);
    const json = JSON.parse((0, node_fs_1.readFileSync)(jsonPath, 'utf8'));
    strict_1.default.match(json.fixPrompt ?? '', /MutantGate fix prompt/);
    strict_1.default.match(json.markdown ?? '', /mutantgate:comment/);
});
(0, node_test_1.test)('integration: Free mode refuses to generate Pro artifacts and says why', async () => {
    const { dir, base, report } = repo();
    const outDir = (0, helpers_1.tmpDir)('mg-out-');
    const promptPath = (0, node_path_1.join)(outDir, 'fix-prompt.md');
    const outcome = await (0, cli_1.runProgram)(['--cwd', dir, '--base', base, '--report', report, '--no-run-stryker', '--fix-prompt-out', promptPath], (0, helpers_1.cleanEnv)(), new log_1.MemoryLogger());
    strict_1.default.equal((0, node_fs_1.existsSync)(promptPath), false);
    strict_1.default.match((outcome.result?.warnings ?? []).join(' '), /agent fix prompt is a Pro feature/);
});
(0, node_test_1.test)('integration: no changed source files is a graceful skip', async () => {
    const created = (0, helpers_1.createRepo)({ 'docs/readme.md': '# a\n' }, { 'docs/readme.md': '# b\n' });
    const outcome = await (0, cli_1.runProgram)(['--cwd', created.dir, '--base', 'HEAD~1'], (0, helpers_1.cleanEnv)(), new log_1.MemoryLogger());
    strict_1.default.equal(outcome.exitCode, 0);
    strict_1.default.match(outcome.output, /nothing to score/);
    strict_1.default.equal(outcome.result?.skipped, true);
    strict_1.default.equal(outcome.result?.gate.verdict, 'no-mutants');
});
(0, node_test_1.test)('integration: a missing report warns and stays green, or fails with --fail-on-error', async () => {
    const { dir, base } = repo();
    const missing = (0, node_path_1.join)((0, helpers_1.tmpDir)('mg-missing-'), 'nope.json');
    const soft = await (0, cli_1.runProgram)(['--cwd', dir, '--base', base, '--no-run-stryker', '--report', missing], (0, helpers_1.cleanEnv)(), new log_1.MemoryLogger());
    strict_1.default.equal(soft.exitCode, 0);
    strict_1.default.equal(soft.result?.skipped, true);
    strict_1.default.match((soft.result?.warnings ?? []).join(' '), /MG_E_REPORT_MISSING/);
    await strict_1.default.rejects(() => (0, cli_1.runProgram)(['--cwd', dir, '--base', base, '--no-run-stryker', '--report', missing, '--fail-on-error'], (0, helpers_1.cleanEnv)(), new log_1.MemoryLogger()), (error) => {
        strict_1.default.ok(error instanceof errors_1.MutantGateError);
        strict_1.default.equal(error.code, 'MG_E_REPORT_MISSING');
        strict_1.default.equal(error.exitCode, 3);
        return true;
    });
});
(0, node_test_1.test)('integration: a wrong base ref fails loudly — the gate did not run', async () => {
    const { dir } = repo();
    await strict_1.default.rejects(() => (0, cli_1.runProgram)(['--cwd', dir, '--base', 'origin/nope'], (0, helpers_1.cleanEnv)(), new log_1.MemoryLogger()), (error) => {
        strict_1.default.ok(error instanceof errors_1.MutantGateError);
        strict_1.default.equal(error.exitCode, 2);
        strict_1.default.match(error.hint ?? '', /fetch-depth|git fetch/);
        return true;
    });
});
(0, node_test_1.test)('integration: outside a git repository the run fails instead of passing silently', async () => {
    const dir = (0, helpers_1.tmpDir)('mg-nogit-');
    await strict_1.default.rejects(() => (0, cli_1.runProgram)(['--cwd', dir], (0, helpers_1.cleanEnv)(), new log_1.MemoryLogger()), (error) => {
        strict_1.default.ok(error instanceof errors_1.MutantGateError);
        strict_1.default.equal(error.code, 'MG_E_GIT');
        strict_1.default.equal(error.exitCode, 2);
        return true;
    });
});
(0, node_test_1.test)('integration: Pro posting creates one comment through the GitHub API', async () => {
    const { dir, base, report } = repo();
    const calls = [];
    const fetchImpl = async (url, init) => {
        const method = init?.method ?? 'GET';
        calls.push({ method, url, body: init?.body });
        if (method === 'GET')
            return { ok: true, status: 200, text: async () => '[]' };
        return {
            ok: true,
            status: 201,
            text: async () => JSON.stringify({ id: 1, html_url: 'https://github.com/acme/app/pull/3#issuecomment-1' }),
        };
    };
    const env = licensedEnv({
        GITHUB_REPOSITORY: 'acme/app',
        GITHUB_REF: 'refs/pull/3/merge',
        GITHUB_SHA: 'abcdef1234567890',
        GITHUB_TOKEN: 'token',
        GITHUB_SERVER_URL: 'https://github.com',
    });
    const options = (0, options_1.resolveOptions)({
        cwd: dir,
        base,
        head: 'HEAD',
        reportPath: report,
        runStryker: false,
        licenseKey: LICENSE,
        offlineLicense: true,
        comment: true,
    }, env);
    const outcome = await (0, execute_1.execute)(options, { env, logger: new log_1.MemoryLogger(), fetchImpl });
    strict_1.default.equal(outcome.exitCode, 1);
    strict_1.default.equal(outcome.result.commentUrl, 'https://github.com/acme/app/pull/3#issuecomment-1');
    strict_1.default.equal(calls.length, 2);
    strict_1.default.equal(calls[1].method, 'POST');
    strict_1.default.match(calls[1].url, /repos\/acme\/app\/issues\/3\/comments$/);
    strict_1.default.match(calls[1].body ?? '', /mutantgate:comment/);
});
