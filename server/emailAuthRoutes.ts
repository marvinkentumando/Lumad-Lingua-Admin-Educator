import crypto from 'node:crypto';
import type express from 'express';
import {
  buildAdminTempCredentialsEmail,
  buildPasswordResetEmail,
  buildVerificationEmail,
} from '../src/lib/emailTemplates.ts';
import type { AdminRole, AppNotification } from '../src/types/lumad.ts';
import {
  generateBrandedFirebaseOobLink,
  getServiceAccountAccessToken,
  parseServiceAccount,
  requireAdminAuth,
} from './authMiddleware.ts';
import {
  FIREBASE_PROJECT_ID,
  FIREBASE_WEB_API_KEY,
  SAFE_ID_PATTERN,
  createSimpleRateLimiter,
  resolveAppBaseUrl,
  safeUpstreamErrorStatus,
  type StaffAuthContext,
} from './config.ts';
import {
  createDefaultEmailSender,
  generateSecureTempPassword,
  resolveEmailTransportConfig,
  type EmailSenderFn,
} from './emailService.ts';

export function registerEmailAuthRoutes(
  app: express.Express,
  deps: {
    sendEmail?: EmailSenderFn;
    broadcastSseNotification: (notification: AppNotification) => void;
  }
): void {
  const { sendEmail: customSendEmail, broadcastSseNotification } = deps;

  app.get('/api/email/status', requireAdminAuth, (_req, res) => {
    const cfg = resolveEmailTransportConfig();
    const sa = parseServiceAccount();
    res.json({
      configured: cfg.configured || Boolean(customSendEmail),
      provider: customSendEmail ? 'smtp' : cfg.provider,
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

    const emailSender = customSendEmail ?? createDefaultEmailSender();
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
        cfg.provider === 'smtp' && !customSendEmail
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
    if (!SAFE_ID_PATTERN.test(targetUid)) {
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
      const emailSender = customSendEmail ?? createDefaultEmailSender();
      const verifyUrl = await generateBrandedFirebaseOobLink('VERIFY_EMAIL', email, appUrl);

      if (emailSender && verifyUrl) {
        const cfg = resolveEmailTransportConfig();
        const logoSrc =
          cfg.provider === 'smtp' && !customSendEmail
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
    const emailSender = customSendEmail ?? createDefaultEmailSender();

    try {
      const resetUrl = await generateBrandedFirebaseOobLink('PASSWORD_RESET', email, appUrl);
      if (emailSender && resetUrl) {
        const cfg = resolveEmailTransportConfig();
        const logoSrc =
          cfg.provider === 'smtp' && !customSendEmail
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
}
