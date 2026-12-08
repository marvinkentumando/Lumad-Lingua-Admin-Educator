import crypto from 'node:crypto';
import type express from 'express';
import type { AdminRole } from '../src/types/lumad.ts';
import {
  BOOTSTRAP_ADMIN_EMAILS,
  FIREBASE_PROJECT_ID,
  FIREBASE_WEB_API_KEY,
  type StaffAuthContext,
} from './config.ts';

let cachedSaToken: { token: string; expiresAtMs: number } | null = null;
let inflightSaTokenPromise: Promise<string | null> | null = null;

export function parseServiceAccount(): { client_email: string; private_key: string } | null {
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

export async function getServiceAccountAccessToken(): Promise<string | null> {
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

export async function generateBrandedFirebaseOobLink(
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

export async function verifyStaffSession(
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

export async function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const ctx = await verifyStaffSession(req, res, new Set<AdminRole>(['admin']));
  if (!ctx) return;
  (req as express.Request & { authContext?: StaffAuthContext }).authContext = ctx;
  next();
}

export async function requireStaffAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const ctx = await verifyStaffSession(req, res, new Set<AdminRole>(['admin', 'educator']));
  if (!ctx) return;
  (req as express.Request & { authContext?: StaffAuthContext }).authContext = ctx;
  next();
}
