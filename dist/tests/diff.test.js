"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_fs_1 = require("node:fs");
const node_test_1 = require("node:test");
const diff_1 = require("../src/diff");
const errors_1 = require("../src/errors");
const mutate_1 = require("../src/mutate");
const helpers_1 = require("./helpers");
function diff(name) {
    return (0, node_fs_1.readFileSync)((0, helpers_1.fixture)('diffs', name), 'utf8');
}
(0, node_test_1.test)('parseDiff: collects one span per hunk of added or modified lines', () => {
    const spans = (0, diff_1.parseDiff)(diff('basic.diff'));
    strict_1.default.deepEqual(spans, [
        { path: 'src/pricing.ts', start: 15, end: 17 },
        { path: 'src/pricing.ts', start: 44, end: 44 },
        { path: 'src/utils/format.ts', start: 1, end: 2 },
        { path: 'docs/readme.md', start: 3, end: 4 },
    ]);
});
(0, node_test_1.test)('parseDiff: handles a single-line hunk without a count', () => {
    const spans = (0, diff_1.parseDiff)(['diff --git a/x.ts b/x.ts', '--- a/x.ts', '+++ b/x.ts', '@@ -7 +7 @@', '+const x = 1;'].join('\n'));
    strict_1.default.deepEqual(spans, [{ path: 'x.ts', start: 7, end: 7 }]);
});
(0, node_test_1.test)('parseDiff: a deletion-only hunk (+start,0) produces no span', () => {
    const spans = (0, diff_1.parseDiff)(diff('deletion-only.diff'));
    strict_1.default.deepEqual(spans, [{ path: 'src/a.ts', start: 26, end: 27 }]);
});
(0, node_test_1.test)('parseDiff: deleted files (+ /dev/null) and binary diffs are ignored', () => {
    const spans = (0, diff_1.parseDiff)(diff('basic.diff'));
    strict_1.default.equal(spans.some((span) => span.path.includes('legacy')), false);
    strict_1.default.equal(spans.some((span) => span.path.endsWith('.png')), false);
});
(0, node_test_1.test)('parseDiff: quoted paths are decoded, including octal UTF-8', () => {
    const korean = Buffer.from([0xed, 0x8b, 0xb0, 0xec, 0x8a, 0xa4, 0xed, 0x8a, 0xb8]).toString('utf8');
    const spans = (0, diff_1.parseDiff)(diff('quoted-path.diff'));
    strict_1.default.deepEqual(spans, [
        { path: `src/${korean}.ts`, start: 2, end: 3 },
        { path: 'src/space name.ts', start: 8, end: 8 },
    ]);
});
(0, node_test_1.test)('unquoteGitPath: decodes escapes', () => {
    strict_1.default.equal((0, diff_1.unquoteGitPath)('src/a\\tb.ts'), 'src/a\tb.ts');
    strict_1.default.equal((0, diff_1.unquoteGitPath)('src/quote\\"d.ts'), 'src/quote"d.ts');
    strict_1.default.equal((0, diff_1.unquoteGitPath)('src/back\\\\slash.ts'), 'src/back\\slash.ts');
});
(0, node_test_1.test)('mergeSpans: merges overlapping and adjacent spans per file, keeps files apart', () => {
    const spans = [
        { path: 'b.ts', start: 1, end: 2 },
        { path: 'a.ts', start: 10, end: 12 },
        { path: 'a.ts', start: 13, end: 14 },
        { path: 'a.ts', start: 1, end: 1 },
        { path: 'b.ts', start: 5, end: 6 },
        { path: 'a.ts', start: 2, end: 3 },
    ];
    strict_1.default.deepEqual((0, mutate_1.mergeSpans)(spans), [
        { path: 'a.ts', start: 1, end: 3 },
        { path: 'a.ts', start: 10, end: 14 },
        { path: 'b.ts', start: 1, end: 2 },
        { path: 'b.ts', start: 5, end: 6 },
    ]);
});
(0, node_test_1.test)('mergeSpans: a gap of one line is not merged', () => {
    const spans = [
        { path: 'a.ts', start: 1, end: 2 },
        { path: 'a.ts', start: 4, end: 5 },
    ];
    strict_1.default.deepEqual((0, mutate_1.mergeSpans)(spans), spans);
});
(0, node_test_1.test)('buildMutateArgs: builds Stryker syntax sorted by path', () => {
    const spans = [
        { path: 'src/b.ts', start: 5, end: 5 },
        { path: 'src/a.ts', start: 3, end: 3 },
        { path: 'src/a.ts', start: 1, end: 2 },
    ];
    strict_1.default.equal((0, mutate_1.buildMutateArgs)(spans), 'src/a.ts:1-3,src/b.ts:5-5');
    strict_1.default.equal((0, mutate_1.buildMutateArgs)([]), '');
});
(0, node_test_1.test)('isMutablePath: only TypeScript/JavaScript extensions', () => {
    strict_1.default.equal((0, diff_1.isMutablePath)('src/a.ts'), true);
    strict_1.default.equal((0, diff_1.isMutablePath)('src/a.tsx'), true);
    strict_1.default.equal((0, diff_1.isMutablePath)('src/a.mjs'), true);
    strict_1.default.equal((0, diff_1.isMutablePath)('src/a.py'), false);
    strict_1.default.equal((0, diff_1.isMutablePath)('README.md'), false);
});
(0, node_test_1.test)('filterSpans: default excludes drop tests, declarations and build output', () => {
    const raw = [
        { path: 'src/pricing.ts', start: 5, end: 6 },
        { path: 'src/pricing.test.ts', start: 1, end: 4 },
        { path: 'src/types.d.ts', start: 2, end: 2 },
        { path: 'dist/bundle.js', start: 1, end: 100 },
        { path: 'docs/readme.md', start: 1, end: 2 },
    ];
    const filtered = (0, diff_1.filterSpans)(raw);
    strict_1.default.deepEqual(filtered.spans, [{ path: 'src/pricing.ts', start: 5, end: 6 }]);
    strict_1.default.deepEqual(filtered.skippedFiles.map((entry) => entry.path).sort(), ['dist/bundle.js', 'docs/readme.md', 'src/pricing.test.ts', 'src/types.d.ts']);
});
(0, node_test_1.test)('filterSpans: include and exclude patterns, and ! negation', () => {
    const raw = [
        { path: 'services/api/handler.ts', start: 1, end: 2 },
        { path: 'services/web/page.ts', start: 3, end: 4 },
        { path: 'services/api/legacy.ts', start: 5, end: 6 },
    ];
    const filtered = (0, diff_1.filterSpans)(raw, { include: ['services/api/**', '!**/legacy.ts'] });
    strict_1.default.deepEqual(filtered.files, ['services/api/handler.ts']);
});
(0, node_test_1.test)('formatSpan: single line ranges', () => {
    strict_1.default.equal((0, diff_1.formatSpan)({ path: 'a.ts', start: 4, end: 4 }), 'a.ts:4');
    strict_1.default.equal((0, diff_1.formatSpan)({ path: 'a.ts', start: 4, end: 6 }), 'a.ts:4-6');
});
(0, node_test_1.test)('changedSpans: real repository, diff against the previous commit', () => {
    const repo = (0, helpers_1.createRepo)({
        'src/pricing.ts': 'export function fee() {\n  return 5;\n}\n',
        'src/pricing.test.ts': 'import "./pricing";\n',
        'docs/readme.md': '# docs\n',
    }, {
        'src/pricing.ts': 'export function fee() {\n  const base = 5;\n  return base;\n}\n',
        'src/pricing.test.ts': 'import "./pricing";\n// new test\n',
        'docs/readme.md': '# docs\n\nmore\n',
    });
    const outcome = (0, diff_1.changedSpans)({ cwd: repo.dir, base: 'HEAD~1', head: 'HEAD' });
    strict_1.default.equal(outcome.rangeMode, 'three-dot');
    strict_1.default.deepEqual(outcome.files, ['src/pricing.ts']);
    strict_1.default.equal(outcome.spans[0].path, 'src/pricing.ts');
    strict_1.default.equal((0, diff_1.formatSpan)(outcome.spans[0]), 'src/pricing.ts:2-3');
    strict_1.default.deepEqual(outcome.changedPaths, ['docs/readme.md', 'src/pricing.test.ts', 'src/pricing.ts']);
    strict_1.default.equal(outcome.skippedFiles.length, 2);
    strict_1.default.equal(outcome.totalChangedLines, 2);
});
(0, node_test_1.test)('changedSpans: unknown base ref fails with an actionable error', () => {
    const repo = (0, helpers_1.createRepo)({ 'src/a.ts': 'export const a = 1;\n' }, { 'src/a.ts': 'export const a = 2;\n' });
    strict_1.default.throws(() => (0, diff_1.changedSpans)({ cwd: repo.dir, base: 'origin/does-not-exist', head: 'HEAD' }), (error) => {
        strict_1.default.ok(error instanceof errors_1.MutantGateError);
        strict_1.default.equal(error.code, 'MG_E_GIT');
        strict_1.default.match(error.hint ?? '', /fetch-depth|git fetch/);
        return true;
    });
});
(0, node_test_1.test)('changedSpans: shallow clone without a merge base explains fetch-depth', () => {
    const calls = [];
    const fakeGit = (args) => {
        calls.push(args);
        const joined = args.join(' ');
        if (joined.startsWith('rev-parse --is-inside-work-tree'))
            return { stdout: 'true\n', stderr: '', status: 0 };
        if (joined.startsWith('rev-parse --is-shallow-repository'))
            return { stdout: 'true\n', stderr: '', status: 0 };
        if (joined.startsWith('rev-parse --verify'))
            return { stdout: 'aaaaaaaaaaaaaaaa\n', stderr: '', status: 0 };
        if (joined.startsWith('merge-base'))
            return { stdout: '', stderr: '', status: 1 };
        return { stdout: '', stderr: '', status: 0 };
    };
    strict_1.default.throws(() => (0, diff_1.changedSpans)({ cwd: '/tmp', base: 'origin/main', head: 'HEAD', git: fakeGit }), (error) => {
        strict_1.default.ok(error instanceof errors_1.MutantGateError);
        strict_1.default.equal(error.code, 'MG_E_SHALLOW');
        strict_1.default.match(error.hint ?? '', /fetch-depth: 0/);
        return true;
    });
    strict_1.default.ok(calls.length >= 3);
});
(0, node_test_1.test)('changedSpans: falsy merge base falls back to a two-dot diff with a warning', () => {
    const diffText = ['diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -3 +3,2 @@', '+x', '+y'].join('\n');
    const fakeGit = (args) => {
        const joined = args.join(' ');
        if (joined.startsWith('rev-parse --is-inside-work-tree'))
            return { stdout: 'true\n', stderr: '', status: 0 };
        if (joined.startsWith('rev-parse --is-shallow-repository'))
            return { stdout: 'false\n', stderr: '', status: 0 };
        if (joined.startsWith('rev-parse --verify'))
            return { stdout: 'aaaaaaaaaaaaaaaa\n', stderr: '', status: 0 };
        if (joined.startsWith('merge-base'))
            return { stdout: '', stderr: '', status: 1 };
        if (joined.startsWith('diff')) {
            const hasThreeDot = joined.includes('...');
            strict_1.default.equal(hasThreeDot, false, 'fallback must use a two-dot range');
            return { stdout: diffText, stderr: '', status: 0 };
        }
        return { stdout: '', stderr: '', status: 1 };
    };
    const outcome = (0, diff_1.changedSpans)({ cwd: '/tmp', base: 'HEAD~1', head: 'HEAD', git: fakeGit });
    strict_1.default.equal(outcome.rangeMode, 'two-dot');
    strict_1.default.match(outcome.warnings.join(' '), /two-dot/);
    strict_1.default.deepEqual(outcome.spans, [{ path: 'src/a.ts', start: 3, end: 4 }]);
});
(0, node_test_1.test)('changedSpans: main/master guess only for default-looking refs', () => {
    const seen = [];
    const fakeGit = (args) => {
        const joined = args.join(' ');
        if (joined.startsWith('rev-parse --is-inside-work-tree'))
            return { stdout: 'true\n', stderr: '', status: 0 };
        if (joined.startsWith('rev-parse --is-shallow-repository'))
            return { stdout: 'false\n', stderr: '', status: 0 };
        if (joined.startsWith('rev-parse --verify')) {
            seen.push(joined);
            if (joined.includes('origin/master'))
                return { stdout: 'bbbbbbbbbbbbbbbb\n', stderr: '', status: 0 };
            if (joined.includes('origin/main'))
                return { stdout: '', stderr: '', status: 1 };
            return { stdout: 'aaaaaaaaaaaaaaaa\n', stderr: '', status: 0 };
        }
        if (joined.startsWith('merge-base'))
            return { stdout: 'cccccccccccccccc\n', stderr: '', status: 0 };
        if (joined.startsWith('diff'))
            return { stdout: '', stderr: '', status: 0 };
        return { stdout: '', stderr: '', status: 1 };
    };
    const outcome = (0, diff_1.changedSpans)({ cwd: '/tmp', base: 'origin/main', head: 'HEAD', git: fakeGit });
    strict_1.default.equal(outcome.baseSha, 'bbbbbbbbbbbbbbbb');
    strict_1.default.match(outcome.warnings.join(' '), /origin\/master/);
    strict_1.default.ok(seen.some((line) => line.includes('origin/master')));
});
