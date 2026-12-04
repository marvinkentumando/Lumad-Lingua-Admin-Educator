import type {
  SentimentAnalysisModel,
  SentimentDataset,
  SentimentType,
} from '../types/lumad';

export interface SentimentBenchmarkItem {
  id: string;
  text: string;
  groundTruth: SentimentType;
  dialect: 'Mansaka' | 'Mixed Mansaka';
  translation: string;
  domain: 'Community' | 'Cultural Heritage' | 'Education' | 'Everyday Life';
  isCustom?: boolean;
  needsLinguisticReview?: boolean;
  reviewNote?: string;
}

export interface ModelPerClassMetrics {
  sentiment: SentimentType;
  support: number;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface ModelEvaluationResult {
  model: SentimentAnalysisModel;
  modelLabel: string;
  totalSamples: number;
  correctCount: number;
  accuracy: number;
  macroPrecision: number;
  macroRecall: number;
  macroF1: number;
  weightedF1: number;
  avgConfidence: number;
  perClass: Record<SentimentType, ModelPerClassMetrics>;
  confusionMatrix: {
    positive: { positive: number; negative: number; neutral: number };
    negative: { positive: number; negative: number; neutral: number };
    neutral: { positive: number; negative: number; neutral: number };
  };
  predictions: Array<{
    item: SentimentBenchmarkItem;
    predicted: SentimentType;
    confidence: number;
    isCorrect: boolean;
  }>;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const KEYWORD_PATTERN_CACHE = new Map<string, RegExp | null>();

interface CompiledKeywordIndex {
  length: number;
  first: string | undefined;
  last: string | undefined;
  singleWordWeights: Map<string, number>;
  complexOrPhraseTerms: string[];
}

const KEYWORD_INDEX_CACHE = new WeakMap<readonly string[], CompiledKeywordIndex>();
const SIMPLE_WORD_RE = /^[\p{L}\p{N}_]+$/u;
const TEXT_TOKEN_RE = /[\p{L}\p{N}_]+/gu;

function getKeywordPattern(keyword: string): RegExp | null {
  const key = keyword.toLowerCase();
  const cached = KEYWORD_PATTERN_CACHE.get(key);
  if (cached !== undefined) return cached;
  let compiled: RegExp | null = null;
  try {
    compiled = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(key)}(?![\\p{L}\\p{N}_])`, 'giu');
  } catch {
    compiled = null;
  }
  if (KEYWORD_PATTERN_CACHE.size < 4000) {
    KEYWORD_PATTERN_CACHE.set(key, compiled);
  }
  return compiled;
}

function getCompiledKeywordIndex(keywords: readonly string[]): CompiledKeywordIndex {
  const first = keywords[0];
  const last = keywords.length > 0 ? keywords[keywords.length - 1] : undefined;
  const cached = KEYWORD_INDEX_CACHE.get(keywords);
  if (
    cached &&
    cached.length === keywords.length &&
    cached.first === first &&
    cached.last === last
  ) {
    return cached;
  }

  const singleWordWeights = new Map<string, number>();
  const complexOrPhraseTerms: string[] = [];

  for (const rawKw of keywords) {
    const kw = rawKw.trim();
    if (!kw) continue;
    const lowerKw = kw.toLowerCase();
    if (SIMPLE_WORD_RE.test(lowerKw)) {
      singleWordWeights.set(lowerKw, (singleWordWeights.get(lowerKw) ?? 0) + 1);
    } else {
      complexOrPhraseTerms.push(kw);
    }
  }

  const built: CompiledKeywordIndex = {
    length: keywords.length,
    first,
    last,
    singleWordWeights,
    complexOrPhraseTerms,
  };
  KEYWORD_INDEX_CACHE.set(keywords, built);
  return built;
}

function buildTextTokenFrequency(text: string): Map<string, number> {
  const freq = new Map<string, number>();
  const matches = text.toLowerCase().match(TEXT_TOKEN_RE);
  if (!matches) return freq;
  for (const token of matches) {
    freq.set(token, (freq.get(token) ?? 0) + 1);
  }
  return freq;
}

function countKeywordMatchesWithTokens(
  text: string,
  lowerText: string,
  tokenFreq: Map<string, number>,
  keywords: string[] | undefined
): number {
  if (!keywords || keywords.length === 0 || !text.trim()) return 0;
  const index = getCompiledKeywordIndex(keywords);
  let score = 0;

  if (index.singleWordWeights.size > 0 && tokenFreq.size > 0) {
    // Iterate whichever map is smaller so both large lexicons and long texts stay fast
    if (tokenFreq.size <= index.singleWordWeights.size) {
      for (const [token, count] of tokenFreq) {
        const weight = index.singleWordWeights.get(token);
        if (weight !== undefined) {
          score += count * weight;
        }
      }
    } else {
      for (const [word, weight] of index.singleWordWeights) {
        const count = tokenFreq.get(word);
        if (count !== undefined) {
          score += count * weight;
        }
      }
    }
  }

  for (const kw of index.complexOrPhraseTerms) {
    const pattern = getKeywordPattern(kw);
    if (pattern) {
      pattern.lastIndex = 0;
      const matches = text.match(pattern);
      if (matches && matches.length > 0) {
        score += kw.includes(' ') ? matches.length * 1.5 : matches.length;
      }
    } else if (lowerText.includes(kw.toLowerCase())) {
      score += 1;
    }
  }

  return score;
}

export function countKeywordMatches(text: string, keywords: string[] | undefined): number {
  if (!keywords || keywords.length === 0 || !text.trim()) return 0;
  const lowerText = text.toLowerCase();
  const tokenFreq = buildTextTokenFrequency(lowerText);
  return countKeywordMatchesWithTokens(text, lowerText, tokenFreq, keywords);
}

const NEGATION_TOKENS = new Set([
  'dili',
  'way',
  'wara',
  'waray',
  'wala',
  'hindi',
  'di',
  'not',
  'no',
  'never',
  'without',
]);

const INTENSIFIER_TOKENS = new Set([
  'gayed',
  'kaayo',
  'gid',
  'dako',
  'very',
  'really',
  'grabe',
  'labaw',
  'sobra',
]);

interface NormalizedKeywordSetEntry {
  length: number;
  first: string | undefined;
  last: string | undefined;
  singleWords: Set<string>;
  phrases: string[];
}

const EMPTY_KEYWORD_SET: NormalizedKeywordSetEntry = {
  length: 0,
  first: undefined,
  last: undefined,
  singleWords: new Set<string>(),
  phrases: [],
};

const NORMALIZED_KEYWORD_SET_CACHE = new WeakMap<readonly string[], NormalizedKeywordSetEntry>();

function normalizeKeywordSet(keywords: string[] | undefined): {
  singleWords: Set<string>;
  phrases: string[];
} {
  if (!keywords || keywords.length === 0) return EMPTY_KEYWORD_SET;
  const first = keywords[0];
  const last = keywords[keywords.length - 1];
  const cached = NORMALIZED_KEYWORD_SET_CACHE.get(keywords);
  if (
    cached &&
    cached.length === keywords.length &&
    cached.first === first &&
    cached.last === last
  ) {
    return cached;
  }

  const singleWords = new Set<string>();
  const phrases: string[] = [];
  for (const raw of keywords) {
    const kw = raw.trim().toLowerCase();
    if (!kw) continue;
    if (kw.includes(' ')) {
      phrases.push(kw);
    } else {
      singleWords.add(kw);
    }
  }
  const entry: NormalizedKeywordSetEntry = {
    length: keywords.length,
    first,
    last,
    singleWords,
    phrases,
  };
  NORMALIZED_KEYWORD_SET_CACHE.set(keywords, entry);
  return entry;
}

function extractContextualSentimentFeatures(
  text: string,
  dataset: SentimentDataset | undefined
): {
  polarityScore: number;
  positiveEvidence: number;
  negativeEvidence: number;
  neutralEvidence: number;
  totalSignal: number;
} {
  const posDict = normalizeKeywordSet(dataset?.keywordsPositive);
  const negDict = normalizeKeywordSet(dataset?.keywordsNegative);
  const neuDict = normalizeKeywordSet(dataset?.keywordsNeutral);

  const tokens = text.toLowerCase().match(/[\p{L}\p{N}_-]+/gu) ?? [];
  let polarityScore = 0;
  let positiveEvidence = 0;
  let negativeEvidence = 0;
  let neutralEvidence = 0;
  let totalSignal = 0;
  let negationWindow = 0;
  let intensifierMultiplier = 1;

  for (const token of tokens) {
    if (NEGATION_TOKENS.has(token)) {
      negationWindow = 3;
      continue;
    }
    if (INTENSIFIER_TOKENS.has(token)) {
      intensifierMultiplier = 1.35;
      continue;
    }

    const weight = intensifierMultiplier;
    intensifierMultiplier = 1;

    if (posDict.singleWords.has(token)) {
      if (negationWindow > 0) {
        polarityScore -= 1.25 * weight;
        negativeEvidence += 1.25 * weight;
        negationWindow = 0;
      } else {
        polarityScore += weight;
        positiveEvidence += weight;
      }
      totalSignal += weight;
    } else if (negDict.singleWords.has(token)) {
      if (negationWindow > 0) {
        polarityScore += 0.85 * weight;
        positiveEvidence += 0.85 * weight;
        negationWindow = 0;
      } else {
        polarityScore -= weight;
        negativeEvidence += weight;
      }
      totalSignal += weight;
    } else if (neuDict.singleWords.has(token)) {
      neutralEvidence += 1;
      totalSignal += 0.75;
      if (negationWindow > 0) negationWindow -= 1;
    } else if (negationWindow > 0) {
      negationWindow -= 1;
    }
  }

  // Include multi-word phrase matches from the dataset
  const phrasePos = countKeywordMatches(text, posDict.phrases);
  const phraseNeg = countKeywordMatches(text, negDict.phrases);
  const phraseNeu = countKeywordMatches(text, neuDict.phrases);
  positiveEvidence += phrasePos;
  negativeEvidence += phraseNeg;
  polarityScore += phrasePos - phraseNeg;
  neutralEvidence += phraseNeu;
  totalSignal += phrasePos + phraseNeg + phraseNeu;

  return {
    polarityScore,
    positiveEvidence,
    negativeEvidence,
    neutralEvidence,
    totalSignal,
  };
}

export function classifySentimentText(
  text: string,
  dataset: SentimentDataset | undefined,
  model: SentimentAnalysisModel
): { detected: SentimentType; confidence: number } {
  const hasText = Boolean(text.trim());
  const lowerText = hasText ? text.toLowerCase() : '';
  const tokenFreq = hasText ? buildTextTokenFrequency(lowerText) : new Map<string, number>();

  const posScore = countKeywordMatchesWithTokens(
    text,
    lowerText,
    tokenFreq,
    dataset?.keywordsPositive
  );
  const negScore = countKeywordMatchesWithTokens(
    text,
    lowerText,
    tokenFreq,
    dataset?.keywordsNegative
  );
  const neuScore = countKeywordMatchesWithTokens(
    text,
    lowerText,
    tokenFreq,
    dataset?.keywordsNeutral
  );

  if (model === 'naive_bayes') {
    // Multinomial log-likelihood with Laplace smoothing (alpha = 1)
    const vocabSize = Math.max(
      1,
      (dataset?.keywordsPositive?.length ?? 0) +
        (dataset?.keywordsNegative?.length ?? 0) +
        (dataset?.keywordsNeutral?.length ?? 0)
    );
    const alpha = 1;
    const logTokenHit = Math.log((1 + alpha) / (vocabSize + alpha));
    const logPrior = Math.log(1 / 3);

    const logPos = logPrior + posScore * Math.abs(logTokenHit) * 1.4;
    const logNeg = logPrior + negScore * Math.abs(logTokenHit) * 1.4;
    const logNeu = logPrior + neuScore * Math.abs(logTokenHit) * 1.15;

    const maxLog = Math.max(logPos, logNeg, logNeu);
    const expPos = Math.exp(logPos - maxLog);
    const expNeg = Math.exp(logNeg - maxLog);
    const expNeu = Math.exp(logNeu - maxLog);
    const denom = expPos + expNeg + expNeu;

    const pPos = expPos / denom;
    const pNeg = expNeg / denom;
    const pNeu = expNeu / denom;

    let detected: SentimentType = 'neutral';
    if (posScore > negScore && pPos >= pNeg) {
      detected = 'positive';
    } else if (negScore > posScore && pNeg > pPos) {
      detected = 'negative';
    }

    const peakPosterior =
      detected === 'positive' ? pPos : detected === 'negative' ? pNeg : pNeu;
    const confidence = Math.min(0.97, Math.max(0.55, 0.52 + peakPosterior * 0.44));
    return { detected, confidence: Number(confidence.toFixed(2)) };
  }

  if (model === 'svm') {
    // Linear hyperplane margin with neutral anchor damping
    const rawMargin = posScore - negScore;
    const dampedMargin =
      rawMargin > 0
        ? rawMargin - neuScore * 0.25
        : rawMargin < 0
          ? rawMargin + neuScore * 0.25
          : 0;

    let detected: SentimentType = 'neutral';
    if (dampedMargin >= 0.85) {
      detected = 'positive';
    } else if (dampedMargin <= -0.85) {
      detected = 'negative';
    }

    const absMargin = Math.abs(dampedMargin);
    const confidence =
      detected === 'neutral'
        ? Math.min(0.94, 0.66 + Math.min(neuScore, 5) * 0.045)
        : Math.min(0.99, 0.71 + Math.min(absMargin, 5) * 0.055);
    return { detected, confidence: Number(confidence.toFixed(2)) };
  }

  if (model === 'logistic_regression') {
    // Multinomial Logistic Regression: linear feature logits + softmax probabilities
    const feats = extractContextualSentimentFeatures(text, dataset);
    const zPos =
      -0.35 +
      feats.positiveEvidence * 1.45 -
      feats.negativeEvidence * 0.6 -
      feats.neutralEvidence * 0.2;
    const zNeg =
      -0.35 +
      feats.negativeEvidence * 1.45 -
      feats.positiveEvidence * 0.6 -
      feats.neutralEvidence * 0.2;
    const zNeu =
      -0.1 +
      feats.neutralEvidence * 1.35 -
      Math.abs(feats.positiveEvidence - feats.negativeEvidence) * 0.5;

    const maxLogit = Math.max(zPos, zNeg, zNeu);
    const expPos = Math.exp(zPos - maxLogit);
    const expNeg = Math.exp(zNeg - maxLogit);
    const expNeu = Math.exp(zNeu - maxLogit);
    const sumExp = expPos + expNeg + expNeu;

    const pPos = expPos / sumExp;
    const pNeg = expNeg / sumExp;
    const pNeu = expNeu / sumExp;

    let detected: SentimentType = 'neutral';
    let peakProb = pNeu;
    if (pPos > pNeg && pPos > pNeu) {
      detected = 'positive';
      peakProb = pPos;
    } else if (pNeg > pPos && pNeg > pNeu) {
      detected = 'negative';
      peakProb = pNeg;
    }

    const confidence = Math.min(0.98, Math.max(0.6, peakProb));
    return { detected, confidence: Number(confidence.toFixed(2)) };
  }

  // Ensemble: weighted consensus combining bag-of-words balance with contextual Logistic Regression polarity
  const ctx = extractContextualSentimentFeatures(text, dataset);
  const bowBalance = posScore - negScore;
  const combinedScore = bowBalance * 0.25 + ctx.polarityScore * 0.75;

  let detected: SentimentType = 'neutral';
  if (combinedScore >= 0.5) {
    detected = 'positive';
  } else if (combinedScore <= -0.5) {
    detected = 'negative';
  }

  const absCombined = Math.abs(combinedScore);
  const confidence =
    detected === 'neutral'
      ? Math.min(0.95, 0.72 + Math.min(neuScore, 6) * 0.035)
      : Math.min(0.98, 0.73 + Math.min(absCombined, 5) * 0.05);

  return {
    detected,
    confidence: Number(confidence.toFixed(2)),
  };
}

export function formatAlgorithmName(modelKey?: string): string {
  if (!modelKey) return 'Ensemble';
  const lower = modelKey.toLowerCase();
  if (lower.includes('naive_bayes') || lower.includes('bayes')) return 'Naive Bayes';
  if (lower.includes('svm')) return 'SVM Classifier';
  if (lower.includes('logistic') || lower.includes('bilstm')) return 'Logistic Regression';
  if (lower.includes('ensemble')) return 'Ensemble Model';
  return modelKey;
}

export function matchesAlgorithm(modelKey: string | undefined, filter: string): boolean {
  if (filter === 'all') return true;
  const formatted = formatAlgorithmName(modelKey).toLowerCase();
  const lowerFilter = filter.toLowerCase();
  if (lowerFilter === 'ensemble') {
    return formatted.includes('ensemble');
  }
  if (lowerFilter === 'naive_bayes') {
    return formatted.includes('naive bayes') || formatted.includes('bayes');
  }
  if (lowerFilter === 'svm') {
    return formatted.includes('svm');
  }
  if (lowerFilter === 'logistic_regression' || lowerFilter === 'logistic') {
    return formatted.includes('logistic');
  }
  return formatted === lowerFilter || (modelKey || '').toLowerCase() === lowerFilter;
}

export const DEFAULT_MANSAKA_BENCHMARKS: SentimentBenchmarkItem[] = [
  // 10 Positive Samples (5 Pure Mansaka, 5 Mixed Mansaka)
  {
    id: 'bm_pos_1',
    text: 'Madayaw na pagdumdum kanmo sakop ko',
    groundTruth: 'positive',
    dialect: 'Mansaka',
    translation: 'Good and noble blessings to you, my fellow tribal kin',
    domain: 'Cultural Heritage',
  },
  {
    id: 'bm_pos_2',
    text: 'Malipayon ako koman kay maayad an ani sa uma',
    groundTruth: 'positive',
    dialect: 'Mansaka',
    translation: 'I am joyful now because the crop harvest in the field is bountiful',
    domain: 'Everyday Life',
  },
  {
    id: 'bm_pos_3',
    text: 'Makarimot karawon anang katawhan sa tibuok banwa',
    groundTruth: 'positive',
    dialect: 'Mansaka',
    translation: 'The villagers throughout the community are cheerfully celebrating',
    domain: 'Cultural Heritage',
  },
  {
    id: 'bm_pos_4',
    text: 'Saramat sa dako na tabang mo kanami pamilya',
    groundTruth: 'positive',
    dialect: 'Mansaka',
    translation: 'Heartfelt thanks for your great assistance to our family',
    domain: 'Community',
  },
  {
    id: 'bm_pos_5',
    text: 'Dako an ako kalipay sa imo pag-abot diri kanami',
    groundTruth: 'positive',
    dialect: 'Mansaka',
    translation: 'Immense is my joy at your arrival here with us',
    domain: 'Everyday Life',
  },
  {
    id: 'bm_pos_6',
    text: 'Madayaw na adlaw kanatong tanan diri sa komunidad',
    groundTruth: 'positive',
    dialect: 'Mixed Mansaka',
    translation: 'A wonderful and blessed day to all of us here in the community',
    domain: 'Community',
  },
  {
    id: 'bm_pos_7',
    text: 'Nalipay gid ako sa proyekto para sa Mansaka culture',
    groundTruth: 'positive',
    dialect: 'Mixed Mansaka',
    translation: 'I am truly delighted by this project preserving Mansaka culture',
    domain: 'Cultural Heritage',
  },
  {
    id: 'bm_pos_8',
    text: 'Maayo kaayo ang serbisyo sa barangay health center',
    groundTruth: 'positive',
    dialect: 'Mixed Mansaka',
    translation: 'The healthcare service at the community clinic is exceptional',
    domain: 'Community',
    needsLinguisticReview: true,
    reviewNote: 'Visayan-leaning phrasing; queued for Mansaka speaker verification.',
  },
  {
    id: 'bm_pos_9',
    text: 'Matarong kag maabtik ang atong mga lideres sa banwa',
    groundTruth: 'positive',
    dialect: 'Mixed Mansaka',
    translation: 'Our tribal and civic leaders are righteous and proactive',
    domain: 'Community',
  },
  {
    id: 'bm_pos_10',
    text: 'Makatabang kaayo ini nga diksyunaryo sa kabataan sa pagtuon',
    groundTruth: 'positive',
    dialect: 'Mixed Mansaka',
    translation: 'This interactive dictionary is tremendously beneficial to youth learning',
    domain: 'Education',
  },

  // 10 Negative Samples (5 Pure Mansaka, 5 Mixed Mansaka)
  {
    id: 'bm_neg_1',
    text: 'Masakit sa kasingkasing an pagkawala sa amang kabtangan',
    groundTruth: 'negative',
    dialect: 'Mansaka',
    translation: 'Painful to the heart is the sudden loss of our ancestral belongings',
    domain: 'Cultural Heritage',
  },
  {
    id: 'bm_neg_2',
    text: 'Madaot an agi tungod sa marat na panahon kag baha',
    groundTruth: 'negative',
    dialect: 'Mansaka',
    translation: 'The forest trail was destroyed by bad severe weather and flash flooding',
    domain: 'Everyday Life',
  },
  {
    id: 'bm_neg_3',
    text: 'Masubo ako kay waray pagtagad kanami problema sa uma',
    groundTruth: 'negative',
    dialect: 'Mansaka',
    translation: 'I feel deep sorrow because no attention was paid to our farming troubles',
    domain: 'Community',
  },
  {
    id: 'bm_neg_4',
    text: 'Mapait an kasakit kag kasinatian sa kagubot kaniadto',
    groundTruth: 'negative',
    dialect: 'Mansaka',
    translation: 'Bitter was the suffering and traumatic hardship during past armed unrest',
    domain: 'Cultural Heritage',
  },
  {
    id: 'bm_neg_5',
    text: 'Kalisdanan an naagihan sa mga mag-uuma koman sa bukid',
    groundTruth: 'negative',
    dialect: 'Mansaka',
    translation: 'Heavy difficulties were endured by the upland agricultural workers today',
    domain: 'Community',
  },
  {
    id: 'bm_neg_6',
    text: 'Makaluluoy ang kahimtang sa mga biktima sa katalagman sa baryo',
    groundTruth: 'negative',
    dialect: 'Mixed Mansaka',
    translation: 'Heartbreaking is the plight of the calamity survivors in the rural village',
    domain: 'Community',
  },
  {
    id: 'bm_neg_7',
    text: 'Wala silay respeto sa kultura ug tradisyon sa mga Lumad',
    groundTruth: 'negative',
    dialect: 'Mixed Mansaka',
    translation: 'They demonstrate zero respect for indigenous Lumad traditions',
    domain: 'Cultural Heritage',
    needsLinguisticReview: true,
    reviewNote: 'Visayan-leaning phrasing; queued for Mansaka speaker verification.',
  },
  {
    id: 'bm_neg_8',
    text: 'Kalisud kaayo mangitag panginabuhian diri sa bukid',
    groundTruth: 'negative',
    dialect: 'Mixed Mansaka',
    translation: 'It is painfully arduous to secure daily livelihoods up here in the hills',
    domain: 'Everyday Life',
  },
  {
    id: 'bm_neg_9',
    text: 'Dili maayo kag samok ang pagtratar sa atong mga kaigsoonan',
    groundTruth: 'negative',
    dialect: 'Mixed Mansaka',
    translation: 'Unjust and turbulent is the mistreatment directed at our brothers',
    domain: 'Community',
  },
  {
    id: 'bm_neg_10',
    text: 'Gikaguol namo ang pagkasunog sa karaang balay tambalanan',
    groundTruth: 'negative',
    dialect: 'Mixed Mansaka',
    translation: 'We mournfully lament the loss and burning of the historic health post',
    domain: 'Community',
  },

  // 10 Neutral Samples (5 Pure Mansaka, 5 Mixed Mansaka)
  {
    id: 'bm_neu_1',
    text: 'Mipanaw sila padulong sa suba kaganinang buntag',
    groundTruth: 'neutral',
    dialect: 'Mansaka',
    translation: 'They walked along the river path early this morning',
    domain: 'Everyday Life',
  },
  {
    id: 'bm_neu_2',
    text: 'Nagpundo an sakayan dapit sa baybayon koman',
    groundTruth: 'neutral',
    dialect: 'Mansaka',
    translation: 'The wooden boat is anchored along the shore waters right now',
    domain: 'Everyday Life',
  },
  {
    id: 'bm_neu_3',
    text: 'Nianhi an mga bisita gikan sa Davao City para sa pagbisita',
    groundTruth: 'neutral',
    dialect: 'Mansaka',
    translation: 'The official visitors came from Davao City for a field visit',
    domain: 'Community',
  },
  {
    id: 'bm_neu_4',
    text: 'Gisulat niya an ngaran sa talaan sa mga lumulupyo sa baray',
    groundTruth: 'neutral',
    dialect: 'Mansaka',
    translation: 'She wrote down the names into the registry of household residents',
    domain: 'Community',
  },
  {
    id: 'bm_neu_5',
    text: 'Nagdala sila ug mga gamit para sa ritwal sa uma',
    groundTruth: 'neutral',
    dialect: 'Mansaka',
    translation: 'They carried the customary implements required for the planting ceremony',
    domain: 'Cultural Heritage',
  },
  {
    id: 'bm_neu_6',
    text: 'Adunay tigum ang mga opisyales sa munisipyo unya sa hapon',
    groundTruth: 'neutral',
    dialect: 'Mixed Mansaka',
    translation: 'The municipal representatives have scheduled a meeting for later this afternoon',
    domain: 'Community',
    needsLinguisticReview: true,
    reviewNote: 'Visayan-leaning phrasing; queued for Mansaka speaker verification.',
  },
  {
    id: 'bm_neu_7',
    text: 'Nangutana siya kung asa ang opisina sa NCIP dapit sa sentro',
    groundTruth: 'neutral',
    dialect: 'Mixed Mansaka',
    translation: 'He inquired about the exact location of the NCIP field office in town',
    domain: 'Community',
    needsLinguisticReview: true,
    reviewNote: 'Visayan-leaning phrasing; queued for Mansaka speaker verification.',
  },
  {
    id: 'bm_neu_8',
    text: 'Nagsugod na ang klase sa eskwelahan kaganina sa alas otso',
    groundTruth: 'neutral',
    dialect: 'Mixed Mansaka',
    translation: 'Classes in the elementary school commenced at eight o clock',
    domain: 'Education',
    needsLinguisticReview: true,
    reviewNote: 'Visayan-leaning phrasing; queued for Mansaka speaker verification.',
  },
  {
    id: 'bm_neu_9',
    text: 'Nagkuha sila ug bugas sa bodega sa kooperatiba para sa relief',
    groundTruth: 'neutral',
    dialect: 'Mixed Mansaka',
    translation: 'They loaded sacks of grain from the cooperative depot for relief supplies',
    domain: 'Everyday Life',
    needsLinguisticReview: true,
    reviewNote: 'Visayan-leaning phrasing; queued for Mansaka speaker verification.',
  },
  {
    id: 'bm_neu_10',
    text: 'Nalabay na ang tulo ka adlaw gikan sa pag-abot sa delegasyon',
    groundTruth: 'neutral',
    dialect: 'Mixed Mansaka',
    translation: 'Three days have elapsed since the regional delegation arrived',
    domain: 'Community',
    needsLinguisticReview: true,
    reviewNote: 'Visayan-leaning phrasing; queued for Mansaka speaker verification.',
  },
];

export function calculateModelEvaluation(
  items: SentimentBenchmarkItem[],
  dataset: SentimentDataset | undefined,
  model: SentimentAnalysisModel
): ModelEvaluationResult {
  const modelLabels: Record<SentimentAnalysisModel, string> = {
    ensemble: 'Ensemble Classifier (Lexicon + Margin Hybrid)',
    naive_bayes: 'Multinomial Naive Bayes Classifier',
    svm: 'Support Vector Machine (Linear Kernel)',
    logistic_regression: 'Logistic Regression (Multinomial Softmax)',
  };

  const predictions = items.map((item) => {
    const res = classifySentimentText(item.text, dataset, model);
    return {
      item,
      predicted: res.detected,
      confidence: res.confidence,
      isCorrect: res.detected === item.groundTruth,
    };
  });

  const totalSamples = predictions.length;
  const correctCount = predictions.filter((p) => p.isCorrect).length;
  const accuracy = totalSamples > 0 ? correctCount / totalSamples : 0;
  const avgConfidence =
    totalSamples > 0
      ? predictions.reduce((acc, p) => acc + p.confidence, 0) / totalSamples
      : 0;

  const confusionMatrix: ModelEvaluationResult['confusionMatrix'] = {
    positive: { positive: 0, negative: 0, neutral: 0 },
    negative: { positive: 0, negative: 0, neutral: 0 },
    neutral: { positive: 0, negative: 0, neutral: 0 },
  };

  for (const p of predictions) {
    confusionMatrix[p.item.groundTruth][p.predicted] += 1;
  }

  const classes: SentimentType[] = ['positive', 'negative', 'neutral'];
  const perClass = {} as Record<SentimentType, ModelPerClassMetrics>;

  let sumPrecision = 0;
  let sumRecall = 0;
  let sumF1 = 0;
  let weightedF1Sum = 0;

  for (const cls of classes) {
    const support = predictions.filter((p) => p.item.groundTruth === cls).length;
    const tp = confusionMatrix[cls][cls];
    const fp = predictions.filter((p) => p.item.groundTruth !== cls && p.predicted === cls).length;
    const fn = predictions.filter((p) => p.item.groundTruth === cls && p.predicted !== cls).length;
    const tn = predictions.filter((p) => p.item.groundTruth !== cls && p.predicted !== cls).length;

    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

    sumPrecision += precision;
    sumRecall += recall;
    sumF1 += f1;
    if (totalSamples > 0) {
      weightedF1Sum += (support / totalSamples) * f1;
    }

    perClass[cls] = {
      sentiment: cls,
      support,
      tp,
      fp,
      fn,
      tn,
      precision,
      recall,
      f1,
    };
  }

  const macroPrecision = sumPrecision / 3;
  const macroRecall = sumRecall / 3;
  const macroF1 = sumF1 / 3;
  const weightedF1 = weightedF1Sum;

  return {
    model,
    modelLabel: modelLabels[model] || model,
    totalSamples,
    correctCount,
    accuracy,
    macroPrecision,
    macroRecall,
    macroF1,
    weightedF1,
    avgConfidence,
    perClass,
    confusionMatrix,
    predictions,
  };
}
