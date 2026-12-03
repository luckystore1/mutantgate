/**
 * Offline license tokens (`mg1.` prefix).
 *
 * A Polar license key needs a network round trip. CI runners on private
 * networks, GitHub Enterprise Server and air-gapped self-hosted installs cannot
 * make that call, so the same purchase can also be delivered as a signed token:
 *
 *   mg1.<base64url(payload json)>.<base64url(ed25519 signature)>
 *
 * The signature covers the string `mg1.<payload>` byte for byte, so any change
 * to the payload (a longer expiry, a bigger plan) invalidates the token without
 * the vendor's private key. Verification uses only the embedded public key.
 *
 * The public key below is the MutantGate vendor signing key (fingerprint
 * nAwvdnDh9cct1dzL = SHA-256/SPKI, first 16 base64url chars). Its private half
 * is kept out of this repository; licenses are minted with tools/mint-license.mjs
 * and rotate per docs/release-checklist-ko.md. The test fixture
 * `tests/fixtures/license/ed25519-*.pem` is a throwaway key pair used only by the
 * automated tests and never signs a customer license.
 */

import { createPublicKey, verify } from 'node:crypto';
import { MutantGateError } from './errors';
import type { Plan } from './types';

export const OFFLINE_TOKEN_PREFIX = 'mg1';

export const EMBEDDED_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEADBJ7iSNkmPwHH+3Lx+nBR8JIzqC5dXGJRtzFsyuOe0U=
-----END PUBLIC KEY-----`;

export interface OfflineLicensePayload {
  /** Token schema version. */
  v: 1;
  plan: Exclude<Plan, 'free'>;
  /** Polar organization id (or the vendor's organization slug). */
  org?: string;
  /** Licensed repository count; informational for team plans. */
  repos?: number;
  /** Licensed seats; informational. */
  seats?: number;
  /** Issued at, ISO 8601. */
  iat?: string;
  /** Expiry, ISO 8601. */
  exp: string;
  /** Polar license key id, for support. */
  jti?: string;
  /** Customer email or id, for support. */
  sub?: string;
}

export function isOfflineLicenseKey(key: string | undefined | null): boolean {
  return typeof key === 'string' && key.startsWith(`${OFFLINE_TOKEN_PREFIX}.`);
}

function decodeBase64Url(value: string, what: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new MutantGateError('MG_E_LICENSE', `Offline license ${what} is not base64url.`);
  }
  try {
    return Buffer.from(value, 'base64url');
  } catch (error) {
    throw new MutantGateError('MG_E_LICENSE', `Offline license ${what} could not be decoded.`, { cause: error });
  }
}

export function decodeOfflineLicense(token: string): { payload: OfflineLicensePayload; signingInput: Buffer; signature: Buffer } {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== OFFLINE_TOKEN_PREFIX) {
    throw new MutantGateError(
      'MG_E_LICENSE',
      'Offline license must look like mg1.<payload>.<signature>.',
      { hint: 'Copy the whole key from the purchase email, including the mg1. prefix.' },
    );
  }
  const payloadBuffer = decodeBase64Url(parts[1], 'payload');
  const signature = decodeBase64Url(parts[2], 'signature');
  let payload: OfflineLicensePayload;
  try {
    payload = JSON.parse(payloadBuffer.toString('utf8')) as OfflineLicensePayload;
  } catch (error) {
    throw new MutantGateError('MG_E_LICENSE', 'Offline license payload is not JSON.', { cause: error });
  }
  return { payload, signingInput: Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'), signature };
}

export interface VerifyOptions {
  publicKeyPem?: string;
  now?: Date;
  organizationId?: string;
}

/** Throws MutantGateError('MG_E_LICENSE') with a precise reason when invalid. */
export function verifyOfflineLicense(token: string, options: VerifyOptions = {}): OfflineLicensePayload {
  const { payload, signingInput, signature } = decodeOfflineLicense(token);
  const publicKeyPem = options.publicKeyPem ?? process.env.MUTANTGATE_LICENSE_PUBLIC_KEY ?? EMBEDDED_PUBLIC_KEY_PEM;

  let valid = false;
  try {
    valid = verify(null, signingInput, createPublicKey(publicKeyPem), signature);
  } catch (error) {
    throw new MutantGateError('MG_E_LICENSE', 'Offline license public key is not a valid Ed25519 key.', { cause: error });
  }
  if (!valid) {
    throw new MutantGateError('MG_E_LICENSE', 'Offline license signature does not match the payload.', {
      hint: 'The key was edited or was issued by a different signing key. Request a new key.',
    });
  }

  if (payload.v !== 1) {
    throw new MutantGateError('MG_E_LICENSE', `Unsupported offline license version ${String(payload.v)}.`);
  }
  if (!['solo', 'team', 'self-hosted'].includes(payload.plan)) {
    throw new MutantGateError('MG_E_LICENSE', `Offline license has unknown plan "${String(payload.plan)}".`);
  }
  const now = options.now ?? new Date();
  const expiry = new Date(payload.exp);
  if (Number.isNaN(expiry.getTime())) {
    throw new MutantGateError('MG_E_LICENSE', 'Offline license has no valid expiry date.');
  }
  if (expiry.getTime() <= now.getTime()) {
    throw new MutantGateError('MG_E_LICENSE', `Offline license expired on ${payload.exp}.`, {
      hint: 'Renew from the Polar customer portal, then replace the key in your CI secrets.',
    });
  }
  if (options.organizationId && payload.org && payload.org !== options.organizationId) {
    throw new MutantGateError(
      'MG_E_LICENSE',
      `Offline license belongs to organization "${payload.org}", not "${options.organizationId}".`,
    );
  }

  return payload;
}

/** Creates an unsigned payload shape, used by the vendor minting tool. */
export function buildSigningInput(payload: OfflineLicensePayload): { token: string; signingInput: Buffer } {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = Buffer.from(`${OFFLINE_TOKEN_PREFIX}.${encoded}`, 'utf8');
  return { token: `${OFFLINE_TOKEN_PREFIX}.${encoded}`, signingInput };
}
