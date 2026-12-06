import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import nodemailer from 'nodemailer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  IncrementalPostDeduplicator,
  normalizeApifyPostItem,
  runWithConcurrencyLimit,
  type ApifyNormalizedPost,
} from './src/lib/apifyPostHelpers.ts';
import {
  buildAdminTempCredentialsEmail,
  buildPasswordResetEmail,
  buildVerificationEmail,
} from './src/lib/emailTemplates.ts';
import type { AdminRole, AppNotification } from './src/types/lumad.ts';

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

function resolveRateLimitKey(req: express.Request): string {
  // Rely on Express req.ip (configured with trust proxy = 1) instead of trusting client-supplied X-Forwarded-For left-most hops.
  return req.ip || req.socket?.remoteAddress || 'unknown';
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
    const key = resolveRateLimitKey(req);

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

interface StaffAuthContext {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: AdminRole;
  idToken: string;
}

async function verifyStaffSession(
  req: express.Request,
  res: express.Response,
  allowedRoles: ReadonlySet<AdminRole>
): Promise<StaffAuthContext | null> {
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
      error: 'Authentication required. Sign in with an authorized account.',
    });
    return null;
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
      return null;
    }

    const lookupData = (await lookupRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        providerUserInfo?: Array<{ providerId?: string }>;
      }>;
    };
    const fbUser = lookupData?.users?.[0];
    const uid = fbUser?.localId;
    const email = (fbUser?.email ?? '').toLowerCase();
    const emailVerified = fbUser?.emailVerified === true;
    const hasPasswordProvider =
      !Array.isArray(fbUser?.providerUserInfo) ||
      fbUser.providerUserInfo.length === 0 ||
      fbUser.providerUserInfo.some((p) => p?.providerId === 'password');

    if (!uid) {
      res.status(401).json({
        code: 'INVALID_IDENTITY',
        error: 'Unable to verify Firebase user identity.',
      });
      return null;
    }

    let adminDocRes: Response | null = null;
    try {
      adminDocRes = await fetch(
        `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/admins/${encodeURIComponent(uid)}`,
        { headers: { Authorization: `Bearer ${idToken}` } }
      );
    } catch {
      adminDocRes = null;
    }

    if (adminDocRes && adminDocRes.ok) {
      const adminDoc = (await adminDocRes.json()) as {
        fields?: {
          role?: { stringValue?: string };
          status?: { stringValue?: string };
          mustChangePassword?: { booleanValue?: boolean };
        };
      };
      if (adminDoc?.fields?.status?.stringValue === 'suspended') {
        res.status(401).json({
          code: 'ACCOUNT_SUSPENDED',
          error: 'This account is currently suspended (HTTP 403).',
        });
        return null;
      }
      if (adminDoc?.fields?.mustChangePassword?.booleanValue === true) {
        res.status(401).json({
          code: 'PASSWORD_CHANGE_REQUIRED',
          error: 'You must replace your temporary password before accessing staff endpoints (HTTP 403).',
        });
        return null;
      }
      if (!emailVerified && hasPasswordProvider) {
        res.status(401).json({
          code: 'EMAIL_NOT_VERIFIED',
          error: 'Please verify your email address before accessing staff resources (HTTP 403).',
        });
        return null;
      }
      const rawRole = adminDoc?.fields?.role?.stringValue;
      const normalizedRole: AdminRole =
        rawRole === 'admin' || rawRole === 'superAdmin' || rawRole === 'contentAdmin'
          ? 'admin'
          : rawRole === 'educator'
            ? 'educator'
            : rawRole === 'learner'
              ? 'learner'
              : BOOTSTRAP_ADMIN_EMAILS.has(email) && emailVerified
                ? 'admin'
                : 'learner';

      if (allowedRoles.has(normalizedRole)) {
        return { uid, email, emailVerified, role: normalizedRole, idToken };
      }
      res.status(401).json({
        code: 'FORBIDDEN',
        error: 'Insufficient privileges for this action (HTTP 403).',
      });
      return null;
    }

    if (adminDocRes && adminDocRes.status === 429) {
      res.status(429).json({
        code: 'QUOTA_EXCEEDED',
        error: 'Firestore quota temporarily exceeded while verifying role. Please retry shortly.',
      });
      return null;
    }

    if (BOOTSTRAP_ADMIN_EMAILS.has(email) && emailVerified) {
      if (allowedRoles.has('admin')) {
        return { uid, email, emailVerified, role: 'admin', idToken };
      }
    }

    if (BOOTSTRAP_ADMIN_EMAILS.has(email) && !emailVerified) {
      res.status(401).json({
        code: 'UNVERIFIED_ADMIN',
        error: 'Administrator email is not verified yet (HTTP 403). Sign in with Google or verify your email.',
      });
      return null;
    }

    res.status(401).json({
      code: 'FORBIDDEN',
      error: 'Authorized role privileges are required (HTTP 403).',
    });
    return null;
  } catch (error) {
    res.status(500).json({
      code: 'AUTH_VERIFICATION_FAILED',
      error: error instanceof Error ? error.message : 'Failed to verify user session.',
    });
    return null;
  }
}

async function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const ctx = await verifyStaffSession(req, res, new Set<AdminRole>(['admin']));
  if (!ctx) return;
  (req as express.Request & { authContext?: StaffAuthContext }).authContext = ctx;
  next();
}

async function requireStaffAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const ctx = await verifyStaffSession(req, res, new Set<AdminRole>(['admin', 'educator']));
  if (!ctx) return;
  (req as express.Request & { authContext?: StaffAuthContext }).authContext = ctx;
  next();
}

export function generateSecureTempPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];
  while (chars.length < length) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export interface EmailSendPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export type EmailSenderFn = (payload: EmailSendPayload) => Promise<void>;

interface EmailTransportConfig {
  configured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  from: string | null;
  resendApiKey?: string;
  smtp?: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
  };
}

function resolveEmailTransportConfig(): EmailTransportConfig {
  const resendKey = process.env.RESEND_API_KEY?.trim() || '';
  const smtpHost = process.env.SMTP_HOST?.trim() || '';
  const smtpPort = Number(process.env.SMTP_PORT?.trim() || '465') || 465;
  const smtpUser = process.env.SMTP_USER?.trim() || '';
  const smtpPass = process.env.SMTP_PASS?.trim() || '';
  const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser || '';

  if (resendKey) {
    return {
      configured: true,
      provider: 'resend',
      from: smtpFrom || 'Lumad Lingua <onboarding@resend.dev>',
      resendApiKey: resendKey,
    };
  }
  if (smtpHost && smtpUser && smtpPass) {
    return {
      configured: true,
      provider: 'smtp',
      from: smtpFrom || smtpUser,
      smtp: {
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        user: smtpUser,
        pass: smtpPass,
      },
    };
  }
  return {
    configured: false,
    provider: 'none',
    from: null,
  };
}

function resolveAppBaseUrl(req?: express.Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  if (req) {
    const forwardedProto = (req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0].trim() : '') || req.protocol || 'http';
    const host = (req.headers['x-forwarded-host'] ? String(req.headers['x-forwarded-host']).split(',')[0].trim() : '') || req.headers.host || 'localhost:3000';
    return `${forwardedProto}://${host}`;
  }
  return 'http://localhost:3000';
}

function createDefaultEmailSender(): EmailSenderFn | null {
  const cfg = resolveEmailTransportConfig();
  if (!cfg.configured || !cfg.from) return null;

  return async (payload: EmailSendPayload) => {
    if (cfg.provider === 'resend' && cfg.resendApiKey) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.from,
          to: [payload.to],
          subject: payload.subject,
          html: payload.html,
          text: payload.text,
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Resend email failed (${res.status})${errText ? `: ${errText.slice(0, 180)}` : ''}`);
      }
      return;
    }

    if (cfg.provider === 'smtp' && cfg.smtp) {
      const cacheKey = `${cfg.smtp.host}:${cfg.smtp.port}:${cfg.smtp.secure}:${cfg.smtp.user}`;
      const cached = pooledSmtpTransport;
      const transporter =
        cached && cached.key === cacheKey
          ? cached.transporter
          : (() => {
              if (cached) {
                try {
                  cached.transporter.close();
                } catch {
                  // Ignore cleanup error
                }
              }
              const nextTransporter = nodemailer.createTransport({
                pool: true,
                maxConnections: 3,
                host: cfg.smtp.host,
                port: cfg.smtp.port,
                secure: cfg.smtp.secure,
                auth: {
                  user: cfg.smtp.user,
                  pass: cfg.smtp.pass,
                },
              });
              pooledSmtpTransport = { key: cacheKey, transporter: nextTransporter };
              return nextTransporter;
            })();
      const logoPath = path.resolve(process.cwd(), 'public', 'assets', 'aistudio', 'Untitled_Design__4__64ed2115.png');
      const attachments =
        payload.html.includes('cid:lumad-lingua-logo') && fs.existsSync(logoPath)
          ? [
              {
                filename: 'lumad-lingua-logo.png',
                path: logoPath,
                cid: 'lumad-lingua-logo',
              },
            ]
          : [];

      await transporter.sendMail({
        from: cfg.from ?? undefined,
        to: payload.to,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
        attachments,
      });
    }
  };
}

let pooledSmtpTransport:
  | { key: string; transporter: ReturnType<typeof nodemailer.createTransport> }
  | null = null;

let cachedSaToken: { token: string; expiresAtMs: number } | null = null;
let inflightSaTokenPromise: Promise<string | null> | null = null;

function parseServiceAccount(): { client_email: string; private_key: string } | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { client_email?: string; private_key?: string };
    if (
      typeof parsed.client_email === 'string' &&
      parsed.client_email.trim() &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('BEGIN')
    ) {
      return {
        client_email: parsed.client_email.trim(),
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
      };
    }
  } catch {
    // Invalid service account JSON
  }
  return null;
}

async function getServiceAccountAccessToken(): Promise<string | null> {
  if (cachedSaToken && Date.now() < cachedSaToken.expiresAtMs - 60_000) {
    return cachedSaToken.token;
  }
  if (inflightSaTokenPromise) {
    return inflightSaTokenPromise;
  }

  const sa = parseServiceAccount();
  if (!sa) return null;

  inflightSaTokenPromise = (async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claimB64 = Buffer.from(
      JSON.stringify({
        iss: sa.client_email,
        scope:
          'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    ).toString('base64url');

    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${headerB64}.${claimB64}`);
    const sigB64 = signer.sign(sa.private_key, 'base64url');
    const assertion = `${headerB64}.${claimB64}.${sigB64}`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!tokenRes.ok) return null;
    const json = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) return null;
    cachedSaToken = {
      token: json.access_token,
      expiresAtMs: Date.now() + (Number(json.expires_in) || 3600) * 1000,
    };
    return cachedSaToken.token;
  })().finally(() => {
    inflightSaTokenPromise = null;
  });

  return inflightSaTokenPromise;
}

async function generateBrandedFirebaseOobLink(
  requestType: 'VERIFY_EMAIL' | 'PASSWORD_RESET',
  email: string,
  appUrl: string
): Promise<string | null> {
  const accessToken = await getServiceAccountAccessToken();
  if (!accessToken) return null;

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/accounts:sendOobCode`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requestType,
        email,
        continueUrl: appUrl,
        returnOobLink: true,
      }),
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (errText.includes('EMAIL_NOT_FOUND')) {
      throw new Error('EMAIL_NOT_FOUND');
    }
    return null;
  }
  const data = (await res.json()) as { oobLink?: string };
  if (!data.oobLink) return null;
  try {
    const parsed = new URL(data.oobLink);
    const oobCode = parsed.searchParams.get('oobCode');
    const mode =
      parsed.searchParams.get('mode') ||
      (requestType === 'VERIFY_EMAIL' ? 'verifyEmail' : 'resetPassword');
    if (oobCode) {
      return `${appUrl}/?mode=${encodeURIComponent(mode)}&oobCode=${encodeURIComponent(oobCode)}`;
    }
  } catch {
    // fallback to raw oobLink
  }
  return data.oobLink;
}

function createSimpleRateLimiter(windowMs: number, maxRequests: number): express.RequestHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req, res, next) => {
    const now = Date.now();
    if (buckets.size > 2000) {
      for (const [k, v] of buckets.entries()) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }
    const key = resolveRateLimitKey(req);
    let b = buckets.get(key);
    if (!b || b.resetAt <= now) {
      b = { count: 0, resetAt: now + windowMs };
      buckets.set(key, b);
    }
    b.count += 1;
    if (b.count > maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((b.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        code: 'RATE_LIMITED',
        error: `Too many requests. Please retry in ${retryAfter}s.`,
      });
      return;
    }
    next();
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

export function createApiApp(
  options: { rateLimit?: RateLimitOptions; sendEmail?: EmailSenderFn } = {}
): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
    next();
  });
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

  // Real-time SSE notification hub + Cron / scheduled background tasks
  const sseClients = new Set<{
    res: express.Response;
    role: AdminRole;
    uid: string;
  }>();
  const sseHistory: AppNotification[] = [];
  const emittedCronKeys = new Set<string>();

  function isNotificationForRecipient(n: AppNotification, role: AdminRole, uid: string): boolean {
    if (n.recipientUid && n.recipientUid !== uid) return false;
    if (n.recipientRoles && n.recipientRoles.length > 0 && !n.recipientRoles.includes(role)) {
      return false;
    }
    return true;
  }

  function broadcastSseNotification(notification: AppNotification): void {
    const existingIdx = sseHistory.findIndex((item) => item.id === notification.id);
    if (existingIdx !== -1) {
      sseHistory.splice(existingIdx, 1);
    }
    sseHistory.unshift(notification);
    if (sseHistory.length > 30) {
      sseHistory.length = 30;
    }
    for (const client of sseClients) {
      if (!isNotificationForRecipient(notification, client.role, client.uid)) continue;
      try {
        client.res.write(
          `event: notification\ndata: ${JSON.stringify({ type: 'notification', notification })}\n\n`
        );
      } catch {
        sseClients.delete(client);
      }
    }
  }

  async function runScheduledNotificationCron(triggerSource: 'scheduler' | 'manual'): Promise<AppNotification[]> {
    const now = new Date();
    const dayKey = now.toISOString().slice(0, 10);
    const created: AppNotification[] = [];

    const pushIfNew = async (dedupKey: string, item: Omit<AppNotification, 'id' | 'createdAt' | 'readBy'>) => {
      const safeDocId = dedupKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      if (triggerSource === 'scheduler' && emittedCronKeys.has(safeDocId)) return;
      emittedCronKeys.add(safeDocId);
      if (emittedCronKeys.size > 200) {
        const first = emittedCronKeys.values().next().value;
        if (first) emittedCronKeys.delete(first);
      }

      const notif: AppNotification = {
        ...item,
        id: safeDocId,
        source: 'cron',
        readBy: [],
        createdAt: now.toISOString(),
      };

      // Persist to Firestore with deterministic documentId so serverless cold starts & restarts cannot duplicate daily alerts
      try {
        const saToken = await getServiceAccountAccessToken();
        if (saToken) {
          const fields: Record<string, unknown> = {
            title: { stringValue: notif.title },
            message: { stringValue: notif.message },
            category: { stringValue: notif.category },
            source: { stringValue: 'cron' },
            readBy: { arrayValue: { values: [] } },
            createdAt: { stringValue: notif.createdAt },
          };
          if (notif.targetSection) {
            fields.targetSection = { stringValue: notif.targetSection };
          }
          if (notif.recipientRoles) {
            fields.recipientRoles = {
              arrayValue: { values: notif.recipientRoles.map((r) => ({ stringValue: r })) },
            };
          }
          const postRes = await fetch(
            `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/notifications?documentId=${encodeURIComponent(safeDocId)}`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${saToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ fields }),
            }
          );
          if (postRes.status === 409) {
            return;
          }
          if (postRes.ok) {
            const createdDoc = (await postRes.json().catch(() => ({}))) as { name?: string };
            const firestoreId = createdDoc.name?.split('/').pop()?.trim();
            if (firestoreId) {
              notif.id = firestoreId;
            }
          }
        }
      } catch {
        // Non-blocking SSE delivery continues even if Firestore persistence is skipped
      }

      created.push(notif);
      broadcastSseNotification(notif);
    };

    const apifyTokens = resolveServerApifyTokens();
    if (apifyTokens.length === 0) {
      await pushIfNew(`cron_apify_missing_${dayKey}`, {
        title: 'Scheduled Check: Apify Token Missing',
        message: 'No APIFY_TOKEN is configured for Facebook sentiment scraping. Configure one in System Settings.',
        category: 'system',
        targetSection: 'system_settings',
        recipientRoles: ['admin'],
      });
    }

    const emailCfg = resolveEmailTransportConfig();
    if (!emailCfg.configured) {
      await pushIfNew(`cron_email_missing_${dayKey}`, {
        title: 'Scheduled Check: Transactional Email Unconfigured',
        message: 'Configure RESEND_API_KEY or SMTP_* environment variables to send branded verification & temp-credential emails.',
        category: 'security',
        targetSection: 'system_settings',
        recipientRoles: ['admin'],
      });
    }

    // If Service Account is configured, check expiring temporary passwords across admins collection pages
    try {
      const saToken = await getServiceAccountAccessToken();
      if (saToken) {
        let nextPageToken: string | undefined;
        let pageCount = 0;
        const MAX_ADMIN_PAGES = 20;

        do {
          const url = new URL(
            `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/admins`
          );
          url.searchParams.set('pageSize', '100');
          if (nextPageToken) {
            url.searchParams.set('pageToken', nextPageToken);
          }

          const adminsRes = await fetch(url.toString(), {
            headers: { Authorization: `Bearer ${saToken}` },
          });
          if (!adminsRes.ok) break;

          const payload = (await adminsRes.json()) as {
            documents?: Array<{
              fields?: {
                email?: { stringValue?: string };
                mustChangePassword?: { booleanValue?: boolean };
                tempPasswordExpiresAt?: { stringValue?: string };
              };
            }>;
            nextPageToken?: string;
          };

          for (const docItem of payload.documents ?? []) {
            const f = docItem.fields;
            if (f?.mustChangePassword?.booleanValue && f.tempPasswordExpiresAt?.stringValue) {
              const expMs = Date.parse(f.tempPasswordExpiresAt.stringValue);
              const email = f.email?.stringValue || 'Account';
              if (Number.isFinite(expMs) && expMs < Date.now()) {
                await pushIfNew(`cron_temp_expired_${email}_${dayKey}`, {
                  title: 'Expired Temporary Credentials',
                  message: `Temporary password for ${email} expired before first-login activation. Send a password reset link if needed.`,
                  category: 'security',
                  targetSection: 'users',
                  recipientRoles: ['admin'],
                });
              }
            }
          }

          nextPageToken = payload.nextPageToken;
          pageCount += 1;
        } while (nextPageToken && pageCount < MAX_ADMIN_PAGES);
      }
    } catch {
      // Non-blocking check
    }

    return created;
  }

  (app as express.Express & { runScheduledNotificationCron?: typeof runScheduledNotificationCron }).runScheduledNotificationCron =
    runScheduledNotificationCron;

  app.get('/api/notifications/stream', requireStaffAuth, (req, res) => {
    const authCtx = (req as express.Request & { authContext?: StaffAuthContext }).authContext;
    if (!authCtx) {
      res.status(401).end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const clientEntry = { res, role: authCtx.role, uid: authCtx.uid };
    sseClients.add(clientEntry);

    const visibleSnapshot = sseHistory.filter((n) =>
      isNotificationForRecipient(n, authCtx.role, authCtx.uid)
    );
    try {
      res.write(`event: snapshot\ndata: ${JSON.stringify({ type: 'snapshot', notifications: visibleSnapshot })}\n\n`);
    } catch {
      sseClients.delete(clientEntry);
      return;
    }

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(clientEntry);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(clientEntry);
    });
  });

  const handleCronTrigger = async (req: express.Request, res: express.Response) => {
    try {
      const cronSecret = process.env.CRON_SECRET?.trim();
      const authHeader = req.headers.authorization;
      const bearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

      if (cronSecret && bearer && bearer === cronSecret) {
        const notifications = await runScheduledNotificationCron('scheduler');
        res.json({ ok: true, triggered: notifications.length, notifications });
        return;
      }

      const ctx = await verifyStaffSession(req, res, new Set<AdminRole>(['admin']));
      if (!ctx) return;
      const notifications = await runScheduledNotificationCron('manual');
      res.json({ ok: true, triggered: notifications.length, notifications });
    } catch (error) {
      if (!res.headersSent) {
        res.status(500).json({
          code: 'CRON_TRIGGER_FAILED',
          error: error instanceof Error ? error.message : 'Failed to execute notification cron.',
        });
      }
    }
  };

  app.get('/api/cron/notifications', (req, res, next) => {
    void handleCronTrigger(req, res).catch(next);
  });
  app.post('/api/cron/notifications', (req, res, next) => {
    void handleCronTrigger(req, res).catch(next);
  });

  app.get('/api/email/status', requireAdminAuth, (_req, res) => {
    const cfg = resolveEmailTransportConfig();
    const sa = parseServiceAccount();
    res.json({
      configured: cfg.configured || Boolean(options.sendEmail),
      provider: options.sendEmail ? 'smtp' : cfg.provider,
      from: cfg.from,
      serviceAccountConfigured: Boolean(sa),
    });
  });

  const authRateLimiter = createSimpleRateLimiter(60_000, 20);

  app.post('/api/admin/users', authRateLimiter, requireAdminAuth, async (req, res) => {
    const authCtx = (req as express.Request & { authContext?: StaffAuthContext }).authContext!;
    const body = (req.body ?? {}) as {
      name?: unknown;
      email?: unknown;
      role?: unknown;
      currentUnitId?: unknown;
      currentLessonId?: unknown;
    };

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const roleRaw = typeof body.role === 'string' ? body.role.trim() : 'learner';
    const role: AdminRole =
      roleRaw === 'admin' || roleRaw === 'educator' || roleRaw === 'learner' ? roleRaw : 'learner';

    if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Valid full name and email address are required.' });
      return;
    }

    const emailSender = options.sendEmail ?? createDefaultEmailSender();
    if (!emailSender) {
      res.status(412).json({
        code: 'EMAIL_NOT_CONFIGURED',
        error:
          'Server email delivery is not configured. Set RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS in environment variables to email temporary credentials.',
      });
      return;
    }

    const tempPassword = generateSecureTempPassword(14);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const appUrl = resolveAppBaseUrl(req);

    let createdUid = '';
    let createdIdToken = '';

    try {
      // 1. Create actual Firebase Auth user via Identity Toolkit REST API
      const signUpRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            password: tempPassword,
            displayName: name,
            returnSecureToken: true,
          }),
        }
      );

      if (!signUpRes.ok) {
        const errPayload = (await signUpRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        const msg = errPayload?.error?.message || `Auth provisioning failed (${signUpRes.status}).`;
        if (msg.includes('EMAIL_EXISTS')) {
          res.status(409).json({
            code: 'EMAIL_EXISTS',
            error: `An authentication account already exists for ${email}. Use Edit / Send Password Reset instead.`,
          });
          return;
        }
        res.status(400).json({ error: msg });
        return;
      }

      const signUpData = (await signUpRes.json()) as {
        localId?: string;
        idToken?: string;
      };
      createdUid = signUpData.localId ?? '';
      createdIdToken = signUpData.idToken ?? '';

      if (!createdUid) {
        res.status(500).json({ error: 'Firebase Auth did not return a user ID.' });
        return;
      }

      // 2. Write Firestore admins/{uid} and (for learners) users/{uid} with mustChangePassword flag
      const saToken = await getServiceAccountAccessToken();
      const firestoreBearer = saToken || authCtx.idToken;
      const nowIso = new Date().toISOString();
      const adminDocRes = await fetch(
        `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/admins/${encodeURIComponent(createdUid)}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${firestoreBearer}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            fields: {
              role: { stringValue: role },
              name: { stringValue: name },
              email: { stringValue: email },
              status: { stringValue: 'active' },
              mustChangePassword: { booleanValue: true },
              tempPasswordIssuedAt: { stringValue: nowIso },
              tempPasswordExpiresAt: { stringValue: expiresAt },
              updatedAt: { stringValue: nowIso },
            },
          }),
        }
      );

      if (!adminDocRes.ok) {
        throw new Error(`Failed to persist role record in Firestore (${adminDocRes.status}).`);
      }

      if (role === 'learner') {
        const currentUnitId = typeof body.currentUnitId === 'string' ? body.currentUnitId : '';
        const currentLessonId = typeof body.currentLessonId === 'string' ? body.currentLessonId : '';
        const userDocRes = await fetch(
          `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/users/${encodeURIComponent(createdUid)}`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${firestoreBearer}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              fields: {
                name: { stringValue: name },
                email: { stringValue: email },
                totalXp: { integerValue: '0' },
                level: { integerValue: '1' },
                streakDays: { integerValue: '0' },
                currentUnitId: { stringValue: currentUnitId },
                currentLessonId: { stringValue: currentLessonId },
                status: { stringValue: 'active' },
                mustChangePassword: { booleanValue: true },
                tempPasswordIssuedAt: { stringValue: nowIso },
                tempPasswordExpiresAt: { stringValue: expiresAt },
              },
            }),
          }
        );
        if (!userDocRes.ok) {
          throw new Error(`Failed to persist learner profile in Firestore (${userDocRes.status}).`);
        }

        const progressDocRes = await fetch(
          `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/user_progress/${encodeURIComponent(createdUid)}`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${firestoreBearer}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              fields: {
                lessonStars: { mapValue: { fields: {} } },
                completedLessonIds: { arrayValue: { values: [] } },
                totalLessonsCompleted: { integerValue: '0' },
                overallMasteryPercentage: { integerValue: '0' },
              },
            }),
          }
        );
        if (!progressDocRes.ok) {
          throw new Error(
            `Failed to initialize learner progress record in Firestore (${progressDocRes.status}).`
          );
        }
      }

      // 3. Generate optional Firebase verification link + send branded temporary credentials email
      let verifyUrl: string | undefined;
      try {
        verifyUrl = (await generateBrandedFirebaseOobLink('VERIFY_EMAIL', email, appUrl)) ?? undefined;
      } catch {
        verifyUrl = undefined;
      }

      const cfg = resolveEmailTransportConfig();
      const logoSrc =
        cfg.provider === 'smtp' && !options.sendEmail
          ? 'cid:lumad-lingua-logo'
          : `${appUrl}/assets/aistudio/Untitled_Design__4__64ed2115.png`;

      const roleLabel =
        role === 'admin' ? 'Administrator' : role === 'educator' ? 'Educator' : 'Learner';
      const expiresAtLabel = new Date(expiresAt).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'Asia/Manila',
        timeZoneName: 'short',
      });

      const emailPayload = buildAdminTempCredentialsEmail({
        recipientName: name,
        email,
        roleLabel,
        tempPassword,
        expiresAtLabel,
        loginUrl: appUrl,
        verifyUrl,
        logoSrc,
      });

      await emailSender({
        to: email,
        subject: emailPayload.subject,
        html: emailPayload.html,
        text: emailPayload.text,
      });

      res.status(201).json({
        userId: createdUid,
        name,
        email,
        role,
        mustChangePassword: true,
        tempPasswordExpiresAt: expiresAt,
        emailSent: true,
      });
    } catch (err) {
      // Roll back newly created Auth account & Firestore records if email dispatch fails
      if (createdIdToken) {
        await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken: createdIdToken }),
          }
        ).catch(() => {});
      }
      if (createdUid) {
        const saRollbackToken = await getServiceAccountAccessToken().catch(() => null);
        const rollbackBearer = saRollbackToken || authCtx.idToken;
        await fetch(
          `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/admins/${encodeURIComponent(createdUid)}`,
          { method: 'DELETE', headers: { Authorization: `Bearer ${rollbackBearer}` } }
        ).catch(() => {});
        await fetch(
          `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/users/${encodeURIComponent(createdUid)}`,
          { method: 'DELETE', headers: { Authorization: `Bearer ${rollbackBearer}` } }
        ).catch(() => {});
        await fetch(
          `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/user_progress/${encodeURIComponent(createdUid)}`,
          { method: 'DELETE', headers: { Authorization: `Bearer ${rollbackBearer}` } }
        ).catch(() => {});
      }
      res.status(502).json({
        code: 'PROVISION_EMAIL_FAILED',
        error:
          err instanceof Error
            ? `Account creation rolled back because email delivery failed: ${err.message}`
            : 'Account creation rolled back because email delivery failed.',
      });
    }
  });

  app.delete('/api/admin/users/:uid', authRateLimiter, requireAdminAuth, async (req, res) => {
    const authCtx = (req as express.Request & { authContext?: StaffAuthContext }).authContext!;
    const targetUid = String(req.params.uid ?? '').trim();
    if (!SAFE_APIFY_ID_PATTERN.test(targetUid)) {
      res.status(400).json({ error: 'Invalid user ID format.' });
      return;
    }
    if (targetUid === authCtx.uid) {
      res.status(400).json({ error: 'You cannot delete your own active administrator account.' });
      return;
    }

    try {
      const saToken = await getServiceAccountAccessToken();
      if (!saToken) {
        res.json({
          authDeleted: false,
          reason: 'FIREBASE_SERVICE_ACCOUNT_JSON not configured on server',
        });
        return;
      }

      const delRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/accounts:delete`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${saToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ localId: targetUid }),
        }
      );

      if (!delRes.ok) {
        const errPayload = (await delRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        const msg = errPayload?.error?.message || '';
        if (msg.includes('USER_NOT_FOUND')) {
          res.json({ authDeleted: false, userNotFoundInAuth: true });
          return;
        }
        res.status(safeUpstreamErrorStatus(delRes.status)).json({
          error: msg || `Failed to delete Firebase Auth user (${delRes.status}).`,
        });
        return;
      }

      res.json({ authDeleted: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete Firebase Auth user.',
      });
    }
  });

  app.post('/api/auth/complete-first-login', authRateLimiter, async (req, res) => {
    const authHeader = req.headers.authorization;
    const idToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';
    if (!idToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const body = (req.body ?? {}) as {
      verifyOnly?: unknown;
      fromPasswordReset?: unknown;
      syncIfReset?: unknown;
    };
    const verifyOnly = body.verifyOnly === true;
    const fromPasswordReset = body.fromPasswordReset === true;
    const syncIfReset = body.syncIfReset === true;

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
        res.status(401).json({ error: 'Invalid or expired session.' });
        return;
      }
      const lookupData = (await lookupRes.json()) as {
        users?: Array<{ localId?: string; passwordUpdatedAt?: number | string }>;
      };
      const fbUser = lookupData?.users?.[0];
      const uid = fbUser?.localId;
      if (!uid) {
        res.status(401).json({ error: 'Unable to verify Firebase user identity.' });
        return;
      }

      const saToken = await getServiceAccountAccessToken();
      const readToken = saToken || idToken;
      const existingDocs: Array<{
        col: 'admins' | 'users';
        docUrl: string;
        mustChangePassword: boolean;
        tempPasswordExpiresAt?: string;
        tempPasswordIssuedAt?: string;
      }> = [];

      for (const col of ['admins', 'users'] as const) {
        const docUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${col}/${encodeURIComponent(uid)}`;
        const checkRes = await fetch(docUrl, {
          headers: { Authorization: `Bearer ${readToken}` },
        }).catch(() => null);
        if (!checkRes || !checkRes.ok) continue;
        const parsedDoc = (await checkRes.json().catch(() => ({}))) as {
          fields?: {
            mustChangePassword?: { booleanValue?: boolean };
            tempPasswordExpiresAt?: { stringValue?: string };
            tempPasswordIssuedAt?: { stringValue?: string };
          };
        };
        existingDocs.push({
          col,
          docUrl,
          mustChangePassword: parsedDoc?.fields?.mustChangePassword?.booleanValue === true,
          tempPasswordExpiresAt: parsedDoc?.fields?.tempPasswordExpiresAt?.stringValue,
          tempPasswordIssuedAt: parsedDoc?.fields?.tempPasswordIssuedAt?.stringValue,
        });
      }

      const activeTempDoc = existingDocs.find((d) => d.mustChangePassword);

      if (syncIfReset) {
        const passwordUpdatedMs = Number(fbUser?.passwordUpdatedAt);
        const issuedMs = activeTempDoc?.tempPasswordIssuedAt
          ? Date.parse(activeTempDoc.tempPasswordIssuedAt)
          : NaN;
        const resetDetected =
          Boolean(activeTempDoc) &&
          Number.isFinite(passwordUpdatedMs) &&
          Number.isFinite(issuedMs) &&
          passwordUpdatedMs > issuedMs + 5_000;

        if (!resetDetected) {
          res.json({ ok: true, persistedByServer: false, syncedFromReset: false });
          return;
        }
      }

      if (!fromPasswordReset && !syncIfReset && activeTempDoc?.tempPasswordExpiresAt) {
        const expMs = Date.parse(activeTempDoc.tempPasswordExpiresAt);
        if (Number.isFinite(expMs) && expMs < Date.now()) {
          res.status(403).json({
            code: 'TEMP_PASSWORD_EXPIRED',
            error:
              'Your temporary credentials have expired. Please request a fresh password reset email.',
          });
          return;
        }
      }

      if (verifyOnly) {
        res.json({ ok: true, valid: true });
        return;
      }

      if (!saToken) {
        res.json({
          ok: true,
          persistedByServer: false,
          ...(syncIfReset ? { syncedFromReset: true } : {}),
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const maskParams =
        'updateMask.fieldPaths=mustChangePassword&updateMask.fieldPaths=tempPasswordExpiresAt&updateMask.fieldPaths=updatedAt';
      const patchBody = JSON.stringify({
        fields: {
          mustChangePassword: { booleanValue: false },
          tempPasswordExpiresAt: { nullValue: null },
          updatedAt: { stringValue: nowIso },
        },
      });

      let patchedAny = false;
      for (const item of existingDocs) {
        const patchRes = await fetch(`${item.docUrl}?${maskParams}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${saToken}`,
            'Content-Type': 'application/json',
          },
          body: patchBody,
        });
        if (!patchRes.ok) {
          throw new Error(`Failed to update ${item.col} first-login status (${patchRes.status}).`);
        }
        patchedAny = true;
      }

      res.json({
        ok: true,
        persistedByServer: patchedAny,
        ...(syncIfReset ? { syncedFromReset: true } : {}),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to complete first-login activation.',
      });
    }
  });

  app.post('/api/auth/send-verification', authRateLimiter, async (req, res) => {
    const authHeader = req.headers.authorization;
    const idToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';
    if (!idToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const body = (req.body ?? {}) as { isNewSignup?: unknown };
    const isNewSignup = body.isNewSignup === true;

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
        res.status(401).json({ error: 'Invalid or expired session.' });
        return;
      }
      const lookupData = (await lookupRes.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          displayName?: string;
          emailVerified?: boolean;
          createdAt?: string | number;
        }>;
      };
      const fbUser = lookupData?.users?.[0];
      const email = fbUser?.email?.trim();
      if (!email) {
        res.status(400).json({ error: 'Account has no email address.' });
        return;
      }

      let signupNotifiedByServer = false;
      if (isNewSignup && fbUser?.emailVerified !== true) {
        const createdMs = Number(fbUser?.createdAt);
        const withinRecentSignupWindow =
          !Number.isFinite(createdMs) || Date.now() - createdMs < 10 * 60 * 1000;
        if (withinRecentSignupWindow) {
          try {
            const saToken = await getServiceAccountAccessToken();
            if (saToken) {
              const createdAtIso = new Date().toISOString();
              const signupNotif: AppNotification = {
                id: `signup_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
                title: 'New Account Registered',
                message: `${email} created a new Lumad Lingua account and awaits email verification.`,
                category: 'users',
                targetSection: 'users',
                actorEmail: email,
                recipientRoles: ['admin'],
                source: 'firestore',
                readBy: [],
                createdAt: createdAtIso,
              };
              const postRes = await fetch(
                `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/notifications`,
                {
                  method: 'POST',
                  headers: {
                    Authorization: `Bearer ${saToken}`,
                    'Content-Type': 'application/json',
                  },
                  body: JSON.stringify({
                    fields: {
                      title: { stringValue: signupNotif.title },
                      message: { stringValue: signupNotif.message },
                      category: { stringValue: signupNotif.category },
                      targetSection: { stringValue: 'users' },
                      actorEmail: { stringValue: email },
                      recipientRoles: { arrayValue: { values: [{ stringValue: 'admin' }] } },
                      source: { stringValue: 'firestore' },
                      readBy: { arrayValue: { values: [] } },
                      createdAt: { stringValue: createdAtIso },
                    },
                  }),
                }
              );
              if (postRes.ok) {
                const createdDoc = (await postRes.json().catch(() => ({}))) as { name?: string };
                const firestoreId = createdDoc.name?.split('/').pop()?.trim();
                if (firestoreId) signupNotif.id = firestoreId;
                signupNotifiedByServer = true;
                broadcastSseNotification(signupNotif);
              }
            }
          } catch {
            // Non-blocking fallback to client notification
          }
        }
      }

      const appUrl = resolveAppBaseUrl(req);
      const emailSender = options.sendEmail ?? createDefaultEmailSender();
      const verifyUrl = await generateBrandedFirebaseOobLink('VERIFY_EMAIL', email, appUrl);

      if (emailSender && verifyUrl) {
        const cfg = resolveEmailTransportConfig();
        const logoSrc =
          cfg.provider === 'smtp' && !options.sendEmail
            ? 'cid:lumad-lingua-logo'
            : `${appUrl}/assets/aistudio/Untitled_Design__4__64ed2115.png`;
        const tpl = buildVerificationEmail({
          recipientName: fbUser?.displayName,
          email,
          verifyUrl,
          logoSrc,
        });
        await emailSender({ to: email, subject: tpl.subject, html: tpl.html, text: tpl.text });
        res.json({ sent: true, deliveryMode: 'branded_email', signupNotifiedByServer });
        return;
      }

      // Fallback to Firebase Auth native verification email
      const fbRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestType: 'VERIFY_EMAIL',
            idToken,
            continueUrl: appUrl,
          }),
        }
      );
      if (!fbRes.ok) {
        const errPayload = (await fbRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        res.status(400).json({
          error: errPayload?.error?.message || 'Unable to send verification email.',
        });
        return;
      }
      res.json({ sent: true, deliveryMode: 'firebase_default', signupNotifiedByServer });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to send verification email.',
      });
    }
  });

  app.post('/api/auth/request-password-reset', authRateLimiter, async (req, res) => {
    const body = (req.body ?? {}) as { email?: unknown };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const appUrl = resolveAppBaseUrl(req);
    const emailSender = options.sendEmail ?? createDefaultEmailSender();

    try {
      const resetUrl = await generateBrandedFirebaseOobLink('PASSWORD_RESET', email, appUrl);
      if (emailSender && resetUrl) {
        const cfg = resolveEmailTransportConfig();
        const logoSrc =
          cfg.provider === 'smtp' && !options.sendEmail
            ? 'cid:lumad-lingua-logo'
            : `${appUrl}/assets/aistudio/Untitled_Design__4__64ed2115.png`;
        const tpl = buildPasswordResetEmail({
          email,
          resetUrl,
          logoSrc,
        });
        await emailSender({ to: email, subject: tpl.subject, html: tpl.html, text: tpl.text });
        res.json({
          sent: true,
          deliveryMode: 'branded_email',
          message: `If an account exists for ${email}, a password reset email has been sent.`,
        });
        return;
      }

      const fbRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestType: 'PASSWORD_RESET',
            email,
            continueUrl: appUrl,
          }),
        }
      );
      if (!fbRes.ok) {
        const errPayload = (await fbRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        const msg = errPayload?.error?.message || '';
        if (msg.includes('EMAIL_NOT_FOUND')) {
          res.json({
            sent: true,
            deliveryMode: 'firebase_default',
            message: `If an account exists for ${email}, a password reset email has been sent.`,
          });
          return;
        }
        res.status(400).json({ error: msg || 'Unable to send password reset email.' });
        return;
      }
      res.json({
        sent: true,
        deliveryMode: 'firebase_default',
        message: `If an account exists for ${email}, a password reset email has been sent.`,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'EMAIL_NOT_FOUND') {
        res.json({
          sent: true,
          deliveryMode: emailSender ? 'branded_email' : 'firebase_default',
          message: `If an account exists for ${email}, a password reset email has been sent.`,
        });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to process password reset request.',
      });
    }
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

        const MAX_ALL_DATASETS = 60;
        const entries = Array.from(datasetTokenMap.entries()).slice(0, MAX_ALL_DATASETS);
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
        let clientClosed = false;
        if (streamMode) {
          res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
          req.on('close', () => {
            clientClosed = true;
          });
        }

        await runWithConcurrencyLimit(entries, 3, async ([id, tok]) => {
          if (dedup.isFull || clientClosed) return;
          try {
            await streamApifyDatasetItems(
              id,
              tok,
              (batch) => {
                if (clientClosed || res.writableEnded || res.destroyed) return false;
                const accepted = dedup.addBatch(batch);
                if (streamMode && accepted.length > 0 && !res.writableEnded) {
                  for (const post of accepted) {
                    res.write(`${JSON.stringify(post)}\n`);
                  }
                }
                return !dedup.isFull && !clientClosed;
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
        let clientClosed = false;
        if (streamMode) {
          req.on('close', () => {
            clientClosed = true;
          });
        }
        for (const entry of tokens) {
          if (clientClosed) break;
          let streamStarted = false;
          try {
            if (streamMode) {
              const dedup = new IncrementalPostDeduplicator(25000);
              await streamApifyDatasetItems(
                datasetParam,
                entry.token,
                (batch) => {
                  if (clientClosed || res.writableEnded || res.destroyed) return false;
                  if (!streamStarted) {
                    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
                    streamStarted = true;
                  }
                  const accepted = dedup.addBatch(batch);
                  if (!res.writableEnded) {
                    for (const post of accepted) {
                      res.write(`${JSON.stringify(post)}\n`);
                    }
                  }
                  return !dedup.isFull && !clientClosed;
                },
                25000
              );
              if (!res.headersSent) {
                res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
              }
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
            if (streamMode && (streamStarted || res.headersSent)) {
              if (!res.writableEnded) {
                res.write(`${JSON.stringify({ type: 'error', error: lastErr.message })}\n`);
                res.end();
              }
              return;
            }
          }
        }
        if (streamMode && res.headersSent) {
          if (!res.writableEnded) res.end();
          return;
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
        let clientClosed = false;
        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        req.on('close', () => {
          clientClosed = true;
        });
        await streamApifyDatasetItems(
          newest.datasetId,
          newest.token,
          (batch) => {
            if (clientClosed || res.writableEnded || res.destroyed) return false;
            const accepted = dedup.addBatch(batch);
            if (!res.writableEnded) {
              for (const post of accepted) {
                res.write(`${JSON.stringify(post)}\n`);
              }
            }
            return !dedup.isFull && !clientClosed;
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
        const hostname = parsed.hostname.toLowerCase();
        const isFacebookHost =
          hostname === 'facebook.com' ||
          hostname.endsWith('.facebook.com') ||
          hostname === 'fb.com' ||
          hostname.endsWith('.fb.com') ||
          hostname === 'fb.watch';
        if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || !isFacebookHost) {
          res.status(400).json({
            error: 'Please enter a valid public Facebook Page URL (facebook.com, fb.com, or fb.watch).',
          });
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
        let postsTruncated = false;
        if (status === 'SUCCEEDED' && datasetId) {
          const RUN_POLL_POST_CAP = 5000;
          posts = await fetchAllApifyDatasetItems(datasetId, tok, RUN_POLL_POST_CAP);
          postsTruncated = posts.length >= RUN_POLL_POST_CAP;
        }

        res.json({
          runId: run?.id ?? runId,
          actorId: run?.actId ?? '',
          datasetId,
          status,
          startedAt: run?.startedAt,
          finishedAt: run?.finishedAt,
          statusMessage: run?.statusMessage,
          ...(posts !== undefined ? { posts, postsTruncated } : {}),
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

  app.all('/api/*', (_req, res) => {
    res.status(404).json({
      code: 'NOT_FOUND',
      error: 'API endpoint not found.',
    });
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

  const runCron = (app as express.Express & {
    runScheduledNotificationCron?: (src: 'scheduler' | 'manual') => Promise<unknown>;
  }).runScheduledNotificationCron;
  if (runCron) {
    setTimeout(() => {
      void runCron('scheduler').catch(() => {});
    }, 8_000);
    setInterval(() => {
      void runCron('scheduler').catch(() => {});
    }, 15 * 60_000);
  }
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
