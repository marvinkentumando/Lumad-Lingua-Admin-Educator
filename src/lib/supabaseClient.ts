import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://ovdwgowtnlujnbcyldkk.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_rMQ9kc8SVsba4_p-aPrOPg_3XDgAbR8';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let inMemoryAudioCache: string[] | null = null;
const CACHE_KEY = 'lumad_supabase_audio_cache_v2';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

export async function fetchSupabaseAudioFiles(forceRefresh = false): Promise<string[]> {
  // Check in-memory cache
  if (!forceRefresh && inMemoryAudioCache && inMemoryAudioCache.length > 0) {
    return inMemoryAudioCache;
  }

  // Check localStorage cache in browser
  if (!forceRefresh && typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { timestamp: number; files: string[] };
        if (Date.now() - parsed.timestamp < CACHE_TTL_MS && Array.isArray(parsed.files) && parsed.files.length > 0) {
          inMemoryAudioCache = parsed.files;
          return parsed.files;
        }
      }
    } catch {
      // Ignore localStorage read errors
    }
  }

  try {
    const allPaths: string[] = [];

    // 1. List folders inside 'dataset'
    const { data: datasetItems, error: datasetErr } = await supabase.storage
      .from('audio')
      .list('dataset', { limit: 300 });

    if (!datasetErr && datasetItems) {
      const folders: string[] = [];

      for (const item of datasetItems) {
        if (item.id === null || !item.metadata) {
          folders.push(item.name);
        } else if (
          item.name &&
          (item.name.endsWith('.mp3') || item.name.endsWith('.wav') || item.name.endsWith('.m4a'))
        ) {
          allPaths.push(`audio/dataset/${item.name}`);
        }
      }

      // Parallel fetch subfiles in batches of 15
      const BATCH_SIZE = 15;
      for (let i = 0; i < folders.length; i += BATCH_SIZE) {
        const chunk = folders.slice(i, i + BATCH_SIZE);
        const subResults = await Promise.all(
          chunk.map((folderName) =>
            supabase.storage.from('audio').list(`dataset/${folderName}`, { limit: 100 })
          )
        );

        subResults.forEach((res, idx) => {
          const folderName = chunk[idx];
          if (res.data) {
            for (const sub of res.data) {
              if (
                sub.name &&
                !sub.name.startsWith('.') &&
                (sub.name.endsWith('.mp3') || sub.name.endsWith('.wav') || sub.name.endsWith('.m4a'))
              ) {
                allPaths.push(`audio/dataset/${folderName}/${sub.name}`);
              }
            }
          }
        });
      }
    }

    // 2. List root 'audio' bucket
    const { data: rootItems } = await supabase.storage.from('audio').list('', { limit: 100 });
    if (rootItems) {
      for (const item of rootItems) {
        if (
          item.name &&
          (item.name.endsWith('.mp3') || item.name.endsWith('.wav') || item.name.endsWith('.m4a'))
        ) {
          allPaths.push(`audio/${item.name}`);
        }
      }
    }

    const uniquePaths = Array.from(new Set(allPaths)).sort();
    inMemoryAudioCache = uniquePaths;

    if (typeof window !== 'undefined' && uniquePaths.length > 0) {
      try {
        localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({ timestamp: Date.now(), files: uniquePaths })
        );
      } catch {
        // Ignore localStorage quota errors
      }
    }

    return uniquePaths;
  } catch (err) {
    console.error('Failed to list Supabase storage audio:', err);
    return inMemoryAudioCache ?? [];
  }
}
