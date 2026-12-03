#!/usr/bin/env node
/**
 * Vendor tool: mint an offline MutantGate license (mg1. token) for a customer.
 *
 *   node tools/mint-license.mjs --plan solo --org org_abc --days 365 \
 *        --key ~/.mutantgate/signing-key.pem [--repos 1] [--sub customer@example.com]
 *
 * The private key never leaves the vendor machine; the public key is embedded in
 * src/license-key.ts. This script is not part of the published package.
 */
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

function usage(message) {
  if (message) process.stderr.write(`error: ${message}\n`);
  process.stderr.write(
    [
      'Usage: mint-license.mjs --key <private-key.pem> [--plan solo|team|self-hosted] [--org <id>]',
      '                        [--days 365] [--repos 1] [--seats 5] [--sub <email>] [--out <file>] [--quiet]',
      '',
    ].join('\n'),
  );
  process.exit(2);
}

const args = process.argv.slice(2);
const options = {
  key: process.env.MUTANTGATE_SIGNING_KEY,
  plan: 'solo',
  org: undefined,
  days: 365,
  repos: undefined,
  seats: undefined,
  sub: undefined,
  out: undefined,
  quiet: false,
};

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  const next = () => {
    const value = args[index + 1];
    if (value === undefined) usage(`${arg} needs a value`);
    index += 1;
    return value;
  };
  switch (arg) {
    case '--key':
      options.key = next();
      break;
    case '--plan':
      options.plan = next();
      break;
    case '--org':
      options.org = next();
      break;
    case '--days':
      options.days = Number(next());
      break;
    case '--repos':
      options.repos = Number(next());
      break;
    case '--seats':
      options.seats = Number(next());
      break;
    case '--sub':
      options.sub = next();
      break;
    case '--out':
      options.out = next();
      break;
    case '--quiet':
      options.quiet = true;
      break;
    case '--help':
    case '-h':
      usage();
      break;
    default:
      usage(`unknown option ${arg}`);
  }
}

if (!options.key) usage('--key is required (or set MUTANTGATE_SIGNING_KEY)');
if (!['solo', 'team', 'self-hosted'].includes(options.plan)) usage(`unknown plan ${options.plan}`);
if (!Number.isFinite(options.days) || options.days <= 0) usage('--days must be a positive number');

const now = new Date();
const payload = {
  v: 1,
  plan: options.plan,
  ...(options.org ? { org: options.org } : {}),
  ...(Number.isFinite(options.repos) ? { repos: options.repos } : {}),
  ...(Number.isFinite(options.seats) ? { seats: options.seats } : {}),
  iat: now.toISOString(),
  exp: new Date(now.getTime() + options.days * 24 * 3600 * 1000).toISOString(),
  ...(options.sub ? { sub: options.sub } : {}),
};

const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
const signingInput = Buffer.from(`mg1.${encoded}`, 'utf8');
const privateKey = createPrivateKey(readFileSync(options.key, 'utf8'));
const signature = sign(null, signingInput, privateKey).toString('base64url');
const token = `mg1.${encoded}.${signature}`;

if (options.out) {
  writeFileSync(options.out, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
  if (!options.quiet) process.stderr.write(`wrote ${options.out}\n`);
} else {
  process.stdout.write(`${token}\n`);
}
