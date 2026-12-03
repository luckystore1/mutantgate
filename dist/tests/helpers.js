"use strict";
/** Test helpers: temp git repositories, license minting, isolated environments. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.TEST_PRIVATE_PEM = exports.TEST_PUBLIC_PEM = exports.FIXTURES = void 0;
exports.fixture = fixture;
exports.tmpDir = tmpDir;
exports.writeFiles = writeFiles;
exports.git = git;
exports.createRepo = createRepo;
exports.mintOfflineLicense = mintOfflineLicense;
exports.cleanEnv = cleanEnv;
exports.futureDate = futureDate;
const node_child_process_1 = require("node:child_process");
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const node_os_1 = require("node:os");
const node_path_1 = require("node:path");
const license_key_1 = require("../src/license-key");
exports.FIXTURES = (0, node_path_1.join)(__dirname, '..', '..', 'tests', 'fixtures');
exports.TEST_PUBLIC_PEM = (0, node_fs_1.readFileSync)((0, node_path_1.join)(exports.FIXTURES, 'license', 'ed25519-public.pem'), 'utf8');
exports.TEST_PRIVATE_PEM = (0, node_fs_1.readFileSync)((0, node_path_1.join)(exports.FIXTURES, 'license', 'ed25519-private.pem'), 'utf8');
function fixture(...parts) {
    return (0, node_path_1.join)(exports.FIXTURES, ...parts);
}
function tmpDir(prefix = 'mg-') {
    return (0, node_fs_1.mkdtempSync)((0, node_path_1.join)((0, node_os_1.tmpdir)(), prefix));
}
function writeFiles(root, files) {
    for (const [path, content] of Object.entries(files)) {
        const absolute = (0, node_path_1.join)(root, path);
        (0, node_fs_1.mkdirSync)((0, node_path_1.dirname)(absolute), { recursive: true });
        (0, node_fs_1.writeFileSync)(absolute, content, 'utf8');
    }
}
function git(cwd, ...args) {
    return (0, node_child_process_1.execFileSync)('git', ['-c', 'user.email=test@mutantgate.dev', '-c', 'user.name=MutantGate Test', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
}
/** Creates commits: base (initial files) then head (changes applied on top). */
function createRepo(initial, changes = {}) {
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
function mintOfflineLicense(payload) {
    const { token, signingInput } = (0, license_key_1.buildSigningInput)(payload);
    const signature = (0, node_crypto_1.sign)(null, signingInput, (0, node_crypto_1.createPrivateKey)(exports.TEST_PRIVATE_PEM)).toString('base64url');
    return `${token}.${signature}`;
}
/** A minimal environment without GITHUB_* or MUTANTGATE_* leakage between tests. */
function cleanEnv(extra = {}) {
    const env = {
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? (0, node_os_1.tmpdir)(),
        TMPDIR: process.env.TMPDIR ?? (0, node_os_1.tmpdir)(),
        LANG: 'C.UTF-8',
    };
    return { ...env, ...extra };
}
function futureDate(days) {
    return new Date(Date.now() + days * 24 * 3600 * 1000).toISOString();
}
