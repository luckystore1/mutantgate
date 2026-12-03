"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_test_1 = require("node:test");
const errors_1 = require("../src/errors");
const github_1 = require("../src/github");
const helpers_1 = require("./helpers");
function fakeGitHub(initial = []) {
    const comments = [...initial];
    const calls = [];
    const fetchImpl = async (url, init) => {
        const method = init?.method ?? 'GET';
        calls.push({ method, url, body: init?.body });
        const respond = (status, payload) => ({
            ok: status < 300,
            status,
            text: async () => JSON.stringify(payload),
        });
        if (method === 'GET')
            return respond(200, comments);
        if (method === 'POST') {
            const body = JSON.parse(init?.body ?? '{}');
            const created = { id: 99, body: body.body ?? '', html_url: 'https://github.com/acme/app/pull/7#issuecomment-99' };
            comments.push(created);
            return respond(201, created);
        }
        if (method === 'PATCH') {
            const body = JSON.parse(init?.body ?? '{}');
            const id = Number(url.split('/').pop());
            const target = comments.find((comment) => comment.id === id);
            if (target)
                target.body = body.body ?? '';
            return respond(200, target ?? { id, body: body.body ?? '', html_url: 'https://github.com/acme/app/pull/7#issuecomment-x' });
        }
        return respond(500, {});
    };
    return { fetchImpl, calls, comments };
}
(0, node_test_1.test)('github: parseRepository accepts owner/repo only', () => {
    strict_1.default.deepEqual((0, github_1.parseRepository)('acme/app'), { owner: 'acme', repo: 'app' });
    strict_1.default.equal((0, github_1.parseRepository)('acme'), undefined);
    strict_1.default.equal((0, github_1.parseRepository)('https://github.com/acme/app'), undefined);
    strict_1.default.equal((0, github_1.parseRepository)(undefined), undefined);
});
(0, node_test_1.test)('github: pull request number comes from --pr, GITHUB_REF or the event payload', () => {
    strict_1.default.equal((0, github_1.readPullRequestNumber)({ GITHUB_REF: 'refs/pull/42/merge' }), 42);
    strict_1.default.equal((0, github_1.readPullRequestNumber)({ GITHUB_REF: 'refs/pull/42/merge' }, 7), 7);
    const dir = (0, helpers_1.tmpDir)();
    const eventPath = (0, node_path_1.join)(dir, 'event.json');
    (0, node_fs_1.writeFileSync)(eventPath, JSON.stringify({ pull_request: { number: 13 } }), 'utf8');
    strict_1.default.equal((0, github_1.readPullRequestNumber)({ GITHUB_EVENT_PATH: eventPath }), 13);
    strict_1.default.equal((0, github_1.readPullRequestNumber)({ GITHUB_EVENT_PATH: (0, node_path_1.join)(dir, 'missing.json') }), undefined);
});
(0, node_test_1.test)('github: a new comment is created when none exists', async () => {
    const gh = fakeGitHub();
    const result = await (0, github_1.upsertComment)({
        token: 't',
        repo: { owner: 'acme', repo: 'app' },
        issueNumber: 7,
        body: '<!-- mutantgate:comment -->\n### hello',
        fetchImpl: gh.fetchImpl,
    });
    strict_1.default.equal(result.action, 'created');
    strict_1.default.match(result.url ?? '', /issuecomment-99/);
    strict_1.default.equal(gh.calls[0].method, 'GET');
    strict_1.default.equal(gh.calls[1].method, 'POST');
});
(0, node_test_1.test)('github: an existing MutantGate comment is updated, not duplicated', async () => {
    const gh = fakeGitHub([{ id: 5, body: '<!-- mutantgate:comment -->\nold', html_url: 'u5' }]);
    const result = await (0, github_1.upsertComment)({
        token: 't',
        repo: { owner: 'acme', repo: 'app' },
        issueNumber: 7,
        body: '<!-- mutantgate:comment -->\nnew',
        fetchImpl: gh.fetchImpl,
    });
    strict_1.default.equal(result.action, 'updated');
    strict_1.default.equal(gh.comments.length, 1);
    strict_1.default.match(gh.comments[0].body, /new/);
    strict_1.default.equal(gh.calls.some((call) => call.method === 'POST'), false);
});
(0, node_test_1.test)('github: an identical comment is left untouched', async () => {
    const body = '<!-- mutantgate:comment -->\nsame';
    const gh = fakeGitHub([{ id: 5, body, html_url: 'u5' }]);
    const result = await (0, github_1.upsertComment)({
        token: 't',
        repo: { owner: 'acme', repo: 'app' },
        issueNumber: 7,
        body,
        fetchImpl: gh.fetchImpl,
    });
    strict_1.default.equal(result.action, 'unchanged');
    strict_1.default.equal(gh.calls.length, 1);
});
(0, node_test_1.test)('github: a permission error explains the required scope', async () => {
    const fetchImpl = async () => ({ ok: false, status: 403, text: async () => '{"message":"Resource not accessible"}' });
    await strict_1.default.rejects(() => (0, github_1.upsertComment)({
        token: 't',
        repo: { owner: 'acme', repo: 'app' },
        issueNumber: 7,
        body: 'body',
        fetchImpl,
    }), (error) => {
        strict_1.default.ok(error instanceof errors_1.MutantGateError);
        strict_1.default.equal(error.code, 'MG_E_NETWORK');
        strict_1.default.match(error.hint ?? '', /pull-requests: write/);
        return true;
    });
});
(0, node_test_1.test)('github: a missing token is a usage error, not a network call', async () => {
    const gh = fakeGitHub();
    await strict_1.default.rejects(() => (0, github_1.upsertComment)({ token: '', repo: { owner: 'acme', repo: 'app' }, issueNumber: 7, body: 'x', fetchImpl: gh.fetchImpl }), (error) => error.code === 'MG_E_USAGE');
    strict_1.default.equal(gh.calls.length, 0);
});
