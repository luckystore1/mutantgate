"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.EMBEDDED_PUBLIC_KEY_PEM = exports.OFFLINE_TOKEN_PREFIX = void 0;
exports.isOfflineLicenseKey = isOfflineLicenseKey;
exports.decodeOfflineLicense = decodeOfflineLicense;
exports.verifyOfflineLicense = verifyOfflineLicense;
exports.buildSigningInput = buildSigningInput;
const node_crypto_1 = require("node:crypto");
const errors_1 = require("./errors");
exports.OFFLINE_TOKEN_PREFIX = 'mg1';
exports.EMBEDDED_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEADBJ7iSNkmPwHH+3Lx+nBR8JIzqC5dXGJRtzFsyuOe0U=
-----END PUBLIC KEY-----`;
function isOfflineLicenseKey(key) {
    return typeof key === 'string' && key.startsWith(`${exports.OFFLINE_TOKEN_PREFIX}.`);
}
function decodeBase64Url(value, what) {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) {
        throw new errors_1.MutantGateError('MG_E_LICENSE', `Offline license ${what} is not base64url.`);
    }
    try {
        return Buffer.from(value, 'base64url');
    }
    catch (error) {
        throw new errors_1.MutantGateError('MG_E_LICENSE', `Offline license ${what} could not be decoded.`, { cause: error });
    }
}
function decodeOfflineLicense(token) {
    const parts = token.trim().split('.');
    if (parts.length !== 3 || parts[0] !== exports.OFFLINE_TOKEN_PREFIX) {
        throw new errors_1.MutantGateError('MG_E_LICENSE', 'Offline license must look like mg1.<payload>.<signature>.', { hint: 'Copy the whole key from the purchase email, including the mg1. prefix.' });
    }
    const payloadBuffer = decodeBase64Url(parts[1], 'payload');
    const signature = decodeBase64Url(parts[2], 'signature');
    let payload;
    try {
        payload = JSON.parse(payloadBuffer.toString('utf8'));
    }
    catch (error) {
        throw new errors_1.MutantGateError('MG_E_LICENSE', 'Offline license payload is not JSON.', { cause: error });
    }
    return { payload, signingInput: Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'), signature };
}
/** Throws MutantGateError('MG_E_LICENSE') with a precise reason when invalid. */
function verifyOfflineLicense(token, options = {}) {
    const { payload, signingInput, signature } = decodeOfflineLicense(token);
    const publicKeyPem = options.publicKeyPem ?? process.env.MUTANTGATE_LICENSE_PUBLIC_KEY ?? exports.EMBEDDED_PUBLIC_KEY_PEM;
    let valid = false;
    try {
        valid = (0, node_crypto_1.verify)(null, signingInput, (0, node_crypto_1.createPublicKey)(publicKeyPem), signature);
    }
    catch (error) {
        throw new errors_1.MutantGateError('MG_E_LICENSE', 'Offline license public key is not a valid Ed25519 key.', { cause: error });
    }
    if (!valid) {
        throw new errors_1.MutantGateError('MG_E_LICENSE', 'Offline license signature does not match the payload.', {
            hint: 'The key was edited or was issued by a different signing key. Request a new key.',
        });
    }
    if (payload.v !== 1) {
        throw new errors_1.MutantGateError('MG_E_LICENSE', `Unsupported offline license version ${String(payload.v)}.`);
    }
    if (!['solo', 'team', 'self-hosted'].includes(payload.plan)) {
        throw new errors_1.MutantGateError('MG_E_LICENSE', `Offline license has unknown plan "${String(payload.plan)}".`);
    }
    const now = options.now ?? new Date();
    const expiry = new Date(payload.exp);
    if (Number.isNaN(expiry.getTime())) {
        throw new errors_1.MutantGateError('MG_E_LICENSE', 'Offline license has no valid expiry date.');
    }
    if (expiry.getTime() <= now.getTime()) {
        throw new errors_1.MutantGateError('MG_E_LICENSE', `Offline license expired on ${payload.exp}.`, {
            hint: 'Renew from the Polar customer portal, then replace the key in your CI secrets.',
        });
    }
    if (options.organizationId && payload.org && payload.org !== options.organizationId) {
        throw new errors_1.MutantGateError('MG_E_LICENSE', `Offline license belongs to organization "${payload.org}", not "${options.organizationId}".`);
    }
    return payload;
}
/** Creates an unsigned payload shape, used by the vendor minting tool. */
function buildSigningInput(payload) {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signingInput = Buffer.from(`${exports.OFFLINE_TOKEN_PREFIX}.${encoded}`, 'utf8');
    return { token: `${exports.OFFLINE_TOKEN_PREFIX}.${encoded}`, signingInput };
}
