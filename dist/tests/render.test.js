"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = require("node:test");
const render_1 = require("../src/render");
const FREE = { plan: 'free', pro: false, team: false, source: 'none' };
const SOLO = { plan: 'solo', pro: true, team: false, source: 'polar' };
function makeScore(overrides = {}) {
    return {
        score: 33.3,
        detected: 1,
        undetected: 2,
        total: 3,
        counts: { Killed: 1, Survived: 1, NoCoverage: 1 },
        survivors: [
            {
                file: 'src/pricing.ts',
                line: 5,
                column: 20,
                endLine: 5,
                status: 'Survived',
                mutator: 'EqualityOperator',
                replacement: '>=',
            },
            {
                file: 'src/pricing.ts',
                line: 6,
                column: 3,
                endLine: 6,
                status: 'NoCoverage',
                mutator: 'BlockStatement',
                replacement: '{} | "pipe"',
            },
        ],
        scoredFiles: ['src/pricing.ts'],
        missingReportFiles: [],
        ...overrides,
    };
}
function makeResult(overrides = {}) {
    const spans = [{ path: 'src/pricing.ts', start: 5, end: 6 }];
    return {
        version: '0.1.0',
        license: SOLO,
        base: 'origin/main',
        head: 'HEAD',
        rangeMode: 'three-dot',
        scope: { files: ['src/pricing.ts'], spans, mutateArgs: 'src/pricing.ts:5-6', totalChangedLines: 2, skippedFiles: [] },
        score: makeScore(),
        gate: { passed: false, verdict: 'weak', message: 'below', exitCode: 1, threshold: 70, mode: 'block' },
        warnings: [],
        durationMs: 1234,
        skipped: false,
        threshold: 70,
        mode: 'block',
        ...overrides,
    };
}
(0, node_test_1.test)('markdown: starts with the hidden marker so the comment can be updated in place', () => {
    const markdown = (0, render_1.renderMarkdownReport)(makeResult());
    strict_1.default.ok(markdown.startsWith(render_1.COMMENT_MARKER));
    strict_1.default.match(markdown, /diff mutation score: \*\*33\.3%\*\*/);
    strict_1.default.match(markdown, /\*\*1 of 3\*\* injected bugs/);
    strict_1.default.match(markdown, /Surviving mutants \(2\)/);
    strict_1.default.match(markdown, /src\/pricing\.ts:5/);
    strict_1.default.match(markdown, /threshold 70% · mode block/);
});
(0, node_test_1.test)('markdown: pipes in a mutation are escaped so the table cannot break', () => {
    const markdown = (0, render_1.renderMarkdownReport)(makeResult());
    strict_1.default.match(markdown, /\\\| "pipe"/);
});
(0, node_test_1.test)('markdown: a passing run says pass and has no survivors table', () => {
    const markdown = (0, render_1.renderMarkdownReport)(makeResult({
        score: makeScore({ score: 100, undetected: 0, survivors: [] }),
        gate: { passed: true, verdict: 'pass', message: 'ok', exitCode: 0, threshold: 70, mode: 'block' },
    }));
    strict_1.default.match(markdown, /✅ pass/);
    strict_1.default.match(markdown, /No surviving mutants/);
});
(0, node_test_1.test)('markdown: free fallback explains what Pro adds', () => {
    const markdown = (0, render_1.renderMarkdownReport)(makeResult({ license: FREE }), { freeFallback: true });
    strict_1.default.match(markdown, /Pro adds the agent fix prompt/);
});
(0, node_test_1.test)('markdown: file links use the repository url and commit', () => {
    const markdown = (0, render_1.renderMarkdownReport)(makeResult(), {
        repositoryUrl: 'https://github.com/acme/app',
        commitSha: 'abcdef1234567890',
    });
    strict_1.default.match(markdown, /https:\/\/github\.com\/acme\/app\/blob\/abcdef1234567890\/src\/pricing\.ts#L5/);
});
(0, node_test_1.test)('markdown: skipped run explains why instead of showing a score', () => {
    const markdown = (0, render_1.renderMarkdownReport)(makeResult({ skipped: true, score: null, skipReason: 'no mutable files' }));
    strict_1.default.match(markdown, /nothing to score/);
    strict_1.default.match(markdown, /no mutable files/);
});
(0, node_test_1.test)('agent prompt: names every survivor and forbids cosmetic fixes', () => {
    const prompt = (0, render_1.renderAgentPrompt)(makeResult(), { repository: 'acme/app' });
    strict_1.default.match(prompt, /# MutantGate fix prompt/);
    strict_1.default.match(prompt, /acme\/app/);
    strict_1.default.match(prompt, /### 1\. src\/pricing\.ts:5:20 — EqualityOperator/);
    strict_1.default.match(prompt, /Do not change production code just to raise the score/);
    strict_1.default.match(prompt, /equivalent/);
    strict_1.default.match(prompt, /## Re-run/);
});
(0, node_test_1.test)('console: shows score, survivors and plan', () => {
    const text = (0, render_1.renderConsole)(makeResult());
    strict_1.default.match(text, /MutantGate 0\.1\.0/);
    strict_1.default.match(text, /Score:\s+33\.3% \(threshold 70%, mode block\)\s+FAIL/);
    strict_1.default.match(text, /1 detected, 2 undetected, 3 in scope/);
    strict_1.default.match(text, /src\/pricing\.ts:5:20/);
    strict_1.default.match(text, /Plan:\s+Solo Pro/);
    strict_1.default.match(text, /Verdict: weak \(exit 1\)/);
});
(0, node_test_1.test)('console: free plan prints the upgrade note and the JSON stays parseable', () => {
    const text = (0, render_1.renderConsole)(makeResult({ license: FREE }));
    strict_1.default.match(text, /Free mode:/);
    strict_1.default.match(text, /polar\.sh\/mutantgate/);
    const parsed = JSON.parse((0, render_1.renderJson)(makeResult()));
    strict_1.default.equal(parsed.score?.score, 33.3);
});
(0, node_test_1.test)('scopeString: truncates long scopes', () => {
    const spans = Array.from({ length: 10 }, (_, index) => ({ path: `src/f${index}.ts`, start: 1, end: 2 }));
    strict_1.default.match((0, render_1.scopeString)(spans, 3), /\+7 more/);
});
