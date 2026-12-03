import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  changedSpans,
  filterSpans,
  formatSpan,
  isMutablePath,
  parseDiff,
  unquoteGitPath,
  type GitRunner,
} from '../src/diff';
import { MutantGateError } from '../src/errors';
import { buildMutateArgs, mergeSpans } from '../src/mutate';
import type { Span } from '../src/types';
import { createRepo, fixture } from './helpers';

function diff(name: string): string {
  return readFileSync(fixture('diffs', name), 'utf8');
}

test('parseDiff: collects one span per hunk of added or modified lines', () => {
  const spans = parseDiff(diff('basic.diff'));
  assert.deepEqual(spans, [
    { path: 'src/pricing.ts', start: 15, end: 17 },
    { path: 'src/pricing.ts', start: 44, end: 44 },
    { path: 'src/utils/format.ts', start: 1, end: 2 },
    { path: 'docs/readme.md', start: 3, end: 4 },
  ]);
});

test('parseDiff: handles a single-line hunk without a count', () => {
  const spans = parseDiff(['diff --git a/x.ts b/x.ts', '--- a/x.ts', '+++ b/x.ts', '@@ -7 +7 @@', '+const x = 1;'].join('\n'));
  assert.deepEqual(spans, [{ path: 'x.ts', start: 7, end: 7 }]);
});

test('parseDiff: a deletion-only hunk (+start,0) produces no span', () => {
  const spans = parseDiff(diff('deletion-only.diff'));
  assert.deepEqual(spans, [{ path: 'src/a.ts', start: 26, end: 27 }]);
});

test('parseDiff: deleted files (+ /dev/null) and binary diffs are ignored', () => {
  const spans = parseDiff(diff('basic.diff'));
  assert.equal(spans.some((span) => span.path.includes('legacy')), false);
  assert.equal(spans.some((span) => span.path.endsWith('.png')), false);
});

test('parseDiff: quoted paths are decoded, including octal UTF-8', () => {
  const korean = Buffer.from([0xed, 0x8b, 0xb0, 0xec, 0x8a, 0xa4, 0xed, 0x8a, 0xb8]).toString('utf8');
  const spans = parseDiff(diff('quoted-path.diff'));
  assert.deepEqual(spans, [
    { path: `src/${korean}.ts`, start: 2, end: 3 },
    { path: 'src/space name.ts', start: 8, end: 8 },
  ]);
});

test('unquoteGitPath: decodes escapes', () => {
  assert.equal(unquoteGitPath('src/a\\tb.ts'), 'src/a\tb.ts');
  assert.equal(unquoteGitPath('src/quote\\"d.ts'), 'src/quote"d.ts');
  assert.equal(unquoteGitPath('src/back\\\\slash.ts'), 'src/back\\slash.ts');
});

test('mergeSpans: merges overlapping and adjacent spans per file, keeps files apart', () => {
  const spans: Span[] = [
    { path: 'b.ts', start: 1, end: 2 },
    { path: 'a.ts', start: 10, end: 12 },
    { path: 'a.ts', start: 13, end: 14 },
    { path: 'a.ts', start: 1, end: 1 },
    { path: 'b.ts', start: 5, end: 6 },
    { path: 'a.ts', start: 2, end: 3 },
  ];
  assert.deepEqual(mergeSpans(spans), [
    { path: 'a.ts', start: 1, end: 3 },
    { path: 'a.ts', start: 10, end: 14 },
    { path: 'b.ts', start: 1, end: 2 },
    { path: 'b.ts', start: 5, end: 6 },
  ]);
});

test('mergeSpans: a gap of one line is not merged', () => {
  const spans: Span[] = [
    { path: 'a.ts', start: 1, end: 2 },
    { path: 'a.ts', start: 4, end: 5 },
  ];
  assert.deepEqual(mergeSpans(spans), spans);
});

test('buildMutateArgs: builds Stryker syntax sorted by path', () => {
  const spans: Span[] = [
    { path: 'src/b.ts', start: 5, end: 5 },
    { path: 'src/a.ts', start: 3, end: 3 },
    { path: 'src/a.ts', start: 1, end: 2 },
  ];
  assert.equal(buildMutateArgs(spans), 'src/a.ts:1-3,src/b.ts:5-5');
  assert.equal(buildMutateArgs([]), '');
});

test('isMutablePath: only TypeScript/JavaScript extensions', () => {
  assert.equal(isMutablePath('src/a.ts'), true);
  assert.equal(isMutablePath('src/a.tsx'), true);
  assert.equal(isMutablePath('src/a.mjs'), true);
  assert.equal(isMutablePath('src/a.py'), false);
  assert.equal(isMutablePath('README.md'), false);
});

test('filterSpans: default excludes drop tests, declarations and build output', () => {
  const raw: Span[] = [
    { path: 'src/pricing.ts', start: 5, end: 6 },
    { path: 'src/pricing.test.ts', start: 1, end: 4 },
    { path: 'src/types.d.ts', start: 2, end: 2 },
    { path: 'dist/bundle.js', start: 1, end: 100 },
    { path: 'docs/readme.md', start: 1, end: 2 },
  ];
  const filtered = filterSpans(raw);
  assert.deepEqual(filtered.spans, [{ path: 'src/pricing.ts', start: 5, end: 6 }]);
  assert.deepEqual(
    filtered.skippedFiles.map((entry) => entry.path).sort(),
    ['dist/bundle.js', 'docs/readme.md', 'src/pricing.test.ts', 'src/types.d.ts'],
  );
});

test('filterSpans: include and exclude patterns, and ! negation', () => {
  const raw: Span[] = [
    { path: 'services/api/handler.ts', start: 1, end: 2 },
    { path: 'services/web/page.ts', start: 3, end: 4 },
    { path: 'services/api/legacy.ts', start: 5, end: 6 },
  ];
  const filtered = filterSpans(raw, { include: ['services/api/**', '!**/legacy.ts'] });
  assert.deepEqual(filtered.files, ['services/api/handler.ts']);
});

test('formatSpan: single line ranges', () => {
  assert.equal(formatSpan({ path: 'a.ts', start: 4, end: 4 }), 'a.ts:4');
  assert.equal(formatSpan({ path: 'a.ts', start: 4, end: 6 }), 'a.ts:4-6');
});

test('changedSpans: real repository, diff against the previous commit', () => {
  const repo = createRepo(
    {
      'src/pricing.ts': 'export function fee() {\n  return 5;\n}\n',
      'src/pricing.test.ts': 'import "./pricing";\n',
      'docs/readme.md': '# docs\n',
    },
    {
      'src/pricing.ts': 'export function fee() {\n  const base = 5;\n  return base;\n}\n',
      'src/pricing.test.ts': 'import "./pricing";\n// new test\n',
      'docs/readme.md': '# docs\n\nmore\n',
    },
  );

  const outcome = changedSpans({ cwd: repo.dir, base: 'HEAD~1', head: 'HEAD' });
  assert.equal(outcome.rangeMode, 'three-dot');
  assert.deepEqual(outcome.files, ['src/pricing.ts']);
  assert.equal(outcome.spans[0].path, 'src/pricing.ts');
  assert.equal(formatSpan(outcome.spans[0]), 'src/pricing.ts:2-3');
  assert.deepEqual(outcome.changedPaths, ['docs/readme.md', 'src/pricing.test.ts', 'src/pricing.ts']);
  assert.equal(outcome.skippedFiles.length, 2);
  assert.equal(outcome.totalChangedLines, 2);
});

test('changedSpans: unknown base ref fails with an actionable error', () => {
  const repo = createRepo({ 'src/a.ts': 'export const a = 1;\n' }, { 'src/a.ts': 'export const a = 2;\n' });
  assert.throws(
    () => changedSpans({ cwd: repo.dir, base: 'origin/does-not-exist', head: 'HEAD' }),
    (error: unknown) => {
      assert.ok(error instanceof MutantGateError);
      assert.equal(error.code, 'MG_E_GIT');
      assert.match(error.hint ?? '', /fetch-depth|git fetch/);
      return true;
    },
  );
});

test('changedSpans: shallow clone without a merge base explains fetch-depth', () => {
  const calls: string[][] = [];
  const fakeGit: GitRunner = (args) => {
    calls.push(args);
    const joined = args.join(' ');
    if (joined.startsWith('rev-parse --is-inside-work-tree')) return { stdout: 'true\n', stderr: '', status: 0 };
    if (joined.startsWith('rev-parse --is-shallow-repository')) return { stdout: 'true\n', stderr: '', status: 0 };
    if (joined.startsWith('rev-parse --verify')) return { stdout: 'aaaaaaaaaaaaaaaa\n', stderr: '', status: 0 };
    if (joined.startsWith('merge-base')) return { stdout: '', stderr: '', status: 1 };
    return { stdout: '', stderr: '', status: 0 };
  };

  assert.throws(
    () => changedSpans({ cwd: '/tmp', base: 'origin/main', head: 'HEAD', git: fakeGit }),
    (error: unknown) => {
      assert.ok(error instanceof MutantGateError);
      assert.equal(error.code, 'MG_E_SHALLOW');
      assert.match(error.hint ?? '', /fetch-depth: 0/);
      return true;
    },
  );
  assert.ok(calls.length >= 3);
});

test('changedSpans: falsy merge base falls back to a two-dot diff with a warning', () => {
  const diffText = ['diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -3 +3,2 @@', '+x', '+y'].join('\n');
  const fakeGit: GitRunner = (args) => {
    const joined = args.join(' ');
    if (joined.startsWith('rev-parse --is-inside-work-tree')) return { stdout: 'true\n', stderr: '', status: 0 };
    if (joined.startsWith('rev-parse --is-shallow-repository')) return { stdout: 'false\n', stderr: '', status: 0 };
    if (joined.startsWith('rev-parse --verify')) return { stdout: 'aaaaaaaaaaaaaaaa\n', stderr: '', status: 0 };
    if (joined.startsWith('merge-base')) return { stdout: '', stderr: '', status: 1 };
    if (joined.startsWith('diff')) {
      const hasThreeDot = joined.includes('...');
      assert.equal(hasThreeDot, false, 'fallback must use a two-dot range');
      return { stdout: diffText, stderr: '', status: 0 };
    }
    return { stdout: '', stderr: '', status: 1 };
  };

  const outcome = changedSpans({ cwd: '/tmp', base: 'HEAD~1', head: 'HEAD', git: fakeGit });
  assert.equal(outcome.rangeMode, 'two-dot');
  assert.match(outcome.warnings.join(' '), /two-dot/);
  assert.deepEqual(outcome.spans, [{ path: 'src/a.ts', start: 3, end: 4 }]);
});

test('changedSpans: main/master guess only for default-looking refs', () => {
  const seen: string[] = [];
  const fakeGit: GitRunner = (args) => {
    const joined = args.join(' ');
    if (joined.startsWith('rev-parse --is-inside-work-tree')) return { stdout: 'true\n', stderr: '', status: 0 };
    if (joined.startsWith('rev-parse --is-shallow-repository')) return { stdout: 'false\n', stderr: '', status: 0 };
    if (joined.startsWith('rev-parse --verify')) {
      seen.push(joined);
      if (joined.includes('origin/master')) return { stdout: 'bbbbbbbbbbbbbbbb\n', stderr: '', status: 0 };
      if (joined.includes('origin/main')) return { stdout: '', stderr: '', status: 1 };
      return { stdout: 'aaaaaaaaaaaaaaaa\n', stderr: '', status: 0 };
    }
    if (joined.startsWith('merge-base')) return { stdout: 'cccccccccccccccc\n', stderr: '', status: 0 };
    if (joined.startsWith('diff')) return { stdout: '', stderr: '', status: 0 };
    return { stdout: '', stderr: '', status: 1 };
  };

  const outcome = changedSpans({ cwd: '/tmp', base: 'origin/main', head: 'HEAD', git: fakeGit });
  assert.equal(outcome.baseSha, 'bbbbbbbbbbbbbbbb');
  assert.match(outcome.warnings.join(' '), /origin\/master/);
  assert.ok(seen.some((line) => line.includes('origin/master')));
});
