import type express from 'express';
import type { AdminRole } from '../src/types/lumad.ts';

export const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID?.trim() || 'lumad-lingua';
export const FIREBASE_WEB_API_KEY =
  process.env.FIREBASE_WEB_API_KEY?.trim() || 'AIzaSyAEoX3tPYhWij_6g6p8BbfBwlY8fa0DwNk';
export const BOOTSTRAP_ADMIN_EMAILS = new Set(['marvinkentumando@gmail.com']);

export const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export const IS_SERVERLESS_RUNTIME = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME
);

export const PORT = Number(process.env.PORT) || 3000;

export interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  maxScraperStarts?: number;
}

export interface StaffAuthContext {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: AdminRole;
  idToken: string;
}

export function safeUpstreamErrorStatus(status: number): number {
  // AI Studio's nginx proxy intercepts 403 and 502-504 with static HTML pages, discarding JSON error details.
  if (status === 403 || status === 502 || status === 503 || status === 504) {
    return status === 403 ? 424 : 500;
  }
  return status >= 400 && status < 600 ? status : 500;
}

export function resolveRateLimitKey(req: express.Request): string {
  // Rely on Express req.ip (configured with trust proxy = 1) instead of trusting client-supplied X-Forwarded-For left-most hops.
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function createSimpleRateLimiter(
  windowMs: number,
  maxRequests: number
): express.RequestHandler {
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

export function resolveAppBaseUrl(req?: express.Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  if (req) {
    const forwardedProto =
      (req.headers['x-forwarded-proto']
        ? String(req.headers['x-forwarded-proto']).split(',')[0].trim()
        : '') ||
      req.protocol ||
      'http';
    const host =
      (req.headers['x-forwarded-host']
        ? String(req.headers['x-forwarded-host']).split(',')[0].trim()
        : '') ||
      req.headers.host ||
      'localhost:3000';
    return `${forwardedProto}://${host}`;
  }
  return 'http://localhost:3000';
}
