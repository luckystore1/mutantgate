import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { MutantGateError } from '../src/errors';
import { parseRepository, readPullRequestNumber, upsertComment } from '../src/github';
import type { FetchLike } from '../src/license';
import { tmpDir } from './helpers';

interface FakeComment {
  id: number;
  body: string;
  html_url?: string;
}

function fakeGitHub(initial: FakeComment[] = []): {
  fetchImpl: FetchLike;
  calls: { method: string; url: string; body?: string }[];
  comments: FakeComment[];
} {
  const comments = [...initial];
  const calls: { method: string; url: string; body?: string }[] = [];

  const fetchImpl: FetchLike = async (url, init) => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: init?.body });
    const respond = (status: number, payload: unknown) => ({
      ok: status < 300,
      status,
      text: async () => JSON.stringify(payload),
    });

    if (method === 'GET') return respond(200, comments);
    if (method === 'POST') {
      const body = JSON.parse(init?.body ?? '{}') as { body?: string };
      const created = { id: 99, body: body.body ?? '', html_url: 'https://github.com/acme/app/pull/7#issuecomment-99' };
      comments.push(created);
      return respond(201, created);
    }
    if (method === 'PATCH') {
      const body = JSON.parse(init?.body ?? '{}') as { body?: string };
      const id = Number(url.split('/').pop());
      const target = comments.find((comment) => comment.id === id);
      if (target) target.body = body.body ?? '';
      return respond(200, target ?? { id, body: body.body ?? '', html_url: 'https://github.com/acme/app/pull/7#issuecomment-x' });
    }
    return respond(500, {});
  };

  return { fetchImpl, calls, comments };
}

test('github: parseRepository accepts owner/repo only', () => {
  assert.deepEqual(parseRepository('acme/app'), { owner: 'acme', repo: 'app' });
  assert.equal(parseRepository('acme'), undefined);
  assert.equal(parseRepository('https://github.com/acme/app'), undefined);
  assert.equal(parseRepository(undefined), undefined);
});

test('github: pull request number comes from --pr, GITHUB_REF or the event payload', () => {
  assert.equal(readPullRequestNumber({ GITHUB_REF: 'refs/pull/42/merge' }), 42);
  assert.equal(readPullRequestNumber({ GITHUB_REF: 'refs/pull/42/merge' }, 7), 7);

  const dir = tmpDir();
  const eventPath = join(dir, 'event.json');
  writeFileSync(eventPath, JSON.stringify({ pull_request: { number: 13 } }), 'utf8');
  assert.equal(readPullRequestNumber({ GITHUB_EVENT_PATH: eventPath }), 13);
  assert.equal(readPullRequestNumber({ GITHUB_EVENT_PATH: join(dir, 'missing.json') }), undefined);
});

test('github: a new comment is created when none exists', async () => {
  const gh = fakeGitHub();
  const result = await upsertComment({
    token: 't',
    repo: { owner: 'acme', repo: 'app' },
    issueNumber: 7,
    body: '<!-- mutantgate:comment -->\n### hello',
    fetchImpl: gh.fetchImpl,
  });
  assert.equal(result.action, 'created');
  assert.match(result.url ?? '', /issuecomment-99/);
  assert.equal(gh.calls[0].method, 'GET');
  assert.equal(gh.calls[1].method, 'POST');
});

test('github: an existing MutantGate comment is updated, not duplicated', async () => {
  const gh = fakeGitHub([{ id: 5, body: '<!-- mutantgate:comment -->\nold', html_url: 'u5' }]);
  const result = await upsertComment({
    token: 't',
    repo: { owner: 'acme', repo: 'app' },
    issueNumber: 7,
    body: '<!-- mutantgate:comment -->\nnew',
    fetchImpl: gh.fetchImpl,
  });
  assert.equal(result.action, 'updated');
  assert.equal(gh.comments.length, 1);
  assert.match(gh.comments[0].body, /new/);
  assert.equal(gh.calls.some((call) => call.method === 'POST'), false);
});

test('github: an identical comment is left untouched', async () => {
  const body = '<!-- mutantgate:comment -->\nsame';
  const gh = fakeGitHub([{ id: 5, body, html_url: 'u5' }]);
  const result = await upsertComment({
    token: 't',
    repo: { owner: 'acme', repo: 'app' },
    issueNumber: 7,
    body,
    fetchImpl: gh.fetchImpl,
  });
  assert.equal(result.action, 'unchanged');
  assert.equal(gh.calls.length, 1);
});

test('github: a permission error explains the required scope', async () => {
  const fetchImpl: FetchLike = async () => ({ ok: false, status: 403, text: async () => '{"message":"Resource not accessible"}' });
  await assert.rejects(
    () =>
      upsertComment({
        token: 't',
        repo: { owner: 'acme', repo: 'app' },
        issueNumber: 7,
        body: 'body',
        fetchImpl,
      }),
    (error: unknown) => {
      assert.ok(error instanceof MutantGateError);
      assert.equal(error.code, 'MG_E_NETWORK');
      assert.match(error.hint ?? '', /pull-requests: write/);
      return true;
    },
  );
});

test('github: a missing token is a usage error, not a network call', async () => {
  const gh = fakeGitHub();
  await assert.rejects(
    () => upsertComment({ token: '', repo: { owner: 'acme', repo: 'app' }, issueNumber: 7, body: 'x', fetchImpl: gh.fetchImpl }),
    (error: unknown) => (error as MutantGateError).code === 'MG_E_USAGE',
  );
  assert.equal(gh.calls.length, 0);
});
