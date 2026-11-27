export interface ApifyNormalizedPost {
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

export function normalizeApifyPostItem(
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

  const userObj =
    raw.user && typeof raw.user === 'object' ? (raw.user as Record<string, unknown>) : null;
  const fromObj =
    raw.from && typeof raw.from === 'object' ? (raw.from as Record<string, unknown>) : null;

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

  const urlCandidate = [
    raw.url,
    raw.postUrl,
    raw.topLevelUrl,
    raw.permalink_url,
    raw.link,
  ].find((v) => typeof v === 'string' && v.startsWith('http'));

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

/**
 * Streaming, memory-bounded deduplicator for large Apify dataset aggregations.
 * Discards duplicate posts as each chunk arrives instead of buffering raw batches in memory.
 */
export class IncrementalPostDeduplicator {
  private readonly seenIds = new Set<string>();
  private readonly seenKeys = new Set<string>();
  private readonly posts: ApifyNormalizedPost[] = [];
  private readonly maxUniquePosts: number;
  private _truncated = false;

  constructor(maxUniquePosts = 25000) {
    this.maxUniquePosts = Math.max(1, maxUniquePosts);
  }

  get size(): number {
    return this.posts.length;
  }

  get isFull(): boolean {
    return this.posts.length >= this.maxUniquePosts;
  }

  get truncated(): boolean {
    return this._truncated;
  }

  addBatch(batch: ApifyNormalizedPost[]): ApifyNormalizedPost[] {
    const accepted: ApifyNormalizedPost[] = [];
    for (const post of batch) {
      if (this.posts.length >= this.maxUniquePosts) {
        this._truncated = true;
        break;
      }
      const hasRealId = Boolean(post.id) && !post.id.startsWith('apify_fb_');
      const contentKey = `${post.author.toLowerCase()}::${post.message.slice(0, 140).toLowerCase()}`;
      if (
        (hasRealId && this.seenIds.has(post.id)) ||
        this.seenKeys.has(contentKey) ||
        (post.permalink_url && this.seenKeys.has(post.permalink_url))
      ) {
        continue;
      }
      if (hasRealId) this.seenIds.add(post.id);
      this.seenKeys.add(contentKey);
      if (post.permalink_url) this.seenKeys.add(post.permalink_url);
      this.posts.push(post);
      accepted.push(post);
    }
    return accepted;
  }

  toSortedArray(): ApifyNormalizedPost[] {
    return [...this.posts].sort(
      (a, b) => new Date(b.created_time).getTime() - new Date(a.created_time).getTime()
    );
  }
}

export function deduplicatePosts(posts: ApifyNormalizedPost[]): ApifyNormalizedPost[] {
  const dedup = new IncrementalPostDeduplicator(Math.max(posts.length, 1));
  dedup.addBatch(posts);
  return dedup.toSortedArray();
}

export async function runWithConcurrencyLimit<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const limit = Math.max(1, Math.floor(concurrency));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (true) {
      const current = nextIndex;
      nextIndex += 1;
      if (current >= items.length) return;
      results[current] = await worker(items[current], current);
    }
  }

  const workerCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}
