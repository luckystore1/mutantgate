"use strict";
/** Minimal GitHub REST client for the PR comment (no dependencies, injectable fetch). */
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseRepository = parseRepository;
exports.readPullRequestNumber = readPullRequestNumber;
exports.upsertComment = upsertComment;
const node_fs_1 = require("node:fs");
const errors_1 = require("./errors");
function parseRepository(value) {
    if (!value)
        return undefined;
    const match = /^([^/\s]+)\/([^/\s]+)$/.exec(value.trim());
    if (!match)
        return undefined;
    return { owner: match[1], repo: match[2] };
}
/** Pull request number from --pr, the GitHub event payload, or GITHUB_REF. */
function readPullRequestNumber(env, explicit) {
    if (explicit !== undefined && Number.isFinite(explicit))
        return explicit;
    const ref = env.GITHUB_REF ?? '';
    const refMatch = /^refs\/pull\/(\d+)\//.exec(ref);
    if (refMatch)
        return Number(refMatch[1]);
    const eventPath = env.GITHUB_EVENT_PATH;
    if (!eventPath)
        return undefined;
    try {
        const payload = JSON.parse((0, node_fs_1.readFileSync)(eventPath, 'utf8'));
        return payload.pull_request?.number ?? payload.issue?.number ?? payload.number;
    }
    catch {
        return undefined;
    }
}
async function githubRequest(fetchImpl, url, token, init = {}) {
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
function fail(status, url, text) {
    const detail = text.slice(0, 400);
    let hint;
    if (status === 401 || status === 403) {
        hint = 'The token cannot write pull request comments. Add `permissions: pull-requests: write` (or issues: write) to the workflow job.';
    }
    else if (status === 404) {
        hint = 'Check that the pull request exists and the token can see the repository.';
    }
    return new errors_1.MutantGateError('MG_E_NETWORK', `GitHub API ${url} returned HTTP ${status}: ${detail}`, { hint });
}
/** Creates or updates the single MutantGate comment; never posts duplicates. */
async function upsertComment(options) {
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    if (typeof fetchImpl !== 'function') {
        throw new errors_1.MutantGateError('MG_E_NETWORK', 'No fetch implementation available; cannot post the PR comment.');
    }
    if (!options.token) {
        throw new errors_1.MutantGateError('MG_E_USAGE', 'A GitHub token is required to post the PR comment.', {
            hint: 'Pass github-token, or set comment: false. Needs pull-requests: write.',
        });
    }
    const apiUrl = (options.apiUrl ?? 'https://api.github.com').replace(/\/$/, '');
    const marker = options.marker ?? '<!-- mutantgate:comment -->';
    const base = `${apiUrl}/repos/${options.repo.owner}/${options.repo.repo}/issues/${options.issueNumber}/comments`;
    let existing;
    for (let page = 1; page <= 3 && !existing; page += 1) {
        const { status, text } = await githubRequest(fetchImpl, `${base}?per_page=100&page=${page}`, options.token);
        if (status !== 200)
            throw fail(status, base, text);
        let comments = [];
        try {
            comments = JSON.parse(text);
        }
        catch {
            throw new errors_1.MutantGateError('MG_E_NETWORK', 'GitHub returned a comment list that is not JSON.');
        }
        existing = comments.find((comment) => typeof comment.body === 'string' && comment.body.includes(marker));
        if (comments.length < 100)
            break;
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
        if (status !== 200)
            throw fail(status, url, text);
        const updated = JSON.parse(text);
        options.logger?.debug('comment: updated');
        return { action: 'updated', url: updated.html_url };
    }
    const { status, text } = await githubRequest(fetchImpl, base, options.token, {
        method: 'POST',
        body: JSON.stringify({ body: options.body }),
    });
    if (status !== 201)
        throw fail(status, base, text);
    const created = JSON.parse(text);
    options.logger?.debug('comment: created');
    return { action: 'created', url: created.html_url };
}
