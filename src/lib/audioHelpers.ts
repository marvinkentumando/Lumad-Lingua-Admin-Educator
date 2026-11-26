import type { VocabularyAudioReference } from '../types/lumad';

const DEFAULT_BUCKET = 'audio';

export function toSupabaseObjectKey(assetPath: string, bucket = DEFAULT_BUCKET): string {
  const trimmed = assetPath.trim().replace(/^\/+/, '');
  if (!trimmed) return '';
  if (trimmed.startsWith(`${bucket}/`)) {
    return trimmed.slice(`${bucket}/`.length);
  }
  if (trimmed.startsWith('audio/')) {
    return trimmed.slice('audio/'.length);
  }
  return trimmed;
}

export function toAssetPath(objectKey: string, bucket = DEFAULT_BUCKET): string {
  const cleanKey = toSupabaseObjectKey(objectKey, bucket);
  if (!cleanKey) return '';
  return `${bucket}/${cleanKey}`;
}

export function isArchivedAssetPath(assetPath: string, bucket = DEFAULT_BUCKET): boolean {
  const key = toSupabaseObjectKey(assetPath, bucket);
  return key.startsWith('archived/');
}

export function getArchivedAssetPath(assetPath: string, bucket = DEFAULT_BUCKET): string {
  const key = toSupabaseObjectKey(assetPath, bucket);
  if (!key) return '';
  if (key.startsWith('archived/')) {
    return toAssetPath(key, bucket);
  }
  return toAssetPath(`archived/${key}`, bucket);
}

export function getRestoredAssetPath(assetPath: string, bucket = DEFAULT_BUCKET): string {
  const key = toSupabaseObjectKey(assetPath, bucket);
  if (!key) return '';
  const restoredKey = key.startsWith('archived/') ? key.slice('archived/'.length) : key;
  return toAssetPath(restoredKey, bucket);
}

export function getAudioAssetFileName(assetPath: string): string {
  const clean = assetPath.trim().replace(/\/+$/, '');
  if (!clean) return '';
  const parts = clean.split('/');
  return parts[parts.length - 1] ?? clean;
}

export function getAudioFolderPath(assetPath: string, bucket = DEFAULT_BUCKET): string {
  const key = toSupabaseObjectKey(assetPath, bucket);
  if (!key) return 'Root';
  const unarchived = key.startsWith('archived/') ? key.slice('archived/'.length) : key;
  const parts = unarchived.split('/').filter(Boolean);
  if (parts.length <= 1) {
    return 'Root';
  }
  return parts.slice(0, parts.length - 1).join('/');
}

export function getAudioFolderLabel(assetPath: string, bucket = DEFAULT_BUCKET): string {
  const folderPath = getAudioFolderPath(assetPath, bucket);
  if (folderPath === 'Root') return 'Root';
  const parts = folderPath.split('/').filter(Boolean);
  if (parts.length === 2 && parts[0] === 'dataset') {
    return parts[1].replace(/_/g, ' ');
  }
  return parts.map((p) => p.replace(/_/g, ' ')).join(' / ');
}

function hashStringShort(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function toAudioMetadataDocId(assetPath: string, bucket = DEFAULT_BUCKET): string {
  const key = toSupabaseObjectKey(assetPath, bucket).toLowerCase();
  const safe = key.replace(/[^a-z0-9._-]+/g, '__').replace(/^_+|_+$/g, '');
  const hash = hashStringShort(key);
  if (!safe) return `rec_${hash}`;
  if (safe.length > 140) {
    return `rec_${safe.slice(0, 120)}_${hash}`;
  }
  return `rec_${safe}_${hash}`;
}

export function formatAudioDuration(seconds?: number | null): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  const totalSecs = Math.round(seconds);
  const mins = Math.floor(totalSecs / 60);
  const rem = totalSecs % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function formatFileSize(bytes?: number | null): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '—';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function normalizeVocabularyAudioRefs(
  rawRefs: unknown,
  primaryAudioUrl = ''
): VocabularyAudioReference[] {
  const map = new Map<string, VocabularyAudioReference>();

  const upsert = (ref: VocabularyAudioReference) => {
    const cleanPath = ref.path.trim();
    if (!cleanPath) return;
    const existing = map.get(cleanPath);
    if (!existing) {
      map.set(cleanPath, {
        path: cleanPath,
        ...(ref.label ? { label: ref.label } : {}),
        ...(ref.speakerName ? { speakerName: ref.speakerName } : {}),
        ...(ref.dialect ? { dialect: ref.dialect } : {}),
        ...(typeof ref.durationSeconds === 'number' && Number.isFinite(ref.durationSeconds)
          ? { durationSeconds: ref.durationSeconds }
          : {}),
        ...(ref.isPrimary ? { isPrimary: true } : {}),
      });
    } else {
      map.set(cleanPath, {
        ...existing,
        ...(ref.label ? { label: ref.label } : {}),
        ...(ref.speakerName ? { speakerName: ref.speakerName } : {}),
        ...(ref.dialect ? { dialect: ref.dialect } : {}),
        ...(typeof ref.durationSeconds === 'number' && Number.isFinite(ref.durationSeconds)
          ? { durationSeconds: ref.durationSeconds }
          : {}),
        ...(existing.isPrimary || ref.isPrimary ? { isPrimary: true } : {}),
      });
    }
  };

  const cleanPrimary = primaryAudioUrl.trim();
  if (cleanPrimary) {
    upsert({ path: cleanPrimary, isPrimary: true });
  }

  if (Array.isArray(rawRefs)) {
    for (const item of rawRefs) {
      if (typeof item === 'string') {
        upsert({ path: item });
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const path =
          typeof rec.path === 'string'
            ? rec.path
            : typeof rec.audioUrl === 'string'
              ? rec.audioUrl
              : typeof rec.url === 'string'
                ? rec.url
                : '';
        if (!path.trim()) continue;
        const durationRaw = Number(rec.durationSeconds ?? rec.duration);
        upsert({
          path: path.trim(),
          label: typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : undefined,
          speakerName:
            typeof rec.speakerName === 'string' && rec.speakerName.trim()
              ? rec.speakerName.trim()
              : undefined,
          dialect:
            typeof rec.dialect === 'string' && rec.dialect.trim() ? rec.dialect.trim() : undefined,
          durationSeconds:
            Number.isFinite(durationRaw) && durationRaw >= 0 ? durationRaw : undefined,
          isPrimary: Boolean(rec.isPrimary),
        });
      }
    }
  }

  const list = Array.from(map.values());
  if (list.length === 0) return [];

  const targetPrimaryPath =
    cleanPrimary || list.find((item) => item.isPrimary)?.path || list[0].path;

  const normalized = list.map((item) => ({
    ...item,
    isPrimary: item.path === targetPrimaryPath,
  }));

  normalized.sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));
  return normalized;
}

export function syncVocabularyPrimaryAudio(
  refs: VocabularyAudioReference[],
  fallbackPrimaryUrl = ''
): { audioUrl: string; audioRecordings: VocabularyAudioReference[] } {
  const cleanRefs = refs
    .map((ref) => ({
      ...ref,
      path: ref.path.trim(),
    }))
    .filter((ref) => ref.path.length > 0);

  if (cleanRefs.length === 0) {
    const cleanFallback = fallbackPrimaryUrl.trim();
    if (!cleanFallback) {
      return { audioUrl: '', audioRecordings: [] };
    }
    return {
      audioUrl: cleanFallback,
      audioRecordings: [{ path: cleanFallback, isPrimary: true }],
    };
  }

  const deduped = normalizeVocabularyAudioRefs(
    cleanRefs,
    cleanRefs.find((r) => r.isPrimary)?.path || fallbackPrimaryUrl || cleanRefs[0].path
  );
  const primary = deduped.find((r) => r.isPrimary) ?? deduped[0];
  return {
    audioUrl: primary?.path ?? '',
    audioRecordings: deduped,
  };
}
