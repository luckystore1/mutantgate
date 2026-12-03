import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildScanArgv, handleMessage, MCP_SERVER_INFO } from '../src/mcp';
import { cleanEnv, createRepo, fixture, futureDate, mintOfflineLicense, TEST_PUBLIC_PEM, tmpDir } from './helpers';

const BEFORE = `export function shippingFee(subtotal: number): number {\n  if (subtotal >= 50) {\n    return 0;\n  }\n  return 5;\n}\n`;
const AFTER = `export function shippingFee(subtotal: number): number {\n  if (subtotal >= 50) {\n    return 0;\n  }\n  const base = subtotal > 20 ? 5 : 8;\n  return base;\n}\n`;

function repoWithReport(): { dir: string; base: string; report: string } {
  const created = createRepo(
    { 'src/pricing.ts': BEFORE, 'src/pricing.test.ts': 'import "./pricing";\n' },
    { 'src/pricing.ts': AFTER, 'src/pricing.test.ts': 'import "./pricing";\n// tightened\n' },
  );
  const report = join(tmpDir('mg-mcp-report-'), 'mutation.json');
  writeFileSync(report, readFileSync(fixture('mutation-report.json'), 'utf8'), 'utf8');
  return { dir: created.dir, base: 'HEAD~1', report };
}

test('mcp: initialize advertises the protocol, tools capability and server info', async () => {
  const response = await handleMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test' } },
  });
  assert.ok(response?.result);
  const result = response!.result as { protocolVersion: string; capabilities: { tools: unknown }; serverInfo: { name: string } };
  assert.equal(result.protocolVersion, '2025-06-18');
  assert.deepEqual(result.capabilities.tools, { listChanged: false });
  assert.equal(result.serverInfo.name, MCP_SERVER_INFO.name);
});

test('mcp: tools/list exposes the three tools with JSON schemas', async () => {
  const response = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const tools = (response!.result as { tools: { name: string; inputSchema: { type: string } }[] }).tools;
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['mutantgate_scope', 'mutantgate_scan', 'mutantgate_fix_prompt'],
  );
  for (const tool of tools) assert.equal(tool.inputSchema.type, 'object');
});

test('mcp: notifications get no response and unknown methods get a JSON-RPC error', async () => {
  assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const response = await handleMessage({ jsonrpc: '2.0', id: 3, method: 'nope/nothing' });
  assert.equal(response?.error?.code, -32601);
});

test('mcp: buildScanArgv only forwards arguments that were given', () => {
  assert.deepEqual(buildScanArgv({}), []);
  assert.deepEqual(buildScanArgv({ repoPath: '/r', base: 'origin/main', threshold: 80, runStryker: false }), [
    '--cwd', '/r', '--base', 'origin/main', '--threshold', '80', '--no-run-stryker',
  ]);
  assert.deepEqual(buildScanArgv({ reportPath: 'r.json' }, ['--format', 'json']), [
    '--report', 'r.json', '--no-run-stryker', '--format', 'json',
  ]);
});

test('mcp: mutantgate_scope returns the Stryker mutate value for the diff', async () => {
  const { dir, base } = repoWithReport();
  const response = await handleMessage({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'mutantgate_scope', arguments: { repoPath: dir, base } },
  });
  const text = (response!.result as { content: { text: string }[] }).content[0].text;
  assert.match(text, /src\/pricing\.ts:5-6/);
});

test('mcp: mutantgate_scan reports the diff score and the survivors', async () => {
  const { dir, base, report } = repoWithReport();
  const response = await handleMessage({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'mutantgate_scan', arguments: { repoPath: dir, base, reportPath: report, runStryker: false } },
  });
  const result = response!.result as { content: { text: string }[]; isError?: boolean };
  assert.equal(result.isError, undefined);
  const text = result.content[0].text;
  assert.match(text, /33\.3% diff mutation score \(1\/3 mutants detected\) — WEAK/);
  assert.match(text, /Surviving mutants \(2\)/);
  assert.match(text, /src\/pricing\.ts:5.*EqualityOperator/);
});

test('mcp: mutantgate_fix_prompt without a license explains Pro and still lists survivors', async () => {
  const { dir, base, report } = repoWithReport();
  const response = await handleMessage({
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'mutantgate_fix_prompt', arguments: { repoPath: dir, base, reportPath: report, runStryker: false } },
  });
  const result = response!.result as { content: { text: string }[]; isError?: boolean };
  assert.equal(result.isError, undefined);
  assert.match(result.content[0].text, /Pro feature/);
  assert.match(result.content[0].text, /polar\.sh\/mutantgate/);
  assert.match(result.content[0].text, /EqualityOperator/);
});

test('mcp: mutantgate_fix_prompt unlocks the repair prompt with a verified Ed25519 license', async () => {
  const { dir, base, report } = repoWithReport();
  const license = mintOfflineLicense({ v: 1, plan: 'solo', exp: futureDate(30), org: 'org_test' });
  const previous = process.env.MUTANTGATE_LICENSE_PUBLIC_KEY;
  process.env.MUTANTGATE_LICENSE_PUBLIC_KEY = TEST_PUBLIC_PEM;
  try {
    const response = await handleMessage({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'mutantgate_fix_prompt',
        arguments: { repoPath: dir, base, reportPath: report, runStryker: false, licenseKey: license },
      },
    });
    const text = (response!.result as { content: { text: string }[] }).content[0].text;
    assert.match(text, /# MutantGate fix prompt/);
    assert.match(text, /EqualityOperator/);
  } finally {
    if (previous === undefined) delete process.env.MUTANTGATE_LICENSE_PUBLIC_KEY;
    else process.env.MUTANTGATE_LICENSE_PUBLIC_KEY = previous;
  }
});

test('mcp: a bad license degrades to the Free answer instead of failing the tool', async () => {
  const { dir, base, report } = repoWithReport();
  const response = await handleMessage({
    jsonrpc: '2.0',
    id: 8,
    method: 'tools/call',
    params: {
      name: 'mutantgate_fix_prompt',
      arguments: { repoPath: dir, base, reportPath: report, runStryker: false, licenseKey: 'mg1.bogus.bogus' },
    },
  });
  const result = response!.result as { content: { text: string }[]; isError?: boolean };
  assert.equal(result.isError, undefined);
  assert.match(result.content[0].text, /Pro feature/);
});

test('mcp: the stdio server answers initialize and tools/list as newline JSON', async () => {
  const dir = tmpDir('mg-mcp-stdio-');
  const script = join(__dirname, '..', 'src', 'mcp.js');
  const child = spawn(process.execPath, [script], { cwd: dir, env: cleanEnv() });
  const responses: string[] = [];
  const done = new Promise<void>((resolve, reject) => {
    let buffer = '';
    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      let index = buffer.indexOf('\n');
      while (index >= 0) {
        responses.push(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
        index = buffer.indexOf('\n');
      }
      if (responses.length >= 2) resolve();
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
  const init = JSON.parse(responses[0]) as { result: { serverInfo: { name: string } } };
  const list = JSON.parse(responses[1]) as { result: { tools: { name: string }[] } };
  assert.equal(init.result.serverInfo.name, 'mutantgate');
  assert.equal(list.result.tools.length, 3);
});
