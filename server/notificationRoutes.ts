import type express from 'express';
import type { AdminRole, AppNotification } from '../src/types/lumad.ts';
import { getServiceAccountAccessToken, requireStaffAuth, verifyStaffSession } from './authMiddleware.ts';
import { FIREBASE_PROJECT_ID, type StaffAuthContext } from './config.ts';
import { resolveEmailTransportConfig } from './emailService.ts';

export function registerNotificationRoutes(
  app: express.Express,
  resolveServerApifyTokens: () => Array<{ token: string }>
): {
  broadcastSseNotification: (notification: AppNotification) => void;
  runScheduledNotificationCron: (triggerSource: 'scheduler' | 'manual') => Promise<AppNotification[]>;
} {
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

  async function runScheduledNotificationCron(
    triggerSource: 'scheduler' | 'manual'
  ): Promise<AppNotification[]> {
    const now = new Date();
    const dayKey = now.toISOString().slice(0, 10);
    const created: AppNotification[] = [];

    const pushIfNew = async (
      dedupKey: string,
      item: Omit<AppNotification, 'id' | 'createdAt' | 'readBy'>
    ) => {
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
        message:
          'No APIFY_TOKEN is configured for Facebook sentiment scraping. Configure one in System Settings.',
        category: 'system',
        targetSection: 'system_settings',
        recipientRoles: ['admin'],
      });
    }

    const emailCfg = resolveEmailTransportConfig();
    if (!emailCfg.configured) {
      await pushIfNew(`cron_email_missing_${dayKey}`, {
        title: 'Scheduled Check: Transactional Email Unconfigured',
        message:
          'Configure RESEND_API_KEY or SMTP_* environment variables to send branded verification & temp-credential emails.',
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

  (
    app as express.Express & {
      runScheduledNotificationCron?: typeof runScheduledNotificationCron;
    }
  ).runScheduledNotificationCron = runScheduledNotificationCron;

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
      res.write(
        `event: snapshot\ndata: ${JSON.stringify({ type: 'snapshot', notifications: visibleSnapshot })}\n\n`
      );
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
      const bearer =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : '';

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

  return { broadcastSseNotification, runScheduledNotificationCron };
}
