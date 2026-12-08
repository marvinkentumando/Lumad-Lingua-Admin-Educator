import type {
  PronunciationAlgorithm,
  PronunciationAttemptRecord,
  PronunciationCalibrationEntry,
} from '../types/lumad';
import {
  computeDescriptiveStats,
  computePearsonCorrelation,
  type DescriptiveStats,
  SPEECH_ALGORITHM_LABELS,
} from './learningAnalytics';

export const CORE_PRONUNCIATION_ALGORITHMS: PronunciationAlgorithm[] = [
  'dtw_hmm',
  'dtw_only',
  'hmm_only',
  'dtw',
  'hmm',
  'pitch',
];

export const PRONUNCIATION_BAND_DEFS = [
  { key: 'needs_practice', label: 'Needs Practice', range: '0–49%', min: 0, max: 49.99 },
  { key: 'fair', label: 'Fair', range: '50–74%', min: 50, max: 74.99 },
  { key: 'good', label: 'Good', range: '75–89%', min: 75, max: 89.99 },
  { key: 'native_like', label: 'Native-Like', range: '90–100%', min: 90, max: 100 },
] as const;

export interface PronunciationModelSummary {
  algorithm: string;
  label: string;
  attempts: number;
  scoreStats: DescriptiveStats;
  latencyStats: DescriptiveStats;
  passRatePct: number;
  nativeLikeRatePct: number;
  needsPracticeRatePct: number;
  uniquePhrasesCount: number;
  uniqueLearnersCount: number;
  bandCounts: Record<'needs_practice' | 'fair' | 'good' | 'native_like', number>;
}

export interface ThresholdSensitivityPoint {
  threshold: number;
  label: string;
  dtw_hmm: number | null;
  dtw_only: number | null;
  hmm_only: number | null;
  dtw?: number | null;
  hmm?: number | null;
  pitch?: number | null;
}

export interface ScoreDistributionComparisonRow {
  range: string;
  label: string;
  dtw_hmm: number;
  dtw_only: number;
  hmm_only: number;
}

export interface PhraseAlgorithmMatrixRow {
  targetMansaka: string;
  totalAttempts: number;
  dtwHmmMean: number | null;
  dtwHmmCount: number;
  dtwOnlyMean: number | null;
  dtwOnlyCount: number;
  hmmOnlyMean: number | null;
  hmmOnlyCount: number;
  crossModelSpread: number | null;
  overallMean: number;
}

export interface PronunciationCalibrationMetrics {
  sampleCount: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  accuracyPct: number;
  precisionPct: number;
  recallPct: number;
  specificityPct: number;
  f1Pct: number;
  falseAcceptRatePct: number;
  falseRejectRatePct: number;
  maeHumanScore: number | null;
  humanCorrelationR: number | null;
}

export interface CalibrationBreakdownByAlgorithm {
  algorithm: string;
  label: string;
  metrics: PronunciationCalibrationMetrics;
}

export interface PronunciationEvaluationReport {
  totalAttempts: number;
  passThreshold: number;
  configuredAlgorithm: PronunciationAlgorithm;
  models: PronunciationModelSummary[];
  scoreDistributionByModel: ScoreDistributionComparisonRow[];
  sensitivityCurve: ThresholdSensitivityPoint[];
  phraseMatrix: PhraseAlgorithmMatrixRow[];
  calibrationOverall: PronunciationCalibrationMetrics;
  calibrationByAlgorithm: CalibrationBreakdownByAlgorithm[];
}

function round1(val: number): number {
  return Number(val.toFixed(1));
}

function normalizeAlgorithmKey(
  rawAlg: string | undefined,
  fallback: PronunciationAlgorithm
): string {
  const clean = rawAlg?.trim();
  return clean || fallback;
}

export function buildPronunciationModelStats(
  attempts: PronunciationAttemptRecord[],
  passThreshold = 75,
  configuredAlgorithm: PronunciationAlgorithm = 'dtw_hmm'
): PronunciationModelSummary[] {
  const grouped = new Map<string, PronunciationAttemptRecord[]>();
  for (const key of CORE_PRONUNCIATION_ALGORITHMS) {
    grouped.set(key, []);
  }

  for (const attempt of attempts) {
    const algKey = normalizeAlgorithmKey(attempt.algorithm, configuredAlgorithm);
    const list = grouped.get(algKey) ?? [];
    list.push(attempt);
    grouped.set(algKey, list);
  }

  return Array.from(grouped.entries()).map(([algorithm, rows]) => {
    const scores = rows.map((r) => Math.min(100, Math.max(0, r.accuracyScore)));
    const latencies = rows
      .map((r) => r.durationMs)
      .filter((ms): ms is number => typeof ms === 'number' && Number.isFinite(ms) && ms >= 0);

    const scoreStats = computeDescriptiveStats(scores);
    const latencyStats = computeDescriptiveStats(latencies);

    const passed = scores.filter((s) => s >= passThreshold).length;
    const nativeLike = scores.filter((s) => s >= 90).length;
    const needsPractice = scores.filter((s) => s < 50).length;

    const phrases = new Set(
      rows.map((r) => r.targetMansaka.trim().toLowerCase()).filter(Boolean)
    );
    const learners = new Set(rows.map((r) => r.userId.trim()).filter(Boolean));

    const bandCounts = {
      needs_practice: scores.filter((s) => s < 50).length,
      fair: scores.filter((s) => s >= 50 && s < 75).length,
      good: scores.filter((s) => s >= 75 && s < 90).length,
      native_like: scores.filter((s) => s >= 90).length,
    };

    const total = rows.length;
    return {
      algorithm,
      label: SPEECH_ALGORITHM_LABELS[algorithm] ?? algorithm,
      attempts: total,
      scoreStats,
      latencyStats,
      passRatePct: total > 0 ? round1((passed / total) * 100) : 0,
      nativeLikeRatePct: total > 0 ? round1((nativeLike / total) * 100) : 0,
      needsPracticeRatePct: total > 0 ? round1((needsPractice / total) * 100) : 0,
      uniquePhrasesCount: phrases.size,
      uniqueLearnersCount: learners.size,
      bandCounts,
    };
  });
}

export function buildThresholdSensitivityCurve(
  attempts: PronunciationAttemptRecord[],
  configuredAlgorithm: PronunciationAlgorithm = 'dtw_hmm',
  thresholds: number[] = [60, 65, 70, 75, 80, 85, 90]
): ThresholdSensitivityPoint[] {
  const byAlg = new Map<string, number[]>();
  for (const alg of CORE_PRONUNCIATION_ALGORITHMS) {
    byAlg.set(alg, []);
  }

  for (const attempt of attempts) {
    const key = normalizeAlgorithmKey(attempt.algorithm, configuredAlgorithm);
    const list = byAlg.get(key) ?? [];
    list.push(Math.min(100, Math.max(0, attempt.accuracyScore)));
    byAlg.set(key, list);
  }

  return thresholds.map((threshold) => {
    const passPct = (scores: number[]): number | null => {
      if (scores.length === 0) return null;
      const passed = scores.filter((s) => s >= threshold).length;
      return round1((passed / scores.length) * 100);
    };

    const getVal = (alg: string) => passPct(byAlg.get(alg) ?? []);

    return {
      threshold,
      label: `${threshold}%`,
      dtw_hmm: getVal('dtw_hmm'),
      dtw_only: getVal('dtw_only'),
      hmm_only: getVal('hmm_only'),
      dtw: getVal('dtw'),
      hmm: getVal('hmm'),
      pitch: getVal('pitch'),
    };
  });
}

export function buildPhraseAlgorithmMatrix(
  attempts: PronunciationAttemptRecord[],
  configuredAlgorithm: PronunciationAlgorithm = 'dtw_hmm'
): PhraseAlgorithmMatrixRow[] {
  const phraseBuckets = new Map<
    string,
    {
      displayLabel: string;
      allScores: number[];
      dtw_hmm: number[];
      dtw_only: number[];
      hmm_only: number[];
    }
  >();

  for (const attempt of attempts) {
    const phrase = attempt.targetMansaka.trim() || 'Unknown phrase';
    const key = phrase.toLowerCase();
    let entry = phraseBuckets.get(key);
    if (!entry) {
      entry = {
        displayLabel: phrase,
        allScores: [],
        dtw_hmm: [],
        dtw_only: [],
        hmm_only: [],
      };
      phraseBuckets.set(key, entry);
    }
    const score = Math.min(100, Math.max(0, attempt.accuracyScore));
    entry.allScores.push(score);
    const alg = normalizeAlgorithmKey(attempt.algorithm, configuredAlgorithm);
    if (alg === 'dtw_hmm' || alg === 'dtw_only' || alg === 'hmm_only') {
      entry[alg].push(score);
    }
  }

  const meanOrNull = (arr: number[]): number | null =>
    arr.length > 0 ? round1(arr.reduce((sum, v) => sum + v, 0) / arr.length) : null;

  return Array.from(phraseBuckets.values())
    .map((bucket) => {
      const dtwHmmMean = meanOrNull(bucket.dtw_hmm);
      const dtwOnlyMean = meanOrNull(bucket.dtw_only);
      const hmmOnlyMean = meanOrNull(bucket.hmm_only);
      const presentMeans = [dtwHmmMean, dtwOnlyMean, hmmOnlyMean].filter(
        (m): m is number => m !== null
      );
      const crossModelSpread =
        presentMeans.length >= 2
          ? round1(Math.max(...presentMeans) - Math.min(...presentMeans))
          : null;

      return {
        targetMansaka: bucket.displayLabel,
        totalAttempts: bucket.allScores.length,
        dtwHmmMean,
        dtwHmmCount: bucket.dtw_hmm.length,
        dtwOnlyMean,
        dtwOnlyCount: bucket.dtw_only.length,
        hmmOnlyMean,
        hmmOnlyCount: bucket.hmm_only.length,
        crossModelSpread,
        overallMean: meanOrNull(bucket.allScores) ?? 0,
      };
    })
    .sort((a, b) => {
      // Multi-model comparisons first, then highest attempt volume
      const aMulti = a.crossModelSpread !== null ? 0 : 1;
      const bMulti = b.crossModelSpread !== null ? 0 : 1;
      if (aMulti !== bMulti) return aMulti - bMulti;
      if (b.totalAttempts !== a.totalAttempts) return b.totalAttempts - a.totalAttempts;
      return a.overallMean - b.overallMean;
    });
}

export function computeCalibrationMetricsForSamples(
  samples: Array<{ modelScore: number; expectedPass: boolean; humanScore?: number }>,
  passThreshold = 75
): PronunciationCalibrationMetrics {
  const sampleCount = samples.length;
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  const humanErrors: number[] = [];
  const modelScoresWithHuman: number[] = [];
  const humanScores: number[] = [];

  for (const s of samples) {
    const predictedPass = s.modelScore >= passThreshold;
    if (predictedPass && s.expectedPass) tp += 1;
    else if (predictedPass && !s.expectedPass) fp += 1;
    else if (!predictedPass && !s.expectedPass) tn += 1;
    else fn += 1;

    if (typeof s.humanScore === 'number' && Number.isFinite(s.humanScore)) {
      humanErrors.push(Math.abs(s.modelScore - s.humanScore));
      modelScoresWithHuman.push(s.modelScore);
      humanScores.push(s.humanScore);
    }
  }

  const accuracyPct = sampleCount > 0 ? round1(((tp + tn) / sampleCount) * 100) : 0;
  const precisionPct = tp + fp > 0 ? round1((tp / (tp + fp)) * 100) : 0;
  const recallPct = tp + fn > 0 ? round1((tp / (tp + fn)) * 100) : 0;
  const specificityPct = tn + fp > 0 ? round1((tn / (tn + fp)) * 100) : 0;
  const f1Pct =
    precisionPct + recallPct > 0
      ? round1((2 * precisionPct * recallPct) / (precisionPct + recallPct))
      : 0;
  const falseAcceptRatePct = fp + tn > 0 ? round1((fp / (fp + tn)) * 100) : 0;
  const falseRejectRatePct = fn + tp > 0 ? round1((fn / (fn + tp)) * 100) : 0;
  const maeHumanScore =
    humanErrors.length > 0
      ? round1(humanErrors.reduce((a, b) => a + b, 0) / humanErrors.length)
      : null;
  const humanCorrelationR = computePearsonCorrelation(modelScoresWithHuman, humanScores);

  return {
    sampleCount,
    tp,
    fp,
    tn,
    fn,
    accuracyPct,
    precisionPct,
    recallPct,
    specificityPct,
    f1Pct,
    falseAcceptRatePct,
    falseRejectRatePct,
    maeHumanScore,
    humanCorrelationR,
  };
}

export function evaluatePronunciationModels(
  attempts: PronunciationAttemptRecord[],
  calibrationEntries: Record<string, PronunciationCalibrationEntry>,
  options?: {
    passThreshold?: number;
    configuredAlgorithm?: PronunciationAlgorithm;
  }
): PronunciationEvaluationReport {
  const passThreshold = options?.passThreshold ?? 75;
  const configuredAlgorithm: PronunciationAlgorithm =
    options?.configuredAlgorithm ?? 'dtw_hmm';

  const models = buildPronunciationModelStats(attempts, passThreshold, configuredAlgorithm);
  const modelMap = new Map(models.map((m) => [m.algorithm, m]));

  const scoreDistributionByModel: ScoreDistributionComparisonRow[] = PRONUNCIATION_BAND_DEFS.map(
    (band) => {
      const pctFor = (alg: PronunciationAlgorithm): number => {
        const m = modelMap.get(alg);
        if (!m || m.attempts === 0) return 0;
        return round1((m.bandCounts[band.key] / m.attempts) * 100);
      };
      return {
        range: band.range,
        label: band.label,
        dtw_hmm: pctFor('dtw_hmm'),
        dtw_only: pctFor('dtw_only'),
        hmm_only: pctFor('hmm_only'),
      };
    }
  );

  const sensitivityCurve = buildThresholdSensitivityCurve(attempts, configuredAlgorithm);
  const phraseMatrix = buildPhraseAlgorithmMatrix(attempts, configuredAlgorithm);

  // Merge calibrated telemetry attempts (using live score if present) + standalone entries
  const attemptById = new Map(attempts.map((a) => [a.attemptId, a]));
  const calibrationSamples: Array<{
    algorithm: string;
    modelScore: number;
    expectedPass: boolean;
    humanScore?: number;
  }> = [];

  for (const cal of Object.values(calibrationEntries)) {
    const liveAttempt = attemptById.get(cal.attemptId);
    const alg = liveAttempt
      ? normalizeAlgorithmKey(liveAttempt.algorithm, configuredAlgorithm)
      : normalizeAlgorithmKey(cal.algorithm, configuredAlgorithm);
    const score = liveAttempt ? liveAttempt.accuracyScore : cal.modelScore;
    calibrationSamples.push({
      algorithm: alg,
      modelScore: Math.min(100, Math.max(0, score)),
      expectedPass: cal.expectedPass,
      humanScore: cal.humanScore,
    });
  }

  const calibrationOverall = computeCalibrationMetricsForSamples(
    calibrationSamples,
    passThreshold
  );

  const calByAlgMap = new Map<
    string,
    Array<{ modelScore: number; expectedPass: boolean; humanScore?: number }>
  >();
  for (const key of CORE_PRONUNCIATION_ALGORITHMS) {
    calByAlgMap.set(key, []);
  }
  for (const sample of calibrationSamples) {
    const list = calByAlgMap.get(sample.algorithm) ?? [];
    list.push(sample);
    calByAlgMap.set(sample.algorithm, list);
  }

  const calibrationByAlgorithm: CalibrationBreakdownByAlgorithm[] = Array.from(
    calByAlgMap.entries()
  )
    .map(([algorithm, rows]) => ({
      algorithm,
      label: SPEECH_ALGORITHM_LABELS[algorithm] ?? algorithm,
      metrics: computeCalibrationMetricsForSamples(rows, passThreshold),
    }))
    .filter((entry) => entry.metrics.sampleCount > 0 || CORE_PRONUNCIATION_ALGORITHMS.includes(entry.algorithm as PronunciationAlgorithm));

  return {
    totalAttempts: attempts.length,
    passThreshold,
    configuredAlgorithm,
    models,
    scoreDistributionByModel,
    sensitivityCurve,
    phraseMatrix,
    calibrationOverall,
    calibrationByAlgorithm,
  };
}
