#!/usr/bin/env node
/**
 * Vendor tool: generate the Ed25519 key pair that signs offline licenses
 * (`mg1.` tokens) for the Self-hosted plan.
 *
 *   node scripts/generate-signing-keys.mjs                 # writes ./.keys/
 *   node scripts/generate-signing-keys.mjs --out ~/keys --force
 *
 * The PRIVATE key signs every license you ever sell. It must never be committed,
 * pasted into a ticket, or stored in the same place as the released package:
 * keep it in a password manager or a secrets vault and mint licenses from a
 * machine that has it. The PUBLIC key is embedded in src/license-key.ts and is
 * safe to publish — it is what lets every install verify a token offline.
 *
 * This script prints the public key and a ready-to-paste TypeScript constant.
 * It prints the private key path and fingerprint only, never the key itself.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

function fail(message) {
  process.stderr.write(`error: ${message}\n`);
  process.exit(2);
}

const argv = process.argv.slice(2);
const options = { out: join(process.cwd(), '.keys'), force: false };
for (let index = 0; index < argv.length; index++) {
  const arg = argv[index];
  if (arg === '--out') options.out = resolve(argv[++index] ?? '');
  else if (arg === '--force') options.force = true;
  else if (arg === '--help' || arg === '-h') {
    process.stdout.write(
      'Usage: generate-signing-keys.mjs [--out <dir>] [--force]\n\n' +
        'Creates mutantgate-signing-key.pem (0600, secret) and mutantgate-signing-key.pub.pem.\n' +
        'Default output directory: ./.keys (gitignored).\n',
    );
    process.exit(0);
  } else fail(`unknown option ${arg}`);
}

const privatePath = join(options.out, 'mutantgate-signing-key.pem');
const publicPath = join(options.out, 'mutantgate-signing-key.pub.pem');
if (!options.force && (existsSync(privatePath) || existsSync(publicPath))) {
  fail(`${options.out} already has a signing key. Pass --force only if you intend to ROTATE (every license signed with the old key stops verifying).`);
}

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const publicPem = publicKey.export({ type: 'spki', format: 'pem' });

mkdirSync(options.out, { recursive: true, mode: 0o700 });
writeFileSync(privatePath, privatePem, { mode: 0o600 });
writeFileSync(publicPath, publicPem, { mode: 0o644 });
chmodSync(privatePath, 0o600);

// Fingerprint = SHA-256 over the DER-encoded SPKI, base64url, first 16 chars.
// Printed in license records and the release checklist so a key can be
// identified without ever printing key material.
const spki = createPublicKey(publicPem).export({ type: 'spki', format: 'der' });
const fingerprint = createHash('sha256').update(spki).digest('base64url').slice(0, 16);

const tsConstant = `export const EMBEDDED_PUBLIC_KEY_PEM = \`${publicPem.trim()}\`;`;

process.stdout.write(
  [
    'MutantGate offline-license signing key pair',
    '',
    `  private key : ${privatePath}   (chmod 600, NEVER commit or share)`,
    `  public key  : ${publicPath}`,
    `  fingerprint : ${fingerprint}   (SHA-256/SPKI, first 16 base64url chars)`,
    '',
    'Next steps:',
    '  1. Paste the public key into src/license-key.ts (replace EMBEDDED_PUBLIC_KEY_PEM), then:',
    '       npm run build && npm test',
    '  2. Move the private key into your password manager / vault and delete the file.',
    '  3. Mint licenses with:',
    `       node tools/mint-license.mjs --plan solo --org <polar-org> --days 365 --key ${join(homedir(), '.mutantgate', 'signing-key.pem')}`,
    '  4. Record the fingerprint in docs/release-checklist-ko.md.',
    '',
    'TypeScript constant:',
    '',
    tsConstant,
    '',
  ].join('\n'),
);
