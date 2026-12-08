import assert from 'node:assert/strict';
import test from 'node:test';
import { findBatchAudioMatches, normalizeWordToken } from '../src/lib/audioBatchMatch';
import {
  buildActivitiesCsv,
  buildLessonsCsv,
  buildUnitsCsv,
} from '../src/lib/curriculumCsvExport';
import {
  isCustomBenchmarkId,
  mergeCustomBenchmarks,
  parseCustomBenchmarks,
  removeCustomBenchmark,
  sanitizeCustomBenchmarkList,
  upsertCustomBenchmark,
} from '../src/lib/customBenchmarks';
import { analyzeCurriculumHealth } from '../src/lib/curriculumHealth';
import {
  mergePronunciationCalibrationMaps,
  sanitizePronunciationCalibrationMap,
} from '../src/lib/firestoreService';
import { buildLearningAnalytics } from '../src/lib/learningAnalytics';
import {
  buildPhraseAlgorithmMatrix,
  buildThresholdSensitivityCurve,
  computeCalibrationMetricsForSamples,
  evaluatePronunciationModels,
} from '../src/lib/pronunciationEvaluation';
import type {
  LearningActivity,
  LearningUnit,
  Lesson,
  LumadDatabase,
  PronunciationAttemptRecord,
  PronunciationCalibrationEntry,
  VocabularyEntry,
} from '../src/types/lumad';
import type { SupabaseAudioObject } from '../src/lib/supabaseClient';

test('normalizeWordToken strips extensions, prefixes, and counters', () => {
  assert.equal(normalizeWordToken('audio_Saramat_1.mp3'), 'saramat');
  assert.equal(normalizeWordToken('Maayad_na_Allaw.wav'), 'maayad na allaw');
  assert.equal(normalizeWordToken('ama (2).m4a'), 'ama');
});

test('findBatchAudioMatches links unlinked active clips and skips linked or archived clips', () => {
  const vocab: VocabularyEntry[] = [
    {
      wordId: 'w_ama',
      mansakaWord: 'Ama',
      englishTranslation: 'Father',
      partOfSpeech: 'Noun',
      category: 'Family',
      exampleSentenceMansaka: '',
      exampleSentenceEnglish: '',
      audioUrl: '',
    },
    {
      wordId: 'w_ina',
      mansakaWord: 'Ina',
      englishTranslation: 'Mother',
      partOfSpeech: 'Noun',
      category: 'Family',
      exampleSentenceMansaka: '',
      exampleSentenceEnglish: '',
      audioUrl: 'audio/dataset/ina/ina.mp3',
    },
  ];

  const recordings: SupabaseAudioObject[] = [
    {
      assetPath: 'audio/dataset/ama/ama_01.mp3',
      objectKey: 'dataset/ama/ama_01.mp3',
      fileName: 'ama_01.mp3',
      folder: 'ama',
      folderPath: 'dataset/ama',
      isArchived: false,
    },
    {
      assetPath: 'audio/dataset/ina/ina.mp3',
      objectKey: 'dataset/ina/ina.mp3',
      fileName: 'ina.mp3',
      folder: 'ina',
      folderPath: 'dataset/ina',
      isArchived: false,
    },
    {
      assetPath: 'audio/archived/ama_old.mp3',
      objectKey: 'archived/ama_old.mp3',
      fileName: 'ama_old.mp3',
      folder: 'archived',
      folderPath: 'Root',
      isArchived: true,
    },
  ];

  const wordLinks = new Map<string, Array<{ entry: VocabularyEntry; isPrimary: boolean }>>([
    ['audio/dataset/ina/ina.mp3', [{ entry: vocab[1], isPrimary: true }]],
  ]);

  const matches = findBatchAudioMatches(recordings, vocab, wordLinks, new Map());
  assert.equal(matches.length, 1);
  assert.equal(matches[0].recording.assetPath, 'audio/dataset/ama/ama_01.mp3');
  assert.equal(matches[0].vocabulary.wordId, 'w_ama');
});

test('analyzeCurriculumHealth detects empty units, empty lessons, missing audio, and broken links', () => {
  const db: LumadDatabase = {
    users: [],
    learning_units: [
      {
        unitId: 'u1',
        unitNumber: 1,
        title: 'Greetings',
        description: '',
        category: 'Foundations',
        isUnlocked: true,
      },
      {
        unitId: 'u2',
        unitNumber: 2,
        title: 'Empty Unit',
        description: '',
        category: 'Nature',
        isUnlocked: false,
      },
    ],
    lessons: [
      {
        lessonId: 'l1',
        unitId: 'u1',
        title: 'Lesson One',
        description: '',
        lessonOrder: 1,
        xpReward: 50,
        flashcards: [],
      },
    ],
    learning_activities: [
      {
        activityId: 'a1',
        lessonId: 'l_other',
        type: 'listeningExercise',
        questionText: 'Listen carefully',
        options: ['A', 'B'],
        correctOptionIndex: 0,
        correctArrangement: [],
        targetMansaka: 'Saramat',
        audioAssetPath: 'audio/dataset/missing.mp3',
        xpReward: 15,
      },
    ],
    vocabulary: [
      {
        wordId: 'w1',
        mansakaWord: 'Saramat',
        englishTranslation: 'Thank you',
        partOfSpeech: 'Interjection',
        category: 'Greetings',
        exampleSentenceMansaka: '',
        exampleSentenceEnglish: '',
        audioUrl: '',
      },
    ],
    user_progress: [],
    classrooms: [],
  };

  const report = analyzeCurriculumHealth(db, new Set(['audio/dataset/existing.mp3']));
  assert.equal(report.counts.emptyUnits, 1);
  assert.equal(report.counts.emptyLessons, 1);
  assert.equal(report.counts.missingFlashcards, 1);
  assert.equal(report.counts.vocabMissingAudio, 1);
  assert.equal(report.counts.brokenAudioLinks, 1);
});

test('curriculumCsvExport builds formula-safe CSV output for units, lessons, and activities', () => {
  const units: LearningUnit[] = [
    {
      unitId: 'unit_01',
      unitNumber: 1,
      title: '=Greetings',
      description: 'Daily polite expressions',
      category: 'Foundations',
      isUnlocked: true,
    },
  ];
  const lessons: Lesson[] = [
    {
      lessonId: 'lesson_01',
      unitId: 'unit_01',
      title: 'Maayad na Allaw',
      description: 'Saying hello',
      lessonOrder: 1,
      xpReward: 40,
      flashcards: [{ id: 'fc1', mansaka: 'Saramat', english: 'Thank you' }],
    },
  ];
  const activities: LearningActivity[] = [
    {
      activityId: 'act_01',
      lessonId: 'lesson_01',
      activityOrder: 1,
      type: 'multipleChoice',
      questionText: 'What does Saramat mean?',
      options: ['Hello', 'Thank you'],
      correctOptionIndex: 1,
      correctArrangement: [],
      targetMansaka: 'Saramat',
      audioAssetPath: '',
      xpReward: 15,
    },
    {
      activityId: 'act_02',
      lessonId: 'lesson_01',
      activityOrder: 2,
      type: 'wordArrangement',
      questionText: 'Arrange phrase',
      options: ['Maayad', 'na', 'allaw'],
      correctOptionIndex: 0,
      correctArrangement: ['Maayad', 'na', 'allaw'],
      targetMansaka: 'Maayad na allaw',
      audioAssetPath: '',
      xpReward: 20,
    },
  ];

  const unitMap = new Map(units.map((u) => [u.unitId, u]));
  const lessonMap = new Map(lessons.map((l) => [l.lessonId, l]));

  const unitsCsv = buildUnitsCsv(units, new Map([['unit_01', { lessons: 1, activities: 2 }]]));
  assert.ok(unitsCsv.includes('"\'=Greetings"'));
  assert.ok(unitsCsv.includes('"unit_01","1","\'=Greetings","Foundations","Daily polite expressions","true","1","2"'));

  const lessonsCsv = buildLessonsCsv(lessons, unitMap, new Map([['lesson_01', 2]]));
  assert.ok(lessonsCsv.includes('"lesson_01","unit_01","1","\'=Greetings","1","Maayad na Allaw","Saying hello","40","1","2"'));

  const activitiesCsv = buildActivitiesCsv(activities, lessonMap, unitMap);
  assert.ok(activitiesCsv.includes('"act_01","lesson_01","Maayad na Allaw","1","1","multipleChoice","What does Saramat mean?","Hello | Thank you","2","","Saramat","","15"'));
  assert.ok(activitiesCsv.includes('"act_02","lesson_01","Maayad na Allaw","1","2","wordArrangement","Arrange phrase","Maayad | na | allaw","","Maayad | na | allaw","Maayad na allaw","","20"'));
});

test('customBenchmarks helpers validate parsed JSON and support create, edit, and delete', () => {
  assert.equal(isCustomBenchmarkId('bm_custom_123'), true);
  assert.equal(isCustomBenchmarkId('bm_default_01'), false);

  const parsed = parseCustomBenchmarks(
    JSON.stringify([
      {
        id: 'bm_custom_1',
        text: 'Madyaw na allaw',
        translation: 'Good day',
        groundTruth: 'positive',
        dialect: 'Mansaka',
        domain: 'Community',
      },
      { id: 'bad', text: '   ', groundTruth: 'positive', dialect: 'Mansaka' },
      { id: 'bad2', text: 'Invalid polarity', groundTruth: 'unknown', dialect: 'Mansaka' },
    ])
  );
  assert.equal(parsed.length, 1);
  assert.deepEqual(parseCustomBenchmarks('{not-json'), []);

  // Create new custom benchmark
  const afterCreate = upsertCustomBenchmark(
    parsed,
    {
      text: 'Malipayon kami',
      translation: '',
      groundTruth: 'positive',
      dialect: 'Mixed Mansaka',
      domain: 'Everyday Life',
    },
    9999
  );
  assert.equal(afterCreate.length, 2);
  assert.equal(afterCreate[0].id, 'bm_custom_9999');
  assert.equal(afterCreate[0].translation, 'Malipayon kami');

  // Edit existing custom benchmark in place
  const afterEdit = upsertCustomBenchmark(afterCreate, {
    id: 'bm_custom_9999',
    text: 'Masubo kami koman',
    translation: 'We feel sad today',
    groundTruth: 'negative',
    dialect: 'Mansaka',
    domain: 'Community',
  });
  assert.equal(afterEdit.length, 2);
  assert.equal(afterEdit[0].groundTruth, 'negative');
  assert.equal(afterEdit[0].translation, 'We feel sad today');

  // Delete custom benchmark
  const afterDelete = removeCustomBenchmark(afterEdit, 'bm_custom_9999');
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete[0].id, 'bm_custom_1');
});

test('sanitizeCustomBenchmarkList and mergeCustomBenchmarks deduplicate and prefer newer edits', () => {
  const sanitized = sanitizeCustomBenchmarkList([
    {
      id: 'bm_custom_1',
      text: 'Madyaw na allaw',
      translation: '',
      groundTruth: 'positive',
      dialect: 'Mansaka',
      domain: 'InvalidDomain',
    },
    {
      id: 'bm_custom_1',
      text: 'Duplicate ID should be skipped',
      groundTruth: 'negative',
      dialect: 'Mansaka',
    },
  ]);

  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].translation, 'Madyaw na allaw');
  assert.equal(sanitized[0].domain, 'Community');
  assert.equal(sanitized[0].isCustom, true);

  const merged = mergeCustomBenchmarks(
    [
      {
        id: 'bm_custom_1',
        text: 'Cloud version older',
        translation: 'Cloud older',
        groundTruth: 'neutral',
        dialect: 'Mansaka',
        domain: 'Community',
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'bm_custom_2',
        text: 'Cloud only sentence',
        translation: 'Cloud only',
        groundTruth: 'positive',
        dialect: 'Mansaka',
        domain: 'Education',
      },
    ],
    [
      {
        id: 'bm_custom_1',
        text: 'Local edited newer',
        translation: 'Local newer',
        groundTruth: 'positive',
        dialect: 'Mixed Mansaka',
        domain: 'Community',
        updatedAt: '2026-12-02T10:00:00.000Z',
      },
      {
        id: 'bm_custom_3',
        text: 'Local offline addition',
        translation: 'Offline addition',
        groundTruth: 'negative',
        dialect: 'Mansaka',
        domain: 'Everyday Life',
      },
    ]
  );

  assert.equal(merged.length, 3);
  assert.equal(merged.find((m) => m.id === 'bm_custom_1')?.text, 'Local edited newer');
  assert.equal(merged.find((m) => m.id === 'bm_custom_2')?.text, 'Cloud only sentence');
  assert.equal(merged.find((m) => m.id === 'bm_custom_3')?.text, 'Local offline addition');
});

test('buildLearningAnalytics aligns zero-progress denominators, respects dateRangeApplied, weights phrases, and attributes activity format errors accurately', () => {
  const db: LumadDatabase = {
    users: [
      {
        userId: 'u_started',
        name: 'Started Learner',
        email: 'started@example.com',
        totalXp: 250,
        level: 3,
        streakDays: 4,
        currentUnitId: 'u1',
        currentLessonId: 'l1',
      },
      {
        userId: 'u_unstarted',
        name: 'New Learner',
        email: 'new@example.com',
        totalXp: 0,
        level: 1,
        streakDays: 0,
        currentUnitId: 'u1',
        currentLessonId: 'l1',
      },
    ],
    learning_units: [
      { unitId: 'u1', unitNumber: 1, title: 'Foundations', description: '', category: 'Basics', isUnlocked: true },
    ],
    lessons: [
      { lessonId: 'l1', unitId: 'u1', title: 'Greetings', description: '', lessonOrder: 1, xpReward: 20 },
    ],
    learning_activities: [
      {
        activityId: 'a1',
        lessonId: 'l1',
        type: 'multipleChoice',
        questionText: 'Q1',
        options: ['A', 'B'],
        correctOptionIndex: 0,
        correctArrangement: [],
        targetMansaka: 'Madyaw',
        audioAssetPath: '',
        xpReward: 10,
      },
      {
        activityId: 'a2',
        lessonId: 'l1',
        type: 'multipleChoice',
        questionText: 'Q2',
        options: ['A', 'B'],
        correctOptionIndex: 1,
        correctArrangement: [],
        targetMansaka: 'Saramat',
        audioAssetPath: '',
        xpReward: 10,
      },
      {
        activityId: 'a3',
        lessonId: 'l1',
        type: 'listeningExercise',
        questionText: 'Q3',
        options: ['A', 'B'],
        correctOptionIndex: 0,
        correctArrangement: [],
        targetMansaka: 'Ama',
        audioAssetPath: '',
        xpReward: 10,
      },
    ],
    vocabulary: [],
    user_progress: [
      {
        userId: 'u_started',
        lessonStars: { l1: 2 },
        completedLessonIds: ['l1'],
        totalLessonsCompleted: 1,
        overallMasteryPercentage: 82,
      },
    ],
    classrooms: [],
  };

  // When dateRangeApplied is true and quizAttempts is empty, do NOT fall back to all-time lessonStars
  const filteredEmpty = buildLearningAnalytics(db, {
    dateRangeApplied: true,
    quizAttempts: [],
    pronunciationAttempts: [
      // Single-attempt outlier (1 try @ 10%) vs recurring phrase (2 tries @ 45%)
      {
        attemptId: 'p_fluke',
        userId: 'u_started',
        targetMansaka: 'FlukePhrase',
        accuracyScore: 10,
        createdAt: '2026-12-01T00:00:00Z',
      },
      {
        attemptId: 'p_rec1',
        userId: 'u_started',
        targetMansaka: 'RecurringPhrase',
        accuracyScore: 40,
        createdAt: '2026-12-01T00:00:00Z',
      },
      {
        attemptId: 'p_rec2',
        userId: 'u_started',
        targetMansaka: 'RecurringPhrase',
        accuracyScore: 50,
        createdAt: '2026-12-02T00:00:00Z',
      },
    ],
  });

  assert.equal(filteredEmpty.quizPerformance.source, 'none');
  assert.equal(filteredEmpty.quizPerformance.stats.count, 0);

  // Numerator/denominator alignment across 2 scoped learners (1 completed / 2 learners = 50%)
  assert.equal(filteredEmpty.scopedLearnerCount, 2);
  assert.equal(filteredEmpty.progressRecordCount, 1);
  assert.equal(filteredEmpty.lessonMetrics[0].completions, 1);
  assert.equal(filteredEmpty.lessonMetrics[0].completionRate, 50);

  // Mastery distribution includes unstarted learner (needs_support = 1, mastered = 1)
  const needsSupportBucket = filteredEmpty.masteryDistribution.find((b) => b.key === 'needs_support');
  const masteredBucket = filteredEmpty.masteryDistribution.find((b) => b.key === 'mastered');
  assert.equal(needsSupportBucket?.count, 1);
  assert.equal(masteredBucket?.count, 1);

  const startedRow = filteredEmpty.learnerRows.find((r) => r.userId === 'u_started');
  const unstartedRow = filteredEmpty.learnerRows.find((r) => r.userId === 'u_unstarted');
  assert.equal(startedRow?.hasProgress, true);
  assert.equal(unstartedRow?.hasProgress, false);

  // Recurring pronunciation phrase ranks ahead of single-attempt fluke
  assert.equal(filteredEmpty.pronunciationAnalytics.challengingPhrases[0].targetMansaka, 'RecurringPhrase');
  assert.equal(filteredEmpty.pronunciationAnalytics.challengingPhrases[0].lowScoreCount, 2);

  // Lesson-level fallback deduplicates activity formats inside a lesson (50% multipleChoice, 50% listeningExercise)
  assert.equal(filteredEmpty.activityFormatAttributionSource, 'lesson_stars');
  const mcFallback = filteredEmpty.activityFormatErrors.find((f) => f.type === 'multipleChoice');
  const listFallback = filteredEmpty.activityFormatErrors.find((f) => f.type === 'listeningExercise');
  assert.equal(mcFallback?.errorSharePct, 50);
  assert.equal(listFallback?.errorSharePct, 50);

  // Direct quiz_attempts error attribution uses recorded activityType directly
  const withQuizLogs = buildLearningAnalytics(db, {
    quizAttempts: [
      {
        attemptId: 'q1',
        userId: 'u_started',
        lessonId: 'l1',
        activityId: 'a3',
        scorePercentage: 40,
        correctCount: 2,
        totalQuestions: 5,
        xpEarned: 10,
        passed: false,
        createdAt: '2026-12-02T00:00:00Z',
      },
    ],
  });
  assert.equal(withQuizLogs.activityFormatAttributionSource, 'quiz_attempts');
  const listDirect = withQuizLogs.activityFormatErrors.find((f) => f.type === 'listeningExercise');
  assert.equal(listDirect?.errorSharePct, 100);
});

test('evaluatePronunciationModels computes per-algorithm stats, sensitivity curve, phrase matrix, and calibration confusion metrics', () => {
  const attempts: PronunciationAttemptRecord[] = [
    {
      attemptId: 'att_1',
      userId: 'u1',
      targetMansaka: 'Saramat',
      algorithm: 'dtw_hmm',
      accuracyScore: 92,
      durationMs: 1100,
      createdAt: '2026-12-01T10:00:00Z',
    },
    {
      attemptId: 'att_2',
      userId: 'u2',
      targetMansaka: 'Saramat',
      algorithm: 'dtw_hmm',
      accuracyScore: 68,
      durationMs: 1300,
      createdAt: '2026-12-01T10:05:00Z',
    },
    {
      attemptId: 'att_3',
      userId: 'u1',
      targetMansaka: 'Saramat',
      algorithm: 'dtw_only',
      accuracyScore: 80,
      durationMs: 700,
      createdAt: '2026-12-01T10:10:00Z',
    },
    {
      attemptId: 'att_4',
      userId: 'u2',
      targetMansaka: 'Madyaw',
      algorithm: 'hmm_only',
      accuracyScore: 60,
      durationMs: 850,
      createdAt: '2026-12-01T10:15:00Z',
    },
  ];

  const calibrationEntries: Record<string, PronunciationCalibrationEntry> = {
    att_1: {
      attemptId: 'att_1',
      targetMansaka: 'Saramat',
      algorithm: 'dtw_hmm',
      modelScore: 92,
      expectedPass: true,
      humanScore: 90,
      updatedAt: '2026-12-02T00:00:00Z',
    },
    att_2: {
      attemptId: 'att_2',
      targetMansaka: 'Saramat',
      algorithm: 'dtw_hmm',
      modelScore: 68,
      expectedPass: true, // FN at threshold 75
      humanScore: 78,
      updatedAt: '2026-12-02T00:00:00Z',
    },
    att_3: {
      attemptId: 'att_3',
      targetMansaka: 'Saramat',
      algorithm: 'dtw_only',
      modelScore: 80,
      expectedPass: false, // FP at threshold 75
      humanScore: 60,
      updatedAt: '2026-12-02T00:00:00Z',
    },
    att_4: {
      attemptId: 'att_4',
      targetMansaka: 'Madyaw',
      algorithm: 'hmm_only',
      modelScore: 60,
      expectedPass: false, // TN at threshold 75
      humanScore: 55,
      updatedAt: '2026-12-02T00:00:00Z',
    },
  };

  const report = evaluatePronunciationModels(attempts, calibrationEntries, {
    passThreshold: 75,
    configuredAlgorithm: 'dtw_hmm',
  });

  const dtwHmm = report.models.find((m) => m.algorithm === 'dtw_hmm');
  const dtwOnly = report.models.find((m) => m.algorithm === 'dtw_only');
  const hmmOnly = report.models.find((m) => m.algorithm === 'hmm_only');
  assert.equal(dtwHmm?.attempts, 2);
  assert.equal(dtwHmm?.scoreStats.mean, 80);
  assert.equal(dtwHmm?.passRatePct, 50);
  assert.equal(dtwHmm?.latencyStats.mean, 1200);
  assert.equal(dtwOnly?.passRatePct, 100);
  assert.equal(hmmOnly?.passRatePct, 0);

  // Sensitivity curve at 65% vs 85%
  const curve = buildThresholdSensitivityCurve(attempts, 'dtw_hmm', [65, 85]);
  assert.equal(curve[0].dtw_hmm, 100); // 92 and 68 both >= 65
  assert.equal(curve[1].dtw_hmm, 50); // only 92 >= 85
  assert.equal(curve[0].hmm_only, 0);

  // Phrase matrix puts Saramat first because it spans 2 models (dtw_hmm mean=80, dtw_only=80)
  const matrix = buildPhraseAlgorithmMatrix(attempts, 'dtw_hmm');
  assert.equal(matrix[0].targetMansaka, 'Saramat');
  assert.equal(matrix[0].dtwHmmCount, 2);
  assert.equal(matrix[0].dtwOnlyMean, 80);
  assert.equal(matrix[0].crossModelSpread, 0);

  // Calibration metrics at threshold 75: TP=1 (att_1), FN=1 (att_2), FP=1 (att_3), TN=1 (att_4)
  assert.equal(report.calibrationOverall.sampleCount, 4);
  assert.equal(report.calibrationOverall.tp, 1);
  assert.equal(report.calibrationOverall.fp, 1);
  assert.equal(report.calibrationOverall.tn, 1);
  assert.equal(report.calibrationOverall.fn, 1);
  assert.equal(report.calibrationOverall.accuracyPct, 50);
  assert.equal(report.calibrationOverall.precisionPct, 50);
  assert.equal(report.calibrationOverall.recallPct, 50);
  assert.equal(report.calibrationOverall.falseAcceptRatePct, 50);
  assert.equal(report.calibrationOverall.falseRejectRatePct, 50);
  assert.equal(report.calibrationOverall.maeHumanScore, 9.3); // (2 + 10 + 20 + 5) / 4 = 9.25 -> 9.3

  // Standalone calibration metric edge case (0 samples)
  const emptyCal = computeCalibrationMetricsForSamples([], 75);
  assert.equal(emptyCal.sampleCount, 0);
  assert.equal(emptyCal.maeHumanScore, null);
});

test('sanitizePronunciationCalibrationMap and mergePronunciationCalibrationMaps preserve newer timestamps and clamp scores', () => {
  const sanitized = sanitizePronunciationCalibrationMap({
    att_bad: { expectedPass: 'yes' }, // invalid -> dropped
    att_ok: {
      attemptId: 'att_ok',
      targetMansaka: 'Maayad',
      algorithm: 'dtw_hmm',
      modelScore: 120,
      expectedPass: true,
      humanScore: 87.6,
      reviewerNote: '  Clear vowels  ',
      updatedAt: '2026-12-03T00:00:00Z',
    },
  });

  assert.equal(Object.keys(sanitized).length, 1);
  assert.equal(sanitized.att_ok.modelScore, 100);
  assert.equal(sanitized.att_ok.humanScore, 88);
  assert.equal(sanitized.att_ok.reviewerNote, 'Clear vowels');

  const merged = mergePronunciationCalibrationMaps(
    {
      att_ok: {
        ...sanitized.att_ok,
        expectedPass: false,
        updatedAt: '2026-12-01T00:00:00Z',
      },
    },
    sanitized
  );
  // Newer local timestamp overrides older remote entry
  assert.equal(merged.att_ok.expectedPass, true);
});




