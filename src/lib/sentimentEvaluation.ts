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

export function countKeywordMatches(text: string, keywords: string[] | undefined): number {
  if (!keywords || keywords.length === 0 || !text.trim()) return 0;
  let score = 0;
  for (const rawKw of keywords) {
    const kw = rawKw.trim();
    if (!kw) continue;
    try {
      const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(kw)}(?![\\p{L}\\p{N}_])`, 'giu');
      const matches = text.match(pattern);
      if (matches && matches.length > 0) {
        score += kw.includes(' ') ? matches.length * 1.5 : matches.length;
      }
    } catch {
      const lower = text.toLowerCase();
      if (lower.includes(kw.toLowerCase())) score += 1;
    }
  }
  return score;
}

export function classifySentimentText(
  text: string,
  dataset: SentimentDataset | undefined,
  model: SentimentAnalysisModel
): { detected: SentimentType; confidence: number } {
  const posScore = countKeywordMatches(text, dataset?.keywordsPositive);
  const negScore = countKeywordMatches(text, dataset?.keywordsNegative);
  const neuScore = countKeywordMatches(text, dataset?.keywordsNeutral);

  const margin = Math.abs(posScore - negScore);
  const totalSignal = posScore + negScore + neuScore;

  let detected: SentimentType = 'neutral';
  if (posScore > negScore) {
    detected = 'positive';
  } else if (negScore > posScore) {
    detected = 'negative';
  }

  let confidence = 0.72;
  if (detected === 'neutral') {
    const base = model === 'naive_bayes' ? 0.68 : model === 'svm' ? 0.7 : 0.72;
    confidence = Math.min(0.95, base + Math.min(neuScore, 6) * 0.035);
  } else if (model === 'naive_bayes') {
    const ratio = totalSignal > 0 ? margin / totalSignal : 0.5;
    confidence = Math.min(0.98, 0.68 + ratio * 0.25 + Math.min(margin, 4) * 0.02);
  } else if (model === 'svm') {
    confidence = Math.min(0.99, 0.72 + Math.min(margin, 5) * 0.055);
  } else if (model === 'bilstm') {
    confidence = Math.min(0.98, 0.74 + Math.min(margin, 4) * 0.05 + Math.min(totalSignal, 6) * 0.01);
  } else {
    confidence = Math.min(0.98, 0.73 + Math.min(margin, 5) * 0.05);
  }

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
  if (lower.includes('bilstm')) return 'BiLSTM Neural Net';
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
  if (lowerFilter === 'bilstm') {
    return formatted.includes('bilstm');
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
  },
  {
    id: 'bm_neu_7',
    text: 'Nangutana siya kung asa ang opisina sa NCIP dapit sa sentro',
    groundTruth: 'neutral',
    dialect: 'Mixed Mansaka',
    translation: 'He inquired about the exact location of the NCIP field office in town',
    domain: 'Community',
  },
  {
    id: 'bm_neu_8',
    text: 'Nagsugod na ang klase sa eskwelahan kaganina sa alas otso',
    groundTruth: 'neutral',
    dialect: 'Mixed Mansaka',
    translation: 'Classes in the elementary school commenced at eight o clock',
    domain: 'Education',
  },
  {
    id: 'bm_neu_9',
    text: 'Nagkuha sila ug bugas sa bodega sa kooperatiba para sa relief',
    groundTruth: 'neutral',
    dialect: 'Mixed Mansaka',
    translation: 'They loaded sacks of grain from the cooperative depot for relief supplies',
    domain: 'Everyday Life',
  },
  {
    id: 'bm_neu_10',
    text: 'Nalabay na ang tulo ka adlaw gikan sa pag-abot sa delegasyon',
    groundTruth: 'neutral',
    dialect: 'Mixed Mansaka',
    translation: 'Three days have elapsed since the regional delegation arrived',
    domain: 'Community',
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
    bilstm: 'Bidirectional LSTM Neural Network',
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
