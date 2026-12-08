import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { registerApifyRoutes, resolveServerApifyTokens } from './server/apifyRoutes.ts';
import { IS_SERVERLESS_RUNTIME, PORT, type RateLimitOptions } from './server/config.ts';
import { registerEmailAuthRoutes } from './server/emailAuthRoutes.ts';
import {
  generateSecureTempPassword,
  type EmailSenderFn,
  type EmailSendPayload,
} from './server/emailService.ts';
import { registerNotificationRoutes } from './server/notificationRoutes.ts';

export { generateSecureTempPassword, type EmailSenderFn, type EmailSendPayload };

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

  const { broadcastSseNotification } = registerNotificationRoutes(app, resolveServerApifyTokens);
  registerEmailAuthRoutes(app, {
    sendEmail: options.sendEmail,
    broadcastSseNotification,
  });
  registerApifyRoutes(app, options.rateLimit);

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

  const runCron = (
    app as express.Express & {
      runScheduledNotificationCron?: (src: 'scheduler' | 'manual') => Promise<unknown>;
    }
  ).runScheduledNotificationCron;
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
