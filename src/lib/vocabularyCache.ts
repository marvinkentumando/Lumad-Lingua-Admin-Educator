import type { VocabularyEntry } from '../types/lumad';

const DB_NAME = 'lumad_lingua_cache';
const DB_VERSION = 1;
const STORE_NAME = 'collections';
const VOCAB_KEY = 'vocabulary_v1';
const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours hard cache expiry
const SOFT_REVALIDATE_MS = 5 * 60 * 1000; // 5 minutes background revalidation window

interface CachedVocabularyPayload {
  updatedAt: number;
  entries: VocabularyEntry[];
}

export interface CachedVocabularyResult {
  entries: VocabularyEntry[];
  isStale: boolean;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function readCachedVocabularyWithMeta(
  maxAgeMs = DEFAULT_TTL_MS,
  revalidateAfterMs = SOFT_REVALIDATE_MS
): Promise<CachedVocabularyResult | null> {
  const db = await openCacheDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(VOCAB_KEY);

      req.onsuccess = () => {
        const payload = req.result as CachedVocabularyPayload | undefined;
        if (
          payload &&
          typeof payload.updatedAt === 'number' &&
          Array.isArray(payload.entries) &&
          payload.entries.length > 0 &&
          Date.now() - payload.updatedAt < maxAgeMs
        ) {
          resolve({
            entries: payload.entries,
            isStale: Date.now() - payload.updatedAt >= revalidateAfterMs,
          });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onabort = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function readCachedVocabulary(
  maxAgeMs = DEFAULT_TTL_MS
): Promise<VocabularyEntry[] | null> {
  const result = await readCachedVocabularyWithMeta(maxAgeMs);
  return result ? result.entries : null;
}

export async function writeCachedVocabulary(entries: VocabularyEntry[]): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const payload: CachedVocabularyPayload = {
        updatedAt: Date.now(),
        entries,
      };
      store.put(payload, VOCAB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function clearCachedVocabulary(): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(VOCAB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
