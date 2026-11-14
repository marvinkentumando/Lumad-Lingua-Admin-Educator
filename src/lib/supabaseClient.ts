import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://ovdwgowtnlujnbcyldkk.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_rMQ9kc8SVsba4_p-aPrOPg_3XDgAbR8';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export async function fetchSupabaseAudioFiles(): Promise<string[]> {
  try {
    const allPaths: string[] = [];

    // 1. List files inside 'dataset' folder
    const { data: datasetItems, error: datasetErr } = await supabase.storage
      .from('audio')
      .list('dataset', { limit: 200 });

    if (!datasetErr && datasetItems) {
      for (const item of datasetItems) {
        // In Supabase storage list(), folders have id === null or metadata === null
        if (item.id === null || !item.metadata) {
          const folderName = item.name;
          const { data: subFiles } = await supabase.storage
            .from('audio')
            .list(`dataset/${folderName}`, { limit: 100 });

          if (subFiles) {
            for (const sub of subFiles) {
              if (sub.name && (sub.name.endsWith('.mp3') || sub.name.endsWith('.wav') || sub.name.endsWith('.m4a'))) {
                allPaths.push(`audio/dataset/${folderName}/${sub.name}`);
              }
            }
          }
        } else if (item.name && (item.name.endsWith('.mp3') || item.name.endsWith('.wav') || item.name.endsWith('.m4a'))) {
          allPaths.push(`audio/dataset/${item.name}`);
        }
      }
    }

    // 2. List root 'audio' bucket
    const { data: rootItems } = await supabase.storage.from('audio').list('', { limit: 100 });
    if (rootItems) {
      for (const item of rootItems) {
        if (item.name && (item.name.endsWith('.mp3') || item.name.endsWith('.wav') || item.name.endsWith('.m4a'))) {
          allPaths.push(`audio/${item.name}`);
        }
      }
    }

    return Array.from(new Set(allPaths));
  } catch (err) {
    console.error('Failed to list Supabase storage audio:', err);
    return [];
  }
}
