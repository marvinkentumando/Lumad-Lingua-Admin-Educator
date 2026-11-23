import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  createDocument,
  deleteDocument,
  isValidCollection,
  readDatabase,
  resetDatabase,
  updateDocument,
  writeDatabase,
} from './server/store.ts';
import type { LumadDatabase } from './src/types/lumad.ts';

interface ApifyNormalizedPost {
  id: string;
  message: string;
  created_time: string;
  author: string;
  permalink_url?: string;
  likesCount?: number;
  commentsCount?: number;
  sharesCount?: number;
  datasetId?: string;
}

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

const FIREBASE_PROJECT_ID = 'lumad-lingua';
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
    res.status(401).json({ error: 'Authentication required. Sign in as an administrator.' });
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
      res.status(401).json({ error: 'Invalid or expired Firebase session.' });
      return;
    }

    const lookupData = (await lookupRes.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const fbUser = lookupData?.users?.[0];
    const uid = fbUser?.localId;
    const email = (fbUser?.email ?? '').toLowerCase();

    if (!uid) {
      res.status(401).json({ error: 'Unable to verify Firebase user identity.' });
      return;
    }

    const adminDocRes = await fetch(
      `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/admins/${encodeURIComponent(uid)}`,
      { headers: { Authorization: `Bearer ${idToken}` } }
    );

    if (adminDocRes.ok) {
      const adminDoc = (await adminDocRes.json()) as {
        fields?: { role?: { stringValue?: string } };
      };
      const role = adminDoc?.fields?.role?.stringValue;
      if (role === 'admin' || role === 'superAdmin' || role === 'contentAdmin') {
        res.locals.adminAuth = { uid, email, idToken };
        next();
        return;
      }
      res.status(403).json({ error: 'Administrator privileges are required.' });
      return;
    }

    if (BOOTSTRAP_ADMIN_EMAILS.has(email) && fbUser?.emailVerified === true) {
      res.locals.adminAuth = { uid, email, idToken };
      next();
      return;
    }

    res.status(403).json({ error: 'Administrator privileges are required.' });
  } catch (error) {
    res.status(502).json({
      error: error instanceof Error ? error.message : 'Failed to verify administrator session.',
    });
  }
}

function normalizeApifyPostItem(
  raw: Record<string, unknown>,
  idx: number,
  datasetId?: string
): ApifyNormalizedPost | null {
  const textCandidates = [
    raw.text,
    raw.message,
    raw.postText,
    raw.caption,
    raw.description,
    raw.content,
    raw.story,
    raw.title,
  ];
  const messageRaw = textCandidates.find((v) => typeof v === 'string' && v.trim().length > 0);
  if (typeof messageRaw !== 'string') return null;

  const userObj = raw.user && typeof raw.user === 'object' ? (raw.user as Record<string, unknown>) : null;
  const fromObj = raw.from && typeof raw.from === 'object' ? (raw.from as Record<string, unknown>) : null;

  const authorCandidate = [
    raw.pageName,
    raw.authorName,
    raw.author,
    userObj?.name,
    fromObj?.name,
  ].find((v) => typeof v === 'string' && v.trim().length > 0);

  const timeCandidate = [raw.time, raw.createdAt, raw.created_time, raw.timestamp].find(
    (v) => typeof v === 'string' || typeof v === 'number'
  );
  let createdTime = new Date().toISOString();
  if (typeof timeCandidate === 'string') {
    const parsed = new Date(timeCandidate);
    if (!Number.isNaN(parsed.getTime())) createdTime = parsed.toISOString();
  } else if (typeof timeCandidate === 'number') {
    const ms = timeCandidate < 1e12 ? timeCandidate * 1000 : timeCandidate;
    const parsed = new Date(ms);
    if (!Number.isNaN(parsed.getTime())) createdTime = parsed.toISOString();
  }

  const urlCandidate = [raw.url, raw.postUrl, raw.topLevelUrl, raw.permalink_url, raw.link].find(
    (v) => typeof v === 'string' && v.startsWith('http')
  );

  const idCandidate = [raw.postId, raw.id, raw.facebookId].find(
    (v) => typeof v === 'string' && v.trim().length > 0
  );

  const toCount = (val: unknown): number | undefined => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };

  return {
    id: typeof idCandidate === 'string' ? idCandidate : `apify_fb_${idx}_${Date.now()}`,
    message: messageRaw.trim(),
    created_time: createdTime,
    author: typeof authorCandidate === 'string' ? authorCandidate.trim() : 'Mansaka Community Member',
    permalink_url: typeof urlCandidate === 'string' ? urlCandidate : undefined,
    likesCount: toCount(raw.likes ?? raw.likesCount),
    commentsCount: toCount(raw.comments ?? raw.commentsCount),
    sharesCount: toCount(raw.shares ?? raw.sharesCount),
    ...(datasetId ? { datasetId } : {}),
  };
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

async function fetchAllApifyDatasetItems(
  datasetId: string,
  token: string,
  maxItems = 5000
): Promise<ApifyNormalizedPost[]> {
  const PAGE_SIZE = 1000;
  let offset = 0;
  const collected: ApifyNormalizedPost[] = [];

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

    const rawItems = (await res.json()) as unknown;
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      break;
    }

    for (let i = 0; i < rawItems.length; i += 1) {
      const item = rawItems[i];
      if (item && typeof item === 'object') {
        const normalized = normalizeApifyPostItem(
          item as Record<string, unknown>,
          offset + i,
          datasetId
        );
        if (normalized) {
          collected.push(normalized);
        }
      }
    }

    const totalHeader = Number(res.headers.get('x-apify-pagination-total'));
    offset += rawItems.length;
    if (rawItems.length < batchLimit) {
      break;
    }
    if (Number.isFinite(totalHeader) && offset >= totalHeader) {
      break;
    }
  }

  return collected;
}

function deduplicatePosts(posts: ApifyNormalizedPost[]): ApifyNormalizedPost[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const result: ApifyNormalizedPost[] = [];
  for (const post of posts) {
    const hasRealId = Boolean(post.id) && !post.id.startsWith('apify_fb_');
    const contentKey = `${post.author.toLowerCase()}::${post.message.slice(0, 140).toLowerCase()}`;
    if (
      (hasRealId && seenIds.has(post.id)) ||
      seenKeys.has(contentKey) ||
      (post.permalink_url && seenKeys.has(post.permalink_url))
    ) {
      continue;
    }
    if (hasRealId) seenIds.add(post.id);
    seenKeys.add(contentKey);
    if (post.permalink_url) seenKeys.add(post.permalink_url);
    result.push(post);
  }
  return result.sort(
    (a, b) => new Date(b.created_time).getTime() - new Date(a.created_time).getTime()
  );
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
const runTokenMap = new Map<string, string>();

function readRuntimeApifyConfig(): ApifyRuntimeConfig {
  try {
    if (!fs.existsSync(APIFY_RUNTIME_CONFIG_PATH)) return {};
    const raw = fs.readFileSync(APIFY_RUNTIME_CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as ApifyRuntimeConfig;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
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
    // Ignore read-only filesystem errors in serverless environments; in-memory & Firestore remain active.
  }
}

function maskToken(token: string): string {
  if (token.length <= 10) return '••••••••';
  return `${token.slice(0, 6)}••••${token.slice(-4)}`;
}

const FIRESTORE_APIFY_CONFIG_URL = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/admin_secrets/apify_config`;

interface AdminAuthContext {
  uid: string;
  email: string;
  idToken: string;
}

interface FirestoreApifyCache {
  hydrated: boolean;
  synced: boolean;
  tokens: ApifyTokenEntry[];
  updatedAt?: string;
  warning: string | null;
}

let firestoreApifyCache: FirestoreApifyCache = {
  hydrated: false,
  synced: false,
  tokens: [],
  warning: null,
};

function getAdminAuthContext(res: express.Response): AdminAuthContext | null {
  const ctx = res.locals.adminAuth as AdminAuthContext | undefined;
  return ctx && ctx.idToken ? ctx : null;
}

interface FirestoreValue {
  stringValue?: string;
  mapValue?: { fields?: Record<string, FirestoreValue> };
  arrayValue?: { values?: FirestoreValue[] };
}

function parseFirestoreTokenEntries(fields: Record<string, FirestoreValue> | undefined): {
  tokens: ApifyTokenEntry[];
  updatedAt?: string;
} {
  const values = fields?.apiTokens?.arrayValue?.values ?? [];
  const tokens: ApifyTokenEntry[] = [];
  for (const val of values) {
    const itemFields = val?.mapValue?.fields;
    const tok = itemFields?.token?.stringValue?.trim() ?? '';
    if (!tok) continue;
    tokens.push({
      id: itemFields?.id?.stringValue?.trim() || `tok_${tokens.length + 1}`,
      label: itemFields?.label?.stringValue?.trim() || `Saved Key ${tokens.length + 1}`,
      token: tok,
      addedAt: itemFields?.addedAt?.stringValue || new Date().toISOString(),
    });
  }
  const updatedAt = fields?.updatedAt?.stringValue;
  return { tokens, updatedAt };
}

function formatFirestoreSyncWarning(status: number): string {
  if (status === 429) {
    return 'Firebase Firestore quota exceeded (HTTP 429). Token is saved on the server and will sync to Firebase once quota resets.';
  }
  if (status === 403) {
    return 'Firestore security rules blocked admin_secrets/apify_config (HTTP 403). Token is saved locally on the server; add APIFY_TOKEN in Secrets or allow admin access to admin_secrets in Firestore rules for Firebase persistence.';
  }
  return `Unable to sync Apify tokens with Firebase Firestore (HTTP ${status}). Token remains saved on the server.`;
}

async function writeFirestoreApifyTokens(
  adminCtx: AdminAuthContext,
  tokens: ApifyTokenEntry[],
  updatedAt: string
): Promise<{ ok: boolean; warning: string | null }> {
  try {
    const body = {
      fields: {
        apiTokens: {
          arrayValue: {
            values: tokens.map((entry) => ({
              mapValue: {
                fields: {
                  id: { stringValue: entry.id },
                  label: { stringValue: entry.label },
                  token: { stringValue: entry.token },
                  addedAt: { stringValue: entry.addedAt },
                },
              },
            })),
          },
        },
        updatedAt: { stringValue: updatedAt },
        updatedBy: { stringValue: adminCtx.email || adminCtx.uid },
      },
    };

    const writeRes = await fetch(FIRESTORE_APIFY_CONFIG_URL, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminCtx.idToken}`,
      },
      body: JSON.stringify(body),
    });

    if (!writeRes.ok) {
      return {
        ok: false,
        warning: formatFirestoreSyncWarning(writeRes.status),
      };
    }

    firestoreApifyCache = {
      hydrated: true,
      synced: true,
      tokens,
      updatedAt,
      warning: null,
    };
    return { ok: true, warning: null };
  } catch (err) {
    return {
      ok: false,
      warning:
        err instanceof Error
          ? `Firebase sync failed (${err.message}). Token remains saved on the server.`
          : 'Firebase sync failed. Token remains saved on the server.',
    };
  }
}

async function hydrateFirestoreApifyTokens(
  adminCtx: AdminAuthContext | null,
  forceRefresh = false
): Promise<FirestoreApifyCache> {
  if (!adminCtx) {
    return firestoreApifyCache;
  }
  if (firestoreApifyCache.hydrated && firestoreApifyCache.synced && !forceRefresh) {
    return firestoreApifyCache;
  }

  try {
    const getRes = await fetch(FIRESTORE_APIFY_CONFIG_URL, {
      headers: { Authorization: `Bearer ${adminCtx.idToken}` },
    });

    if (getRes.status === 404) {
      const localTokens = getNormalizedRuntimeTokens();
      if (localTokens.length > 0) {
        const now = readRuntimeApifyConfig().updatedAt || new Date().toISOString();
        const migrated = await writeFirestoreApifyTokens(adminCtx, localTokens, now);
        firestoreApifyCache = {
          hydrated: true,
          synced: migrated.ok,
          tokens: localTokens,
          updatedAt: now,
          warning: migrated.warning,
        };
        return firestoreApifyCache;
      }

      firestoreApifyCache = {
        hydrated: true,
        synced: true,
        tokens: [],
        warning: null,
      };
      return firestoreApifyCache;
    }

    if (!getRes.ok) {
      firestoreApifyCache = {
        hydrated: true,
        synced: false,
        tokens: firestoreApifyCache.tokens,
        updatedAt: firestoreApifyCache.updatedAt,
        warning: formatFirestoreSyncWarning(getRes.status),
      };
      return firestoreApifyCache;
    }

    const docData = (await getRes.json().catch(() => ({}))) as {
      fields?: Record<string, FirestoreValue>;
    };
    const parsed = parseFirestoreTokenEntries(docData.fields);
    const localTokens = getNormalizedRuntimeTokens();

    // If Firestore had an empty array while local runtime already holds tokens, promote local tokens.
    if (parsed.tokens.length === 0 && localTokens.length > 0) {
      const now = readRuntimeApifyConfig().updatedAt || new Date().toISOString();
      const migrated = await writeFirestoreApifyTokens(adminCtx, localTokens, now);
      firestoreApifyCache = {
        hydrated: true,
        synced: migrated.ok,
        tokens: localTokens,
        updatedAt: now,
        warning: migrated.warning,
      };
      return firestoreApifyCache;
    }

    // Mirror Firestore-stored tokens to local runtime cache for fast offline/quota fallback.
    if (parsed.tokens.length > 0) {
      writeRuntimeApifyConfig(parsed.tokens, parsed.updatedAt);
    }

    firestoreApifyCache = {
      hydrated: true,
      synced: true,
      tokens: parsed.tokens,
      updatedAt: parsed.updatedAt,
      warning: null,
    };
    return firestoreApifyCache;
  } catch (err) {
    firestoreApifyCache = {
      hydrated: true,
      synced: false,
      tokens: firestoreApifyCache.tokens,
      updatedAt: firestoreApifyCache.updatedAt,
      warning:
        err instanceof Error
          ? `Unable to reach Firebase Firestore (${err.message}).`
          : 'Unable to reach Firebase Firestore.',
    };
    return firestoreApifyCache;
  }
}

function getEffectiveSavedTokens(): ApifyTokenEntry[] {
  const localTokens = getNormalizedRuntimeTokens();
  const merged: ApifyTokenEntry[] = [];
  const seen = new Set<string>();

  for (const entry of firestoreApifyCache.tokens) {
    if (!seen.has(entry.token)) {
      seen.add(entry.token);
      merged.push(entry);
    }
  }
  for (const entry of localTokens) {
    if (!seen.has(entry.token)) {
      seen.add(entry.token);
      merged.push(entry);
    }
  }
  return merged;
}

async function saveEffectiveTokens(
  res: express.Response,
  tokens: ApifyTokenEntry[],
  updatedAt = new Date().toISOString()
): Promise<void> {
  writeRuntimeApifyConfig(tokens, updatedAt);
  const adminCtx = getAdminAuthContext(res);
  if (!adminCtx) {
    firestoreApifyCache = {
      hydrated: true,
      synced: false,
      tokens,
      updatedAt,
      warning: 'Missing verified admin session for Firebase sync.',
    };
    return;
  }

  const syncResult = await writeFirestoreApifyTokens(adminCtx, tokens, updatedAt);
  firestoreApifyCache = {
    hydrated: true,
    synced: syncResult.ok,
    tokens,
    updatedAt,
    warning: syncResult.warning,
  };
}

function resolveServerApifyTokens(): ResolvedApifyToken[] {
  const resolved: ResolvedApifyToken[] = [];
  const seenTokens = new Set<string>();

  for (const entry of getEffectiveSavedTokens()) {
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

async function resolveServerApifyTokensForAdmin(
  res: express.Response,
  forceRefresh = false
): Promise<ResolvedApifyToken[]> {
  await hydrateFirestoreApifyTokens(getAdminAuthContext(res), forceRefresh);
  return resolveServerApifyTokens();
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
    tokens: tokens.map((t) => ({
      id: t.id,
      label: t.label,
      source: t.source,
      maskedToken: maskToken(t.token),
      ...(t.addedAt ? { addedAt: t.addedAt } : {}),
    })),
    firestoreSynced: firestoreApifyCache.synced,
    firestoreWarning: firestoreApifyCache.warning,
    ...(firestoreApifyCache.updatedAt || runtime.updatedAt
      ? { updatedAt: firestoreApifyCache.updatedAt || runtime.updatedAt }
      : {}),
  };
}

const PORT = Number(process.env.PORT) || 3000;

export function createApiApp(): express.Express {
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

  app.use('/api/apify', requireAdminAuth);

  app.get('/api/apify/config', async (_req, res) => {
    await resolveServerApifyTokensForAdmin(res, true);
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
    const tokens = await resolveServerApifyTokensForAdmin(res);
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

  app.post('/api/apify/config', async (req, res) => {
    await hydrateFirestoreApifyTokens(getAdminAuthContext(res), true);
    const body = (req.body ?? {}) as {
      apiToken?: unknown;
      label?: unknown;
      clearToken?: unknown;
      removeTokenId?: unknown;
      promoteTokenId?: unknown;
    };

    if (body.clearToken === true) {
      await saveEffectiveTokens(res, [], new Date().toISOString());
      res.json(buildApifyConfigPayload());
      return;
    }

    if (typeof body.removeTokenId === 'string' && body.removeTokenId.trim()) {
      const targetId = body.removeTokenId.trim();
      const next = getEffectiveSavedTokens().filter((t) => t.id !== targetId);
      await saveEffectiveTokens(res, next, new Date().toISOString());
      res.json(buildApifyConfigPayload());
      return;
    }

    if (typeof body.promoteTokenId === 'string' && body.promoteTokenId.trim()) {
      const targetId = body.promoteTokenId.trim();
      const existing = [...getEffectiveSavedTokens()];
      const idx = existing.findIndex((t) => t.id === targetId);
      if (idx === -1) {
        res.status(404).json({ error: 'Selected saved token was not found.' });
        return;
      }
      const [chosen] = existing.splice(idx, 1);
      await saveEffectiveTokens(res, [chosen, ...existing], new Date().toISOString());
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
    const existing = [...getEffectiveSavedTokens()];
    const existingIdx = existing.findIndex((t) => t.token === rawToken);

    if (existingIdx >= 0) {
      if (customLabel) {
        existing[existingIdx] = { ...existing[existingIdx], label: customLabel };
      }
      await saveEffectiveTokens(res, existing, updatedAt);
    } else {
      const nextEntry: ApifyTokenEntry = {
        id: `tok_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: customLabel || `Saved Key ${existing.length + 1}`,
        token: rawToken,
        addedAt: updatedAt,
      };
      await saveEffectiveTokens(res, [...existing, nextEntry], updatedAt);
    }

    res.json(buildApifyConfigPayload());
  });

  app.get('/api/apify/datasets', async (_req, res) => {
    const tokens = await resolveServerApifyTokensForAdmin(res);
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
        res.status(502).json({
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
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to list Apify datasets.',
      });
    }
  });

  app.get('/api/apify/facebook-posts', async (req, res) => {
    const tokens = await resolveServerApifyTokensForAdmin(res);
    const modeParam = typeof req.query.mode === 'string' ? req.query.mode : 'search';
    const datasetParam = typeof req.query.datasetId === 'string' ? req.query.datasetId.trim() : 'last';
    const actorId = resolveFacebookActorId(modeParam === 'page');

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
        await Promise.all(
          tokens.map(async (entry) => {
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
          })
        );

        const entries = Array.from(datasetTokenMap.entries());
        if (entries.length === 0) {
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
        const batches = await Promise.all(
          entries.map(([id, tok]) => fetchAllApifyDatasetItems(id, tok).catch(() => []))
        );
        const merged = deduplicatePosts(batches.flat());
        res.json({
          configured: true,
          actorId,
          mode: 'cached',
          posts: merged,
          datasetsCount: entries.length,
        });
        return;
      }

      if (datasetParam && datasetParam !== 'last') {
        let lastErr: Error | null = null;
        for (const entry of tokens) {
          try {
            const posts = deduplicatePosts(await fetchAllApifyDatasetItems(datasetParam, entry.token));
            res.json({
              configured: true,
              actorId,
              mode: 'cached',
              datasetId: datasetParam,
              posts,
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
        res.json({
          configured: true,
          actorId,
          mode: 'cached',
          posts: [],
          message: 'No previous succeeded run found for this actor. Select "All Runs & Datasets" or click "Run Apify Scraper".',
        });
        return;
      }

      const posts = deduplicatePosts(await fetchAllApifyDatasetItems(newest.datasetId, newest.token));
      res.json({
        configured: true,
        actorId,
        mode: 'cached',
        datasetId: newest.datasetId,
        posts,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to fetch Apify Facebook dataset.',
      });
    }
  });

  app.post('/api/apify/facebook-posts', async (req, res) => {
    const tokens = await resolveServerApifyTokensForAdmin(res);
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
      res.status(503).json({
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
          res.status(lastStatus).json({ error: lastError });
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
          res.status(502).json({ error: 'Apify did not return a run ID.' });
          return;
        }

        runTokenMap.set(run.id, entry.token);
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

      res.status(lastStatus).json({ error: lastError });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to start Apify Facebook scraper.',
      });
    }
  });

  app.get('/api/apify/runs/:runId', async (req, res) => {
    const tokens = await resolveServerApifyTokensForAdmin(res);
    if (tokens.length === 0) {
      res.status(503).json({ error: 'APIFY_TOKEN is not configured on the server.' });
      return;
    }

    const runId = req.params.runId;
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

        runTokenMap.set(runId, tok);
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
          posts = deduplicatePosts(await fetchAllApifyDatasetItems(datasetId, tok));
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

      res.status(lastStatus).json({
        error: `Apify run status check failed (${lastStatus})${lastErrText ? `: ${lastErrText.slice(0, 200)}` : ''}`,
      });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to poll Apify run status.',
      });
    }
  });

  app.post('/api/apify/runs/:runId/abort', async (req, res) => {
    const tokens = await resolveServerApifyTokensForAdmin(res);
    if (tokens.length === 0) {
      res.status(503).json({ error: 'APIFY_TOKEN is not configured on the server.' });
      return;
    }

    const runId = req.params.runId;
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
      res.status(lastStatus).json({
        error: `Failed to abort Apify run (${lastStatus})${lastErrText ? `: ${lastErrText.slice(0, 200)}` : ''}`,
      });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to abort Apify run.',
      });
    }
  });

  app.get('/api/snapshot', requireAdminAuth, (_req, res) => {
    try {
      const db = readDatabase();
      res.json(db);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to read database.' });
    }
  });

  app.post('/api/reset-seed', requireAdminAuth, (_req, res) => {
    try {
      const db = resetDatabase();
      res.json(db);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to reset database.' });
    }
  });

  app.post('/api/import', requireAdminAuth, (req, res) => {
    try {
      const incoming = req.body as Partial<LumadDatabase>;
      const requiredKeys: (keyof LumadDatabase)[] = [
        'users',
        'learning_units',
        'lessons',
        'learning_activities',
        'vocabulary',
        'achievements',
        'user_progress',
      ];
      for (const key of requiredKeys) {
        if (!Array.isArray(incoming[key])) {
          res.status(400).json({ error: `Invalid import payload: "${key}" must be an array.` });
          return;
        }
      }
      writeDatabase(incoming as LumadDatabase);
      res.json(readDatabase());
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to import dataset.' });
    }
  });

  app.get('/api/:collection', requireAdminAuth, (req, res) => {
    const { collection } = req.params;
    if (!isValidCollection(collection)) {
      res.status(404).json({ error: `Unknown collection: ${collection}` });
      return;
    }
    const db = readDatabase();
    res.json(db[collection]);
  });

  app.post('/api/:collection', requireAdminAuth, (req, res) => {
    const { collection } = req.params;
    if (!isValidCollection(collection)) {
      res.status(404).json({ error: `Unknown collection: ${collection}` });
      return;
    }
    try {
      const created = createDocument(collection, req.body ?? {});
      res.status(201).json(created);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to create document.' });
    }
  });

  app.put('/api/:collection/:id', requireAdminAuth, (req, res) => {
    const { collection, id } = req.params;
    if (!isValidCollection(collection)) {
      res.status(404).json({ error: `Unknown collection: ${collection}` });
      return;
    }
    try {
      const updated = updateDocument(collection, id, req.body ?? {});
      res.json(updated);
    } catch (error) {
      res.status(404).json({ error: error instanceof Error ? error.message : 'Failed to update document.' });
    }
  });

  app.delete('/api/:collection/:id', requireAdminAuth, (req, res) => {
    const { collection, id } = req.params;
    if (!isValidCollection(collection)) {
      res.status(404).json({ error: `Unknown collection: ${collection}` });
      return;
    }
    try {
      const result = deleteDocument(collection, id);
      res.json(result);
    } catch (error) {
      res.status(404).json({ error: error instanceof Error ? error.message : 'Failed to delete document.' });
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

if (!IS_SERVERLESS_RUNTIME) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
