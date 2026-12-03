/** Test helpers: temp git repositories, license minting, isolated environments. */

import { execFileSync } from 'node:child_process';
import { createPrivateKey, sign } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildSigningInput, type OfflineLicensePayload } from '../src/license-key';

export const FIXTURES = join(__dirname, '..', '..', 'tests', 'fixtures');
export const TEST_PUBLIC_PEM = readFileSync(join(FIXTURES, 'license', 'ed25519-public.pem'), 'utf8');
export const TEST_PRIVATE_PEM = readFileSync(join(FIXTURES, 'license', 'ed25519-private.pem'), 'utf8');

export function fixture(...parts: string[]): string {
  return join(FIXTURES, ...parts);
}

export function tmpDir(prefix = 'mg-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function writeFiles(root: string, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    const absolute = join(root, path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content, 'utf8');
  }
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.email=test@mutantgate.dev', '-c', 'user.name=MutantGate Test', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8' },
  );
}

export interface TempRepo {
  dir: string;
  base: string;
  head: string;
}

/** Creates commits: base (initial files) then head (changes applied on top). */
export function createRepo(initial: Record<string, string>, changes: Record<string, string> = {}): TempRepo {
  const dir = tmpDir('mg-repo-');
  git(dir, 'init', '--quiet', '--initial-branch=main');
  git(dir, 'config', 'commit.gpgsign', 'false');
  writeFiles(dir, initial);
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '-m', 'base');
  const base = git(dir, 'rev-parse', 'HEAD').trim();

  writeFiles(dir, changes);
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '--allow-empty', '-m', 'change');
  const head = git(dir, 'rev-parse', 'HEAD').trim();

  return { dir, base, head };
}

export function mintOfflineLicense(payload: OfflineLicensePayload): string {
  const { token, signingInput } = buildSigningInput(payload);
  const signature = sign(null, signingInput, createPrivateKey(TEST_PRIVATE_PEM)).toString('base64url');
  return `${token}.${signature}`;
}

/** A minimal environment without GITHUB_* or MUTANTGATE_* leakage between tests. */
export function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? tmpdir(),
    TMPDIR: process.env.TMPDIR ?? tmpdir(),
    LANG: 'C.UTF-8',
  };
  return { ...env, ...extra };
}

export function futureDate(days: number): string {
  return new Date(Date.now() + days * 24 * 3600 * 1000).toISOString();
}
