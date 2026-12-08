import { createClient } from '@supabase/supabase-js';
import {
  getArchivedAssetPath,
  getAudioAssetFileName,
  getAudioFolderLabel,
  getAudioFolderPath,
  getRestoredAssetPath,
  isArchivedAssetPath,
  toAssetPath,
  toSupabaseObjectKey,
} from './audioHelpers';
import { resolveSupabaseAudioUrl } from './supabaseStorage';
import type { SentimentLog, SentimentDataset } from '../types/lumad';

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

const SUPABASE_URL =
  env.VITE_SUPABASE_URL?.trim() || 'https://ovdwgowtnlujnbcyldkk.supabase.co';
const SUPABASE_ANON_KEY =
  env.VITE_SUPABASE_ANON_KEY?.trim() ||
  'sb_publishable_rMQ9kc8SVsba4_p-aPrOPg_3XDgAbR8';
export const SUPABASE_AUDIO_BUCKET = env.VITE_SUPABASE_BUCKET_NAME?.trim() || 'audio';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export interface SupabaseAudioObject {
  assetPath: string;
  objectKey: string;
  fileName: string;
  folder: string;
  folderPath: string;
  isArchived: boolean;
  sizeBytes?: number;
  mimeType?: string;
  updatedAt?: string;
  createdAt?: string;
}

interface StorageListItem {
  id: string | null;
  name: string;
  created_at?: string;
  updated_at?: string;
  metadata?: {
    size?: number;
    mimetype?: string;
  } | null;
}

let inMemoryAudioCache: string[] | null = null;
let inMemoryInventoryCache: SupabaseAudioObject[] | null = null;
let inflightInventoryPromise: Promise<SupabaseAudioObject[]> | null = null;
const CACHE_KEY = 'lumad_supabase_audio_cache_v2';
const INVENTORY_CACHE_KEY = 'lumad_supabase_audio_inventory_v1';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const ALLOWED_AUDIO_EXTS = ['.mp3', '.wav', '.m4a', '.ogg', '.webm'];
const MAX_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB

function isAudioFilename(name: string): boolean {
  const lower = name.toLowerCase();
  return ALLOWED_AUDIO_EXTS.some((ext) => lower.endsWith(ext));
}

function validateAudioFile(file: File): string {
  if (!isAudioFilename(file.name)) {
    throw new Error('Supported audio formats: .mp3, .wav, .m4a, .ogg, .webm');
  }
  if (file.size <= 0) {
    throw new Error('Selected audio file is empty.');
  }
  if (file.size > MAX_AUDIO_BYTES) {
    throw new Error('Audio file exceeds the 15 MB upload limit.');
  }
  const extMatch = file.name.toLowerCase().match(/\.(mp3|wav|m4a|ogg|webm)$/);
  return extMatch ? extMatch[0] : '.mp3';
}

function saveInventoryCache(items: SupabaseAudioObject[]): SupabaseAudioObject[] {
  const deduped = new Map<string, SupabaseAudioObject>();
  for (const item of items) {
    if (item.assetPath) {
      deduped.set(item.assetPath, item);
    }
  }
  const sorted = Array.from(deduped.values()).sort((a, b) =>
    a.assetPath.localeCompare(b.assetPath)
  );
  inMemoryInventoryCache = sorted;

  const activePaths = sorted.filter((item) => !item.isArchived).map((item) => item.assetPath);
  inMemoryAudioCache = activePaths;

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(
        INVENTORY_CACHE_KEY,
        JSON.stringify({ timestamp: Date.now(), items: sorted })
      );
      localStorage.setItem(CACHE_KEY, JSON.stringify({ timestamp: Date.now(), files: activePaths }));
    } catch {
      // Ignore localStorage quota errors
    }
  }
  return sorted;
}

function toStorageObject(
  objectKey: string,
  item?: Partial<StorageListItem>,
  fileOverride?: File
): SupabaseAudioObject {
  const assetPath = toAssetPath(objectKey, SUPABASE_AUDIO_BUCKET);
  const cleanKey = toSupabaseObjectKey(assetPath, SUPABASE_AUDIO_BUCKET);
  const nowIso = new Date().toISOString();
  return {
    assetPath,
    objectKey: cleanKey,
    fileName: getAudioAssetFileName(assetPath),
    folder: getAudioFolderLabel(assetPath, SUPABASE_AUDIO_BUCKET),
    folderPath: getAudioFolderPath(assetPath, SUPABASE_AUDIO_BUCKET),
    isArchived: isArchivedAssetPath(assetPath, SUPABASE_AUDIO_BUCKET),
    sizeBytes:
      fileOverride?.size ??
      (typeof item?.metadata?.size === 'number' ? item.metadata.size : undefined),
    mimeType:
      fileOverride?.type ||
      (typeof item?.metadata?.mimetype === 'string' ? item.metadata.mimetype : undefined),
    updatedAt: item?.updated_at ?? (fileOverride ? nowIso : undefined),
    createdAt: item?.created_at ?? (fileOverride ? nowIso : undefined),
  };
}

async function listBucketPathAll(bucket: string, prefix: string): Promise<StorageListItem[]> {
  const PAGE_SIZE = 100;
  let offset = 0;
  const results: StorageListItem[] = [];

  while (true) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .list(prefix, { limit: PAGE_SIZE, offset });
    if (error || !data || data.length === 0) break;
    results.push(...(data as StorageListItem[]));
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
    if (offset >= 5000) break;
  }

  return results;
}

export async function fetchSupabaseAudioInventory(
  forceRefresh = false
): Promise<SupabaseAudioObject[]> {
  if (!forceRefresh && inMemoryInventoryCache !== null) {
    return inMemoryInventoryCache;
  }

  if (!forceRefresh && typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(INVENTORY_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { timestamp: number; items: SupabaseAudioObject[] };
        if (
          Date.now() - parsed.timestamp < CACHE_TTL_MS &&
          Array.isArray(parsed.items)
        ) {
          const normalized = parsed.items.map((item) => ({
            ...item,
            folderPath: item.folderPath || getAudioFolderPath(item.assetPath, SUPABASE_AUDIO_BUCKET),
          }));
          inMemoryInventoryCache = normalized;
          inMemoryAudioCache = normalized
            .filter((item) => !item.isArchived)
            .map((item) => item.assetPath);
          return normalized;
        }
      }
    } catch {
      // Ignore localStorage read errors
    }
  }

  if (!forceRefresh && inflightInventoryPromise) {
    return inflightInventoryPromise;
  }

  const runScan = async (): Promise<SupabaseAudioObject[]> => {
    try {
      const allObjects: SupabaseAudioObject[] = [];
      const visitedPrefixes = new Set<string>();
      const queue: string[] = [''];
      let queueHead = 0;
      const MAX_DIRS = 1200;
      const BATCH_SIZE = 15;

      // Breadth-first scan from bucket root so every folder (dataset/, custom top-level, nested, archived/) is discovered
      while (queueHead < queue.length && visitedPrefixes.size < MAX_DIRS) {
        const batch: string[] = [];
        while (
          queueHead < queue.length &&
          batch.length < BATCH_SIZE &&
          visitedPrefixes.size + batch.length < MAX_DIRS
        ) {
          const nextPrefix = queue[queueHead];
          queueHead += 1;
          if (!visitedPrefixes.has(nextPrefix)) {
            visitedPrefixes.add(nextPrefix);
            batch.push(nextPrefix);
          }
        }
        if (batch.length === 0) break;

        const listings = await Promise.all(
          batch.map((prefix) => listBucketPathAll(SUPABASE_AUDIO_BUCKET, prefix))
        );

        listings.forEach((items, idx) => {
          const prefix = batch[idx];
          for (const item of items) {
            if (!item.name || item.name.startsWith('.')) continue;
            const fullKey = prefix ? `${prefix}/${item.name}` : item.name;
            if (item.id === null || !item.metadata) {
              if (!visitedPrefixes.has(fullKey)) {
                queue.push(fullKey);
              }
            } else if (isAudioFilename(item.name)) {
              allObjects.push(toStorageObject(fullKey, item));
            }
          }
        });
      }

      return saveInventoryCache(allObjects);
    } catch (err) {
      console.error('Failed to list Supabase storage audio:', err);
      return inMemoryInventoryCache ?? [];
    }
  };

  const scanPromise = runScan().finally(() => {
    if (inflightInventoryPromise === scanPromise) {
      inflightInventoryPromise = null;
    }
  });

  inflightInventoryPromise = scanPromise;
  return scanPromise;
}

export async function fetchSupabaseAudioFiles(forceRefresh = false): Promise<string[]> {
  if (!forceRefresh && inMemoryAudioCache !== null) {
    return inMemoryAudioCache;
  }

  if (!forceRefresh && typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { timestamp: number; files: string[] };
        if (
          Date.now() - parsed.timestamp < CACHE_TTL_MS &&
          Array.isArray(parsed.files)
        ) {
          inMemoryAudioCache = parsed.files;
          return parsed.files;
        }
      }
    } catch {
      // Ignore localStorage read errors
    }
  }

  const inventory = await fetchSupabaseAudioInventory(forceRefresh);
  return inventory.filter((item) => !item.isArchived).map((item) => item.assetPath);
}

function sanitizeSegment(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._-]+|[._-]+$/g, '');
}

function formatSupabasePolicyError(
  rawMessage: string,
  operation: 'upload' | 'replace' | 'move' | 'delete'
): Error {
  if (/row-level security|policy|unauthorized|permission|forbidden/i.test(rawMessage)) {
    const verb =
      operation === 'upload'
        ? 'INSERT'
        : operation === 'replace'
          ? 'INSERT/UPDATE'
          : operation === 'move'
            ? 'SELECT/INSERT/UPDATE/DELETE'
            : 'DELETE';
    return new Error(
      `Supabase Storage policy blocked client ${operation} (${rawMessage}). Allow ${verb} on bucket "${SUPABASE_AUDIO_BUCKET}" in Supabase Storage Policies.`
    );
  }
  return new Error(rawMessage || `Audio ${operation} failed.`);
}

export async function uploadSupabaseAudioFile(
  file: File,
  folderName?: string
): Promise<string> {
  const ext = validateAudioFile(file);
  const baseRaw = file.name.slice(0, file.name.length - ext.length);
  const safeBase = sanitizeSegment(baseRaw) || `audio_${Date.now().toString(36)}`;
  const safeFileName = `${safeBase}${ext}`;

  const rawFolder = (folderName ?? '').trim().replace(/^\/+|\/+$/g, '');
  let objectPath = `dataset/${safeFileName}`;
  if (rawFolder && rawFolder.toLowerCase() !== 'root') {
    if (rawFolder.includes('/')) {
      const segments = rawFolder
        .split('/')
        .map((seg) => sanitizeSegment(seg))
        .filter((seg) => seg.length > 0 && seg !== 'archived');
      if (segments.length > 0) {
        objectPath = `${segments.join('/')}/${safeFileName}`;
      }
    } else {
      const cleanFolder = sanitizeSegment(rawFolder);
      if (cleanFolder) {
        objectPath = `dataset/${cleanFolder}/${safeFileName}`;
      }
    }
  }

  const { error } = await supabase.storage.from(SUPABASE_AUDIO_BUCKET).upload(objectPath, file, {
    contentType: file.type || 'audio/mpeg',
    upsert: true,
  });

  if (error) {
    throw formatSupabasePolicyError(error.message, 'upload');
  }

  const created = toStorageObject(objectPath, undefined, file);
  saveInventoryCache([...(inMemoryInventoryCache ?? []), created]);
  return created.assetPath;
}

export async function replaceSupabaseAudioFile(
  existingAssetPath: string,
  newFile: File
): Promise<{ assetPath: string; previousAssetPath: string; replacedInPlace: boolean }> {
  const newExt = validateAudioFile(newFile);
  const oldKey = toSupabaseObjectKey(existingAssetPath, SUPABASE_AUDIO_BUCKET);
  if (!oldKey) {
    throw new Error('Existing audio path is invalid.');
  }

  const oldExtMatch = oldKey.toLowerCase().match(/\.(mp3|wav|m4a|ogg|webm)$/);
  const oldExt = oldExtMatch ? oldExtMatch[0] : '';
  const sameExtension = !oldExt || oldExt === newExt;
  const targetKey = sameExtension
    ? oldKey
    : `${oldKey.slice(0, oldKey.length - oldExt.length)}${newExt}`;

  const { error: uploadError } = await supabase.storage
    .from(SUPABASE_AUDIO_BUCKET)
    .upload(targetKey, newFile, {
      contentType: newFile.type || 'audio/mpeg',
      upsert: true,
    });

  if (uploadError) {
    throw formatSupabasePolicyError(uploadError.message, 'replace');
  }

  if (!sameExtension) {
    const { error: removeOldError } = await supabase.storage
      .from(SUPABASE_AUDIO_BUCKET)
      .remove([oldKey]);
    if (removeOldError) {
      throw formatSupabasePolicyError(removeOldError.message, 'delete');
    }
  }

  const newObj = toStorageObject(targetKey, undefined, newFile);
  const previousList = (inMemoryInventoryCache ?? []).filter(
    (item) => item.assetPath !== existingAssetPath && item.assetPath !== newObj.assetPath
  );
  saveInventoryCache([newObj, ...previousList]);

  return {
    assetPath: newObj.assetPath,
    previousAssetPath: existingAssetPath,
    replacedInPlace: sameExtension,
  };
}

export async function archiveSupabaseAudioFile(assetPath: string): Promise<string> {
  const fromKey = toSupabaseObjectKey(assetPath, SUPABASE_AUDIO_BUCKET);
  const archivedPath = getArchivedAssetPath(assetPath, SUPABASE_AUDIO_BUCKET);
  const toKey = toSupabaseObjectKey(archivedPath, SUPABASE_AUDIO_BUCKET);

  if (!fromKey || !toKey) {
    throw new Error('Audio path is invalid.');
  }
  if (fromKey === toKey) {
    return archivedPath;
  }

  const { error } = await supabase.storage.from(SUPABASE_AUDIO_BUCKET).move(fromKey, toKey);
  if (error) {
    throw formatSupabasePolicyError(error.message, 'move');
  }

  const current = inMemoryInventoryCache ?? [];
  const existing = current.find((item) => item.assetPath === assetPath);
  const updatedObj: SupabaseAudioObject = {
    ...(existing ?? toStorageObject(toKey)),
    assetPath: archivedPath,
    objectKey: toKey,
    isArchived: true,
    updatedAt: new Date().toISOString(),
  };
  saveInventoryCache([
    updatedObj,
    ...current.filter((item) => item.assetPath !== assetPath && item.assetPath !== archivedPath),
  ]);
  return archivedPath;
}

export async function restoreSupabaseAudioFile(assetPath: string): Promise<string> {
  const fromKey = toSupabaseObjectKey(assetPath, SUPABASE_AUDIO_BUCKET);
  const restoredPath = getRestoredAssetPath(assetPath, SUPABASE_AUDIO_BUCKET);
  const toKey = toSupabaseObjectKey(restoredPath, SUPABASE_AUDIO_BUCKET);

  if (!fromKey || !toKey) {
    throw new Error('Audio path is invalid.');
  }
  if (fromKey === toKey) {
    return restoredPath;
  }

  const { error } = await supabase.storage.from(SUPABASE_AUDIO_BUCKET).move(fromKey, toKey);
  if (error) {
    throw formatSupabasePolicyError(error.message, 'move');
  }

  const current = inMemoryInventoryCache ?? [];
  const existing = current.find((item) => item.assetPath === assetPath);
  const updatedObj: SupabaseAudioObject = {
    ...(existing ?? toStorageObject(toKey)),
    assetPath: restoredPath,
    objectKey: toKey,
    isArchived: false,
    updatedAt: new Date().toISOString(),
  };
  saveInventoryCache([
    updatedObj,
    ...current.filter((item) => item.assetPath !== assetPath && item.assetPath !== restoredPath),
  ]);
  return restoredPath;
}

export async function deleteSupabaseAudioFile(assetPath: string): Promise<void> {
  const objectKey = toSupabaseObjectKey(assetPath, SUPABASE_AUDIO_BUCKET);
  if (!objectKey) {
    throw new Error('Audio path is invalid.');
  }

  const { data, error } = await supabase.storage.from(SUPABASE_AUDIO_BUCKET).remove([objectKey]);
  if (error) {
    throw formatSupabasePolicyError(error.message, 'delete');
  }
  if (!data || data.length === 0) {
    throw new Error(
      `Supabase Storage did not delete "${objectKey}". Verify that a DELETE policy is enabled on bucket "${SUPABASE_AUDIO_BUCKET}" in Supabase Storage Policies.`
    );
  }

  const remaining = (inMemoryInventoryCache ?? []).filter((item) => item.assetPath !== assetPath);
  saveInventoryCache(remaining);
}

export async function probeAudioDurationSeconds(source: File | string): Promise<number | null> {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    return null;
  }

  const isFile = typeof source !== 'string';
  const srcUrl = isFile ? URL.createObjectURL(source) : resolveSupabaseAudioUrl(source);
  if (!srcUrl) return null;

  return new Promise<number | null>((resolve) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    let settled = false;

    const cleanup = () => {
      if (isFile) {
        URL.revokeObjectURL(srcUrl);
      }
      audio.removeAttribute('src');
    };

    const finish = (duration: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve(duration);
    };

    const timer = window.setTimeout(() => finish(null), 6000);

    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        finish(Math.round(audio.duration * 10) / 10);
      } else {
        finish(null);
      }
    };
    audio.onerror = () => finish(null);
    audio.src = srcUrl;
  });
}

export async function fetchSupabaseSentimentLogs(): Promise<SentimentLog[]> {
  try {
    const { data, error } = await supabase
      .from('sentiment_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(250);
    if (error || !data) return [];
    return data.map((d: any) => ({
      id: d.id?.toString() ?? Math.random().toString(36),
      logId: d.id?.toString() ?? Math.random().toString(36),
      text: d.text ?? '',
      inputText: d.text ?? '',
      detectedSentiment: d.detected_sentiment ?? 'neutral',
      confidenceScore: Number(d.confidence_score ?? 0.85),
      languageClassification: d.language_classification ?? 'Mansaka',
      modelUsed: d.model_used ?? 'ensemble',
      userEmail: d.user_email ?? 'anonymous',
      createdAt: d.created_at ?? new Date().toISOString(),
    }));
  } catch {
    return [];
  }
}

export async function logSupabaseSentimentResult(
  data: Omit<SentimentLog, 'id' | 'timestamp' | 'createdAt'>
): Promise<string> {
  const record = {
    text: data.text ?? data.inputText ?? '',
    detected_sentiment: data.detectedSentiment ?? 'neutral',
    confidence_score: Number(data.confidenceScore ?? 0.85),
    language_classification: data.languageClassification ?? 'Mansaka',
    model_used: data.modelUsed ?? 'ensemble',
    user_email: data.userEmail ?? 'anonymous',
    created_at: new Date().toISOString(),
  };
  const { data: inserted, error } = await supabase
    .from('sentiment_logs')
    .insert([record])
    .select('id')
    .single();
  if (error || !inserted?.id) {
    throw new Error(error?.message || 'Failed to persist sentiment result to Supabase.');
  }
  return String(inserted.id);
}

export async function fetchSupabaseSentimentDatasets(): Promise<SentimentDataset[]> {
  try {
    const { data, error } = await supabase.from('sentiment_datasets').select('*');
    if (error || !data || data.length === 0) return [];
    return data.map((d: any) => {
      const rawCustom = d.custom_benchmarks ?? d.customBenchmarks;
      return {
        datasetId: d.dataset_id ?? d.datasetId ?? 'mansaka_sentiment_v1',
        name: d.name ?? 'Default Dataset',
        description: d.description ?? '',
        keywordsPositive: d.keywords_positive ?? d.keywordsPositive ?? [],
        keywordsNegative: d.keywords_negative ?? d.keywordsNegative ?? [],
        keywordsNeutral: d.keywords_neutral ?? d.keywordsNeutral ?? [],
        ...(Array.isArray(rawCustom) ? { customBenchmarks: rawCustom } : {}),
        isActive: Boolean(d.is_active ?? d.isActive ?? true),
        updatedAt: d.updated_at ?? d.updatedAt,
        updatedBy: d.updated_by ?? d.updatedBy,
      };
    });
  } catch {
    return [];
  }
}

export async function saveSupabaseSentimentDataset(dataset: SentimentDataset): Promise<void> {
  const baseRow = {
    dataset_id: dataset.datasetId,
    name: dataset.name,
    description: dataset.description,
    keywords_positive: dataset.keywordsPositive,
    keywords_negative: dataset.keywordsNegative,
    keywords_neutral: dataset.keywordsNeutral,
    is_active: dataset.isActive,
    updated_at: new Date().toISOString(),
    updated_by: dataset.updatedBy ?? 'admin',
  };

  const payloadWithBenchmarks =
    dataset.customBenchmarks !== undefined
      ? { ...baseRow, custom_benchmarks: dataset.customBenchmarks }
      : baseRow;

  const { error } = await supabase
    .from('sentiment_datasets')
    .upsert(payloadWithBenchmarks, { onConflict: 'dataset_id' });

  if (error) {
    // Retry without custom_benchmarks if remote schema has not added that optional column yet
    if (dataset.customBenchmarks !== undefined && /custom_benchmarks/i.test(error.message ?? '')) {
      const { error: fallbackError } = await supabase
        .from('sentiment_datasets')
        .upsert(baseRow, { onConflict: 'dataset_id' });
      if (!fallbackError) return;
      throw new Error(fallbackError.message || 'Failed to save sentiment dataset to Supabase.');
    }
    throw new Error(error.message || 'Failed to save sentiment dataset to Supabase.');
  }
}

