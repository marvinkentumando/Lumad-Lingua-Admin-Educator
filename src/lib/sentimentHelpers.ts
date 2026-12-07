import { parseCsvMatrix } from './csvVocabulary';
import type { SentimentDataset, SentimentType } from '../types/lumad';

export function makePostLogSignature(author: string, message: string): string {
  const normalizedMsg = message.trim().replace(/\s+/g, ' ').toLowerCase();
  return `${author.trim().toLowerCase()}::${normalizedMsg}`;
}

export function cloneSentimentDataset(dataset: SentimentDataset): SentimentDataset {
  return {
    ...dataset,
    keywordsPositive: [...dataset.keywordsPositive],
    keywordsNegative: [...dataset.keywordsNegative],
    keywordsNeutral: [...dataset.keywordsNeutral],
  };
}

export function parseKeywordTokens(
  rawText: string,
  targetCategory?: 'positive' | 'negative' | 'neutral'
): string[] {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(
            parsed
              .map((item) => String(item ?? '').trim().toLowerCase())
              .filter(Boolean)
          )
        );
      }
    } catch {
      // fallback to delimiter splitting
    }
  }

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      let candidateArray: unknown = null;
      if (targetCategory === 'positive') candidateArray = obj.keywordsPositive ?? obj.positive ?? obj.pos;
      else if (targetCategory === 'negative') candidateArray = obj.keywordsNegative ?? obj.negative ?? obj.neg;
      else if (targetCategory === 'neutral') candidateArray = obj.keywordsNeutral ?? obj.neutral ?? obj.neu;

      if (!candidateArray) {
        candidateArray = obj.keywords ?? obj.words ?? obj.tokens ?? obj.items ?? obj.list;
      }
      if (Array.isArray(candidateArray)) {
        return Array.from(
          new Set(
            candidateArray
              .map((x) => String(x ?? '').trim().toLowerCase())
              .filter(Boolean)
          )
        );
      }
    } catch {
      // fallback to delimiter splitting
    }
  }

  const nonCommentText = trimmed
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');

  const tokens = nonCommentText
    .split(/[\r\n,;\t]+/)
    .map((t) =>
      t
        .replace(/["']/g, '')
        .trim()
        .replace(/^[\s•\-\*\d+\.\)]+\s*/, '')
        .toLowerCase()
    )
    .filter((t) => t.length > 0 && !t.startsWith('#'));

  const headerLabels = new Set(['keyword', 'keywords', 'word', 'words', 'token', 'tokens', 'term', 'terms', 'phrase', 'phrases']);
  const sanitizedTokens = tokens.length > 1 && headerLabels.has(tokens[0]) ? tokens.slice(1) : tokens;

  return Array.from(new Set(sanitizedTokens));
}

export interface ParsedFullDictionary {
  name?: string;
  description?: string;
  positive?: string[];
  negative?: string[];
  neutral?: string[];
}

export function parseFullDictionaryFile(rawText: string): ParsedFullDictionary | null {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const toArr = (val: unknown): string[] => {
        if (Array.isArray(val)) {
          return val.map((x) => String(x).trim().toLowerCase()).filter(Boolean);
        }
        if (typeof val === 'string') {
          return parseKeywordTokens(val);
        }
        return [];
      };

      const pos = toArr(obj.keywordsPositive ?? obj.positive ?? obj.pos);
      const neg = toArr(obj.keywordsNegative ?? obj.negative ?? obj.neg);
      const neu = toArr(obj.keywordsNeutral ?? obj.neutral ?? obj.neu);

      if (pos.length > 0 || neg.length > 0 || neu.length > 0) {
        return {
          name: typeof obj.name === 'string' ? obj.name.trim() : undefined,
          description: typeof obj.description === 'string' ? obj.description.trim() : undefined,
          positive: Array.from(new Set(pos)),
          negative: Array.from(new Set(neg)),
          neutral: Array.from(new Set(neu)),
        };
      }
    } catch {
      // not a JSON dictionary
    }
  }

  const csvBody = trimmed
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trim();
      return t.length > 0 && !t.startsWith('#');
    })
    .join('\n');

  const matrix = parseCsvMatrix(csvBody);
  if (matrix.length > 1) {
    const headerCols = matrix[0].map((p) => p.trim().toLowerCase().replace(/[\s_-]+/g, ''));

    const normalizeSentimentLabel = (raw: string): 'positive' | 'negative' | 'neutral' | null => {
      const s = raw.trim().toLowerCase();
      if (s === 'pos' || s === 'positive' || s === '+') return 'positive';
      if (s === 'neg' || s === 'negative' || s === '-') return 'negative';
      if (s === 'neu' || s === 'neutral' || s === '0') return 'neutral';
      return null;
    };

    const catColIdx = headerCols.findIndex(
      (c) => c === 'sentiment' || c === 'category' || c === 'polarity' || c === 'label'
    );
    if (catColIdx >= 0) {
      const pos: string[] = [];
      const neg: string[] = [];
      const neu: string[] = [];
      const explicitWordIdx = headerCols.findIndex(
        (c) => c === 'word' || c === 'keyword' || c === 'term' || c === 'phrase' || c === 'token'
      );
      const kwColIdx = explicitWordIdx >= 0 ? explicitWordIdx : catColIdx === 0 ? 1 : 0;

      for (let i = 1; i < matrix.length; i += 1) {
        const parts = matrix[i];
        if (parts.length >= 2) {
          const kw = (parts[kwColIdx] ?? '').trim().toLowerCase();
          const sent = normalizeSentimentLabel(parts[catColIdx] ?? '');
          if (kw && sent) {
            if (sent === 'positive') pos.push(kw);
            else if (sent === 'negative') neg.push(kw);
            else neu.push(kw);
          }
        }
      }
      if (pos.length > 0 || neg.length > 0 || neu.length > 0) {
        return {
          positive: Array.from(new Set(pos)),
          negative: Array.from(new Set(neg)),
          neutral: Array.from(new Set(neu)),
        };
      }
    }

    const posIdx = headerCols.findIndex((c) => c === 'positive' || c === 'pos' || c === 'keywordspositive');
    const negIdx = headerCols.findIndex((c) => c === 'negative' || c === 'neg' || c === 'keywordsnegative');
    const neuIdx = headerCols.findIndex((c) => c === 'neutral' || c === 'neu' || c === 'keywordsneutral');

    if (posIdx >= 0 && (negIdx >= 0 || neuIdx >= 0)) {
      const pos: string[] = [];
      const neg: string[] = [];
      const neu: string[] = [];

      for (let i = 1; i < matrix.length; i += 1) {
        const parts = matrix[i];
        if (posIdx >= 0 && parts[posIdx]?.trim()) pos.push(parts[posIdx].trim().toLowerCase());
        if (negIdx >= 0 && parts[negIdx]?.trim()) neg.push(parts[negIdx].trim().toLowerCase());
        if (neuIdx >= 0 && parts[neuIdx]?.trim()) neu.push(parts[neuIdx].trim().toLowerCase());
      }
      if (pos.length > 0 || neg.length > 0 || neu.length > 0) {
        return {
          positive: Array.from(new Set(pos)),
          negative: Array.from(new Set(neg)),
          neutral: Array.from(new Set(neu)),
        };
      }
    }
  }

  return null;
}
