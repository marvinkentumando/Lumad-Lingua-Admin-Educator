import type { SentimentDataset } from '../types/lumad';

export type MansakaLanguageCategory = 'Mansaka' | 'Mixed Mansaka';

export interface LanguageClassificationResult {
  isAccepted: boolean;
  language: MansakaLanguageCategory | 'Rejected';
  mansakaWordsFound: string[];
  externalWordsFound: string[];
  rejectionReason?: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Core Mansaka lexicon, grammatical particles, pronouns, affixes, and markers.
 * Texts containing at least one Mansaka term or morphological feature will be accepted
 * as either 'Mansaka' or 'Mixed Mansaka'. Texts with zero Mansaka terms will be rejected.
 */
export const MANSAKA_CORE_LEXICON: string[] = [
  // Grammatical markers & particles characteristic of Mansaka
  'yang',
  'kini',
  'kana',
  'adto',
  'yadto',
  'ngona',
  'koman',
  'gayed',
  'allaw',
  'maayad',
  'madyaw',
  'madayaw',
  'saramat',
  'salamat',
  'lomon',
  'baray',
  'madakel',
  'dakel',
  'buwas',
  'sapa',
  'bukid',
  'tubig',
  'kayo',
  'langit',
  'dalan',
  'panaw',
  'kaon',
  'katurog',
  'mataas',
  'matin-aw',
  'malinis',
  'marig-on',
  'lisud',
  'pait',
  'kapoy',
  'masakit',
  'nalipay',
  'malipayon',
  'masadya',
  'way labot',
  'gihigugma',
  'paglaum',
  'tanan',
  'diri',
  'dii',
  'nami',
  'nato',
  'kanami',
  'kaninyo',
  'kamu',
  'bilib',
  'lili',
  'sampulo',
  'unom',
  'pito',
  'walo',
  'siyam',
  'tulo',
  'upat',
  'duwa',
  'isa',
  'ama',
  'ina',
  'manok',
  'baboy',
  'karabaw',
  'luto',
  'tuon',
  'basa',
  'sood',
  'sulod',
  'maupay',
  'mayad',
  'maragom',
  'marat',
  'masamok',
  'samok',
  'banwa',
  'kanmo',
  'kanatu',
  'gugulba',
  'mabudlay',
  'kasakit',
  'malimpyo',
  'panginabuhi',
];

/**
 * Common non-Mansaka words (English, Tagalog, Cebuano) used to detect code-switching
 * (which distinguishes 'Mixed Mansaka' from purely 'Mansaka').
 */
export const EXTERNAL_CODE_SWITCH_WORDS: string[] = [
  // English
  'the',
  'is',
  'are',
  'was',
  'were',
  'am',
  'this',
  'that',
  'with',
  'for',
  'from',
  'have',
  'has',
  'had',
  'not',
  'good',
  'bad',
  'today',
  'morning',
  'night',
  'afternoon',
  'hello',
  'hi',
  'welcome',
  'teacher',
  'student',
  'school',
  'post',
  'page',
  'facebook',
  'fb',
  'comment',
  'share',
  'like',
  'love',
  'thank',
  'thanks',
  'very',
  'really',
  'always',
  'happy',
  'sad',
  'great',
  'awesome',
  'nice',
  'support',
  'everyone',
  'all',
  'guys',
  'bro',
  'sis',
  'friend',
  'friends',
  'learn',
  'lesson',
  'class',
  'admin',
  'community',
  'family',
  'excellent',
  'amazing',
  'wonderful',
  'best',
  'difficult',
  'hard',
  'poor',
  'terrible',
  'awful',
  'hate',
  'wrong',
  'frustrating',
  'which',
  'and',
  'or',
  'to',
  'at',
  'it',
  'ok',
  'okay',
  'neutral',
  // Tagalog / Cebuano
  'ang',
  'mga',
  'ay',
  'ba',
  'po',
  'opo',
  'kumusta',
  'kamusta',
  'sana',
  'naman',
  'kasi',
  'talaga',
  'natin',
  'atin',
  'namin',
  'inyo',
  'unsa',
  'ngano',
  'karon',
  'kaayo',
  'gani',
  'jud',
  'gid',
  'man',
  'unya',
  'bitaw',
  'lage',
  'lagi',
  'btaw',
  'oo',
  'ikaw',
];

const EXTERNAL_WORD_SET = new Set(EXTERNAL_CODE_SWITCH_WORDS.map((w) => w.toLowerCase()));
const CORE_LEXICON_SET = new Set(MANSAKA_CORE_LEXICON.map((w) => w.toLowerCase()));

function buildBoundaryPattern(term: string): RegExp | null {
  try {
    return new RegExp(
      `(?<![\\p{L}\\p{N}_])${escapeRegExp(term)}(?![\\p{L}\\p{N}_])`,
      'iu'
    );
  } catch {
    return null;
  }
}

const CORE_LEXICON_PATTERNS: Array<{ term: string; pattern: RegExp | null }> = Array.from(
  CORE_LEXICON_SET
).map((term) => ({
  term,
  pattern: buildBoundaryPattern(term),
}));

const EXTERNAL_WORD_PATTERNS: Array<{ word: string; pattern: RegExp | null }> =
  EXTERNAL_CODE_SWITCH_WORDS.map((word) => ({
    word: word.toLowerCase(),
    pattern: buildBoundaryPattern(word.toLowerCase()),
  }));

const DATASET_PATTERN_CACHE = new Map<string, RegExp | null>();

function getDatasetTermPattern(term: string): RegExp | null {
  let cached = DATASET_PATTERN_CACHE.get(term);
  if (cached !== undefined) return cached;
  cached = buildBoundaryPattern(term);
  if (DATASET_PATTERN_CACHE.size < 2000) {
    DATASET_PATTERN_CACHE.set(term, cached);
  }
  return cached;
}

function matchesTerm(lowerText: string, term: string, pattern: RegExp | null): boolean {
  if (pattern) {
    return pattern.test(lowerText);
  }
  return lowerText.includes(term);
}

/**
 * Classifies text language strictly into 'Mansaka' or 'Mixed Mansaka'.
 * If no Mansaka terms or grammatical markers are found, the text is REJECTED.
 */
export function classifyLanguage(
  text: string,
  dataset?: SentimentDataset
): LanguageClassificationResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      isAccepted: false,
      language: 'Rejected',
      mansakaWordsFound: [],
      externalWordsFound: [],
      rejectionReason: 'Empty text cannot be classified.',
    };
  }

  // Combine core Mansaka lexicon + active dataset keywords, excluding known English/Tagalog/Cebuano words
  const datasetKeywords = [
    ...(dataset?.keywordsPositive || []),
    ...(dataset?.keywordsNegative || []),
    ...(dataset?.keywordsNeutral || []),
  ]
    .map((w) => w.trim().toLowerCase())
    .filter((w) => Boolean(w) && !EXTERNAL_WORD_SET.has(w));

  const mansakaVocabulary = new Set<string>([
    ...CORE_LEXICON_SET,
    ...datasetKeywords,
  ]);

  const lowerText = trimmed.toLowerCase();
  const mansakaWordsFound: string[] = [];

  for (const { term, pattern } of CORE_LEXICON_PATTERNS) {
    if (matchesTerm(lowerText, term, pattern)) {
      mansakaWordsFound.push(term);
    }
  }

  for (const term of new Set(datasetKeywords)) {
    if (!term || CORE_LEXICON_SET.has(term)) continue;
    const pattern = getDatasetTermPattern(term);
    if (matchesTerm(lowerText, term, pattern)) {
      mansakaWordsFound.push(term);
    }
  }

  // Check for Mansaka verbs with yaga- prefix (e.g., yagapanaw, yagaluto)
  const yagaMatches = lowerText.match(/\byaga[\p{L}\p{N}_]+/giu);
  if (yagaMatches) {
    for (const match of yagaMatches) {
      const cleaned = match.toLowerCase();
      if (!mansakaWordsFound.includes(cleaned)) {
        mansakaWordsFound.push(cleaned);
      }
    }
  }

  // STRICT REJECTION: If no Mansaka words or grammatical markers are present
  if (mansakaWordsFound.length === 0) {
    return {
      isAccepted: false,
      language: 'Rejected',
      mansakaWordsFound: [],
      externalWordsFound: [],
      rejectionReason:
        'No Mansaka words or grammatical markers detected. The system only classifies Mansaka and Mixed Mansaka; other languages without Mansaka are rejected.',
    };
  }

  // Mansaka is present! Now determine whether it is 'Mansaka' or 'Mixed Mansaka'
  const externalWordsFound: string[] = [];
  for (const { word, pattern } of EXTERNAL_WORD_PATTERNS) {
    if (mansakaVocabulary.has(word)) continue;
    if (matchesTerm(lowerText, word, pattern)) {
      externalWordsFound.push(word);
    }
  }

  const isMixed = externalWordsFound.length > 0;
  const language: MansakaLanguageCategory = isMixed ? 'Mixed Mansaka' : 'Mansaka';

  return {
    isAccepted: true,
    language,
    mansakaWordsFound,
    externalWordsFound,
  };
}
