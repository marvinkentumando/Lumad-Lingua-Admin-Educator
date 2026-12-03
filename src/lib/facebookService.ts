import { auth } from './firebase';

export interface FacebookPostItem {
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

export interface ApifyDatasetMeta {
  id: string;
  name?: string;
  itemCount: number;
  createdAt?: string;
  modifiedAt?: string;
  actId?: string;
}

export interface ApifyRunMeta {
  id: string;
  actId: string;
  status: string;
  startedAt?: string;
  finishedAt?: string;
  defaultDatasetId?: string;
  itemCount?: number;
}

export interface ApifyFeedResponse {
  configured: boolean;
  actorId: string;
  mode: 'cached' | 'live';
  datasetId?: string;
  datasetsCount?: number;
  posts: FacebookPostItem[];
  message?: string;
}

export interface ApifyRunStatus {
  runId: string;
  actorId: string;
  datasetId: string;
  status: string;
  startedAt?: string;
  finishedAt?: string;
  statusMessage?: string;
  tokenLabel?: string;
  posts?: FacebookPostItem[];
}

export interface ApifyTokenSummary {
  id: string;
  label: string;
  source: 'settings' | 'env';
  maskedToken: string;
  addedAt?: string;
}

export interface ApifyConfigStatus {
  configured: boolean;
  source: 'settings' | 'env' | 'none';
  maskedToken: string | null;
  tokenCount: number;
  ephemeralRuntime?: boolean;
  tokens: ApifyTokenSummary[];
  updatedAt?: string;
}

export interface RunApifyScraperParams {
  searchTerm?: string;
  pageUrl?: string;
  resultsLimit?: number | 'all';
}

async function getAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const user = auth.currentUser;
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (user) {
    const idToken = await user.getIdToken();
    if (idToken) {
      // Use a custom header rather than Authorization: Bearer so upstream Cloud Run / proxy layers
      // do not reject the Firebase JWT as an invalid Google IAM/OIDC token with HTTP 403.
      headers['X-Firebase-Token'] = idToken;
    }
  }
  return headers;
}

async function readJsonSafe<T>(res: Response): Promise<T & { error?: string }> {
  const raw = await res.text().catch(() => '');
  if (!raw.trim()) {
    return {} as T & { error?: string };
  }
  try {
    return JSON.parse(raw) as T & { error?: string };
  } catch {
    const snippet = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
    if (res.status === 403 && /403\s*forbidden/i.test(snippet)) {
      return {
        error:
          'Request blocked by the hosting proxy before reaching the API (HTTP 403 Forbidden). Reload the app page to refresh your session cookie, or ensure your administrator account is signed in and verified.',
      } as T & { error?: string };
    }
    return (snippet ? { error: `${res.statusText || `HTTP ${res.status}`}: ${snippet}` } : {}) as T & {
      error?: string;
    };
  }
}

function normalizeConfigResponse(data: Partial<ApifyConfigStatus>): ApifyConfigStatus {
  const tokens = Array.isArray(data.tokens) ? data.tokens : [];
  return {
    configured: Boolean(data.configured),
    source: data.source ?? 'none',
    maskedToken: data.maskedToken ?? null,
    tokenCount: typeof data.tokenCount === 'number' ? data.tokenCount : tokens.length,
    tokens,
    updatedAt: data.updatedAt,
    ephemeralRuntime: Boolean(data.ephemeralRuntime),
  };
}

export async function fetchApifyConfigStatus(): Promise<ApifyConfigStatus> {
  const res = await fetch('/api/apify/config', {
    headers: await getAuthHeaders(),
  });
  const data = await readJsonSafe<Partial<ApifyConfigStatus>>(res);
  if (!res.ok) {
    throw new Error(data.error || `Failed to load Apify configuration status (HTTP ${res.status}).`);
  }
  return normalizeConfigResponse(data);
}

export async function saveApifyToken(apiToken: string, label?: string): Promise<ApifyConfigStatus> {
  const res = await fetch('/api/apify/config', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ apiToken, ...(label?.trim() ? { label: label.trim() } : {}) }),
  });
  const data = await readJsonSafe<Partial<ApifyConfigStatus>>(res);
  if (!res.ok) {
    throw new Error(data.error || `Failed to save APIFY_TOKEN (HTTP ${res.status}).`);
  }
  return normalizeConfigResponse(data);
}

export async function removeApifyToken(tokenId: string): Promise<ApifyConfigStatus> {
  const res = await fetch('/api/apify/config', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ removeTokenId: tokenId }),
  });
  const data = await readJsonSafe<Partial<ApifyConfigStatus>>(res);
  if (!res.ok) {
    throw new Error(data.error || `Failed to remove Apify token (HTTP ${res.status}).`);
  }
  return normalizeConfigResponse(data);
}

export async function promoteApifyToken(tokenId: string): Promise<ApifyConfigStatus> {
  const res = await fetch('/api/apify/config', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ promoteTokenId: tokenId }),
  });
  const data = await readJsonSafe<Partial<ApifyConfigStatus>>(res);
  if (!res.ok) {
    throw new Error(data.error || `Failed to set primary Apify token (HTTP ${res.status}).`);
  }
  return normalizeConfigResponse(data);
}

export async function clearApifyToken(): Promise<ApifyConfigStatus> {
  const res = await fetch('/api/apify/config', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ clearToken: true }),
  });
  const data = await readJsonSafe<Partial<ApifyConfigStatus>>(res);
  if (!res.ok) {
    throw new Error(data.error || `Failed to clear saved APIFY_TOKEN (HTTP ${res.status}).`);
  }
  return normalizeConfigResponse(data);
}

export async function fetchApifyDatasets(): Promise<{
  configured: boolean;
  datasets: ApifyDatasetMeta[];
  runs: ApifyRunMeta[];
}> {
  const res = await fetch('/api/apify/datasets', {
    headers: await getAuthHeaders(),
  });
  const data = await readJsonSafe<{
    configured?: boolean;
    datasets?: ApifyDatasetMeta[];
    runs?: ApifyRunMeta[];
  }>(res);
  if (!res.ok) {
    throw new Error(data.error || `Failed to list Apify datasets (HTTP ${res.status}).`);
  }
  return {
    configured: Boolean(data.configured),
    datasets: Array.isArray(data.datasets) ? data.datasets : [],
    runs: Array.isArray(data.runs) ? data.runs : [],
  };
}

export async function fetchCachedApifyPosts(
  mode: 'search' | 'page' = 'search',
  datasetId = 'all'
): Promise<ApifyFeedResponse> {
  const res = await fetch(
    `/api/apify/facebook-posts?mode=${encodeURIComponent(mode)}&datasetId=${encodeURIComponent(datasetId)}`,
    { headers: await getAuthHeaders() }
  );
  const data = await readJsonSafe<Partial<ApifyFeedResponse>>(res);
  if (!res.ok) {
    throw new Error(data.error || `Failed to load Apify dataset (HTTP ${res.status}).`);
  }
  return {
    configured: Boolean(data.configured),
    actorId: data.actorId ?? 'apify~facebook-search-scraper',
    mode: data.mode ?? 'cached',
    datasetId: data.datasetId,
    datasetsCount: data.datasetsCount,
    posts: Array.isArray(data.posts) ? data.posts : [],
    message: data.message,
  };
}

export async function startApifyFacebookRun(
  params: RunApifyScraperParams
): Promise<ApifyRunStatus> {
  const res = await fetch('/api/apify/facebook-posts', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await readJsonSafe<Partial<ApifyRunStatus>>(res);
  if (!res.ok || !data.runId) {
    throw new Error(data.error || `Failed to start Apify run (HTTP ${res.status}).`);
  }
  return {
    runId: data.runId,
    actorId: data.actorId ?? 'apify~facebook-search-scraper',
    datasetId: data.datasetId ?? '',
    status: data.status ?? 'RUNNING',
    startedAt: data.startedAt,
    statusMessage: data.statusMessage,
  };
}

export async function pollApifyRun(runId: string): Promise<ApifyRunStatus> {
  const res = await fetch(`/api/apify/runs/${encodeURIComponent(runId)}`, {
    headers: await getAuthHeaders(),
  });
  const data = await readJsonSafe<Partial<ApifyRunStatus>>(res);
  if (!res.ok) {
    throw new Error(data.error || `Failed to check Apify run status (HTTP ${res.status}).`);
  }
  return {
    runId: data.runId ?? runId,
    actorId: data.actorId ?? '',
    datasetId: data.datasetId ?? '',
    status: data.status ?? 'UNKNOWN',
    startedAt: data.startedAt,
    finishedAt: data.finishedAt,
    statusMessage: data.statusMessage,
    posts: Array.isArray(data.posts) ? data.posts : undefined,
  };
}

export async function abortApifyRun(runId: string): Promise<void> {
  const res = await fetch(`/api/apify/runs/${encodeURIComponent(runId)}/abort`, {
    method: 'POST',
    headers: await getAuthHeaders(),
  });
  if (!res.ok) {
    const data = await readJsonSafe<Record<string, unknown>>(res);
    throw new Error(data.error || `Failed to abort Apify run (HTTP ${res.status}).`);
  }
}
