import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createApiApp } from '../server.ts';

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
