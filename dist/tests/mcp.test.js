"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_child_process_1 = require("node:child_process");
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_test_1 = require("node:test");
const mcp_1 = require("../src/mcp");
const helpers_1 = require("./helpers");
const BEFORE = `export function shippingFee(subtotal: number): number {\n  if (subtotal >= 50) {\n    return 0;\n  }\n  return 5;\n}\n`;
const AFTER = `export function shippingFee(subtotal: number): number {\n  if (subtotal >= 50) {\n    return 0;\n  }\n  const base = subtotal > 20 ? 5 : 8;\n  return base;\n}\n`;
function repoWithReport() {
    const created = (0, helpers_1.createRepo)({ 'src/pricing.ts': BEFORE, 'src/pricing.test.ts': 'import "./pricing";\n' }, { 'src/pricing.ts': AFTER, 'src/pricing.test.ts': 'import "./pricing";\n// tightened\n' });
    const report = (0, node_path_1.join)((0, helpers_1.tmpDir)('mg-mcp-report-'), 'mutation.json');
    (0, node_fs_1.writeFileSync)(report, (0, node_fs_1.readFileSync)((0, helpers_1.fixture)('mutation-report.json'), 'utf8'), 'utf8');
    return { dir: created.dir, base: 'HEAD~1', report };
}
(0, node_test_1.test)('mcp: initialize advertises the protocol, tools capability and server info', async () => {
    const response = await (0, mcp_1.handleMessage)({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test' } },
    });
    strict_1.default.ok(response?.result);
    const result = response.result;
    strict_1.default.equal(result.protocolVersion, '2025-06-18');
    strict_1.default.deepEqual(result.capabilities.tools, { listChanged: false });
    strict_1.default.equal(result.serverInfo.name, mcp_1.MCP_SERVER_INFO.name);
});
(0, node_test_1.test)('mcp: tools/list exposes the three tools with JSON schemas', async () => {
    const response = await (0, mcp_1.handleMessage)({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const tools = response.result.tools;
    strict_1.default.deepEqual(tools.map((tool) => tool.name), ['mutantgate_scope', 'mutantgate_scan', 'mutantgate_fix_prompt']);
    for (const tool of tools)
        strict_1.default.equal(tool.inputSchema.type, 'object');
});
(0, node_test_1.test)('mcp: notifications get no response and unknown methods get a JSON-RPC error', async () => {
    strict_1.default.equal(await (0, mcp_1.handleMessage)({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
    const response = await (0, mcp_1.handleMessage)({ jsonrpc: '2.0', id: 3, method: 'nope/nothing' });
    strict_1.default.equal(response?.error?.code, -32601);
});
(0, node_test_1.test)('mcp: buildScanArgv only forwards arguments that were given', () => {
    strict_1.default.deepEqual((0, mcp_1.buildScanArgv)({}), []);
    strict_1.default.deepEqual((0, mcp_1.buildScanArgv)({ repoPath: '/r', base: 'origin/main', threshold: 80, runStryker: false }), [
        '--cwd', '/r', '--base', 'origin/main', '--threshold', '80', '--no-run-stryker',
    ]);
    strict_1.default.deepEqual((0, mcp_1.buildScanArgv)({ reportPath: 'r.json' }, ['--format', 'json']), [
        '--report', 'r.json', '--no-run-stryker', '--format', 'json',
    ]);
});
(0, node_test_1.test)('mcp: mutantgate_scope returns the Stryker mutate value for the diff', async () => {
    const { dir, base } = repoWithReport();
    const response = await (0, mcp_1.handleMessage)({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'mutantgate_scope', arguments: { repoPath: dir, base } },
    });
    const text = response.result.content[0].text;
    strict_1.default.match(text, /src\/pricing\.ts:5-6/);
});
(0, node_test_1.test)('mcp: mutantgate_scan reports the diff score and the survivors', async () => {
    const { dir, base, report } = repoWithReport();
    const response = await (0, mcp_1.handleMessage)({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'mutantgate_scan', arguments: { repoPath: dir, base, reportPath: report, runStryker: false } },
    });
    const result = response.result;
    strict_1.default.equal(result.isError, undefined);
    const text = result.content[0].text;
    strict_1.default.match(text, /33\.3% diff mutation score \(1\/3 mutants detected\) — WEAK/);
    strict_1.default.match(text, /Surviving mutants \(2\)/);
    strict_1.default.match(text, /src\/pricing\.ts:5.*EqualityOperator/);
});
(0, node_test_1.test)('mcp: mutantgate_fix_prompt without a license explains Pro and still lists survivors', async () => {
    const { dir, base, report } = repoWithReport();
    const response = await (0, mcp_1.handleMessage)({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'mutantgate_fix_prompt', arguments: { repoPath: dir, base, reportPath: report, runStryker: false } },
    });
    const result = response.result;
    strict_1.default.equal(result.isError, undefined);
    strict_1.default.match(result.content[0].text, /Pro feature/);
    strict_1.default.match(result.content[0].text, /polar\.sh\/mutantgate/);
    strict_1.default.match(result.content[0].text, /EqualityOperator/);
});
(0, node_test_1.test)('mcp: mutantgate_fix_prompt unlocks the repair prompt with a verified Ed25519 license', async () => {
    const { dir, base, report } = repoWithReport();
    const license = (0, helpers_1.mintOfflineLicense)({ v: 1, plan: 'solo', exp: (0, helpers_1.futureDate)(30), org: 'org_test' });
    const previous = process.env.MUTANTGATE_LICENSE_PUBLIC_KEY;
    process.env.MUTANTGATE_LICENSE_PUBLIC_KEY = helpers_1.TEST_PUBLIC_PEM;
    try {
        const response = await (0, mcp_1.handleMessage)({
            jsonrpc: '2.0',
            id: 7,
            method: 'tools/call',
            params: {
                name: 'mutantgate_fix_prompt',
                arguments: { repoPath: dir, base, reportPath: report, runStryker: false, licenseKey: license },
            },
        });
        const text = response.result.content[0].text;
        strict_1.default.match(text, /# MutantGate fix prompt/);
        strict_1.default.match(text, /EqualityOperator/);
    }
    finally {
        if (previous === undefined)
            delete process.env.MUTANTGATE_LICENSE_PUBLIC_KEY;
        else
            process.env.MUTANTGATE_LICENSE_PUBLIC_KEY = previous;
    }
});
(0, node_test_1.test)('mcp: a bad license degrades to the Free answer instead of failing the tool', async () => {
    const { dir, base, report } = repoWithReport();
    const response = await (0, mcp_1.handleMessage)({
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: {
            name: 'mutantgate_fix_prompt',
            arguments: { repoPath: dir, base, reportPath: report, runStryker: false, licenseKey: 'mg1.bogus.bogus' },
        },
    });
    const result = response.result;
    strict_1.default.equal(result.isError, undefined);
    strict_1.default.match(result.content[0].text, /Pro feature/);
});
(0, node_test_1.test)('mcp: the stdio server answers initialize and tools/list as newline JSON', async () => {
    const dir = (0, helpers_1.tmpDir)('mg-mcp-stdio-');
    const script = (0, node_path_1.join)(__dirname, '..', 'src', 'mcp.js');
    const child = (0, node_child_process_1.spawn)(process.execPath, [script], { cwd: dir, env: (0, helpers_1.cleanEnv)() });
    const responses = [];
    const done = new Promise((resolve, reject) => {
        let buffer = '';
        child.stdout.on('data', (chunk) => {
            buffer += chunk.toString('utf8');
            let index = buffer.indexOf('\n');
            while (index >= 0) {
                responses.push(buffer.slice(0, index));
                buffer = buffer.slice(index + 1);
                index = buffer.indexOf('\n');
            }
            if (responses.length >= 2)
                resolve();
        });
        child.on('error', reject);
        setTimeout(() => reject(new Error('MCP server did not answer in time')), 15_000).unref();
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
    await done;
    child.stdin.end();
    child.kill();
    const init = JSON.parse(responses[0]);
    const list = JSON.parse(responses[1]);
    strict_1.default.equal(init.result.serverInfo.name, 'mutantgate');
    strict_1.default.equal(list.result.tools.length, 3);
});
