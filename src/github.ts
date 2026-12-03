/** Minimal GitHub REST client for the PR comment (no dependencies, injectable fetch). */

import { readFileSync } from 'node:fs';
import { MutantGateError } from './errors';
import type { FetchLike } from './license';
import type { Logger } from './log';

export interface RepoTarget {
  owner: string;
  repo: string;
}

export function parseRepository(value: string | undefined | null): RepoTarget | undefined {
  if (!value) return undefined;
  const match = /^([^/\s]+)\/([^/\s]+)$/.exec(value.trim());
  if (!match) return undefined;
  return { owner: match[1], repo: match[2] };
}

/** Pull request number from --pr, the GitHub event payload, or GITHUB_REF. */
export function readPullRequestNumber(env: NodeJS.ProcessEnv, explicit?: number): number | undefined {
  if (explicit !== undefined && Number.isFinite(explicit)) return explicit;

  const ref = env.GITHUB_REF ?? '';
  const refMatch = /^refs\/pull\/(\d+)\//.exec(ref);
  if (refMatch) return Number(refMatch[1]);

  const eventPath = env.GITHUB_EVENT_PATH;
  if (!eventPath) return undefined;
  try {
    const payload = JSON.parse(readFileSync(eventPath, 'utf8')) as {
      pull_request?: { number?: number };
      issue?: { number?: number };
      number?: number;
    };
    return payload.pull_request?.number ?? payload.issue?.number ?? payload.number;
  } catch {
    return undefined;
  }
}

export interface UpsertCommentOptions {
  token: string;
  repo: RepoTarget;
  issueNumber: number;
  body: string;
  fetchImpl?: FetchLike;
  apiUrl?: string;
  marker?: string;
  logger?: Logger;
}

export interface UpsertCommentResult {
  action: 'created' | 'updated' | 'unchanged';
  url?: string;
}

interface Comment {
  id?: number;
  body?: string;
  html_url?: string;
}

async function githubRequest(
  fetchImpl: FetchLike,
  url: string,
  token: string,
  init: { method?: string; body?: string } = {},
): Promise<{ status: number; text: string }> {
  const response = await fetchImpl(url, {
    method: init.method ?? 'GET',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'content-type': 'application/json',
      'user-agent': 'mutantgate',
    },
    body: init.body,
  });
  const text = await response.text();
  return { status: response.status, text };
}

function fail(status: number, url: string, text: string): MutantGateError {
  const detail = text.slice(0, 400);
  let hint: string | undefined;
  if (status === 401 || status === 403) {
    hint = 'The token cannot write pull request comments. Add `permissions: pull-requests: write` (or issues: write) to the workflow job.';
  } else if (status === 404) {
    hint = 'Check that the pull request exists and the token can see the repository.';
  }
  return new MutantGateError('MG_E_NETWORK', `GitHub API ${url} returned HTTP ${status}: ${detail}`, { hint });
}

/** Creates or updates the single MutantGate comment; never posts duplicates. */
export async function upsertComment(options: UpsertCommentOptions): Promise<UpsertCommentResult> {
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  if (typeof fetchImpl !== 'function') {
    throw new MutantGateError('MG_E_NETWORK', 'No fetch implementation available; cannot post the PR comment.');
  }
  if (!options.token) {
    throw new MutantGateError('MG_E_USAGE', 'A GitHub token is required to post the PR comment.', {
      hint: 'Pass github-token, or set comment: false. Needs pull-requests: write.',
    });
  }

  const apiUrl = (options.apiUrl ?? 'https://api.github.com').replace(/\/$/, '');
  const marker = options.marker ?? '<!-- mutantgate:comment -->';
  const base = `${apiUrl}/repos/${options.repo.owner}/${options.repo.repo}/issues/${options.issueNumber}/comments`;

  let existing: Comment | undefined;
  for (let page = 1; page <= 3 && !existing; page += 1) {
    const { status, text } = await githubRequest(fetchImpl, `${base}?per_page=100&page=${page}`, options.token);
    if (status !== 200) throw fail(status, base, text);
    let comments: Comment[] = [];
    try {
      comments = JSON.parse(text) as Comment[];
    } catch {
      throw new MutantGateError('MG_E_NETWORK', 'GitHub returned a comment list that is not JSON.');
    }
    existing = comments.find((comment) => typeof comment.body === 'string' && comment.body.includes(marker));
    if (comments.length < 100) break;
  }

  if (existing?.id) {
    if (existing.body === options.body) {
      options.logger?.debug('comment: unchanged');
      return { action: 'unchanged', url: existing.html_url };
    }
    const url = `${apiUrl}/repos/${options.repo.owner}/${options.repo.repo}/issues/comments/${existing.id}`;
    const { status, text } = await githubRequest(fetchImpl, url, options.token, {
      method: 'PATCH',
      body: JSON.stringify({ body: options.body }),
    });
    if (status !== 200) throw fail(status, url, text);
    const updated = JSON.parse(text) as Comment;
    options.logger?.debug('comment: updated');
    return { action: 'updated', url: updated.html_url };
  }

  const { status, text } = await githubRequest(fetchImpl, base, options.token, {
    method: 'POST',
    body: JSON.stringify({ body: options.body }),
  });
  if (status !== 201) throw fail(status, base, text);
  const created = JSON.parse(text) as Comment;
  options.logger?.debug('comment: created');
  return { action: 'created', url: created.html_url };
}
