import type { SentimentBenchmarkItem, SentimentType } from '../types/lumad.ts';

export const CUSTOM_BENCHMARK_STORAGE_KEY = 'lumad_sentiment_benchmarks_custom';

const VALID_DOMAINS = new Set<SentimentBenchmarkItem['domain']>([
  'Community',
  'Cultural Heritage',
  'Education',
  'Everyday Life',
]);

export interface CustomBenchmarkDraft {
  id?: string;
  text: string;
  translation: string;
  groundTruth: SentimentType;
  dialect: 'Mansaka' | 'Mixed Mansaka';
  domain: 'Community' | 'Cultural Heritage' | 'Education' | 'Everyday Life';
}

export function isCustomBenchmarkId(id: string): boolean {
  return id.startsWith('bm_custom_');
}

export function sanitizeCustomBenchmarkList(raw: unknown): SentimentBenchmarkItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const cleaned: SentimentBenchmarkItem[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;
    const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
    const text = typeof candidate.text === 'string' ? candidate.text.trim() : '';
    const groundTruth = candidate.groundTruth;
    const dialect = candidate.dialect;

    if (!id || !text || seen.has(id)) continue;
    if (groundTruth !== 'positive' && groundTruth !== 'negative' && groundTruth !== 'neutral') {
      continue;
    }
    if (dialect !== 'Mansaka' && dialect !== 'Mixed Mansaka') continue;

    const rawTranslation = typeof candidate.translation === 'string' ? candidate.translation.trim() : '';
    const domain = VALID_DOMAINS.has(candidate.domain as SentimentBenchmarkItem['domain'])
      ? (candidate.domain as SentimentBenchmarkItem['domain'])
      : 'Community';

    seen.add(id);
    cleaned.push({
      id,
      text,
      translation: rawTranslation || text,
      groundTruth,
      dialect,
      domain,
      isCustom: true,
      ...(typeof candidate.updatedAt === 'string' && candidate.updatedAt
        ? { updatedAt: candidate.updatedAt }
        : {}),
    });
  }

  return cleaned;
}

export function parseCustomBenchmarks(raw: string | null): SentimentBenchmarkItem[] {
  if (!raw) return [];
  try {
    return sanitizeCustomBenchmarkList(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function mergeCustomBenchmarks(
  remote: SentimentBenchmarkItem[],
  local: SentimentBenchmarkItem[]
): SentimentBenchmarkItem[] {
  const byId = new Map<string, SentimentBenchmarkItem>();

  for (const item of remote) {
    byId.set(item.id, { ...item, isCustom: true });
  }

  for (const item of local) {
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, { ...item, isCustom: true });
      continue;
    }
    const existingTs = existing.updatedAt ? Date.parse(existing.updatedAt) : 0;
    const localTs = item.updatedAt ? Date.parse(item.updatedAt) : 0;
    if (Number.isFinite(localTs) && localTs > (Number.isFinite(existingTs) ? existingTs : 0)) {
      byId.set(item.id, { ...item, isCustom: true });
    }
  }

  return Array.from(byId.values());
}

export function upsertCustomBenchmark(
  items: SentimentBenchmarkItem[],
  draft: CustomBenchmarkDraft,
  nowMs = Date.now()
): SentimentBenchmarkItem[] {
  const trimmedText = draft.text.trim();
  if (!trimmedText) return items;

  const trimmedTranslation = draft.translation.trim() || trimmedText;
  const nowIso = new Date(nowMs).toISOString();

  if (draft.id) {
    let found = false;
    const next = items.map((item) => {
      if (item.id !== draft.id) return item;
      found = true;
      return {
        ...item,
        text: trimmedText,
        translation: trimmedTranslation,
        groundTruth: draft.groundTruth,
        dialect: draft.dialect,
        domain: draft.domain,
        isCustom: true,
        updatedAt: nowIso,
      };
    });
    if (found) return next;
  }

  const created: SentimentBenchmarkItem = {
    id: draft.id ?? `bm_custom_${nowMs}`,
    text: trimmedText,
    translation: trimmedTranslation,
    groundTruth: draft.groundTruth,
    dialect: draft.dialect,
    domain: draft.domain,
    isCustom: true,
    updatedAt: nowIso,
  };
  return [created, ...items];
}

export function removeCustomBenchmark(
  items: SentimentBenchmarkItem[],
  id: string
): SentimentBenchmarkItem[] {
  return items.filter((item) => item.id !== id);
}
