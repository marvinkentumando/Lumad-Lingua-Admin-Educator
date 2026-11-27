import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  IncrementalPostDeduplicator,
  normalizeApifyPostItem,
  runWithConcurrencyLimit,
  type ApifyNormalizedPost,
} from './src/lib/apifyPostHelpers.ts';

interface ApifyDatasetMeta {
  id: string;
  name?: string;
  itemCount: number;
  createdAt?: string;
  modifiedAt?: string;
  actId?: string;
}

interface ApifyRunMeta {
  id: string;
  actId: string;
  status: string;
  startedAt?: string;
  finishedAt?: string;
  defaultDatasetId?: string;
  itemCount?: number;
}

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID?.trim() || 'lumad-lingua';
const FIREBASE_WEB_API_KEY =
  process.env.FIREBASE_WEB_API_KEY?.trim() || 'AIzaSyAEoX3tPYhWij_6g6p8BbfBwlY8fa0DwNk';
const BOOTSTRAP_ADMIN_EMAILS = new Set(['marvinkentumando@gmail.com']);

function normalizeApifyActorId(raw: string | undefined, fallback: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return fallback;
  return trimmed.includes('/') ? trimmed.replace('/', '~') : trimmed;
}

function resolveFacebookActorId(usePageScraper: boolean): string {
  if (usePageScraper) {
    return normalizeApifyActorId(
      process.env.APIFY_FACEBOOK_POSTS_ACTOR_ID ?? process.env.APIFY_FACEBOOK_ACTOR_ID,
      'apify~facebook-posts-scraper'
    );
  }
  const searchOverride = normalizeApifyActorId(process.env.APIFY_FACEBOOK_SEARCH_ACTOR_ID, '');
  if (searchOverride) return searchOverride;
  const legacyActor = normalizeApifyActorId(process.env.APIFY_FACEBOOK_ACTOR_ID, '');
  if (legacyActor && legacyActor !== 'apify~facebook-posts-scraper') {
    return legacyActor;
  }
  return 'apify~facebook-search-scraper';
}

function safeUpstreamErrorStatus(status: number): number {
  // AI Studio's nginx proxy intercepts 403 and 502-504 with static HTML pages, discarding JSON error details.
  if (status === 403 || status === 502 || status === 503 || status === 504) {
    return status === 403 ? 424 : 500;
  }
  return status >= 400 && status < 600 ? status : 500;
}

const SAFE_APIFY_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function isValidApifyId(value: string): boolean {
  return SAFE_APIFY_ID_PATTERN.test(value);
}

interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  maxScraperStarts?: number;
}

function createApifyRateLimiter(options: RateLimitOptions = {}): express.RequestHandler {
  const windowMs = options.windowMs ?? 60_000;
  const maxRequests = options.maxRequests ?? 120;
  const maxScraperStarts = options.maxScraperStarts ?? 15;
  const buckets = new Map<string, { count: number; scraperCount: number; resetAt: number }>();

  return (req, res, next) => {
    const now = Date.now();
    if (buckets.size > 2000) {
      for (const [k, entry] of buckets.entries()) {
        if (entry.resetAt <= now) buckets.delete(k);
      }
    }
    const key =
      (req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : '') ||
      req.ip ||
      'unknown';

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, scraperCount: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const isScraperStart = req.method === 'POST' && req.path === '/facebook-posts';
    if (isScraperStart) {
      bucket.scraperCount += 1;
    }

    if (bucket.count > maxRequests || (isScraperStart && bucket.scraperCount > maxScraperStarts)) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        code: 'RATE_LIMITED',
        error: `Too many requests to Apify integration endpoints. Retry in ${retryAfterSec}s.`,
      });
      return;
    }

    next();
  };
}

async function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const customTokenHeader = req.headers['x-firebase-token'];
  const authHeader = req.headers.authorization;
  const idToken =
    typeof customTokenHeader === 'string' && customTokenHeader.trim()
      ? customTokenHeader.trim()
      : typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';

  if (!idToken) {
    res.status(401).json({
      code: 'UNAUTHENTICATED',
      error: 'Authentication required. Sign in as an administrator.',
    });
    return;
  }

  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!lookupRes.ok) {
      res.status(401).json({
        code: 'INVALID_SESSION',
        error: 'Invalid or expired Firebase session.',
      });
      return;
    }

    const lookupData = (await lookupRes.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const fbUser = lookupData?.users?.[0];
    const uid = fbUser?.localId;
    const email = (fbUser?.email ?? '').toLowerCase();

    if (!uid) {
      res.status(401).json({
        code: 'INVALID_IDENTITY',
        error: 'Unable to verify Firebase user identity.',
      });
      return;
    }

    if (BOOTSTRAP_ADMIN_EMAILS.has(email) && fbUser?.emailVerified === true) {
      next();
      return;
    }

    const adminDocRes = await fetch(
      `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/admins/${encodeURIComponent(uid)}`,
      { headers: { Authorization: `Bearer ${idToken}` } }
    );

    if (adminDocRes.ok) {
      const adminDoc = (await adminDocRes.json()) as {
        fields?: {
          role?: { stringValue?: string };
          status?: { stringValue?: string };
        };
      };
      if (adminDoc?.fields?.status?.stringValue === 'suspended') {
        res.status(401).json({
          code: 'ACCOUNT_SUSPENDED',
          error: 'This administrator account is currently suspended (HTTP 403).',
        });
        return;
      }
      const role = adminDoc?.fields?.role?.stringValue;
      if (role === 'admin' || role === 'superAdmin' || role === 'contentAdmin') {
        next();
        return;
      }
      res.status(401).json({
        code: 'FORBIDDEN',
        error: 'Administrator privileges are required (HTTP 403).',
      });
      return;
    }

    if (adminDocRes.status === 429) {
      res.status(429).json({
        code: 'QUOTA_EXCEEDED',
        error: 'Firestore quota temporarily exceeded while verifying administrator role. Please retry shortly.',
      });
      return;
    }

    if (BOOTSTRAP_ADMIN_EMAILS.has(email) && fbUser?.emailVerified !== true) {
      res.status(401).json({
        code: 'UNVERIFIED_ADMIN',
        error: 'Administrator email is not verified yet (HTTP 403). Sign in with Google or verify your email.',
      });
      return;
    }

    res.status(401).json({
      code: 'FORBIDDEN',
      error: 'Administrator privileges are required (HTTP 403).',
    });
  } catch (error) {
    res.status(500).json({
      code: 'AUTH_VERIFICATION_FAILED',
      error: error instanceof Error ? error.message : 'Failed to verify administrator session.',
    });
  }
}


async function fetchApifyDatasetsList(token: string): Promise<ApifyDatasetMeta[]> {
  const all: ApifyDatasetMeta[] = [];
  let offset = 0;
  const PAGE_SIZE = 100;

  while (offset < 500) {
    const res = await fetch(
      `https://api.apify.com/v2/datasets?unnamed=true&desc=true&limit=${PAGE_SIZE}&offset=${offset}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Apify datasets API returned ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
    }
    const payload = (await res.json()) as {
      data?: { total?: number; items?: Array<Record<string, unknown>> };
    };
    const items = Array.isArray(payload?.data?.items) ? payload.data.items : [];
    for (const d of items) {
      all.push({
        id: String(d.id ?? ''),
        name: typeof d.name === 'string' && d.name.trim() ? d.name.trim() : undefined,
        itemCount: Number(d.itemCount ?? 0) || 0,
        createdAt: typeof d.createdAt === 'string' ? d.createdAt : undefined,
        modifiedAt: typeof d.modifiedAt === 'string' ? d.modifiedAt : undefined,
        actId: typeof d.actId === 'string' ? d.actId : undefined,
      });
    }
    offset += items.length;
    const total = Number(payload?.data?.total);
    if (items.length < PAGE_SIZE || (Number.isFinite(total) && offset >= total)) {
      break;
    }
  }
  return all;
}

async function fetchApifyRunsList(
  token: string,
  datasetsMap?: Map<string, ApifyDatasetMeta>
): Promise<ApifyRunMeta[]> {
  const res = await fetch('https://api.apify.com/v2/actor-runs?desc=true&limit=100', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    return [];
  }
  const payload = (await res.json()) as {
    data?: { items?: Array<Record<string, unknown>> };
  };
  const items = Array.isArray(payload?.data?.items) ? payload.data.items : [];
  return items.map((r) => {
    const defaultDatasetId =
      typeof r.defaultDatasetId === 'string' && r.defaultDatasetId.trim()
        ? r.defaultDatasetId.trim()
        : undefined;
    const dsMeta = defaultDatasetId ? datasetsMap?.get(defaultDatasetId) : undefined;
    return {
      id: String(r.id ?? ''),
      actId: typeof r.actId === 'string' ? r.actId : '',
      status: typeof r.status === 'string' ? r.status : 'UNKNOWN',
      startedAt: typeof r.startedAt === 'string' ? r.startedAt : undefined,
      finishedAt: typeof r.finishedAt === 'string' ? r.finishedAt : undefined,
      defaultDatasetId,
      itemCount: dsMeta?.itemCount,
    };
  });
}

async function streamApifyDatasetItems(
  datasetId: string,
  token: string,
  onBatch: (batch: ApifyNormalizedPost[]) => boolean | void | Promise<boolean | void>,
  maxItems = 25000
): Promise<void> {
  const PAGE_SIZE = 1000;
  let offset = 0;

  while (offset < maxItems) {
    const batchLimit = Math.min(PAGE_SIZE, maxItems - offset);
    const url = `https://api.apify.com/v2/datasets/${encodeURIComponent(datasetId)}/items?clean=true&limit=${batchLimit}&offset=${offset}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(
        `Apify dataset (${datasetId}) returned ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`
      );
    }

    const totalHeader = Number(res.headers.get('x-apify-pagination-total'));
    const rawItems = (await res.json()) as unknown;
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      break;
    }

    const normalizedBatch: ApifyNormalizedPost[] = [];
    for (let i = 0; i < rawItems.length; i += 1) {
      const item = rawItems[i];
      if (item && typeof item === 'object') {
        const normalized = normalizeApifyPostItem(
          item as Record<string, unknown>,
          offset + i,
          datasetId
        );
        if (normalized) {
          normalizedBatch.push(normalized);
        }
      }
    }

    if (normalizedBatch.length > 0) {
      const shouldContinue = await onBatch(normalizedBatch);
      if (shouldContinue === false) {
        break;
      }
    }

    // With clean=true, Apify strips empty records after slicing `batchLimit` raw items,
    // so `rawItems.length` can be < `batchLimit` even when more raw items remain.
    if (Number.isFinite(totalHeader) && totalHeader > 0) {
      offset += batchLimit;
      if (offset >= totalHeader) {
        break;
      }
    } else {
      offset += rawItems.length;
      if (rawItems.length < batchLimit) {
        break;
      }
    }
  }
}

async function fetchAllApifyDatasetItems(
  datasetId: string,
  token: string,
  maxItems = 25000
): Promise<ApifyNormalizedPost[]> {
  const dedup = new IncrementalPostDeduplicator(maxItems);
  await streamApifyDatasetItems(
    datasetId,
    token,
    (batch) => {
      dedup.addBatch(batch);
      return !dedup.isFull;
    },
    maxItems
  );
  return dedup.toSortedArray();
}

const IS_SERVERLESS_RUNTIME = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME
);
const APIFY_RUNTIME_CONFIG_PATH = IS_SERVERLESS_RUNTIME
  ? path.join('/tmp', 'apify-runtime-config.json')
  : path.resolve(process.cwd(), 'data', 'apify-runtime-config.json');

interface ApifyTokenEntry {
  id: string;
  label: string;
  token: string;
  addedAt: string;
}

interface ApifyRuntimeConfig {
  apiTokens?: ApifyTokenEntry[];
  apiToken?: string;
  updatedAt?: string;
}

interface ResolvedApifyToken {
  id: string;
  label: string;
  token: string;
  source: 'settings' | 'env';
  addedAt?: string;
}

// Tracks which token started each async runId so polling/aborting hits the owning account.
const MAX_RUN_TOKEN_ENTRIES = 500;
const runTokenMap = new Map<string, string>();

function setRunToken(runId: string, token: string): void {
  if (runTokenMap.has(runId)) {
    runTokenMap.delete(runId);
  } else if (runTokenMap.size >= MAX_RUN_TOKEN_ENTRIES) {
    const oldestKey = runTokenMap.keys().next().value;
    if (oldestKey !== undefined) {
      runTokenMap.delete(oldestKey);
    }
  }
  runTokenMap.set(runId, token);
}

let memoryApifyTokens: ApifyTokenEntry[] = [];

function readRuntimeApifyConfig(): ApifyRuntimeConfig {
  try {
    if (fs.existsSync(APIFY_RUNTIME_CONFIG_PATH)) {
      const raw = fs.readFileSync(APIFY_RUNTIME_CONFIG_PATH, 'utf8');
      const parsed = JSON.parse(raw) as ApifyRuntimeConfig;
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.apiTokens) && parsed.apiTokens.length > 0) {
          memoryApifyTokens = parsed.apiTokens;
        }
        return parsed;
      }
    }
  } catch {
    // Ignore read error
  }
  return { apiTokens: memoryApifyTokens };
}

function getNormalizedRuntimeTokens(): ApifyTokenEntry[] {
  const runtime = readRuntimeApifyConfig();
  const list: ApifyTokenEntry[] = [];
  if (Array.isArray(runtime.apiTokens)) {
    for (const item of runtime.apiTokens) {
      const tok = typeof item?.token === 'string' ? item.token.trim() : '';
      if (!tok) continue;
      list.push({
        id: typeof item.id === 'string' && item.id ? item.id : `tok_${list.length + 1}`,
        label:
          typeof item.label === 'string' && item.label.trim()
            ? item.label.trim()
            : `Saved Key ${list.length + 1}`,
        token: tok,
        addedAt: typeof item.addedAt === 'string' ? item.addedAt : runtime.updatedAt ?? new Date().toISOString(),
      });
    }
  }
  const legacyToken = typeof runtime.apiToken === 'string' ? runtime.apiToken.trim() : '';
  if (legacyToken && !list.some((t) => t.token === legacyToken)) {
    list.push({
      id: 'tok_legacy',
      label: list.length === 0 ? 'Saved Key 1' : `Saved Key ${list.length + 1}`,
      token: legacyToken,
      addedAt: runtime.updatedAt ?? new Date().toISOString(),
    });
  }
  return list;
}

function writeRuntimeApifyConfig(tokens: ApifyTokenEntry[], updatedAt?: string): void {
  memoryApifyTokens = tokens;
  try {
    const dir = path.dirname(APIFY_RUNTIME_CONFIG_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (tokens.length === 0) {
      if (fs.existsSync(APIFY_RUNTIME_CONFIG_PATH)) {
        fs.unlinkSync(APIFY_RUNTIME_CONFIG_PATH);
      }
      return;
    }
    const payload: ApifyRuntimeConfig = {
      apiTokens: tokens,
      updatedAt: updatedAt ?? new Date().toISOString(),
    };
    fs.writeFileSync(APIFY_RUNTIME_CONFIG_PATH, JSON.stringify(payload, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Ignore read-only filesystem errors in serverless environments; in-memory cache remains active.
  }
}

function maskToken(token: string): string {
  if (token.length <= 10) return '••••••••';
  return `${token.slice(0, 6)}••••${token.slice(-4)}`;
}

function resolveServerApifyTokens(): ResolvedApifyToken[] {
  const resolved: ResolvedApifyToken[] = [];
  const seenTokens = new Set<string>();

  for (const entry of getNormalizedRuntimeTokens()) {
    if (seenTokens.has(entry.token)) continue;
    seenTokens.add(entry.token);
    resolved.push({
      id: entry.id,
      label: entry.label,
      token: entry.token,
      source: 'settings',
      addedAt: entry.addedAt,
    });
  }

  const envCandidates: string[] = [];
  if (process.env.APIFY_TOKEN?.trim()) {
    envCandidates.push(process.env.APIFY_TOKEN.trim());
  }
  if (process.env.APIFY_TOKENS?.trim()) {
    for (const part of process.env.APIFY_TOKENS.split(',')) {
      const trimmed = part.trim();
      if (trimmed) envCandidates.push(trimmed);
    }
  }

  let envIdx = 1;
  for (const envTok of envCandidates) {
    if (seenTokens.has(envTok)) continue;
    seenTokens.add(envTok);
    resolved.push({
      id: `env_${envIdx}`,
      label: envIdx === 1 ? 'Environment Secret' : `Environment Secret ${envIdx}`,
      token: envTok,
      source: 'env',
    });
    envIdx += 1;
  }

  return resolved;
}

function buildApifyConfigPayload() {
  const runtime = readRuntimeApifyConfig();
  const tokens = resolveServerApifyTokens();
  const primary = tokens[0];
  return {
    configured: tokens.length > 0,
    source: primary?.source ?? ('none' as const),
    maskedToken: primary ? maskToken(primary.token) : null,
    tokenCount: tokens.length,
    ephemeralRuntime: IS_SERVERLESS_RUNTIME,
    tokens: tokens.map((t) => ({
      id: t.id,
      label: t.label,
      source: t.source,
      maskedToken: maskToken(t.token),
      ...(t.addedAt ? { addedAt: t.addedAt } : {}),
    })),
    ...(runtime.updatedAt ? { updatedAt: runtime.updatedAt } : {}),
  };
}

const PORT = Number(process.env.PORT) || 3000;

export function createApiApp(options: { rateLimit?: RateLimitOptions } = {}): express.Express {
  const app = express();
  app.use((req, _res, next) => {
    const maybeParsed = req as express.Request & { _body?: boolean; readableEnded?: boolean };
    if (maybeParsed.readableEnded && maybeParsed.body !== undefined) {
      maybeParsed._body = true;
    }
    next();
  });
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'lumad-lingua-admin' });
  });

  app.use('/api/apify', createApifyRateLimiter(options.rateLimit));
  app.use('/api/apify', requireAdminAuth);

  app.get('/api/apify/config', (_req, res) => {
    res.json(buildApifyConfigPayload());
  });

  async function verifyApifyTokenWithApi(token: string): Promise<{
    ok: boolean;
    status: number;
    username?: string;
    reason?: string;
  }> {
    try {
      const apiRes = await fetch('https://api.apify.com/v2/users/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (apiRes.ok) {
        const payload = (await apiRes.json().catch(() => ({}))) as {
          data?: { username?: string };
        };
        return {
          ok: true,
          status: 200,
          username: typeof payload?.data?.username === 'string' ? payload.data.username : undefined,
        };
      }
      const errText = await apiRes.text().catch(() => '');
      return {
        ok: false,
        status: apiRes.status,
        reason: `Apify rejected token (HTTP ${apiRes.status})${errText ? `: ${errText.slice(0, 160)}` : ''}`,
      };
    } catch (err) {
      return {
        ok: false,
        status: 502,
        reason: err instanceof Error ? err.message : 'Unable to reach Apify API.',
      };
    }
  }

  app.get('/api/apify/validate', async (_req, res) => {
    const tokens = resolveServerApifyTokens();
    if (tokens.length === 0) {
      res.json({
        valid: false,
        configured: false,
        statusCode: 400,
        tokenCount: 0,
        maskedToken: null,
        reason: 'No Apify API token is configured on the server. Add APIFY_TOKEN in System Settings.',
      });
      return;
    }

    let lastStatus = 403;
    let lastReason = 'Apify rejected all configured API tokens.';
    for (const entry of tokens) {
      const check = await verifyApifyTokenWithApi(entry.token);
      if (check.ok) {
        res.json({
          valid: true,
          configured: true,
          statusCode: 200,
          tokenCount: tokens.length,
          maskedToken: maskToken(entry.token),
          username: check.username,
        });
        return;
      }
      lastStatus = check.status;
      lastReason = check.reason || lastReason;
    }

    res.json({
      valid: false,
      configured: true,
      statusCode: lastStatus === 401 || lastStatus === 403 ? 403 : lastStatus,
      tokenCount: tokens.length,
      maskedToken: maskToken(tokens[0].token),
      reason:
        lastStatus === 401 || lastStatus === 403
          ? `Apify API token failed authentication (HTTP ${lastStatus}). Please refresh your APIFY_TOKEN in System Settings.`
          : lastReason,
    });
  });

  app.post('/api/apify/validate', async (req, res) => {
    const body = (req.body ?? {}) as { apiToken?: unknown };
    const rawToken = typeof body.apiToken === 'string' ? body.apiToken.trim() : '';
    if (!rawToken) {
      res.status(400).json({
        valid: false,
        configured: false,
        statusCode: 400,
        reason: 'Please provide an Apify API token to validate.',
      });
      return;
    }
    const check = await verifyApifyTokenWithApi(rawToken);
    if (check.ok) {
      res.json({
        valid: true,
        configured: true,
        statusCode: 200,
        maskedToken: maskToken(rawToken),
        username: check.username,
      });
      return;
    }
    res.json({
      valid: false,
      configured: true,
      statusCode: check.status === 401 || check.status === 403 ? 403 : check.status,
      maskedToken: maskToken(rawToken),
      reason:
        check.status === 401 || check.status === 403
          ? `Apify rejected this API token (HTTP ${check.status}). Generate a fresh token in Apify Console and update System Settings.`
          : check.reason || 'Failed to validate Apify API token.',
    });
  });

  app.post('/api/apify/config', (req, res) => {
    const body = (req.body ?? {}) as {
      apiToken?: unknown;
      label?: unknown;
      clearToken?: unknown;
      removeTokenId?: unknown;
      promoteTokenId?: unknown;
    };

    if (body.clearToken === true) {
      writeRuntimeApifyConfig([]);
      res.json(buildApifyConfigPayload());
      return;
    }

    if (typeof body.removeTokenId === 'string' && body.removeTokenId.trim()) {
      const targetId = body.removeTokenId.trim();
      const next = getNormalizedRuntimeTokens().filter((t) => t.id !== targetId);
      writeRuntimeApifyConfig(next, new Date().toISOString());
      res.json(buildApifyConfigPayload());
      return;
    }

    if (typeof body.promoteTokenId === 'string' && body.promoteTokenId.trim()) {
      const targetId = body.promoteTokenId.trim();
      const existing = getNormalizedRuntimeTokens();
      const idx = existing.findIndex((t) => t.id === targetId);
      if (idx === -1) {
        res.status(404).json({ error: 'Selected saved token was not found.' });
        return;
      }
      const [chosen] = existing.splice(idx, 1);
      writeRuntimeApifyConfig([chosen, ...existing], new Date().toISOString());
      res.json(buildApifyConfigPayload());
      return;
    }

    const rawToken = typeof body.apiToken === 'string' ? body.apiToken.trim() : '';
    if (!rawToken) {
      res.status(400).json({ error: 'Please provide a valid APIFY_TOKEN.' });
      return;
    }

    const customLabel = typeof body.label === 'string' ? body.label.trim() : '';
    const updatedAt = new Date().toISOString();
    const existing = getNormalizedRuntimeTokens();
    const existingIdx = existing.findIndex((t) => t.token === rawToken);

    if (existingIdx >= 0) {
      if (customLabel) {
        existing[existingIdx] = { ...existing[existingIdx], label: customLabel };
      }
      writeRuntimeApifyConfig(existing, updatedAt);
    } else {
      const nextEntry: ApifyTokenEntry = {
        id: `tok_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: customLabel || `Saved Key ${existing.length + 1}`,
        token: rawToken,
        addedAt: updatedAt,
      };
      writeRuntimeApifyConfig([...existing, nextEntry], updatedAt);
    }

    res.json(buildApifyConfigPayload());
  });

  app.get('/api/apify/datasets', async (_req, res) => {
    const tokens = resolveServerApifyTokens();
    if (tokens.length === 0) {
      res.json({ configured: false, datasets: [], runs: [] });
      return;
    }
    try {
      const perTokenResults = await Promise.all(
        tokens.map(async (entry) => {
          try {
            const datasets = await fetchApifyDatasetsList(entry.token);
            const datasetsMap = new Map(datasets.map((d) => [d.id, d]));
            const runs = await fetchApifyRunsList(entry.token, datasetsMap);
            return { entry, datasets, runs, error: null as string | null };
          } catch (err) {
            return {
              entry,
              datasets: [] as ApifyDatasetMeta[],
              runs: [] as ApifyRunMeta[],
              error: err instanceof Error ? err.message : 'Apify request failed.',
            };
          }
        })
      );

      if (perTokenResults.length > 0 && perTokenResults.every((r) => r.error !== null)) {
        res.status(500).json({
          error: perTokenResults[0].error || 'Failed to list Apify datasets across configured tokens.',
        });
        return;
      }

      const seenDatasets = new Map<string, ApifyDatasetMeta>();
      const seenRuns = new Map<string, ApifyRunMeta>();

      for (const { datasets, runs } of perTokenResults) {
        for (const ds of datasets) {
          if (ds.id && !seenDatasets.has(ds.id)) {
            seenDatasets.set(ds.id, ds);
          }
        }
        for (const run of runs) {
          if (run.id && !seenRuns.has(run.id)) {
            seenRuns.set(run.id, run);
          }
        }
      }

      const datasets = Array.from(seenDatasets.values()).sort(
        (a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime()
      );
      const runs = Array.from(seenRuns.values()).sort(
        (a, b) => new Date(b.startedAt ?? 0).getTime() - new Date(a.startedAt ?? 0).getTime()
      );

      res.json({ configured: true, datasets, runs });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to list Apify datasets.',
      });
    }
  });

  app.get('/api/apify/facebook-posts', async (req, res) => {
    const tokens = resolveServerApifyTokens();
    const modeParam = typeof req.query.mode === 'string' ? req.query.mode : 'search';
    const datasetParam = typeof req.query.datasetId === 'string' ? req.query.datasetId.trim() : 'last';
    if (datasetParam !== 'last' && datasetParam !== 'all' && !isValidApifyId(datasetParam)) {
      res.status(400).json({ error: 'Invalid Apify datasetId format.' });
      return;
    }
    const streamMode = req.query.stream === 'ndjson';
    const rawOffset = Number(req.query.offset);
    const rawLimit = Number(req.query.limit);
    const pageOffset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0;
    const pageLimit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(10000, Math.floor(rawLimit)) : null;
    const actorId = resolveFacebookActorId(modeParam === 'page');

    const sliceForPagination = (allPosts: ApifyNormalizedPost[]) => {
      if (pageLimit === null && pageOffset === 0) {
        return {
          posts: allPosts,
          totalCount: allPosts.length,
          hasMore: false,
          nextOffset: null as number | null,
        };
      }
      const effectiveLimit = pageLimit ?? allPosts.length;
      const sliced = allPosts.slice(pageOffset, pageOffset + effectiveLimit);
      const next = pageOffset + sliced.length;
      const hasMore = next < allPosts.length;
      return {
        posts: sliced,
        totalCount: allPosts.length,
        hasMore,
        nextOffset: hasMore ? next : null,
      };
    };

    if (tokens.length === 0) {
      res.json({
        configured: false,
        actorId,
        mode: 'cached',
        posts: [],
        message: 'APIFY_TOKEN is not configured on the server. Add APIFY_TOKEN in System Settings or Secrets to enable live Facebook scraping.',
      });
      return;
    }

    try {
      if (datasetParam === 'all') {
        const datasetTokenMap = new Map<string, string>();
        await runWithConcurrencyLimit(tokens, 3, async (entry) => {
          try {
            const datasets = await fetchApifyDatasetsList(entry.token);
            const datasetsMap = new Map(datasets.map((d) => [d.id, d]));
            const runs = await fetchApifyRunsList(entry.token, datasetsMap);

            for (const d of datasets) {
              if (d.itemCount > 0 && d.id && !datasetTokenMap.has(d.id)) {
                datasetTokenMap.set(d.id, entry.token);
              }
            }
            for (const r of runs) {
              if (
                r.defaultDatasetId &&
                r.status === 'SUCCEEDED' &&
                (r.itemCount ?? 1) > 0 &&
                !datasetTokenMap.has(r.defaultDatasetId)
              ) {
                datasetTokenMap.set(r.defaultDatasetId, entry.token);
              }
            }
          } catch {
            // Skip failing/expired token when aggregating across accounts
          }
        });

        const entries = Array.from(datasetTokenMap.entries());
        if (entries.length === 0) {
          if (streamMode) {
            res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
            res.end();
            return;
          }
          res.json({
            configured: true,
            actorId,
            mode: 'cached',
            posts: [],
            datasetsCount: 0,
            message: 'No populated Apify datasets or old runs found in your configured accounts yet. Click "Run Apify Scraper" to fetch posts.',
          });
          return;
        }

        const dedup = new IncrementalPostDeduplicator(25000);
        if (streamMode) {
          res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        }

        await runWithConcurrencyLimit(entries, 3, async ([id, tok]) => {
          if (dedup.isFull) return;
          try {
            await streamApifyDatasetItems(
              id,
              tok,
              (batch) => {
                const accepted = dedup.addBatch(batch);
                if (streamMode && accepted.length > 0 && !res.writableEnded) {
                  for (const post of accepted) {
                    res.write(`${JSON.stringify(post)}\n`);
                  }
                }
                return !dedup.isFull;
              },
              25000
            );
          } catch {
            // Skip failing dataset and continue streaming remaining datasets
          }
        });

        if (streamMode) {
          res.end();
          return;
        }

        const merged = dedup.toSortedArray();
        const paged = sliceForPagination(merged);
        res.json({
          configured: true,
          actorId,
          mode: 'cached',
          posts: paged.posts,
          totalCount: paged.totalCount,
          hasMore: paged.hasMore,
          nextOffset: paged.nextOffset,
          truncated: dedup.truncated,
          datasetsCount: entries.length,
        });
        return;
      }

      if (datasetParam && datasetParam !== 'last') {
        let lastErr: Error | null = null;
        for (const entry of tokens) {
          try {
            if (streamMode) {
              const dedup = new IncrementalPostDeduplicator(25000);
              res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
              await streamApifyDatasetItems(
                datasetParam,
                entry.token,
                (batch) => {
                  const accepted = dedup.addBatch(batch);
                  if (!res.writableEnded) {
                    for (const post of accepted) {
                      res.write(`${JSON.stringify(post)}\n`);
                    }
                  }
                  return !dedup.isFull;
                },
                25000
              );
              res.end();
              return;
            }
            const posts = await fetchAllApifyDatasetItems(datasetParam, entry.token);
            const paged = sliceForPagination(posts);
            res.json({
              configured: true,
              actorId,
              mode: 'cached',
              datasetId: datasetParam,
              posts: paged.posts,
              totalCount: paged.totalCount,
              hasMore: paged.hasMore,
              nextOffset: paged.nextOffset,
            });
            return;
          } catch (err) {
            lastErr = err instanceof Error ? err : new Error(String(err));
          }
        }
        res.status(404).json({
          error: lastErr?.message || `Dataset ${datasetParam} was not accessible with any configured Apify token.`,
        });
        return;
      }

      const lastRuns = await Promise.all(
        tokens.map(async (entry) => {
          try {
            const runMetaRes = await fetch(
              `https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}/runs/last?status=SUCCEEDED`,
              { headers: { Authorization: `Bearer ${entry.token}` } }
            );
            if (!runMetaRes.ok) return null;
            const runMeta = (await runMetaRes.json()) as {
              data?: { defaultDatasetId?: string; startedAt?: string };
            };
            const dsId = runMeta?.data?.defaultDatasetId;
            if (!dsId) return null;
            return {
              token: entry.token,
              datasetId: dsId,
              startedAt: runMeta?.data?.startedAt ?? '',
            };
          } catch {
            return null;
          }
        })
      );

      const newest = lastRuns
        .filter((x): x is { token: string; datasetId: string; startedAt: string } => Boolean(x))
        .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())[0];

      if (!newest) {
        if (streamMode) {
          res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
          res.end();
          return;
        }
        res.json({
          configured: true,
          actorId,
          mode: 'cached',
          posts: [],
          message: 'No previous succeeded run found for this actor. Select "All Runs & Datasets" or click "Run Apify Scraper".',
        });
        return;
      }

      if (streamMode) {
        const dedup = new IncrementalPostDeduplicator(25000);
        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        await streamApifyDatasetItems(
          newest.datasetId,
          newest.token,
          (batch) => {
            const accepted = dedup.addBatch(batch);
            if (!res.writableEnded) {
              for (const post of accepted) {
                res.write(`${JSON.stringify(post)}\n`);
              }
            }
            return !dedup.isFull;
          },
          25000
        );
        res.end();
        return;
      }

      const posts = await fetchAllApifyDatasetItems(newest.datasetId, newest.token);
      const paged = sliceForPagination(posts);
      res.json({
        configured: true,
        actorId,
        mode: 'cached',
        datasetId: newest.datasetId,
        posts: paged.posts,
        totalCount: paged.totalCount,
        hasMore: paged.hasMore,
        nextOffset: paged.nextOffset,
      });
    } catch (error) {
      if (streamMode && res.headersSent) {
        res.end();
        return;
      }
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to fetch Apify Facebook dataset.',
      });
    }
  });

  app.post('/api/apify/facebook-posts', async (req, res) => {
    const tokens = resolveServerApifyTokens();
    const body = (req.body ?? {}) as {
      searchTerm?: unknown;
      pageUrl?: unknown;
      resultsLimit?: unknown;
    };

    const pageUrl = typeof body.pageUrl === 'string' ? body.pageUrl.trim() : '';
    const searchTerm =
      typeof body.searchTerm === 'string' && body.searchTerm.trim()
        ? body.searchTerm.trim()
        : 'Mansaka';

    const fetchAll = body.resultsLimit === 'all' || body.resultsLimit === 0;
    const rawLimit = Number(body.resultsLimit);
    const resultsLimit = Number.isFinite(rawLimit)
      ? Math.min(5000, Math.max(1, Math.round(rawLimit)))
      : 25;

    const usePageScraper = Boolean(pageUrl);
    const actorId = resolveFacebookActorId(usePageScraper);

    if (tokens.length === 0) {
      res.status(412).json({
        error: 'APIFY_TOKEN is not configured on the server. Configure it in System Settings or Secrets.',
      });
      return;
    }

    if (usePageScraper) {
      try {
        const parsed = new URL(pageUrl);
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          res.status(400).json({ error: 'Facebook Page URL must use http or https.' });
          return;
        }
      } catch {
        res.status(400).json({ error: 'Please enter a valid Facebook Page URL.' });
        return;
      }
    }

    const actorInput: Record<string, unknown> = usePageScraper
      ? {
          startUrls: [{ url: pageUrl }],
          includeVideoTranscripts: false,
          ...(fetchAll ? {} : { resultsLimit }),
        }
      : {
          searchTerms: [searchTerm],
          searchType: 'posts',
          ...(fetchAll ? {} : { resultsLimit }),
        };

    const FAILOVER_STATUSES = new Set([401, 402, 403, 429]);
    let lastStatus = 502;
    let lastError = 'Failed to start Apify Facebook scraper.';

    try {
      const url = `https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}/runs`;
      for (let i = 0; i < tokens.length; i += 1) {
        const entry = tokens[i];
        const apifyRes = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${entry.token}`,
          },
          body: JSON.stringify(actorInput),
        });

        if (!apifyRes.ok) {
          const errText = await apifyRes.text().catch(() => '');
          lastStatus = apifyRes.status;
          lastError = `Apify actor (${actorId}) failed on ${entry.label} with HTTP ${apifyRes.status}${errText ? `: ${errText.slice(0, 250)}` : ''}`;
          if (FAILOVER_STATUSES.has(apifyRes.status) && i < tokens.length - 1) {
            continue;
          }
          res.status(safeUpstreamErrorStatus(lastStatus)).json({ error: lastError, upstreamStatus: lastStatus });
          return;
        }

        const payload = (await apifyRes.json()) as {
          data?: {
            id?: string;
            status?: string;
            defaultDatasetId?: string;
            startedAt?: string;
            statusMessage?: string;
          };
        };

        const run = payload?.data;
        if (!run?.id) {
          res.status(500).json({ error: 'Apify did not return a run ID.' });
          return;
        }

        setRunToken(run.id, entry.token);
        res.status(202).json({
          runId: run.id,
          actorId,
          datasetId: run.defaultDatasetId ?? '',
          status: run.status ?? 'RUNNING',
          startedAt: run.startedAt,
          statusMessage: run.statusMessage,
          tokenLabel: entry.label,
        });
        return;
      }

      res.status(safeUpstreamErrorStatus(lastStatus)).json({ error: lastError, upstreamStatus: lastStatus });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to start Apify Facebook scraper.',
      });
    }
  });

  app.get('/api/apify/runs/:runId', async (req, res) => {
    const runId = req.params.runId;
    if (!isValidApifyId(runId)) {
      res.status(400).json({ error: 'Invalid Apify runId format.' });
      return;
    }
    const tokens = resolveServerApifyTokens();
    if (tokens.length === 0) {
      res.status(412).json({ error: 'APIFY_TOKEN is not configured on the server.' });
      return;
    }

    const pinnedToken = runTokenMap.get(runId);
    const orderedTokens = pinnedToken
      ? [pinnedToken, ...tokens.map((t) => t.token).filter((t) => t !== pinnedToken)]
      : tokens.map((t) => t.token);

    try {
      let lastStatus = 404;
      let lastErrText = '';

      for (const tok of orderedTokens) {
        const runRes = await fetch(
          `https://api.apify.com/v2/actor-runs/${encodeURIComponent(runId)}`,
          { headers: { Authorization: `Bearer ${tok}` } }
        );
        if (!runRes.ok) {
          lastStatus = runRes.status;
          lastErrText = await runRes.text().catch(() => '');
          continue;
        }

        setRunToken(runId, tok);
        const payload = (await runRes.json()) as {
          data?: {
            id?: string;
            actId?: string;
            status?: string;
            defaultDatasetId?: string;
            startedAt?: string;
            finishedAt?: string;
            statusMessage?: string;
          };
        };
        const run = payload?.data;
        const status = run?.status ?? 'UNKNOWN';
        const datasetId = run?.defaultDatasetId ?? '';

        let posts: ApifyNormalizedPost[] | undefined;
        if (status === 'SUCCEEDED' && datasetId) {
          posts = await fetchAllApifyDatasetItems(datasetId, tok);
        }

        res.json({
          runId: run?.id ?? runId,
          actorId: run?.actId ?? '',
          datasetId,
          status,
          startedAt: run?.startedAt,
          finishedAt: run?.finishedAt,
          statusMessage: run?.statusMessage,
          ...(posts !== undefined ? { posts } : {}),
        });
        return;
      }

      res.status(safeUpstreamErrorStatus(lastStatus)).json({
        error: `Apify run status check failed (${lastStatus})${lastErrText ? `: ${lastErrText.slice(0, 200)}` : ''}`,
        upstreamStatus: lastStatus,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to poll Apify run status.',
      });
    }
  });

  app.post('/api/apify/runs/:runId/abort', async (req, res) => {
    const runId = req.params.runId;
    if (!isValidApifyId(runId)) {
      res.status(400).json({ error: 'Invalid Apify runId format.' });
      return;
    }
    const tokens = resolveServerApifyTokens();
    if (tokens.length === 0) {
      res.status(412).json({ error: 'APIFY_TOKEN is not configured on the server.' });
      return;
    }

    const pinnedToken = runTokenMap.get(runId);
    const orderedTokens = pinnedToken
      ? [pinnedToken, ...tokens.map((t) => t.token).filter((t) => t !== pinnedToken)]
      : tokens.map((t) => t.token);

    try {
      let lastStatus = 404;
      let lastErrText = '';
      for (const tok of orderedTokens) {
        const abortRes = await fetch(
          `https://api.apify.com/v2/actor-runs/${encodeURIComponent(runId)}/abort`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${tok}` },
          }
        );
        if (!abortRes.ok) {
          lastStatus = abortRes.status;
          lastErrText = await abortRes.text().catch(() => '');
          continue;
        }
        res.json({ aborted: true, runId });
        return;
      }
      res.status(safeUpstreamErrorStatus(lastStatus)).json({
        error: `Failed to abort Apify run (${lastStatus})${lastErrText ? `: ${lastErrText.slice(0, 200)}` : ''}`,
        upstreamStatus: lastStatus,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to abort Apify run.',
      });
    }
  });

  return app;
}

async function startServer() {
  const app = createApiApp();
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Lumad Lingua Admin running on http://0.0.0.0:${PORT}`);
  });
}

const IS_DIRECT_ENTRY =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (!IS_SERVERLESS_RUNTIME && IS_DIRECT_ENTRY) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
