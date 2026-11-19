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
  posts?: FacebookPostItem[];
}

export interface ApifyConfigStatus {
  configured: boolean;
  source: 'settings' | 'env' | 'none';
  maskedToken: string | null;
  updatedAt?: string;
}

export interface RunApifyScraperParams {
  searchTerm?: string;
  pageUrl?: string;
  resultsLimit?: number | 'all';
}

export async function fetchApifyConfigStatus(): Promise<ApifyConfigStatus> {
  const res = await fetch('/api/apify/config');
  const data = (await res.json().catch(() => ({}))) as Partial<ApifyConfigStatus> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to load Apify configuration status (HTTP ${res.status}).`);
  }
  return {
    configured: Boolean(data.configured),
    source: data.source ?? 'none',
    maskedToken: data.maskedToken ?? null,
    updatedAt: data.updatedAt,
  };
}

export async function saveApifyToken(apiToken: string): Promise<ApifyConfigStatus> {
  const res = await fetch('/api/apify/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiToken }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ApifyConfigStatus> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to save APIFY_TOKEN (HTTP ${res.status}).`);
  }
  return {
    configured: Boolean(data.configured),
    source: data.source ?? 'settings',
    maskedToken: data.maskedToken ?? null,
    updatedAt: data.updatedAt,
  };
}

export async function clearApifyToken(): Promise<ApifyConfigStatus> {
  const res = await fetch('/api/apify/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clearToken: true }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ApifyConfigStatus> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to clear saved APIFY_TOKEN (HTTP ${res.status}).`);
  }
  return {
    configured: Boolean(data.configured),
    source: data.source ?? 'none',
    maskedToken: data.maskedToken ?? null,
    updatedAt: data.updatedAt,
  };
}

export async function fetchApifyDatasets(): Promise<{
  configured: boolean;
  datasets: ApifyDatasetMeta[];
  runs: ApifyRunMeta[];
}> {
  const res = await fetch('/api/apify/datasets');
  const data = (await res.json().catch(() => ({}))) as {
    configured?: boolean;
    datasets?: ApifyDatasetMeta[];
    runs?: ApifyRunMeta[];
    error?: string;
  };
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
    `/api/apify/facebook-posts?mode=${encodeURIComponent(mode)}&datasetId=${encodeURIComponent(datasetId)}`
  );
  const data = (await res.json().catch(() => ({}))) as Partial<ApifyFeedResponse> & {
    error?: string;
  };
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ApifyRunStatus> & {
    error?: string;
  };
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
  const res = await fetch(`/api/apify/runs/${encodeURIComponent(runId)}`);
  const data = (await res.json().catch(() => ({}))) as Partial<ApifyRunStatus> & {
    error?: string;
  };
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
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Failed to abort Apify run (HTTP ${res.status}).`);
  }
}
