import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createApiApp, generateSecureTempPassword } from '../server.ts';

async function withTestServer(
  run: (baseUrl: string) => Promise<void>,
  options?: Parameters<typeof createApiApp>[0]
): Promise<void> {
  const app = createApiApp(options);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await run(baseUrl);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test('API health endpoint and unauthenticated /api/apify guard', async () => {
  await withTestServer(async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { status: string; service: string };
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.service, 'lumad-lingua-admin');

    const unauthRes = await fetch(`${baseUrl}/api/apify/config`);
    assert.equal(unauthRes.status, 401);
    const unauthJson = (await unauthRes.json()) as { error?: string };
    assert.ok(unauthJson.error);
  });
});

test('GET /api/apify/facebook-posts handles clean=true pagination, offset/limit slicing, and NDJSON streaming', async () => {
  const originalFetch = globalThis.fetch;
  const prevApifyToken = process.env.APIFY_TOKEN;
  process.env.APIFY_TOKEN = 'apify_test_token_1234567890';

  const apifyCalls: string[] = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (url.startsWith('http://127.0.0.1:')) {
      return originalFetch(input, init);
    }

    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: 'uid_admin_1',
              email: 'marvinkentumando@gmail.com',
              emailVerified: true,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://api.apify.com/v2/datasets/ds_test_clean/items')) {
      apifyCalls.push(url);
      const parsed = new URL(url);
      const offset = Number(parsed.searchParams.get('offset') ?? '0');

      if (offset === 0) {
        // Simulate Apify clean=true returning fewer items than batchLimit (1000) while total is 1500
        return new Response(
          JSON.stringify([
            {
              id: 'p1',
              text: 'Madyaw na allaw kanmo!',
              authorName: 'Aira',
              time: '2026-11-27T08:00:00Z',
            },
            {
              id: 'p2',
              text: 'Saramat kanmo lomon!',
              authorName: 'Bong',
              time: '2026-11-26T08:00:00Z',
            },
          ]),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'x-apify-pagination-total': '1500',
            },
          }
        );
      }

      if (offset === 1000) {
        return new Response(
          JSON.stringify([
            {
              id: 'p3',
              text: 'Yagapanaw si ama sa bukid.',
              authorName: 'Cara',
              time: '2026-11-25T08:00:00Z',
            },
          ]),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'x-apify-pagination-total': '1500',
            },
          }
        );
      }

      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    throw new Error(`Unexpected external fetch in test: ${url}`);
  };

  try {
    await withTestServer(async (baseUrl) => {
      // 1. Paginated JSON mode
      const page1Res = await fetch(
        `${baseUrl}/api/apify/facebook-posts?datasetId=ds_test_clean&offset=0&limit=2`,
        { headers: { Authorization: 'Bearer fake_firebase_id_token' } }
      );
      assert.equal(page1Res.status, 200);
      const page1 = (await page1Res.json()) as {
        posts: Array<{ id: string }>;
        totalCount: number;
        hasMore: boolean;
        nextOffset: number | null;
      };
      assert.equal(page1.totalCount, 3);
      assert.equal(page1.posts.length, 2);
      assert.equal(page1.hasMore, true);
      assert.equal(page1.nextOffset, 2);
      assert.equal(apifyCalls.length, 2);
      assert.ok(apifyCalls[1].includes('offset=1000'));

      // 2. NDJSON streaming mode
      apifyCalls.length = 0;
      const streamRes = await fetch(
        `${baseUrl}/api/apify/facebook-posts?datasetId=ds_test_clean&stream=ndjson`,
        { headers: { Authorization: 'Bearer fake_firebase_id_token' } }
      );
      assert.equal(streamRes.status, 200);
      assert.ok(streamRes.headers.get('content-type')?.includes('application/x-ndjson'));
      const rawNdjson = await streamRes.text();
      const lines = rawNdjson
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { id: string; text: string });
      assert.equal(lines.length, 3);
      assert.deepEqual(
        lines.map((l) => l.id),
        ['p1', 'p2', 'p3']
      );
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApifyToken === undefined) {
      delete process.env.APIFY_TOKEN;
    } else {
      process.env.APIFY_TOKEN = prevApifyToken;
    }
  }
});

test('API validates Apify IDs, blocks suspended admins, and enforces Apify rate limits', async () => {
  const originalFetch = globalThis.fetch;
  const prevApifyToken = process.env.APIFY_TOKEN;
  process.env.APIFY_TOKEN = 'apify_test_token_1234567890';

  let lookupMode: 'bootstrap' | 'suspended' = 'bootstrap';

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('http://127.0.0.1:')) {
      return originalFetch(input, init);
    }

    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      if (lookupMode === 'suspended') {
        return new Response(
          JSON.stringify({
            users: [{ localId: 'uid_susp_1', email: 'suspended@example.com', emailVerified: true }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          users: [{ localId: 'uid_admin_1', email: 'marvinkentumando@gmail.com', emailVerified: true }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.includes('/documents/admins/uid_susp_1')) {
      return new Response(
        JSON.stringify({
          fields: {
            role: { stringValue: 'admin' },
            status: { stringValue: 'suspended' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    throw new Error(`Unexpected external fetch in test: ${url}`);
  };

  try {
    await withTestServer(
      async (baseUrl) => {
        // 1. Invalid datasetId and runId return 400 before contacting Apify
        const badDatasetRes = await fetch(
          `${baseUrl}/api/apify/facebook-posts?datasetId=..%2Fevil`,
          { headers: { Authorization: 'Bearer fake_token' } }
        );
        assert.equal(badDatasetRes.status, 400);

        const badRunRes = await fetch(
          `${baseUrl}/api/apify/runs/bad$run!`,
          { headers: { Authorization: 'Bearer fake_token' } }
        );
        assert.equal(badRunRes.status, 400);

        // 2. Third request hits configured sliding-window rate limit (maxRequests: 2)
        const rateLimitedRes = await fetch(`${baseUrl}/api/apify/config`, {
          headers: { Authorization: 'Bearer fake_token' },
        });
        assert.equal(rateLimitedRes.status, 429);
        assert.ok(rateLimitedRes.headers.get('retry-after'));
        const rateJson = (await rateLimitedRes.json()) as { code?: string };
        assert.equal(rateJson.code, 'RATE_LIMITED');
      },
      { rateLimit: { windowMs: 60_000, maxRequests: 2, maxScraperStarts: 1 } }
    );

    // 3. Suspended admin doc in Firestore is blocked with ACCOUNT_SUSPENDED
    lookupMode = 'suspended';
    await withTestServer(async (baseUrl) => {
      const suspRes = await fetch(`${baseUrl}/api/apify/config`, {
        headers: { Authorization: 'Bearer fake_token' },
      });
      assert.equal(suspRes.status, 401);
      const suspJson = (await suspRes.json()) as { code?: string };
      assert.equal(suspJson.code, 'ACCOUNT_SUSPENDED');
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApifyToken === undefined) {
      delete process.env.APIFY_TOKEN;
    } else {
      process.env.APIFY_TOKEN = prevApifyToken;
    }
  }
});

test('generateSecureTempPassword creates strong passwords with all required character classes', () => {
  const pwd = generateSecureTempPassword(14);
  assert.equal(pwd.length, 14);
  assert.ok(/[A-Z]/.test(pwd), 'must contain uppercase');
  assert.ok(/[a-z]/.test(pwd), 'must contain lowercase');
  assert.ok(/[0-9]/.test(pwd), 'must contain digit');
  assert.ok(/[!@#$%&*?]/.test(pwd), 'must contain symbol');
});

test('POST /api/admin/users enforces auth & email config, provisions user with mustChangePassword, and rolls back on email failure', async () => {
  const originalFetch = globalThis.fetch;
  const sentEmails: Array<{ to: string; subject: string; html: string; text: string }> = [];
  const deletedAccounts: string[] = [];
  const deletedFirestorePaths: string[] = [];
  let shouldEmailFail = false;

  const prevEnv = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,
  };
  delete process.env.RESEND_API_KEY;
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('http://127.0.0.1:')) {
      return originalFetch(input, init);
    }

    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      return new Response(
        JSON.stringify({
          users: [{ localId: 'uid_admin_1', email: 'marvinkentumando@gmail.com', emailVerified: true }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:signUp')) {
      return new Response(
        JSON.stringify({ localId: 'uid_new_educator', idToken: 'temp_new_user_token' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:delete')) {
      deletedAccounts.push(String(init?.body ?? ''));
      return new Response(JSON.stringify({}), { status: 200 });
    }

    if (url.includes('/documents/admins/uid_new_educator')) {
      if (init?.method === 'DELETE') {
        deletedFirestorePaths.push('admins/uid_new_educator');
        return new Response('{}', { status: 200 });
      }
      return new Response(JSON.stringify({ name: 'admins/uid_new_educator' }), { status: 200 });
    }

    if (url.includes('/documents/users/uid_new_educator') && init?.method === 'DELETE') {
      deletedFirestorePaths.push('users/uid_new_educator');
      return new Response('{}', { status: 200 });
    }

    throw new Error(`Unexpected external fetch in admin provision test: ${url}`);
  };

  try {
    // 1. Missing email config returns 412 EMAIL_NOT_CONFIGURED
    await withTestServer(async (baseUrl) => {
      const unauthRes = await fetch(`${baseUrl}/api/admin/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Educator One', email: 'ed1@example.com', role: 'educator' }),
      });
      assert.equal(unauthRes.status, 401);

      const noEmailRes = await fetch(`${baseUrl}/api/admin/users`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer fake_admin_token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: 'Educator One', email: 'ed1@example.com', role: 'educator' }),
      });
      assert.equal(noEmailRes.status, 412);
      const noEmailJson = (await noEmailRes.json()) as { code?: string };
      assert.equal(noEmailJson.code, 'EMAIL_NOT_CONFIGURED');
    });

    // 2. Successful provisioning with injected sendEmail; password is emailed, NOT returned in JSON
    await withTestServer(
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/admin/users`, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer fake_admin_token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ name: 'Educator One', email: 'ed1@example.com', role: 'educator' }),
        });
        assert.equal(res.status, 201);
        const body = (await res.json()) as Record<string, unknown>;
        assert.equal(body.userId, 'uid_new_educator');
        assert.equal(body.mustChangePassword, true);
        assert.equal(body.emailSent, true);
        assert.equal('tempPassword' in body, false);
        assert.equal(sentEmails.length, 1);
        assert.equal(sentEmails[0].to, 'ed1@example.com');
        assert.ok(sentEmails[0].html.includes('One-Time Temporary Password'));

        // 3. Email failure rolls back Auth user & Firestore docs and returns 502
        shouldEmailFail = true;
        const failRes = await fetch(`${baseUrl}/api/admin/users`, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer fake_admin_token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ name: 'Educator Two', email: 'ed2@example.com', role: 'educator' }),
        });
        assert.equal(failRes.status, 502);
        const failJson = (await failRes.json()) as { code?: string };
        assert.equal(failJson.code, 'PROVISION_EMAIL_FAILED');
        assert.equal(deletedAccounts.length, 1);
        assert.ok(deletedFirestorePaths.includes('admins/uid_new_educator'));
      },
      {
        sendEmail: async (payload) => {
          if (shouldEmailFail) throw new Error('SMTP connection refused');
          sentEmails.push(payload);
        },
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
    Object.entries(prevEnv).forEach(([k, v]) => {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    });
  }
});

test('Forgot password, email verification, SSE stream, and scheduled cron notification endpoints', async () => {
  const originalFetch = globalThis.fetch;
  const prevCronSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'test_cron_secret_xyz';

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('http://127.0.0.1:')) {
      return originalFetch(input, init);
    }

    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      return new Response(
        JSON.stringify({
          users: [{ localId: 'uid_admin_1', email: 'marvinkentumando@gmail.com', emailVerified: true }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode')) {
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as { email?: string; requestType?: string };
      if (parsedBody.email === 'missing@example.com') {
        return new Response(
          JSON.stringify({ error: { message: 'EMAIL_NOT_FOUND' } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ email: parsedBody.email ?? 'marvinkentumando@gmail.com' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected external fetch in auth/sse test: ${url}`);
  };

  try {
    await withTestServer(async (baseUrl) => {
      // 1. Validation & non-enumerating password reset
      const badReset = await fetch(`${baseUrl}/api/auth/request-password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email' }),
      });
      assert.equal(badReset.status, 400);

      const unknownReset = await fetch(`${baseUrl}/api/auth/request-password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'missing@example.com' }),
      });
      assert.equal(unknownReset.status, 200);
      const unknownJson = (await unknownReset.json()) as { sent: boolean };
      assert.equal(unknownJson.sent, true);

      const validReset = await fetch(`${baseUrl}/api/auth/request-password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'educator@example.com' }),
      });
      assert.equal(validReset.status, 200);

      // 2. Verification email endpoint requires auth, succeeds with Firebase token
      const unauthVerify = await fetch(`${baseUrl}/api/auth/send-verification`, { method: 'POST' });
      assert.equal(unauthVerify.status, 401);

      const authVerify = await fetch(`${baseUrl}/api/auth/send-verification`, {
        method: 'POST',
        headers: { Authorization: 'Bearer fake_admin_token' },
      });
      assert.equal(authVerify.status, 200);

      // 3. Cron notification endpoint requires admin or CRON_SECRET and creates scheduled alerts
      const unauthCron = await fetch(`${baseUrl}/api/cron/notifications`, { method: 'POST' });
      assert.equal(unauthCron.status, 401);

      const cronRes = await fetch(`${baseUrl}/api/cron/notifications`, {
        method: 'POST',
        headers: { Authorization: 'Bearer test_cron_secret_xyz' },
      });
      assert.equal(cronRes.status, 200);
      const cronJson = (await cronRes.json()) as {
        ok: boolean;
        triggered: number;
        notifications: Array<{ source?: string }>;
      };
      assert.equal(cronJson.ok, true);
      assert.ok(cronJson.triggered >= 1);
      assert.ok(cronJson.notifications.every((n) => n.source === 'cron'));

      // 4. SSE stream sends initial snapshot containing the cron notifications
      const sseController = new AbortController();
      const sseRes = await fetch(`${baseUrl}/api/notifications/stream`, {
        headers: { Authorization: 'Bearer fake_admin_token' },
        signal: sseController.signal,
      });
      assert.equal(sseRes.status, 200);
      assert.ok(sseRes.headers.get('content-type')?.includes('text/event-stream'));
      const reader = sseRes.body?.getReader();
      assert.ok(reader);
      const firstChunk = await reader.read();
      const decoded = new TextDecoder().decode(firstChunk.value);
      assert.ok(decoded.includes('event: snapshot'));
      assert.ok(decoded.includes('Daily Cohort & Curriculum Digest'));
      await reader.cancel().catch(() => {});
      sseController.abort();
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (prevCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevCronSecret;
  }
});

