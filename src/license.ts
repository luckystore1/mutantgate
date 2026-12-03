/**
 * License resolution: Free by default, Pro after a successful Polar check or a
 * valid offline signed license.
 *
 * Design rules:
 *  - A missing key is not an error: the CLI works in Free mode.
 *  - A network problem must never fail a build: we fall back to a cached
 *    validation (up to a grace period) or to Free mode with a warning.
 *  - The license key itself is never written to disk or to the report; the
 *    cache stores a SHA-256 hash.
 *  - A key is validated, never activated: no activation is consumed by CI runs
 *    (Polar's activation limit is for seats, not for validation calls).
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { MutantGateError } from './errors';
import { isOfflineLicenseKey, verifyOfflineLicense } from './license-key';
import type { Logger } from './log';
import type { Entitlements, Plan } from './types';

export const DEFAULT_POLAR_VALIDATE_URL = 'https://api.polar.sh/v1/customers/license-keys/validate';
/** Documented Polar customer-portal path; used as a fallback when the short path 404s. */
export const POLAR_PORTAL_VALIDATE_URL = 'https://api.polar.sh/v1/customer-portal/license-keys/validate';

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  json?(): Promise<unknown>;
}

export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<FetchResponseLike>;

export interface BenefitMap {
  solo?: string;
  team?: string;
  selfHosted?: string;
}

export interface LicenseRequest {
  key?: string;
  organizationId?: string;
  polarUrl?: string;
  offline?: boolean;
  cacheDir?: string;
  useCache?: boolean;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
  now?: Date;
  publicKeyPem?: string;
  logger?: Logger;
  cacheTtlHours?: number;
  graceDays?: number;
  benefitMap?: BenefitMap;
}

interface PolarLicenseResponse {
  id?: string;
  status?: string;
  valid?: boolean;
  key?: string;
  organization_id?: string;
  customer_id?: string;
  customer?: { email?: string };
  expires_at?: string | null;
  limit_activations?: number | null;
  usage?: number;
  benefits?: { id?: string; name?: string | null; description?: string | null }[];
}

interface LicenseCacheEntry {
  keyHash: string;
  organizationId?: string;
  plan: Exclude<Plan, 'free'>;
  expiresAt?: string;
  validatedAt: string;
}

export function hashLicenseKey(key: string): string {
  return createHash('sha256').update(key.trim(), 'utf8').digest('hex');
}

export function defaultCacheDir(): string {
  const runnerTemp = process.env.RUNNER_TEMP;
  if (runnerTemp) return join(runnerTemp, 'mutantgate');
  const xdg = process.env.XDG_CACHE_HOME;
  if (xdg) return join(xdg, 'mutantgate');
  return join(homedir(), '.cache', 'mutantgate');
}

export function freeEntitlements(detail?: string, warnings: string[] = []): Entitlements {
  return { plan: 'free', pro: false, team: false, source: 'none', detail, warnings };
}

function subtlePlanFromBenefits(benefits: PolarLicenseResponse['benefits'], map: BenefitMap): Exclude<Plan, 'free'> {
  const ids = new Set((benefits ?? []).map((benefit) => benefit?.id).filter((id): id is string => Boolean(id)));
  if (map.selfHosted && ids.has(map.selfHosted)) return 'self-hosted';
  if (map.team && ids.has(map.team)) return 'team';
  if (map.solo && ids.has(map.solo)) return 'solo';

  const text = (benefits ?? [])
    .map((benefit) => `${benefit?.name ?? ''} ${benefit?.description ?? ''}`.toLowerCase())
    .join(' ');
  if (/self[\s-]?host|enterprise|on[\s-]?prem/.test(text)) return 'self-hosted';
  if (/team|organisation|organization|company/.test(text)) return 'team';
  return 'solo';
}

function benefitMapFromEnv(overrides?: BenefitMap): BenefitMap {
  return {
    solo: overrides?.solo ?? process.env.MUTANTGATE_BENEFIT_SOLO,
    team: overrides?.team ?? process.env.MUTANTGATE_BENEFIT_TEAM,
    selfHosted: overrides?.selfHosted ?? process.env.MUTANTGATE_BENEFIT_SELF_HOSTED,
  };
}

function entitlementsFromPlan(
  plan: Exclude<Plan, 'free'>,
  source: Entitlements['source'],
  extra: { expiresAt?: string; organizationId?: string; detail?: string } = {},
): Entitlements {
  return {
    plan,
    pro: true,
    team: plan === 'team' || plan === 'self-hosted',
    source,
    expiresAt: extra.expiresAt,
    organizationId: extra.organizationId,
    detail: extra.detail,
    warnings: [],
  };
}

function cacheFile(cacheDir: string): string {
  return join(cacheDir, 'license-cache.json');
}

async function readCache(cacheDir: string): Promise<LicenseCacheEntry | undefined> {
  try {
    const text = await readFile(cacheFile(cacheDir), 'utf8');
    const parsed = JSON.parse(text) as LicenseCacheEntry;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.keyHash !== 'string') return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

async function writeCache(cacheDir: string, entry: LicenseCacheEntry): Promise<void> {
  await mkdir(cacheDir, { recursive: true });
  await writeFile(cacheFile(cacheDir), `${JSON.stringify(entry, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
}

export function isCacheFresh(entry: LicenseCacheEntry, now: Date, ttlHours: number): boolean {
  const validatedAt = new Date(entry.validatedAt).getTime();
  if (!Number.isFinite(validatedAt)) return false;
  if (now.getTime() - validatedAt > ttlHours * 3600 * 1000) return false;
  if (entry.expiresAt && new Date(entry.expiresAt).getTime() <= now.getTime()) return false;
  return true;
}

export function isCacheUsableDuringOutage(entry: LicenseCacheEntry, now: Date, graceDays: number): boolean {
  const validatedAt = new Date(entry.validatedAt).getTime();
  if (!Number.isFinite(validatedAt)) return false;
  if (now.getTime() - validatedAt > graceDays * 24 * 3600 * 1000) return false;
  if (entry.expiresAt && new Date(entry.expiresAt).getTime() <= now.getTime()) return false;
  return true;
}

async function postJson(
  fetchImpl: FetchLike,
  url: string,
  body: unknown,
  timeoutMs: number,
): Promise<{ status: number; json: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'user-agent': 'mutantgate',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    let json: unknown = undefined;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
    }
    return { status: response.status, json };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves entitlements. Never throws for license problems: an unusable key
 * degrades to Free with a warning, because a broken license should not take a
 * pull request pipeline down.
 */
export async function resolveLicense(request: LicenseRequest): Promise<Entitlements> {
  const warnings: string[] = [];
  const now = request.now ?? new Date();
  const logger = request.logger;
  const key = request.key?.trim();
  if (!key) {
    return freeEntitlements('No license key configured.', warnings);
  }

  const publicKeyPem = request.publicKeyPem;

  if (request.offline || isOfflineLicenseKey(key)) {
    try {
      const payload = verifyOfflineLicense(key, {
        publicKeyPem,
        now,
        organizationId: request.organizationId,
      });
      logger?.debug(`license: offline token plan=${payload.plan} exp=${payload.exp}`);
      return entitlementsFromPlan(payload.plan, 'offline', {
        expiresAt: payload.exp,
        organizationId: payload.org,
        detail: 'Signed offline license verified without network access.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      warnings.push(`Offline license rejected: ${message}`);
      return freeEntitlements('Offline license rejected.', warnings);
    }
  }

  const cacheDir = request.cacheDir ?? defaultCacheDir();
  const useCache = request.useCache !== false;
  const cacheTtlHours = request.cacheTtlHours ?? 24;
  const graceDays = request.graceDays ?? 7;
  const keyHash = hashLicenseKey(key);
  const cached = useCache ? await readCache(cacheDir) : undefined;
  const cacheMatches = Boolean(cached && cached.keyHash === keyHash);

  if (cacheMatches && cached && isCacheFresh(cached, now, cacheTtlHours)) {
    logger?.debug('license: using cached Polar validation');
    return entitlementsFromPlan(cached.plan, 'cache', {
      expiresAt: cached.expiresAt,
      organizationId: cached.organizationId,
      detail: 'Polar validation reused from cache (24h TTL).',
    });
  }

  const fetchImpl = request.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  if (typeof fetchImpl !== 'function') {
    warnings.push('No fetch implementation available; cannot validate the Polar license.');
    return freeEntitlements('Polar license could not be validated.', warnings);
  }

  const configuredUrl = request.polarUrl ?? process.env.MUTANTGATE_POLAR_URL;
  const urls = configuredUrl
    ? [configuredUrl]
    : request.offline
      ? []
      : [DEFAULT_POLAR_VALIDATE_URL, POLAR_PORTAL_VALIDATE_URL];

  let lastError = '';
  for (const url of urls) {
    try {
      logger?.debug(`license: POST ${url}`);
      const { status, json } = await postJson(
        fetchImpl,
        url,
        { key, organization_id: request.organizationId ?? '' },
        request.timeoutMs ?? 5000,
      );

      if (status === 404 && !configuredUrl) {
        lastError = `endpoint ${url} returned 404`;
        continue;
      }
      if (status === 401 || status === 403 || status === 422) {
        warnings.push(`License key was rejected by Polar (HTTP ${status}). Running in Free mode.`);
        return freeEntitlements('Polar rejected the license key.', warnings);
      }
      if (status === 429 || status >= 500) {
        lastError = `Polar returned HTTP ${status}`;
        break;
      }
      if (status >= 400) {
        lastError = `Polar returned HTTP ${status}`;
        break;
      }

      const body = (json ?? {}) as PolarLicenseResponse;
      const granted = body.status === 'granted' || body.valid === true;
      if (!granted) {
        warnings.push(`License key is not active (status: ${body.status ?? 'unknown'}). Running in Free mode.`);
        return freeEntitlements('Polar reports the license key is not granted.', warnings);
      }

      const plan = subtlePlanFromBenefits(body.benefits, benefitMapFromEnv(request.benefitMap));
      const expiresAt = body.expires_at ?? undefined;
      if (expiresAt && new Date(expiresAt).getTime() <= now.getTime()) {
        warnings.push(`License expired on ${expiresAt}. Running in Free mode.`);
        return freeEntitlements('Polar reports the license key expired.', warnings);
      }

      if (useCache) {
        try {
          await writeCache(cacheDir, {
            keyHash,
            organizationId: body.organization_id ?? request.organizationId,
            plan,
            expiresAt,
            validatedAt: now.toISOString(),
          });
        } catch (error) {
          logger?.debug(`license: could not write cache (${(error as Error).message})`);
        }
      }

      return entitlementsFromPlan(plan, 'polar', {
        expiresAt,
        organizationId: body.organization_id ?? request.organizationId,
        detail: `Validated with Polar (${body.id ?? 'license key'}).`,
      });
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      logger?.debug(`license: validation error: ${lastError}`);
    }
  }

  if (cacheMatches && cached && isCacheUsableDuringOutage(cached, now, graceDays)) {
    warnings.push(
      `Could not reach Polar (${lastError || 'network error'}); using the last successful validation from ${cached.validatedAt}.`,
    );
    return {
      ...entitlementsFromPlan(cached.plan, 'cache', {
        expiresAt: cached.expiresAt,
        organizationId: cached.organizationId,
        detail: 'Polar unreachable; cached validation within the grace period.',
      }),
      warnings,
    };
  }

  warnings.push(`Could not validate the license (${lastError || 'network error'}). Running in Free mode.`);
  return freeEntitlements('Polar license could not be validated.', warnings);
}

/** Throws when a Pro-only feature is requested without a Pro license. */
export function assertPro(entitlements: Entitlements, feature: string): void {
  if (entitlements.pro) return;
  throw new MutantGateError('MG_E_LICENSE', `"${feature}" requires a MutantGate Pro license (current plan: ${entitlements.plan}).`, {
    hint: 'Set MUTANTGATE_LICENSE_KEY (Solo $12/repo/month or $99/repo/year, Team $49/month) or the license-key action input.',
  });
}
