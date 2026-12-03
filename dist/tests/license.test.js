"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = require("node:test");
const license_1 = require("../src/license");
const license_key_1 = require("../src/license-key");
const errors_1 = require("../src/errors");
const node_crypto_1 = require("node:crypto");
const helpers_1 = require("./helpers");
const license_key_2 = require("../src/license-key");
function mockFetch(responder) {
    const calls = [];
    const fetchImpl = async (url, init) => {
        calls.push({ url, body: init?.body });
        const { status, body } = responder(url, init);
        return {
            ok: status >= 200 && status < 300,
            status,
            text: async () => (body === undefined ? '' : JSON.stringify(body)),
            json: async () => body,
        };
    };
    return { fetchImpl, calls };
}
const GRANTED = {
    id: 'lic_123',
    status: 'granted',
    organization_id: 'org_abc',
    benefits: [{ id: 'ben_solo', name: 'Solo Pro' }],
    expires_at: null,
};
(0, node_test_1.test)('license: the Polar endpoint matches the documented API path', () => {
    strict_1.default.equal(license_1.DEFAULT_POLAR_VALIDATE_URL, 'https://api.polar.sh/v1/customers/license-keys/validate');
    strict_1.default.match(license_1.POLAR_PORTAL_VALIDATE_URL, /customer-portal/);
});
(0, node_test_1.test)('offline license: a signed token verifies and carries the plan', () => {
    const token = (0, helpers_1.mintOfflineLicense)({ v: 1, plan: 'team', exp: (0, helpers_1.futureDate)(30), org: 'org_abc' });
    strict_1.default.equal((0, license_key_1.isOfflineLicenseKey)(token), true);
    const payload = (0, license_key_1.verifyOfflineLicense)(token, { publicKeyPem: helpers_1.TEST_PUBLIC_PEM, organizationId: 'org_abc' });
    strict_1.default.equal(payload.plan, 'team');
});
(0, node_test_1.test)('offline license: an expired token is rejected', () => {
    const token = (0, helpers_1.mintOfflineLicense)({ v: 1, plan: 'solo', exp: (0, helpers_1.futureDate)(-1) });
    strict_1.default.throws(() => (0, license_key_1.verifyOfflineLicense)(token, { publicKeyPem: helpers_1.TEST_PUBLIC_PEM }), (error) => {
        strict_1.default.ok(error instanceof errors_1.MutantGateError);
        strict_1.default.equal(error.code, 'MG_E_LICENSE');
        strict_1.default.match(error.message, /expired/);
        return true;
    });
});
(0, node_test_1.test)('offline license: editing the payload breaks the signature', () => {
    const token = (0, helpers_1.mintOfflineLicense)({ v: 1, plan: 'solo', exp: (0, helpers_1.futureDate)(1) });
    const [prefix, , signature] = token.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ v: 1, plan: 'self-hosted', exp: (0, helpers_1.futureDate)(3650) }), 'utf8').toString('base64url');
    strict_1.default.throws(() => (0, license_key_1.verifyOfflineLicense)(`${prefix}.${forgedPayload}.${signature}`, { publicKeyPem: helpers_1.TEST_PUBLIC_PEM }), (error) => /signature/.test(error.message));
});
(0, node_test_1.test)('offline license: organization mismatch and malformed tokens are rejected', () => {
    const token = (0, helpers_1.mintOfflineLicense)({ v: 1, plan: 'solo', exp: (0, helpers_1.futureDate)(1), org: 'org_abc' });
    strict_1.default.throws(() => (0, license_key_1.verifyOfflineLicense)(token, { publicKeyPem: helpers_1.TEST_PUBLIC_PEM, organizationId: 'org_other' }), (error) => /organization/.test(error.message));
    strict_1.default.throws(() => (0, license_key_1.decodeOfflineLicense)('mg1.not-base64.!!!'), (error) => error.code === 'MG_E_LICENSE');
});
(0, node_test_1.test)('offline license: a token signed by another key does not verify', () => {
    const { privateKey } = (0, node_crypto_1.generateKeyPairSync)('ed25519');
    const { token, signingInput } = (0, license_key_2.buildSigningInput)({ v: 1, plan: 'self-hosted', exp: (0, helpers_1.futureDate)(10) });
    const foreignSignature = (0, node_crypto_1.sign)(null, signingInput, privateKey).toString('base64url');
    strict_1.default.throws(() => (0, license_key_1.verifyOfflineLicense)(`${token}.${foreignSignature}`, { publicKeyPem: helpers_1.TEST_PUBLIC_PEM }), /signature/);
});
(0, node_test_1.test)('resolveLicense: no key means Free without any network call', async () => {
    const { fetchImpl, calls } = mockFetch(() => ({ status: 500 }));
    const entitlements = await (0, license_1.resolveLicense)({ fetchImpl, cacheDir: (0, helpers_1.tmpDir)() });
    strict_1.default.equal(entitlements.plan, 'free');
    strict_1.default.equal(entitlements.pro, false);
    strict_1.default.equal(calls.length, 0);
});
(0, node_test_1.test)('resolveLicense: an offline token upgrades to Pro without network access', async () => {
    const token = (0, helpers_1.mintOfflineLicense)({ v: 1, plan: 'solo', exp: (0, helpers_1.futureDate)(30) });
    const { fetchImpl, calls } = mockFetch(() => ({ status: 500 }));
    const entitlements = await (0, license_1.resolveLicense)({
        key: token,
        offline: true,
        publicKeyPem: helpers_1.TEST_PUBLIC_PEM,
        fetchImpl,
        cacheDir: (0, helpers_1.tmpDir)(),
    });
    strict_1.default.equal(entitlements.plan, 'solo');
    strict_1.default.equal(entitlements.pro, true);
    strict_1.default.equal(entitlements.source, 'offline');
    strict_1.default.equal(calls.length, 0);
});
(0, node_test_1.test)('resolveLicense: a rejected offline token degrades to Free with a warning', async () => {
    const entitlements = await (0, license_1.resolveLicense)({
        key: 'mg1.bm90LWpzb24.signature',
        offline: true,
        cacheDir: (0, helpers_1.tmpDir)(),
    });
    strict_1.default.equal(entitlements.plan, 'free');
    strict_1.default.match((entitlements.warnings ?? []).join(' '), /Offline license rejected/);
});
(0, node_test_1.test)('resolveLicense: Polar validation maps benefits to the plan', async () => {
    const { fetchImpl, calls } = mockFetch(() => ({ status: 200, body: GRANTED }));
    const entitlements = await (0, license_1.resolveLicense)({
        key: 'polar_key_abc',
        organizationId: 'org_abc',
        fetchImpl,
        cacheDir: (0, helpers_1.tmpDir)(),
        benefitMap: { solo: 'ben_solo' },
    });
    strict_1.default.equal(entitlements.plan, 'solo');
    strict_1.default.equal(entitlements.source, 'polar');
    strict_1.default.equal(entitlements.organizationId, 'org_abc');
    strict_1.default.equal(calls.length, 1);
    strict_1.default.equal(calls[0].url, license_1.DEFAULT_POLAR_VALIDATE_URL);
    const body = JSON.parse(calls[0].body ?? '{}');
    strict_1.default.equal(body.key, 'polar_key_abc');
    strict_1.default.equal(body.organization_id, 'org_abc');
});
(0, node_test_1.test)('resolveLicense: team benefits win over solo', async () => {
    const { fetchImpl } = mockFetch(() => ({
        status: 200,
        body: { ...GRANTED, benefits: [{ id: 'ben_team', description: 'Team plan: 5 repos' }] },
    }));
    const entitlements = await (0, license_1.resolveLicense)({
        key: 'polar_key_abc',
        fetchImpl,
        cacheDir: (0, helpers_1.tmpDir)(),
        benefitMap: { solo: 'ben_solo', team: 'ben_team' },
    });
    strict_1.default.equal(entitlements.plan, 'team');
    strict_1.default.equal(entitlements.team, true);
});
(0, node_test_1.test)('resolveLicense: revoked and expired keys degrade to Free', async () => {
    const revoked = mockFetch(() => ({ status: 200, body: { ...GRANTED, status: 'revoked' } }));
    const one = await (0, license_1.resolveLicense)({ key: 'k', fetchImpl: revoked.fetchImpl, cacheDir: (0, helpers_1.tmpDir)() });
    strict_1.default.equal(one.plan, 'free');
    strict_1.default.match((one.warnings ?? []).join(' '), /not active/);
    const expired = mockFetch(() => ({ status: 200, body: { ...GRANTED, expires_at: (0, helpers_1.futureDate)(-1) } }));
    const two = await (0, license_1.resolveLicense)({ key: 'k', fetchImpl: expired.fetchImpl, cacheDir: (0, helpers_1.tmpDir)() });
    strict_1.default.equal(two.plan, 'free');
    strict_1.default.match((two.warnings ?? []).join(' '), /expired/);
});
(0, node_test_1.test)('resolveLicense: HTTP 422 is a rejection, not an outage', async () => {
    const { fetchImpl } = mockFetch(() => ({ status: 422, body: { detail: 'invalid key' } }));
    const entitlements = await (0, license_1.resolveLicense)({ key: 'bad', fetchImpl, cacheDir: (0, helpers_1.tmpDir)() });
    strict_1.default.equal(entitlements.plan, 'free');
    strict_1.default.match((entitlements.warnings ?? []).join(' '), /rejected/);
});
(0, node_test_1.test)('resolveLicense: the second validation is served from cache within its TTL', async () => {
    const cacheDir = (0, helpers_1.tmpDir)('mg-cache-');
    const { fetchImpl, calls } = mockFetch(() => ({ status: 200, body: GRANTED }));
    const first = await (0, license_1.resolveLicense)({ key: 'polar_key_abc', fetchImpl, cacheDir });
    strict_1.default.equal(first.source, 'polar');
    const second = await (0, license_1.resolveLicense)({ key: 'polar_key_abc', fetchImpl, cacheDir });
    strict_1.default.equal(second.source, 'cache');
    strict_1.default.equal(calls.length, 1);
});
(0, node_test_1.test)('resolveLicense: a Polar outage within the grace period uses the cached plan', async () => {
    const cacheDir = (0, helpers_1.tmpDir)('mg-cache-');
    const ok = mockFetch(() => ({ status: 200, body: GRANTED }));
    await (0, license_1.resolveLicense)({ key: 'polar_key_abc', fetchImpl: ok.fetchImpl, cacheDir });
    const outage = mockFetch(() => {
        throw new Error('ECONNREFUSED');
    });
    const later = new Date(Date.now() + 25 * 3600 * 1000);
    const entitlements = await (0, license_1.resolveLicense)({ key: 'polar_key_abc', fetchImpl: outage.fetchImpl, cacheDir, now: later });
    strict_1.default.equal(entitlements.plan, 'solo');
    strict_1.default.equal(entitlements.source, 'cache');
    strict_1.default.match((entitlements.warnings ?? []).join(' '), /Could not reach Polar/);
});
(0, node_test_1.test)('resolveLicense: past the grace period an outage degrades to Free', async () => {
    const cacheDir = (0, helpers_1.tmpDir)('mg-cache-');
    const ok = mockFetch(() => ({ status: 200, body: GRANTED }));
    await (0, license_1.resolveLicense)({ key: 'polar_key_abc', fetchImpl: ok.fetchImpl, cacheDir });
    const outage = mockFetch(() => {
        throw new Error('ECONNREFUSED');
    });
    const muchLater = new Date(Date.now() + 30 * 24 * 3600 * 1000);
    const entitlements = await (0, license_1.resolveLicense)({ key: 'polar_key_abc', fetchImpl: outage.fetchImpl, cacheDir, now: muchLater });
    strict_1.default.equal(entitlements.plan, 'free');
});
(0, node_test_1.test)('resolveLicense: a 404 on the short path falls back to the customer-portal path', async () => {
    const seen = [];
    const fetchImpl = async (url) => {
        seen.push(url);
        const body = url === license_1.POLAR_PORTAL_VALIDATE_URL ? GRANTED : undefined;
        return {
            ok: url === license_1.POLAR_PORTAL_VALIDATE_URL,
            status: url === license_1.POLAR_PORTAL_VALIDATE_URL ? 200 : 404,
            text: async () => (body ? JSON.stringify(body) : ''),
        };
    };
    const entitlements = await (0, license_1.resolveLicense)({ key: 'polar_key_abc', fetchImpl, cacheDir: (0, helpers_1.tmpDir)() });
    strict_1.default.equal(entitlements.plan, 'solo');
    strict_1.default.deepEqual(seen, [license_1.DEFAULT_POLAR_VALIDATE_URL, license_1.POLAR_PORTAL_VALIDATE_URL]);
});
(0, node_test_1.test)('resolveLicense: a hanging request times out and degrades to Free', async () => {
    const fetchImpl = (_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
    const started = Date.now();
    const entitlements = await (0, license_1.resolveLicense)({ key: 'polar_key_abc', fetchImpl, cacheDir: (0, helpers_1.tmpDir)(), timeoutMs: 40 });
    strict_1.default.equal(entitlements.plan, 'free');
    strict_1.default.ok(Date.now() - started < 2000);
    strict_1.default.match((entitlements.warnings ?? []).join(' '), /Could not validate the license/);
});
(0, node_test_1.test)('resolveLicense: a custom endpoint is used verbatim (sandbox)', async () => {
    const { fetchImpl, calls } = mockFetch(() => ({ status: 200, body: GRANTED }));
    await (0, license_1.resolveLicense)({ key: 'k', fetchImpl, cacheDir: (0, helpers_1.tmpDir)(), polarUrl: 'http://127.0.0.1:9999/validate' });
    strict_1.default.equal(calls[0].url, 'http://127.0.0.1:9999/validate');
});
(0, node_test_1.test)('hashLicenseKey: stable and not the key itself', () => {
    const hash = (0, license_1.hashLicenseKey)(' polar_key_abc ');
    strict_1.default.equal(hash, (0, license_1.hashLicenseKey)('polar_key_abc'));
    strict_1.default.equal(hash.length, 64);
    strict_1.default.equal(hash.includes('polar_key_abc'), false);
});
