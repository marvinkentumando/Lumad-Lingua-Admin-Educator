/**
 * High-performance client-side audio cache for Mansaka pronunciation audio clips.
 * Utilizes the browser CacheStorage API with an in-memory ObjectURL pool
 * to prevent duplicate network fetches across vocabulary study, exercises, and audio tools.
 */

const CACHE_NAME = 'lumad-audio-cache-v1';
const inMemoryObjectUrls = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string>>();

/**
 * Returns a cached Blob ObjectURL for the given audio URL if available or cached.
 * If not in cache, fetches and persists the audio asset in the background.
 * Falls back transparently to the original URL on network or CORS restrictions.
 */
export async function getOrFetchAudioBlobUrl(audioUrl: string): Promise<string> {
  const cleanUrl = audioUrl.trim();
  if (!cleanUrl) return '';

  // 1. In-memory hot cache
  const memoryHit = inMemoryObjectUrls.get(cleanUrl);
  if (memoryHit) {
    return memoryHit;
  }

  // 2. Deduplicate simultaneous in-flight fetches for the same asset
  const existingInFlight = inFlightRequests.get(cleanUrl);
  if (existingInFlight) {
    return existingInFlight;
  }

  const fetchPromise = (async (): Promise<string> => {
    // If CacheStorage API is not supported (SSR or restricted webview), return original URL
    if (typeof window === 'undefined' || !('caches' in window)) {
      return cleanUrl;
    }

    try {
      const cache = await caches.open(CACHE_NAME);
      const cachedResponse = await cache.match(cleanUrl);

      if (cachedResponse && cachedResponse.ok) {
        const blob = await cachedResponse.blob();
        const blobUrl = URL.createObjectURL(blob);
        inMemoryObjectUrls.set(cleanUrl, blobUrl);
        return blobUrl;
      }

      // Fetch from network with CORS mode
      const response = await fetch(cleanUrl, { mode: 'cors' });
      if (!response.ok) {
        return cleanUrl;
      }

      // Store clone in CacheStorage
      void cache.put(cleanUrl, response.clone()).catch(() => {
        // Cache put failed silently (e.g. quota or security sandbox)
      });

      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      inMemoryObjectUrls.set(cleanUrl, blobUrl);
      return blobUrl;
    } catch {
      // Graceful fallback to streaming directly from remote URL
      return cleanUrl;
    } finally {
      inFlightRequests.delete(cleanUrl);
    }
  })();

  inFlightRequests.set(cleanUrl, fetchPromise);
  return fetchPromise;
}

/**
 * Pre-warms cache in the background for a list of audio URLs (e.g. when opening a lesson).
 */
export function prefetchAudioUrls(urls: (string | undefined | null)[]): void {
  const validUrls = Array.from(
    new Set(
      urls
        .map((u) => (u ?? '').trim())
        .filter((u) => u.startsWith('http://') || u.startsWith('https://'))
    )
  );

  // Limit background batch to max 6 concurrent
  const queue = [...validUrls];
  const runWorker = async () => {
    while (queue.length > 0) {
      const url = queue.shift();
      if (url) {
        try {
          await getOrFetchAudioBlobUrl(url);
        } catch {
          // ignore prefetch errors
        }
      }
    }
  };

  const concurrency = Math.min(3, validUrls.length);
  for (let i = 0; i < concurrency; i++) {
    void runWorker();
  }
}

/**
 * Clears the persistent CacheStorage audio store and revokes in-memory Object URLs.
 */
export async function clearAudioCache(): Promise<void> {
  for (const url of inMemoryObjectUrls.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  inMemoryObjectUrls.clear();

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      await caches.delete(CACHE_NAME);
    } catch {
      // ignore
    }
  }
}
