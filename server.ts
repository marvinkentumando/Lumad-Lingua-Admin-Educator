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

function normalizeApifyActorId(raw: string | undefined, fallback: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return fallback;
  return trimmed.includes('/') ? trimmed.replace('/', '~') : trimmed;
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

const APIFY_RUNTIME_CONFIG_PATH = path.resolve(process.cwd(), 'data', 'apify-runtime-config.json');

interface ApifyRuntimeConfig {
  apiToken?: string;
  updatedAt?: string;
}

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

function writeRuntimeApifyConfig(config: ApifyRuntimeConfig): void {
  const dir = path.dirname(APIFY_RUNTIME_CONFIG_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!config.apiToken) {
    if (fs.existsSync(APIFY_RUNTIME_CONFIG_PATH)) {
      fs.unlinkSync(APIFY_RUNTIME_CONFIG_PATH);
    }
    return;
  }
  fs.writeFileSync(APIFY_RUNTIME_CONFIG_PATH, JSON.stringify(config, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

function maskToken(token: string): string {
  if (token.length <= 10) return '••••••••';
  return `${token.slice(0, 6)}••••${token.slice(-4)}`;
}

function resolveServerApifyConfig(): {
  token: string;
  source: 'settings' | 'env' | 'none';
  updatedAt?: string;
} {
  const runtime = readRuntimeApifyConfig();
  const runtimeToken = typeof runtime.apiToken === 'string' ? runtime.apiToken.trim() : '';
  if (runtimeToken) {
    return { token: runtimeToken, source: 'settings', updatedAt: runtime.updatedAt };
  }
  const envToken = process.env.APIFY_TOKEN?.trim() ?? '';
  if (envToken) {
    return { token: envToken, source: 'env' };
  }
  return { token: '', source: 'none' };
}

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'lumad-lingua-admin' });
  });

  app.get('/api/apify/config', (_req, res) => {
    const { token, source, updatedAt } = resolveServerApifyConfig();
    res.json({
      configured: Boolean(token),
      source,
      maskedToken: token ? maskToken(token) : null,
      ...(updatedAt ? { updatedAt } : {}),
    });
  });

  app.post('/api/apify/config', (req, res) => {
    const body = (req.body ?? {}) as { apiToken?: unknown; clearToken?: unknown };
    if (body.clearToken === true) {
      writeRuntimeApifyConfig({});
      const next = resolveServerApifyConfig();
      res.json({
        configured: Boolean(next.token),
        source: next.source,
        maskedToken: next.token ? maskToken(next.token) : null,
      });
      return;
    }

    const rawToken = typeof body.apiToken === 'string' ? body.apiToken.trim() : '';
    if (!rawToken) {
      res.status(400).json({ error: 'Please provide a valid APIFY_TOKEN.' });
      return;
    }

    const updatedAt = new Date().toISOString();
    writeRuntimeApifyConfig({ apiToken: rawToken, updatedAt });
    res.json({
      configured: true,
      source: 'settings',
      maskedToken: maskToken(rawToken),
      updatedAt,
    });
  });

  app.get('/api/apify/datasets', async (_req, res) => {
    const { token } = resolveServerApifyConfig();
    if (!token) {
      res.json({ configured: false, datasets: [], runs: [] });
      return;
    }
    try {
      const datasets = await fetchApifyDatasetsList(token);
      const datasetsMap = new Map(datasets.map((d) => [d.id, d]));
      const runs = await fetchApifyRunsList(token, datasetsMap);
      res.json({ configured: true, datasets, runs });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to list Apify datasets.',
      });
    }
  });

  app.get('/api/apify/facebook-posts', async (req, res) => {
    const { token } = resolveServerApifyConfig();
    const modeParam = typeof req.query.mode === 'string' ? req.query.mode : 'search';
    const datasetParam = typeof req.query.datasetId === 'string' ? req.query.datasetId.trim() : 'last';
    const actorId =
      modeParam === 'page'
        ? normalizeApifyActorId(process.env.APIFY_FACEBOOK_POSTS_ACTOR_ID, 'apify~facebook-posts-scraper')
        : normalizeApifyActorId(process.env.APIFY_FACEBOOK_ACTOR_ID, 'apify~facebook-search-scraper');

    if (!token) {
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
        const datasets = await fetchApifyDatasetsList(token);
        const datasetsMap = new Map(datasets.map((d) => [d.id, d]));
        const runs = await fetchApifyRunsList(token, datasetsMap);

        const datasetIdsToFetch = new Set<string>();
        for (const d of datasets) {
          if (d.itemCount > 0 && d.id) {
            datasetIdsToFetch.add(d.id);
          }
        }
        for (const r of runs) {
          if (r.defaultDatasetId && r.status === 'SUCCEEDED' && (r.itemCount ?? 1) > 0) {
            datasetIdsToFetch.add(r.defaultDatasetId);
          }
        }

        const idsList = Array.from(datasetIdsToFetch);
        if (idsList.length === 0) {
          res.json({
            configured: true,
            actorId,
            mode: 'cached',
            posts: [],
            datasetsCount: 0,
            message: 'No populated Apify datasets or old runs found in your account yet. Click "Run Apify Scraper" to fetch posts.',
          });
          return;
        }
        const batches = await Promise.all(
          idsList.map((id) => fetchAllApifyDatasetItems(id, token).catch(() => []))
        );
        const merged = deduplicatePosts(batches.flat());
        res.json({
          configured: true,
          actorId,
          mode: 'cached',
          posts: merged,
          datasetsCount: idsList.length,
        });
        return;
      }

      if (datasetParam && datasetParam !== 'last') {
        const posts = deduplicatePosts(await fetchAllApifyDatasetItems(datasetParam, token));
        res.json({
          configured: true,
          actorId,
          mode: 'cached',
          datasetId: datasetParam,
          posts,
        });
        return;
      }

      const runMetaRes = await fetch(
        `https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}/runs/last?status=SUCCEEDED`,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (runMetaRes.status === 404) {
        res.json({
          configured: true,
          actorId,
          mode: 'cached',
          posts: [],
          message: 'No previous succeeded run found for this actor. Select "All Apify Datasets" or click "Run Apify Scraper".',
        });
        return;
      }

      if (!runMetaRes.ok) {
        const text = await runMetaRes.text().catch(() => '');
        res.status(runMetaRes.status).json({
          error: `Apify API returned ${runMetaRes.status}${text ? `: ${text.slice(0, 200)}` : ''}`,
        });
        return;
      }

      const runMeta = (await runMetaRes.json()) as { data?: { defaultDatasetId?: string } };
      const lastDatasetId = runMeta?.data?.defaultDatasetId;
      if (!lastDatasetId) {
        res.json({
          configured: true,
          actorId,
          mode: 'cached',
          posts: [],
          message: 'Latest actor run did not expose a dataset ID.',
        });
        return;
      }

      const posts = deduplicatePosts(await fetchAllApifyDatasetItems(lastDatasetId, token));
      res.json({
        configured: true,
        actorId,
        mode: 'cached',
        datasetId: lastDatasetId,
        posts,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to fetch Apify Facebook dataset.',
      });
    }
  });

  app.post('/api/apify/facebook-posts', async (req, res) => {
    const { token } = resolveServerApifyConfig();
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
    const actorId = usePageScraper
      ? normalizeApifyActorId(process.env.APIFY_FACEBOOK_POSTS_ACTOR_ID, 'apify~facebook-posts-scraper')
      : normalizeApifyActorId(process.env.APIFY_FACEBOOK_ACTOR_ID, 'apify~facebook-search-scraper');

    if (!token) {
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

    try {
      const url = `https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}/runs`;
      const apifyRes = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(actorInput),
      });

      if (!apifyRes.ok) {
        const errText = await apifyRes.text().catch(() => '');
        res.status(apifyRes.status).json({
          error: `Apify actor (${actorId}) failed with HTTP ${apifyRes.status}${errText ? `: ${errText.slice(0, 250)}` : ''}`,
        });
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

      res.status(202).json({
        runId: run.id,
        actorId,
        datasetId: run.defaultDatasetId ?? '',
        status: run.status ?? 'RUNNING',
        startedAt: run.startedAt,
        statusMessage: run.statusMessage,
      });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to start Apify Facebook scraper.',
      });
    }
  });

  app.get('/api/apify/runs/:runId', async (req, res) => {
    const { token } = resolveServerApifyConfig();
    if (!token) {
      res.status(503).json({ error: 'APIFY_TOKEN is not configured on the server.' });
      return;
    }

    const runId = req.params.runId;
    try {
      const runRes = await fetch(
        `https://api.apify.com/v2/actor-runs/${encodeURIComponent(runId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!runRes.ok) {
        const errText = await runRes.text().catch(() => '');
        res.status(runRes.status).json({
          error: `Apify run status check failed (${runRes.status})${errText ? `: ${errText.slice(0, 200)}` : ''}`,
        });
        return;
      }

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
        posts = deduplicatePosts(await fetchAllApifyDatasetItems(datasetId, token));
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
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to poll Apify run status.',
      });
    }
  });

  app.post('/api/apify/runs/:runId/abort', async (req, res) => {
    const { token } = resolveServerApifyConfig();
    if (!token) {
      res.status(503).json({ error: 'APIFY_TOKEN is not configured on the server.' });
      return;
    }

    const runId = req.params.runId;
    try {
      const abortRes = await fetch(
        `https://api.apify.com/v2/actor-runs/${encodeURIComponent(runId)}/abort`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!abortRes.ok) {
        const errText = await abortRes.text().catch(() => '');
        res.status(abortRes.status).json({
          error: `Failed to abort Apify run (${abortRes.status})${errText ? `: ${errText.slice(0, 200)}` : ''}`,
        });
        return;
      }
      res.json({ aborted: true, runId });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to abort Apify run.',
      });
    }
  });

  app.get('/api/snapshot', (_req, res) => {
    try {
      const db = readDatabase();
      res.json(db);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to read database.' });
    }
  });

  app.post('/api/reset-seed', (_req, res) => {
    try {
      const db = resetDatabase();
      res.json(db);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to reset database.' });
    }
  });

  app.post('/api/import', (req, res) => {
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

  app.get('/api/:collection', (req, res) => {
    const { collection } = req.params;
    if (!isValidCollection(collection)) {
      res.status(404).json({ error: `Unknown collection: ${collection}` });
      return;
    }
    const db = readDatabase();
    res.json(db[collection]);
  });

  app.post('/api/:collection', (req, res) => {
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

  app.put('/api/:collection/:id', (req, res) => {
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

  app.delete('/api/:collection/:id', (req, res) => {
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

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
