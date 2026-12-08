import {
  ACTIVITY_TYPES,
  type ActivityType,
  type AdminRole,
  type LearnerUser,
  type LearningUnit,
  type Lesson,
  type LumadDatabase,
  type PronunciationAlgorithm,
  type PronunciationAttemptRecord,
  type QuizAttemptRecord,
  type UserProgress,
} from '../types/lumad';

export interface DescriptiveStats {
  count: number;
  sum: number;
  mean: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  stdDev: number | null;
  q1: number | null;
  q3: number | null;
  iqr: number | null;
}

export interface MasteryBucket {
  key: 'needs_support' | 'developing' | 'proficient' | 'mastered';
  label: string;
  range: string;
  count: number;
  percentage: number;
  color: string;
}

export interface UnitAnalyticsPoint {
  unitId: string;
  shortLabel: string;
  unitNumber: number;
  title: string;
  lessonCount: number;
  completionRate: number;
  masteryRate: number;
  errorRate: number;
  attemptsCount: number;
}

export interface LessonAnalyticsPoint {
  lessonId: string;
  unitId: string;
  unitNumber: number;
  shortLabel: string;
  title: string;
  completions: number;
  attempts: number;
  subPerfectAttempts: number;
  stalledLearners: number;
  completionRate: number;
  perfectRate: number;
  errorRate: number;
  starDeficitRate: number;
  avgStars: number | null;
  quizAvgScore: number | null;
}

export interface ActivityFormatErrorPoint {
  type: ActivityType;
  label: string;
  shortLabel: string;
  activityCount: number;
  impactedAttempts: number;
  starLoss: number;
  errorSharePct: number;
  color: string;
}

export interface ScoreBandPoint {
  label: string;
  range: string;
  count: number;
  percentage: number;
  color: string;
}

export interface XpBandPoint {
  label: string;
  range: string;
  learners: number;
  avgMasteryPct: number;
  avgCompletedLessons: number;
}

export interface XpEffectivenessPoint {
  userId: string;
  name: string;
  totalXp: number;
  masteryPct: number;
  completedLessons: number;
  level: number;
}

export interface PronunciationAlgorithmPoint {
  algorithm: string;
  label: string;
  attempts: number;
  meanAccuracy: number;
  passRatePct: number;
}

export interface PronunciationPhrasePoint {
  targetMansaka: string;
  attempts: number;
  meanAccuracy: number;
  minAccuracy: number;
  maxAccuracy: number;
  lowScoreCount: number;
}

export interface ScopedLearnerRow {
  userId: string;
  name: string;
  email: string;
  level: number;
  totalXp: number;
  streakDays: number;
  currentUnitTitle: string;
  currentLessonTitle: string;
  completedLessons: number;
  overallMasteryPercentage: number;
  avgStars: number | null;
  subPerfectCount: number;
  tier: MasteryBucket['key'];
  hasProgress: boolean;
}

export interface QuizPerformanceSummary {
  source: 'quiz_attempts' | 'lesson_stars' | 'none';
  stats: DescriptiveStats;
  passRatePct: number;
  perfectRatePct: number;
  scoreBands: ScoreBandPoint[];
}

export interface XpAnalyticsSummary {
  stats: DescriptiveStats;
  levelStats: DescriptiveStats;
  streakStats: DescriptiveStats;
  xpBands: XpBandPoint[];
  scatterPoints: XpEffectivenessPoint[];
  pearsonR: number | null;
  effectivenessLabel: string;
}

export interface PronunciationAnalyticsSummary {
  configuredAlgorithm: PronunciationAlgorithm;
  stats: DescriptiveStats;
  passRatePct: number;
  accuracyBands: ScoreBandPoint[];
  byAlgorithm: PronunciationAlgorithmPoint[];
  challengingPhrases: PronunciationPhrasePoint[];
}

export interface LearningAnalyticsSummary {
  scopedLearnerCount: number;
  progressRecordCount: number;
  scopedLessonCount: number;
  avgMasteryPct: number;
  masteredLearnerCount: number;
  overallCompletionRatePct: number;
  totalLessonCompletions: number;
  totalAttemptedLessons: number;
  subPerfectAttempts: number;
  errorRatePct: number;
  meanStars: number | null;
  stalledLearnerCount: number;
  progressStats: DescriptiveStats;
  completedLessonsStats: DescriptiveStats;
  lessonStarsStats: DescriptiveStats;
  quizPerformance: QuizPerformanceSummary;
  xpAnalytics: XpAnalyticsSummary;
  pronunciationAnalytics: PronunciationAnalyticsSummary;
  masteryDistribution: MasteryBucket[];
  unitMetrics: UnitAnalyticsPoint[];
  lessonMetrics: LessonAnalyticsPoint[];
  commonErrorLessons: LessonAnalyticsPoint[];
  activityFormatErrors: ActivityFormatErrorPoint[];
  activityFormatAttributionSource: 'quiz_attempts' | 'lesson_stars';
  learnerRows: ScopedLearnerRow[];
}

const ACTIVITY_FORMAT_COLORS: Record<ActivityType, string> = {
  multipleChoice: '#1E3A22',
  listeningExercise: '#3B91E0',
  wordArrangement: '#D4A000',
  wordMatching: '#3DAF5C',
  pronunciationPractice: '#C84E1A',
};

const ACTIVITY_FORMAT_SHORT_LABELS: Record<ActivityType, string> = {
  multipleChoice: 'Multiple Choice',
  listeningExercise: 'Listening',
  wordArrangement: 'Arrangement',
  wordMatching: 'Matching',
  pronunciationPractice: 'Pronunciation',
};

export const SPEECH_ALGORITHM_LABELS: Record<string, string> = {
  dtw_hmm: 'Hybrid DTW + HMM',
  dtw_only: 'DTW Alignment',
  hmm_only: 'HMM Alignment',
  dtw: 'Dynamic Time Warping (DTW)',
  hmm: 'Hidden Markov Model (HMM)',
  pitch: 'Pitch Contour Analysis',
};

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1] ?? sorted[base];
  return sorted[base] + rest * (next - sorted[base]);
}

export function computeDescriptiveStats(rawValues: number[]): DescriptiveStats {
  const values = rawValues.filter((v) => typeof v === 'number' && Number.isFinite(v));
  const count = values.length;
  if (count === 0) {
    return {
      count: 0,
      sum: 0,
      mean: null,
      median: null,
      min: null,
      max: null,
      stdDev: null,
      q1: null,
      q3: null,
      iqr: null,
    };
  }

  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / count;
  const median = quantile(sorted, 0.5);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const variance =
    count > 1
      ? sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (count - 1)
      : 0;

  return {
    count,
    sum: round2(sum),
    mean: round2(mean),
    median: round2(median),
    min: round2(sorted[0]),
    max: round2(sorted[count - 1]),
    stdDev: round2(Math.sqrt(variance)),
    q1: round2(q1),
    q3: round2(q3),
    iqr: round2(q3 - q1),
  };
}

export function computePearsonCorrelation(xs: number[], ys: number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const meanX = xs.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const meanY = ys.slice(0, n).reduce((a, b) => a + b, 0) / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom === 0) return null;
  return round2(num / denom);
}

function getMasteryTier(pct: number): MasteryBucket['key'] {
  if (pct >= 75) return 'mastered';
  if (pct >= 50) return 'proficient';
  if (pct >= 25) return 'developing';
  return 'needs_support';
}

function classifyPearsonEffectiveness(r: number | null): string {
  if (r === null) return 'Need at least 3 learners with progress records to compare XP and mastery';
  if (r >= 0.7) return 'Strong link: learners with more XP consistently reach higher mastery';
  if (r >= 0.4) return 'Moderate link: higher XP generally aligns with higher mastery';
  if (r >= 0.15) return 'Slight link: higher XP modestly relates to higher mastery';
  if (r > -0.15) return 'No clear link yet between XP earned and mastery scores';
  return 'XP is high even where mastery is low — check if practice rewards are too generous';
}

function buildScoreBands(
  scores: number[],
  defs: Array<{ label: string; range: string; min: number; max: number; color: string }>
): ScoreBandPoint[] {
  const total = scores.length;
  return defs.map((def) => {
    const count = scores.filter((s) => s >= def.min && s <= def.max).length;
    return {
      label: def.label,
      range: def.range,
      count,
      percentage: total > 0 ? Math.round((count / total) * 100) : 0,
      color: def.color,
    };
  });
}

export function buildLearningAnalytics(
  db: LumadDatabase,
  options?: {
    classroomId?: string;
    unitId?: string;
    dateRangeApplied?: boolean;
    quizAttempts?: QuizAttemptRecord[];
    pronunciationAttempts?: PronunciationAttemptRecord[];
    configuredAlgorithm?: PronunciationAlgorithm;
    userRoles?: Record<string, AdminRole>;
  }
): LearningAnalyticsSummary {
  const classroomId = options?.classroomId ?? 'all';
  const unitId = options?.unitId ?? 'all';
  const dateRangeApplied = Boolean(options?.dateRangeApplied);
  const configuredAlgorithm: PronunciationAlgorithm =
    options?.configuredAlgorithm ?? 'dtw_hmm';
  const userRoles = options?.userRoles;
  const isLearnerAccount = (uid: string): boolean => {
    const role = userRoles?.[uid];
    return !role || role === 'learner';
  };

  const selectedClassroom =
    classroomId !== 'all'
      ? db.classrooms.find((c) => c.classId === classroomId)
      : undefined;
  const classroomStudentSet = selectedClassroom
    ? new Set(selectedClassroom.studentIds)
    : null;

  const usersById = new Map<string, LearnerUser>(db.users.map((u) => [u.userId, u]));
  const progressById = new Map<string, UserProgress>(
    db.user_progress.map((p) => [p.userId, p])
  );

  const rawScopedIds = classroomStudentSet
    ? Array.from(classroomStudentSet)
    : Array.from(
        new Set([
          ...db.users.map((u) => u.userId),
          ...db.user_progress.map((p) => p.userId),
        ])
      );
  const scopedIds = rawScopedIds.filter(isLearnerAccount);
  const scopedIdSet = new Set(scopedIds);

  const scopedUsers = scopedIds
    .map((id) => usersById.get(id))
    .filter((u): u is LearnerUser => Boolean(u));

  const scopedProgressList = scopedIds
    .map((id) => progressById.get(id))
    .filter((p): p is UserProgress => Boolean(p));

  const unitById = new Map<string, LearningUnit>(
    db.learning_units.map((u) => [u.unitId, u])
  );
  const sortedUnits = [...db.learning_units].sort(
    (a, b) => a.unitNumber - b.unitNumber
  );

  const allSortedLessons = [...db.lessons].sort((a, b) => {
    const unitA = unitById.get(a.unitId)?.unitNumber ?? 9999;
    const unitB = unitById.get(b.unitId)?.unitNumber ?? 9999;
    if (unitA !== unitB) return unitA - unitB;
    return a.lessonOrder - b.lessonOrder;
  });

  const scopedLessons: Lesson[] =
    unitId !== 'all'
      ? allSortedLessons.filter((l) => l.unitId === unitId)
      : allSortedLessons;
  const scopedLessonIdSet = new Set(scopedLessons.map((l) => l.lessonId));

  const lessonById = new Map<string, Lesson>(
    allSortedLessons.map((l) => [l.lessonId, l])
  );

  // 1. Learning Progress Descriptive Stats
  const progressMasteryValues = scopedProgressList.map((p) =>
    Math.min(100, Math.max(0, p.overallMasteryPercentage))
  );
  const progressStats = computeDescriptiveStats(progressMasteryValues);
  const completedLessonsStats = computeDescriptiveStats(
    scopedProgressList.map((p) => Math.max(0, p.totalLessonsCompleted))
  );

  const avgMasteryPct =
    progressStats.mean !== null ? Math.round(progressStats.mean) : 0;

  const masteredLearnerCount = scopedProgressList.filter(
    (p) => p.overallMasteryPercentage >= 75
  ).length;

  const bucketDefs: Array<{
    key: MasteryBucket['key'];
    label: string;
    range: string;
    color: string;
  }> = [
    { key: 'needs_support', label: 'Needs Support', range: '0–24%', color: '#C42B2B' },
    { key: 'developing', label: 'Developing', range: '25–49%', color: '#C84E1A' },
    { key: 'proficient', label: 'Proficient', range: '50–74%', color: '#D4A000' },
    { key: 'mastered', label: 'Mastered', range: '75–100%', color: '#227B3B' },
  ];

  const bucketCounts = new Map<MasteryBucket['key'], number>(
    bucketDefs.map((b) => [b.key, 0])
  );
  for (const userId of scopedIds) {
    const prog = progressById.get(userId);
    const mastery = prog ? Math.min(100, Math.max(0, prog.overallMasteryPercentage)) : 0;
    const tier = getMasteryTier(mastery);
    bucketCounts.set(tier, (bucketCounts.get(tier) ?? 0) + 1);
  }

  const totalBucketLearners = scopedIds.length;
  const masteryDistribution: MasteryBucket[] = bucketDefs.map((def) => {
    const count = bucketCounts.get(def.key) ?? 0;
    return {
      ...def,
      count,
      percentage:
        totalBucketLearners > 0
          ? Math.round((count / totalBucketLearners) * 100)
          : 0,
    };
  });

  // Scope raw quiz_attempts if available
  const scopedQuizAttempts = (options?.quizAttempts ?? []).filter((qa) => {
    if (classroomStudentSet && !qa.userId) return false;
    if (qa.userId && (!isLearnerAccount(qa.userId) || !scopedIdSet.has(qa.userId))) {
      return false;
    }
    if (unitId !== 'all' && qa.lessonId && !scopedLessonIdSet.has(qa.lessonId)) {
      return false;
    }
    return true;
  });

  const quizByLesson = new Map<string, number[]>();
  for (const qa of scopedQuizAttempts) {
    if (!qa.lessonId) continue;
    const arr = quizByLesson.get(qa.lessonId) ?? [];
    arr.push(qa.scorePercentage);
    quizByLesson.set(qa.lessonId, arr);
  }

  // Precompute stalled placements per lesson
  const stalledByLesson = new Map<string, number>();
  let stalledLearnerCount = 0;
  for (const userId of scopedIds) {
    const user = usersById.get(userId);
    const prog = progressById.get(userId);
    const currentLessonId = user?.currentLessonId?.trim();
    if (
      currentLessonId &&
      lessonById.has(currentLessonId) &&
      !(prog?.completedLessonIds.includes(currentLessonId) ?? false)
    ) {
      stalledLearnerCount += 1;
      stalledByLesson.set(
        currentLessonId,
        (stalledByLesson.get(currentLessonId) ?? 0) + 1
      );
    }
  }

  const denomLearners = Math.max(scopedIds.length, 0);
  const recordedStarValues: number[] = [];
  const lessonMetrics: LessonAnalyticsPoint[] = scopedLessons.map((lesson, idx) => {
    const unitNum = unitById.get(lesson.unitId)?.unitNumber;
    let completions = 0;
    let attempts = 0;
    let subPerfectAttempts = 0;
    let perfectCount = 0;
    let starSum = 0;

    for (const prog of scopedProgressList) {
      const completed = prog.completedLessonIds.includes(lesson.lessonId);
      const starVal = prog.lessonStars[lesson.lessonId];
      const hasStars = typeof starVal === 'number' && Number.isFinite(starVal);

      if (completed) completions += 1;
      if (hasStars || completed) {
        const effectiveStars = hasStars ? Math.min(3, Math.max(0, starVal)) : 3;
        attempts += 1;
        starSum += effectiveStars;
        recordedStarValues.push(effectiveStars);
        if (effectiveStars < 3) {
          subPerfectAttempts += 1;
        } else {
          perfectCount += 1;
        }
      }
    }

    const avgStars = attempts > 0 ? round2(starSum / attempts) : null;
    const completionRate =
      denomLearners > 0 ? Math.round((completions / denomLearners) * 100) : 0;
    const perfectRate =
      denomLearners > 0 ? Math.round((perfectCount / denomLearners) * 100) : 0;
    const errorRate =
      attempts > 0 ? Math.round((subPerfectAttempts / attempts) * 100) : 0;
    const starDeficitRate =
      avgStars !== null ? Math.round(((3 - avgStars) / 3) * 100) : 0;
    const lessonQuizScores = quizByLesson.get(lesson.lessonId);
    const quizAvgScore =
      lessonQuizScores && lessonQuizScores.length > 0
        ? round2(
            lessonQuizScores.reduce((sum, s) => sum + s, 0) / lessonQuizScores.length
          )
        : null;

    return {
      lessonId: lesson.lessonId,
      unitId: lesson.unitId,
      unitNumber: unitNum ?? 0,
      shortLabel:
        unitNum !== undefined
          ? `U${unitNum}·L${lesson.lessonOrder}`
          : `L${idx + 1}`,
      title: lesson.title,
      completions,
      attempts,
      subPerfectAttempts,
      stalledLearners: stalledByLesson.get(lesson.lessonId) ?? 0,
      completionRate,
      perfectRate,
      errorRate,
      starDeficitRate,
      avgStars,
      quizAvgScore,
    };
  });

  const lessonStarsStats = computeDescriptiveStats(recordedStarValues);

  let totalLessonCompletions = 0;
  let totalAttemptedLessons = 0;
  let subPerfectAttempts = 0;

  for (const lm of lessonMetrics) {
    totalLessonCompletions += lm.completions;
    totalAttemptedLessons += lm.attempts;
    subPerfectAttempts += lm.subPerfectAttempts;
  }

  const totalPossibleCompletions =
    scopedLessons.length * denomLearners;
  const overallCompletionRatePct =
    totalPossibleCompletions > 0
      ? Math.round((totalLessonCompletions / totalPossibleCompletions) * 100)
      : 0;
  const errorRatePct =
    totalAttemptedLessons > 0
      ? Math.round((subPerfectAttempts / totalAttemptedLessons) * 100)
      : 0;
  const meanStars = lessonStarsStats.mean;

  // 2. Quiz Performance Descriptive Stats (direct quiz_attempts or all-time star-equivalent fallback)
  const useRawQuiz = scopedQuizAttempts.length > 0;
  const allowLessonStarFallback = !useRawQuiz && !dateRangeApplied && recordedStarValues.length > 0;
  const quizScores: number[] = useRawQuiz
    ? scopedQuizAttempts.map((qa) => qa.scorePercentage)
    : allowLessonStarFallback
      ? recordedStarValues.map((stars) => round2((stars / 3) * 100))
      : [];

  const quizStats = computeDescriptiveStats(quizScores);
  const quizPassedCount = useRawQuiz
    ? scopedQuizAttempts.filter((qa) => qa.passed).length
    : allowLessonStarFallback
      ? recordedStarValues.filter((s) => s >= 2).length
      : 0;
  const quizPerfectCount = quizScores.filter((s) => s >= 99.5).length;

  const quizPerformance: QuizPerformanceSummary = {
    source: useRawQuiz
      ? 'quiz_attempts'
      : allowLessonStarFallback
        ? 'lesson_stars'
        : 'none',
    stats: quizStats,
    passRatePct:
      quizScores.length > 0
        ? Math.round((quizPassedCount / quizScores.length) * 100)
        : 0,
    perfectRatePct:
      quizScores.length > 0
        ? Math.round((quizPerfectCount / quizScores.length) * 100)
        : 0,
    scoreBands: buildScoreBands(quizScores, [
      { label: 'Below Passing', range: '0–49%', min: 0, max: 49.99, color: '#C42B2B' },
      { label: 'Developing', range: '50–69%', min: 50, max: 69.99, color: '#C84E1A' },
      { label: 'Proficient', range: '70–84%', min: 70, max: 84.99, color: '#D4A000' },
      { label: 'Mastery', range: '85–100%', min: 85, max: 100, color: '#227B3B' },
    ]),
  };

  // 3. Experience Points (XP) Descriptive Stats & Effectiveness Correlation
  const xpStats = computeDescriptiveStats(scopedUsers.map((u) => Math.max(0, u.totalXp)));
  const levelStats = computeDescriptiveStats(scopedUsers.map((u) => Math.max(1, u.level)));
  const streakStats = computeDescriptiveStats(
    scopedUsers.map((u) => Math.max(0, u.streakDays))
  );

  const xpBandDefs = [
    { label: 'Starter', range: '0–249 XP', min: 0, max: 249 },
    { label: 'Building', range: '250–749 XP', min: 250, max: 749 },
    { label: 'Advancing', range: '750–1,499 XP', min: 750, max: 1499 },
    { label: 'Veteran', range: '1,500+ XP', min: 1500, max: Number.POSITIVE_INFINITY },
  ];

  const xpBands: XpBandPoint[] = xpBandDefs.map((def) => {
    const members = scopedUsers.filter(
      (u) => u.totalXp >= def.min && u.totalXp <= def.max
    );
    const masteryVals = members
      .map((u) => progressById.get(u.userId)?.overallMasteryPercentage)
      .filter((v): v is number => typeof v === 'number');
    const completedVals = members
      .map((u) => progressById.get(u.userId)?.totalLessonsCompleted)
      .filter((v): v is number => typeof v === 'number');

    return {
      label: def.label,
      range: def.range,
      learners: members.length,
      avgMasteryPct:
        masteryVals.length > 0
          ? Math.round(masteryVals.reduce((a, b) => a + b, 0) / masteryVals.length)
          : 0,
      avgCompletedLessons:
        completedVals.length > 0
          ? round2(completedVals.reduce((a, b) => a + b, 0) / completedVals.length)
          : 0,
    };
  });

  const scatterPoints: XpEffectivenessPoint[] = scopedUsers
    .map((u) => {
      const prog = progressById.get(u.userId);
      if (!prog) return null;
      return {
        userId: u.userId,
        name: u.name || 'Unnamed Learner',
        totalXp: u.totalXp,
        masteryPct: Math.min(100, Math.max(0, prog.overallMasteryPercentage)),
        completedLessons: prog.totalLessonsCompleted,
        level: u.level,
      };
    })
    .filter((pt): pt is XpEffectivenessPoint => Boolean(pt));

  const pearsonR = computePearsonCorrelation(
    scatterPoints.map((p) => p.totalXp),
    scatterPoints.map((p) => p.masteryPct)
  );

  const xpAnalytics: XpAnalyticsSummary = {
    stats: xpStats,
    levelStats,
    streakStats,
    xpBands,
    scatterPoints,
    pearsonR,
    effectivenessLabel: classifyPearsonEffectiveness(pearsonR),
  };

  // 4. Pronunciation Accuracy Descriptive Stats
  const scopedPronAttempts = (options?.pronunciationAttempts ?? []).filter((pa) => {
    if (classroomStudentSet && !pa.userId) return false;
    if (pa.userId && (!isLearnerAccount(pa.userId) || !scopedIdSet.has(pa.userId))) {
      return false;
    }
    if (unitId !== 'all' && pa.lessonId && !scopedLessonIdSet.has(pa.lessonId)) {
      return false;
    }
    return true;
  });

  const pronScores = scopedPronAttempts.map((pa) => pa.accuracyScore);
  const pronStats = computeDescriptiveStats(pronScores);
  const pronPassCount = pronScores.filter((s) => s >= 75).length;

  const algMap = new Map<string, number[]>();
  const phraseMap = new Map<string, number[]>();
  for (const pa of scopedPronAttempts) {
    const algKey = pa.algorithm || configuredAlgorithm;
    const arr = algMap.get(algKey) ?? [];
    arr.push(pa.accuracyScore);
    algMap.set(algKey, arr);

    const phrase = pa.targetMansaka.trim() || 'Unknown phrase';
    const pArr = phraseMap.get(phrase) ?? [];
    pArr.push(pa.accuracyScore);
    phraseMap.set(phrase, pArr);
  }

  const byAlgorithm: PronunciationAlgorithmPoint[] = Array.from(algMap.entries())
    .map(([algorithm, scores]) => {
      const s = computeDescriptiveStats(scores);
      const passed = scores.filter((val) => val >= 75).length;
      return {
        algorithm,
        label: SPEECH_ALGORITHM_LABELS[algorithm] ?? algorithm,
        attempts: scores.length,
        meanAccuracy: s.mean ?? 0,
        passRatePct: scores.length > 0 ? Math.round((passed / scores.length) * 100) : 0,
      };
    })
    .sort((a, b) => b.attempts - a.attempts);

  const challengingPhrases: PronunciationPhrasePoint[] = Array.from(
    phraseMap.entries()
  )
    .map(([targetMansaka, scores]) => {
      const s = computeDescriptiveStats(scores);
      return {
        targetMansaka,
        attempts: scores.length,
        meanAccuracy: s.mean ?? 0,
        minAccuracy: s.min ?? 0,
        maxAccuracy: s.max ?? 0,
        lowScoreCount: scores.filter((val) => val < 75).length,
      };
    })
    .sort((a, b) => {
      // Prioritize recurring phrases (2+ tries) ahead of single-attempt outliers
      const aRecurring = a.attempts >= 2 ? 0 : 1;
      const bRecurring = b.attempts >= 2 ? 0 : 1;
      if (aRecurring !== bRecurring) return aRecurring - bRecurring;
      if (a.meanAccuracy !== b.meanAccuracy) return a.meanAccuracy - b.meanAccuracy;
      return b.attempts - a.attempts;
    })
    .slice(0, 8);

  const pronunciationAnalytics: PronunciationAnalyticsSummary = {
    configuredAlgorithm,
    stats: pronStats,
    passRatePct:
      pronScores.length > 0 ? Math.round((pronPassCount / pronScores.length) * 100) : 0,
    accuracyBands: buildScoreBands(pronScores, [
      { label: 'Needs Practice', range: '0–49%', min: 0, max: 49.99, color: '#C42B2B' },
      { label: 'Fair', range: '50–74%', min: 50, max: 74.99, color: '#C84E1A' },
      { label: 'Good', range: '75–89%', min: 75, max: 89.99, color: '#D4A000' },
      { label: 'Native-Like', range: '90–100%', min: 90, max: 100, color: '#227B3B' },
    ]),
    byAlgorithm,
    challengingPhrases,
  };

  // Unit-level progression
  const unitMetrics: UnitAnalyticsPoint[] = sortedUnits.map((unit) => {
    const unitLessons = allSortedLessons.filter((l) => l.unitId === unit.unitId);
    const unitLessonIds = new Set(unitLessons.map((l) => l.lessonId));

    let completions = 0;
    let attempts = 0;
    let subPerfect = 0;
    let starSum = 0;

    for (const prog of scopedProgressList) {
      for (const lid of unitLessonIds) {
        const completed = prog.completedLessonIds.includes(lid);
        const starVal = prog.lessonStars[lid];
        const hasStars = typeof starVal === 'number' && Number.isFinite(starVal);
        if (completed) completions += 1;
        if (hasStars || completed) {
          const effectiveStars = hasStars ? Math.min(3, Math.max(0, starVal)) : 3;
          attempts += 1;
          starSum += effectiveStars;
          if (effectiveStars < 3) subPerfect += 1;
        }
      }
    }

    const possible = unitLessons.length * denomLearners;
    const completionRate = possible > 0 ? Math.round((completions / possible) * 100) : 0;
    const masteryRate =
      attempts > 0 ? Math.round((starSum / (attempts * 3)) * 100) : 0;
    const errorRate =
      attempts > 0 ? Math.round((subPerfect / attempts) * 100) : 0;

    return {
      unitId: unit.unitId,
      shortLabel: `Unit ${unit.unitNumber}`,
      unitNumber: unit.unitNumber,
      title: unit.title,
      lessonCount: unitLessons.length,
      completionRate,
      masteryRate,
      errorRate,
      attemptsCount: attempts,
    };
  });

  // Rank common error & struggle hotspots
  const commonErrorLessons = [...lessonMetrics]
    .filter((m) => m.subPerfectAttempts > 0 || m.stalledLearners > 0)
    .sort((a, b) => {
      if (b.errorRate !== a.errorRate) return b.errorRate - a.errorRate;
      if (b.starDeficitRate !== a.starDeficitRate) {
        return b.starDeficitRate - a.starDeficitRate;
      }
      return b.stalledLearners - a.stalledLearners;
    })
    .slice(0, 8);

  // Activity format attribution: prefer direct quiz attempt logs with activityType/activityId;
  // otherwise deduplicate activity formats per lesson when attributing lesson star deficits.
  const lessonMetricMap = new Map(lessonMetrics.map((m) => [m.lessonId, m]));
  const activityById = new Map(db.learning_activities.map((a) => [a.activityId, a]));
  const formatAgg = new Map<
    ActivityType,
    { activityCount: number; impactedAttempts: number; starLoss: number }
  >(
    ACTIVITY_TYPES.map((t) => [
      t.value,
      { activityCount: 0, impactedAttempts: 0, starLoss: 0 },
    ])
  );

  const seenLessonTypes = new Map<string, Set<ActivityType>>();
  for (const act of db.learning_activities) {
    if (!scopedLessonIdSet.has(act.lessonId)) continue;
    const agg = formatAgg.get(act.type);
    if (!agg) continue;
    agg.activityCount += 1;
    let typeSet = seenLessonTypes.get(act.lessonId);
    if (!typeSet) {
      typeSet = new Set<ActivityType>();
      seenLessonTypes.set(act.lessonId, typeSet);
    }
    typeSet.add(act.type);
  }

  const typedQuizErrors = scopedQuizAttempts
    .map((qa) => {
      const resolvedType =
        qa.activityType ?? (qa.activityId ? activityById.get(qa.activityId)?.type : undefined);
      return resolvedType ? { ...qa, resolvedType } : null;
    })
    .filter(
      (qa): qa is QuizAttemptRecord & { resolvedType: ActivityType } =>
        Boolean(qa) && (!qa!.passed || qa!.scorePercentage < 100)
    );

  const activityFormatAttributionSource: 'quiz_attempts' | 'lesson_stars' =
    typedQuizErrors.length > 0 ? 'quiz_attempts' : 'lesson_stars';

  if (typedQuizErrors.length > 0) {
    for (const qa of typedQuizErrors) {
      const agg = formatAgg.get(qa.resolvedType);
      if (!agg) continue;
      agg.impactedAttempts += 1;
      agg.starLoss += Number(
        Math.min(3, Math.max(0, (100 - qa.scorePercentage) / 33.33)).toFixed(2)
      );
    }
  } else {
    for (const [lid, types] of seenLessonTypes.entries()) {
      const lm = lessonMetricMap.get(lid);
      if (!lm || lm.subPerfectAttempts <= 0 || types.size === 0) continue;
      const avgStarDeficit = lm.avgStars !== null ? Math.max(0, 3 - lm.avgStars) : 0;
      const shareFactor = 1 / types.size;
      for (const t of types) {
        const agg = formatAgg.get(t);
        if (!agg) continue;
        agg.impactedAttempts += Number((lm.subPerfectAttempts * shareFactor).toFixed(2));
        agg.starLoss += Number((avgStarDeficit * lm.attempts * shareFactor).toFixed(2));
      }
    }
  }

  const totalImpactedSum = Array.from(formatAgg.values()).reduce(
    (sum, item) => sum + item.impactedAttempts,
    0
  );

  const activityFormatErrors: ActivityFormatErrorPoint[] = ACTIVITY_TYPES.map(
    ({ value, label }) => {
      const agg = formatAgg.get(value) ?? {
        activityCount: 0,
        impactedAttempts: 0,
        starLoss: 0,
      };
      return {
        type: value,
        label,
        shortLabel: ACTIVITY_FORMAT_SHORT_LABELS[value],
        activityCount: agg.activityCount,
        impactedAttempts: Math.round(agg.impactedAttempts),
        starLoss: Number(agg.starLoss.toFixed(1)),
        errorSharePct:
          totalImpactedSum > 0
            ? Math.round((agg.impactedAttempts / totalImpactedSum) * 100)
            : 0,
        color: ACTIVITY_FORMAT_COLORS[value],
      };
    }
  ).sort((a, b) => b.impactedAttempts - a.impactedAttempts);

  const isUnitScoped = unitId !== 'all';
  const learnerRows: ScopedLearnerRow[] = scopedIds
    .map((userId) => {
      const user = usersById.get(userId);
      const prog = progressById.get(userId);
      const starEntries = prog
        ? Object.entries(prog.lessonStars)
            .filter(([lid]) => !isUnitScoped || scopedLessonIdSet.has(lid))
            .map(([, stars]) => stars)
        : [];
      const avgStars =
        starEntries.length > 0
          ? round2(
              starEntries.reduce((s, v) => s + v, 0) / starEntries.length
            )
          : null;
      const subPerfectCount = starEntries.filter((s) => s < 3).length;
      const completedLessons = prog
        ? isUnitScoped
          ? prog.completedLessonIds.filter((lid) => scopedLessonIdSet.has(lid)).length
          : prog.totalLessonsCompleted
        : 0;
      const mastery = prog
        ? isUnitScoped
          ? scopedLessons.length > 0
            ? Math.min(100, Math.round((completedLessons / scopedLessons.length) * 100))
            : 0
          : Math.min(100, Math.max(0, prog.overallMasteryPercentage))
        : 0;
      const unitTitle =
        (user?.currentUnitId && unitById.get(user.currentUnitId)?.title) || 'Unassigned';
      const lessonTitle =
        (user?.currentLessonId && lessonById.get(user.currentLessonId)?.title) || '—';

      return {
        userId,
        name: user?.name || 'Unnamed Learner',
        email: user?.email || '—',
        level: user?.level ?? 1,
        totalXp: user?.totalXp ?? 0,
        streakDays: user?.streakDays ?? 0,
        currentUnitTitle: unitTitle,
        currentLessonTitle: lessonTitle,
        completedLessons,
        overallMasteryPercentage: mastery,
        avgStars,
        subPerfectCount,
        tier: getMasteryTier(mastery),
        hasProgress: Boolean(prog),
      };
    })
    .sort((a, b) => a.overallMasteryPercentage - b.overallMasteryPercentage);

  return {
    scopedLearnerCount: scopedIds.length,
    progressRecordCount: scopedProgressList.length,
    scopedLessonCount: scopedLessons.length,
    avgMasteryPct,
    masteredLearnerCount,
    overallCompletionRatePct,
    totalLessonCompletions,
    totalAttemptedLessons,
    subPerfectAttempts,
    errorRatePct,
    meanStars,
    stalledLearnerCount,
    progressStats,
    completedLessonsStats,
    lessonStarsStats,
    quizPerformance,
    xpAnalytics,
    pronunciationAnalytics,
    masteryDistribution,
    unitMetrics,
    lessonMetrics,
    commonErrorLessons,
    activityFormatErrors,
    activityFormatAttributionSource,
    learnerRows,
  };
}
