import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_POLAR_VALIDATE_URL,
  POLAR_PORTAL_VALIDATE_URL,
  hashLicenseKey,
  resolveLicense,
  type FetchLike,
} from '../src/license';
import { decodeOfflineLicense, isOfflineLicenseKey, verifyOfflineLicense } from '../src/license-key';
import { MutantGateError } from '../src/errors';
import { generateKeyPairSync, sign } from 'node:crypto';
import { futureDate, mintOfflineLicense, TEST_PUBLIC_PEM, tmpDir } from './helpers';
import { buildSigningInput } from '../src/license-key';

interface Call {
  url: string;
  body?: string;
}

function mockFetch(responder: (url: string, init?: { body?: string }) => { status: number; body?: unknown }): {
  fetchImpl: FetchLike;
  calls: Call[];
} {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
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

test('license: the Polar endpoint matches the documented API path', () => {
  assert.equal(DEFAULT_POLAR_VALIDATE_URL, 'https://api.polar.sh/v1/customers/license-keys/validate');
  assert.match(POLAR_PORTAL_VALIDATE_URL, /customer-portal/);
});

test('offline license: a signed token verifies and carries the plan', () => {
  const token = mintOfflineLicense({ v: 1, plan: 'team', exp: futureDate(30), org: 'org_abc' });
  assert.equal(isOfflineLicenseKey(token), true);
  const payload = verifyOfflineLicense(token, { publicKeyPem: TEST_PUBLIC_PEM, organizationId: 'org_abc' });
  assert.equal(payload.plan, 'team');
});

test('offline license: an expired token is rejected', () => {
  const token = mintOfflineLicense({ v: 1, plan: 'solo', exp: futureDate(-1) });
  assert.throws(
    () => verifyOfflineLicense(token, { publicKeyPem: TEST_PUBLIC_PEM }),
    (error: unknown) => {
      assert.ok(error instanceof MutantGateError);
      assert.equal(error.code, 'MG_E_LICENSE');
      assert.match(error.message, /expired/);
      return true;
    },
  );
});

test('offline license: editing the payload breaks the signature', () => {
  const token = mintOfflineLicense({ v: 1, plan: 'solo', exp: futureDate(1) });
  const [prefix, , signature] = token.split('.');
  const forgedPayload = Buffer.from(JSON.stringify({ v: 1, plan: 'self-hosted', exp: futureDate(3650) }), 'utf8').toString('base64url');
  assert.throws(
    () => verifyOfflineLicense(`${prefix}.${forgedPayload}.${signature}`, { publicKeyPem: TEST_PUBLIC_PEM }),
    (error: unknown) => /signature/.test((error as Error).message),
  );
});

test('offline license: organization mismatch and malformed tokens are rejected', () => {
  const token = mintOfflineLicense({ v: 1, plan: 'solo', exp: futureDate(1), org: 'org_abc' });
  assert.throws(
    () => verifyOfflineLicense(token, { publicKeyPem: TEST_PUBLIC_PEM, organizationId: 'org_other' }),
    (error: unknown) => /organization/.test((error as Error).message),
  );
  assert.throws(() => decodeOfflineLicense('mg1.not-base64.!!!'), (error: unknown) => (error as MutantGateError).code === 'MG_E_LICENSE');
});

test('offline license: a token signed by another key does not verify', () => {
  const { privateKey } = generateKeyPairSync('ed25519');
  const { token, signingInput } = buildSigningInput({ v: 1, plan: 'self-hosted', exp: futureDate(10) });
  const foreignSignature = sign(null, signingInput, privateKey).toString('base64url');
  assert.throws(() => verifyOfflineLicense(`${token}.${foreignSignature}`, { publicKeyPem: TEST_PUBLIC_PEM }), /signature/);
});

test('resolveLicense: no key means Free without any network call', async () => {
  const { fetchImpl, calls } = mockFetch(() => ({ status: 500 }));
  const entitlements = await resolveLicense({ fetchImpl, cacheDir: tmpDir() });
  assert.equal(entitlements.plan, 'free');
  assert.equal(entitlements.pro, false);
  assert.equal(calls.length, 0);
});

test('resolveLicense: an offline token upgrades to Pro without network access', async () => {
  const token = mintOfflineLicense({ v: 1, plan: 'solo', exp: futureDate(30) });
  const { fetchImpl, calls } = mockFetch(() => ({ status: 500 }));
  const entitlements = await resolveLicense({
    key: token,
    offline: true,
    publicKeyPem: TEST_PUBLIC_PEM,
    fetchImpl,
    cacheDir: tmpDir(),
  });
  assert.equal(entitlements.plan, 'solo');
  assert.equal(entitlements.pro, true);
  assert.equal(entitlements.source, 'offline');
  assert.equal(calls.length, 0);
});

test('resolveLicense: a rejected offline token degrades to Free with a warning', async () => {
  const entitlements = await resolveLicense({
    key: 'mg1.bm90LWpzb24.signature',
    offline: true,
    cacheDir: tmpDir(),
  });
  assert.equal(entitlements.plan, 'free');
  assert.match((entitlements.warnings ?? []).join(' '), /Offline license rejected/);
});

test('resolveLicense: Polar validation maps benefits to the plan', async () => {
  const { fetchImpl, calls } = mockFetch(() => ({ status: 200, body: GRANTED }));
  const entitlements = await resolveLicense({
    key: 'polar_key_abc',
    organizationId: 'org_abc',
    fetchImpl,
    cacheDir: tmpDir(),
    benefitMap: { solo: 'ben_solo' },
  });
  assert.equal(entitlements.plan, 'solo');
  assert.equal(entitlements.source, 'polar');
  assert.equal(entitlements.organizationId, 'org_abc');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, DEFAULT_POLAR_VALIDATE_URL);
  const body = JSON.parse(calls[0].body ?? '{}') as { key?: string; organization_id?: string };
  assert.equal(body.key, 'polar_key_abc');
  assert.equal(body.organization_id, 'org_abc');
});

test('resolveLicense: team benefits win over solo', async () => {
  const { fetchImpl } = mockFetch(() => ({
    status: 200,
    body: { ...GRANTED, benefits: [{ id: 'ben_team', description: 'Team plan: 5 repos' }] },
  }));
  const entitlements = await resolveLicense({
    key: 'polar_key_abc',
    fetchImpl,
    cacheDir: tmpDir(),
    benefitMap: { solo: 'ben_solo', team: 'ben_team' },
  });
  assert.equal(entitlements.plan, 'team');
  assert.equal(entitlements.team, true);
});

test('resolveLicense: revoked and expired keys degrade to Free', async () => {
  const revoked = mockFetch(() => ({ status: 200, body: { ...GRANTED, status: 'revoked' } }));
  const one = await resolveLicense({ key: 'k', fetchImpl: revoked.fetchImpl, cacheDir: tmpDir() });
  assert.equal(one.plan, 'free');
  assert.match((one.warnings ?? []).join(' '), /not active/);

  const expired = mockFetch(() => ({ status: 200, body: { ...GRANTED, expires_at: futureDate(-1) } }));
  const two = await resolveLicense({ key: 'k', fetchImpl: expired.fetchImpl, cacheDir: tmpDir() });
  assert.equal(two.plan, 'free');
  assert.match((two.warnings ?? []).join(' '), /expired/);
});

test('resolveLicense: HTTP 422 is a rejection, not an outage', async () => {
  const { fetchImpl } = mockFetch(() => ({ status: 422, body: { detail: 'invalid key' } }));
  const entitlements = await resolveLicense({ key: 'bad', fetchImpl, cacheDir: tmpDir() });
  assert.equal(entitlements.plan, 'free');
  assert.match((entitlements.warnings ?? []).join(' '), /rejected/);
});

test('resolveLicense: the second validation is served from cache within its TTL', async () => {
  const cacheDir = tmpDir('mg-cache-');
  const { fetchImpl, calls } = mockFetch(() => ({ status: 200, body: GRANTED }));
  const first = await resolveLicense({ key: 'polar_key_abc', fetchImpl, cacheDir });
  assert.equal(first.source, 'polar');
  const second = await resolveLicense({ key: 'polar_key_abc', fetchImpl, cacheDir });
  assert.equal(second.source, 'cache');
  assert.equal(calls.length, 1);
});

test('resolveLicense: a Polar outage within the grace period uses the cached plan', async () => {
  const cacheDir = tmpDir('mg-cache-');
  const ok = mockFetch(() => ({ status: 200, body: GRANTED }));
  await resolveLicense({ key: 'polar_key_abc', fetchImpl: ok.fetchImpl, cacheDir });

  const outage = mockFetch(() => {
    throw new Error('ECONNREFUSED');
  });
  const later = new Date(Date.now() + 25 * 3600 * 1000);
  const entitlements = await resolveLicense({ key: 'polar_key_abc', fetchImpl: outage.fetchImpl, cacheDir, now: later });
  assert.equal(entitlements.plan, 'solo');
  assert.equal(entitlements.source, 'cache');
  assert.match((entitlements.warnings ?? []).join(' '), /Could not reach Polar/);
});

test('resolveLicense: past the grace period an outage degrades to Free', async () => {
  const cacheDir = tmpDir('mg-cache-');
  const ok = mockFetch(() => ({ status: 200, body: GRANTED }));
  await resolveLicense({ key: 'polar_key_abc', fetchImpl: ok.fetchImpl, cacheDir });

  const outage = mockFetch(() => {
    throw new Error('ECONNREFUSED');
  });
  const muchLater = new Date(Date.now() + 30 * 24 * 3600 * 1000);
  const entitlements = await resolveLicense({ key: 'polar_key_abc', fetchImpl: outage.fetchImpl, cacheDir, now: muchLater });
  assert.equal(entitlements.plan, 'free');
});

test('resolveLicense: a 404 on the short path falls back to the customer-portal path', async () => {
  const seen: string[] = [];
  const fetchImpl: FetchLike = async (url) => {
    seen.push(url);
    const body = url === POLAR_PORTAL_VALIDATE_URL ? GRANTED : undefined;
    return {
      ok: url === POLAR_PORTAL_VALIDATE_URL,
      status: url === POLAR_PORTAL_VALIDATE_URL ? 200 : 404,
      text: async () => (body ? JSON.stringify(body) : ''),
    };
  };
  const entitlements = await resolveLicense({ key: 'polar_key_abc', fetchImpl, cacheDir: tmpDir() });
  assert.equal(entitlements.plan, 'solo');
  assert.deepEqual(seen, [DEFAULT_POLAR_VALIDATE_URL, POLAR_PORTAL_VALIDATE_URL]);
});

test('resolveLicense: a hanging request times out and degrades to Free', async () => {
  const fetchImpl: FetchLike = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  const started = Date.now();
  const entitlements = await resolveLicense({ key: 'polar_key_abc', fetchImpl, cacheDir: tmpDir(), timeoutMs: 40 });
  assert.equal(entitlements.plan, 'free');
  assert.ok(Date.now() - started < 2000);
  assert.match((entitlements.warnings ?? []).join(' '), /Could not validate the license/);
});

test('resolveLicense: a custom endpoint is used verbatim (sandbox)', async () => {
  const { fetchImpl, calls } = mockFetch(() => ({ status: 200, body: GRANTED }));
  await resolveLicense({ key: 'k', fetchImpl, cacheDir: tmpDir(), polarUrl: 'http://127.0.0.1:9999/validate' });
  assert.equal(calls[0].url, 'http://127.0.0.1:9999/validate');
});

test('hashLicenseKey: stable and not the key itself', () => {
  const hash = hashLicenseKey(' polar_key_abc ');
  assert.equal(hash, hashLicenseKey('polar_key_abc'));
  assert.equal(hash.length, 64);
  assert.equal(hash.includes('polar_key_abc'), false);
});
