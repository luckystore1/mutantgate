/**
 * Git diff → changed line spans.
 *
 * The only thing we need from git is: "which lines of which files exist in the
 * head revision but not in the merge base". `git diff -U0` gives exactly that
 * as hunk headers, and hunk headers are cheap to parse and stable across git
 * versions (unlike --numstat or --word-diff output).
 *
 * Edge cases this module handles explicitly:
 *  - shallow clones (no merge base available) → actionable error instead of a
 *    silently empty or whole-repository score
 *  - deleted files (`--diff-filter=d` and `+++ /dev/null`)
 *  - quoted / non-ASCII paths (we run git with `-c core.quotepath=false` and
 *    still decode C-style quoted paths for older setups)
 *  - hunks that only delete lines (`+start,0`) → no new lines, no span
 *  - binary diffs → no hunks
 */

import { spawnSync } from 'node:child_process';
import { MutantGateError } from './errors';
import { normalizePath, pathSelected } from './glob';
import type { Logger } from './log';
import { mergeSpans } from './mutate';
import type { Span } from './types';

export interface GitResult {
  stdout: string;
  stderr: string;
  status: number;
}

export type GitRunner = (args: string[], cwd: string) => GitResult;

export const defaultGitRunner: GitRunner = (args, cwd) => {
  const result = spawnSync('git', ['-c', 'core.quotepath=false', ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) {
    throw new MutantGateError('MG_E_GIT', `git ${args.join(' ')} could not run: ${result.error.message}`, {
      hint: 'MutantGate needs git on PATH and a git checkout (actions/checkout).',
      cause: result.error,
    });
  }
  return {
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    status: result.status ?? 1,
  };
};

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

/** Decode a git C-style quoted path ("src/\355\213\260.ts" or "src/a b.ts"). */
export function unquoteGitPath(quoted: string): string {
  const bytes: number[] = [];
  const pushLiteral = (text: string): void => {
    bytes.push(...Buffer.from(text, 'utf8'));
  };

  for (let i = 0; i < quoted.length; i += 1) {
    const char = quoted[i];
    if (char !== '\\') {
      pushLiteral(char);
      continue;
    }
    const next = quoted[i + 1];
    if (next === undefined) break;
    i += 1;
    switch (next) {
      case 'n':
        bytes.push(0x0a);
        break;
      case 't':
        bytes.push(0x09);
        break;
      case 'r':
        bytes.push(0x0d);
        break;
      case '"':
        bytes.push(0x22);
        break;
      case '\\':
        bytes.push(0x5c);
        break;
      case 'a':
        bytes.push(0x07);
        break;
      case 'b':
        bytes.push(0x08);
        break;
      case 'f':
        bytes.push(0x0c);
        break;
      case 'v':
        bytes.push(0x0b);
        break;
      default: {
        // Octal escape: \NNN, one UTF-8 byte each.
        if (/[0-7]/.test(next)) {
          const octal = quoted.slice(i, i + 3);
          if (/^[0-7]{3}$/.test(octal)) {
            bytes.push(parseInt(octal, 8));
            i += 2;
            break;
          }
        }
        pushLiteral(next);
      }
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function parseHeaderPath(line: string, prefixLength: number): string | null {
  let rest = line.slice(prefixLength).trimEnd();
  if (rest === '/dev/null') return null;
  if (rest.startsWith('"')) rest = unquoteGitPath(rest.replace(/^"|"$/g, ''));
  if (rest.startsWith('b/')) rest = rest.slice(2);
  else if (rest.startsWith('a/')) rest = rest.slice(2);
  return normalizePath(rest);
}

/**
 * Parses `git diff -U0` output into spans of added/modified lines, one span per
 * hunk (they are merged per file later).
 */
export function parseDiff(diffText: string): Span[] {
  const spans: Span[] = [];
  let currentPath: string | null = null;

  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      currentPath = null;
      continue;
    }
    if (line.startsWith('+++ ')) {
      currentPath = parseHeaderPath(line, 4);
      continue;
    }
    if (line.startsWith('--- ')) continue;
    if (currentPath === null) continue;
    const match = HUNK_HEADER.exec(line);
    if (!match) continue;
    const start = Number(match[1]);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    if (count <= 0) continue;
    spans.push({ path: currentPath, start, end: start + count - 1 });
  }

  return spans;
}

export const DEFAULT_MUTABLE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
];

/** Files that are almost never worth mutating inside a PR gate. */
export const DEFAULT_EXCLUDES = [
  '**/*.test.*',
  '**/*.spec.*',
  '**/__tests__/**',
  '**/__mocks__/**',
  '**/__fixtures__/**',
  '**/fixtures/**',
  '**/dist/**',
  '**/build/**',
  '**/out/**',
  '**/coverage/**',
  '**/node_modules/**',
  '**/*.d.ts',
  '**/*.generated.*',
  '**/*.min.js',
];

export interface DiffRequest {
  cwd: string;
  base: string;
  head?: string;
  include?: string[];
  exclude?: string[];
  useDefaultExcludes?: boolean;
  extensions?: string[];
  git?: GitRunner;
  logger?: Logger;
}

export interface DiffOutcome {
  spans: Span[];
  files: string[];
  warnings: string[];
  rangeMode: 'three-dot' | 'two-dot';
  baseSha: string;
  headSha: string;
  shallow: boolean;
  totalChangedLines: number;
  skippedFiles: { path: string; reason: string }[];
  /** Every file git reported a hunk for, before filtering. */
  changedPaths: string[];
  /** Unfiltered spans, so a config profile can re-filter without another git call. */
  rawSpans: Span[];
}

export interface FilterRequest {
  include?: string[];
  exclude?: string[];
  useDefaultExcludes?: boolean;
  extensions?: string[];
}

export interface FilterOutcome {
  spans: Span[];
  files: string[];
  skippedFiles: { path: string; reason: string }[];
  totalChangedLines: number;
}

/** Applies extension, default-exclude, include and exclude rules to raw spans. */
export function filterSpans(rawSpans: readonly Span[], request: FilterRequest = {}): FilterOutcome {
  const extensions = request.extensions ?? DEFAULT_MUTABLE_EXTENSIONS;
  const exclude = [
    ...(request.useDefaultExcludes === false ? [] : DEFAULT_EXCLUDES),
    ...(request.exclude ?? []),
  ];
  const include = request.include ?? [];
  const changedPaths = [...new Set(rawSpans.map((span) => span.path))].sort();
  const skippedFiles: { path: string; reason: string }[] = [];
  const kept: Span[] = [];

  for (const path of changedPaths) {
    if (!isMutablePath(path, extensions)) {
      skippedFiles.push({ path, reason: 'not a mutable source file' });
      continue;
    }
    if (!pathSelected(path, { include, exclude })) {
      skippedFiles.push({ path, reason: 'excluded by pattern' });
      continue;
    }
    kept.push(...rawSpans.filter((span) => span.path === path));
  }

  const spans = mergeSpans(kept);
  return {
    spans,
    files: [...new Set(spans.map((span) => span.path))].sort(),
    skippedFiles,
    totalChangedLines: spans.reduce((sum, span) => sum + (span.end - span.start + 1), 0),
  };
}

function gitOrThrow(git: GitRunner, args: string[], cwd: string): string {
  const result = git(args, cwd);
  if (result.status !== 0) {
    throw new MutantGateError('MG_E_GIT', `git ${args.join(' ')} failed: ${result.stderr.trim() || `exit ${result.status}`}`);
  }
  return result.stdout;
}

function resolveCommit(git: GitRunner, cwd: string, ref: string): string | null {
  const result = git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], cwd);
  if (result.status !== 0) return null;
  return result.stdout.trim() || null;
}

function isShallow(git: GitRunner, cwd: string): boolean {
  const result = git(['rev-parse', '--is-shallow-repository'], cwd);
  return result.status === 0 && result.stdout.trim() === 'true';
}

export function isMutablePath(filePath: string, extensionList: readonly string[] = DEFAULT_MUTABLE_EXTENSIONS): boolean {
  const lower = filePath.toLowerCase();
  return extensionList.some((extension) => lower.endsWith(extension));
}

/**
 * Returns the spans of the head revision that changed since the merge base of
 * base and head, filtered down to mutable source files.
 */
export function changedSpans(request: DiffRequest): DiffOutcome {
  const git = request.git ?? defaultGitRunner;
  const head = request.head ?? 'HEAD';
  const warnings: string[] = [];

  const insideWorkTree = git(['rev-parse', '--is-inside-work-tree'], request.cwd);
  if (insideWorkTree.status !== 0 || insideWorkTree.stdout.trim() !== 'true') {
    throw new MutantGateError('MG_E_GIT', `${request.cwd} is not inside a git work tree.`, {
      hint: 'Run MutantGate in a checkout (actions/checkout) or point --cwd / working-directory at the repository root.',
    });
  }

  const headSha = resolveCommit(git, request.cwd, head);
  if (!headSha) {
    throw new MutantGateError('MG_E_GIT', `Cannot resolve head ref "${head}".`, {
      hint: 'Pass --head explicitly (usually HEAD) and make sure the checkout is not empty.',
    });
  }

  const shallow = isShallow(git, request.cwd);
  let baseSha = resolveCommit(git, request.cwd, request.base);
  let rangeMode: 'three-dot' | 'two-dot' = 'three-dot';
  let rangeArgs: string[];

  if (!baseSha) {
    const remoteName = request.base.includes('/') ? request.base : `origin/${request.base}`;
    // Only guess between main/master when the ref we are missing is itself the
    // default we chose. An explicit but unknown branch must fail loudly: scoring
    // against the wrong base branch produces a confident, wrong number.
    const defaultLike = ['origin/main', 'origin/master', 'main', 'master'].includes(request.base);
    const candidates = (defaultLike ? ['origin/main', 'origin/master', 'main', 'master'] : [remoteName]).filter(
      (value, index, all) => all.indexOf(value) === index && value !== request.base,
    );
    let resolved: { ref: string; sha: string } | undefined;
    for (const candidate of candidates) {
      const sha = resolveCommit(git, request.cwd, candidate);
      if (sha) {
        resolved = { ref: candidate, sha };
        break;
      }
    }
    if (!resolved) {
      throw new MutantGateError('MG_E_GIT', `Base ref "${request.base}" does not exist in this checkout.`, {
        hint: shallow
          ? `This is a shallow clone, so "${remoteName}" is missing. Use actions/checkout with fetch-depth: 0, or pass --base <sha>.`
          : `Fetch the base branch first (git fetch origin ${request.base}) or pass --base <sha>.`,
      });
    }
    baseSha = resolved.sha;
    warnings.push(`Base ref "${request.base}" not found; using "${resolved.ref}" (${short(resolved.sha)}).`);
  }

  const mergeBaseResult = git(['merge-base', baseSha, headSha], request.cwd);
  if (mergeBaseResult.status !== 0 || !mergeBaseResult.stdout.trim()) {
    if (shallow) {
      throw new MutantGateError(
        'MG_E_SHALLOW',
        `Cannot compute the merge base between ${short(baseSha)} and ${short(headSha)} in a shallow clone.`,
        {
          hint: 'Use actions/checkout with fetch-depth: 0 so the diff is computed against the real base branch, or pass --base <sha> from the event payload.',
        },
      );
    }
    warnings.push('No merge base found; falling back to a two-dot diff (git diff base head).');
    rangeMode = 'two-dot';
    rangeArgs = [baseSha, headSha];
  } else {
    rangeArgs = [`${baseSha}...${headSha}`];
  }

  const diffText = gitOrThrow(
    git,
    ['diff', '--unified=0', '--no-color', '--no-ext-diff', '--diff-filter=d', ...rangeArgs],
    request.cwd,
  );

  const rawSpans = parseDiff(diffText);
  const filtered = filterSpans(rawSpans, {
    include: request.include,
    exclude: request.exclude,
    useDefaultExcludes: request.useDefaultExcludes,
    extensions: request.extensions,
  });

  for (const skipped of filtered.skippedFiles) {
    request.logger?.debug(`skipped ${skipped.path}: ${skipped.reason}`);
  }

  return {
    spans: filtered.spans,
    files: filtered.files,
    warnings,
    rangeMode,
    baseSha,
    headSha,
    shallow,
    totalChangedLines: filtered.totalChangedLines,
    skippedFiles: filtered.skippedFiles,
    changedPaths: [...new Set(rawSpans.map((span) => span.path))].sort(),
    rawSpans,
  };
}

function short(sha: string): string {
  return sha.slice(0, 8);
}

export function formatSpan(span: Span): string {
  return span.start === span.end ? `${span.path}:${span.start}` : `${span.path}:${span.start}-${span.end}`;
}
