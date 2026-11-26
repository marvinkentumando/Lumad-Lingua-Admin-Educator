import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatAudioDuration,
  formatFileSize,
  getArchivedAssetPath,
  getAudioFolderLabel,
  getAudioFolderPath,
  getRestoredAssetPath,
  isArchivedAssetPath,
  normalizeVocabularyAudioRefs,
  syncVocabularyPrimaryAudio,
  toAudioMetadataDocId,
  toSupabaseObjectKey,
} from '../src/lib/audioHelpers.ts';
import { parseCsvMatrix, parseVocabularyCsv } from '../src/lib/csvVocabulary.ts';
import {
  buildLearningAnalytics,
  computeDescriptiveStats,
  computePearsonCorrelation,
} from '../src/lib/learningAnalytics.ts';
import { classifyLanguage } from '../src/lib/mansakaClassifier.ts';
import { resolveSupabaseAudioUrl } from '../src/lib/supabaseStorage.ts';
import {
  calculateModelEvaluation,
  classifySentimentText,
  DEFAULT_MANSAKA_BENCHMARKS,
  formatAlgorithmName,
  matchesAlgorithm,
} from '../src/lib/sentimentEvaluation.ts';
import type { LumadDatabase } from '../src/types/lumad.ts';

test('classifyLanguage classifies pure Mansaka, Mixed Mansaka, and rejects non-Mansaka', () => {
  const pure = classifyLanguage('Madyaw na allaw kanmo lomon');
  assert.equal(pure.isAccepted, true);
  assert.equal(pure.language, 'Mansaka');
  assert.ok(pure.mansakaWordsFound.includes('madyaw'));
  assert.equal(pure.externalWordsFound.length, 0);

  const mixed = classifyLanguage('Madyaw good morning everyone sa bukid');
  assert.equal(mixed.isAccepted, true);
  assert.equal(mixed.language, 'Mixed Mansaka');
  assert.ok(mixed.mansakaWordsFound.includes('madyaw'));
  assert.ok(mixed.externalWordsFound.includes('good'));

  const yagaVerb = classifyLanguage('Yagapanaw si ama');
  assert.equal(yagaVerb.isAccepted, true);
  assert.ok(yagaVerb.mansakaWordsFound.includes('yagapanaw'));

  const rejected = classifyLanguage('This is a purely English sentence without indigenous terms.');
  assert.equal(rejected.isAccepted, false);
  assert.equal(rejected.language, 'Rejected');

  const empty = classifyLanguage('   ');
  assert.equal(empty.isAccepted, false);
  assert.equal(empty.language, 'Rejected');
});

test('parseCsvMatrix and parseVocabularyCsv handle quoted fields, BOM, multiple examples, and duplicate IDs', () => {
  const csvWithBom = [
    '\uFEFFwordId,headword,translation,partOfSpeech,exampleSentenceMansaka,exampleSentenceEnglish,audioUrl,notes',
    'word_saramat,"Saramat","Thank you, friend",Interjection,"Saramat kanmo. | Madakel na salamat.","Thank you. | Thank you very much.",audio/dataset/saramat/saramat_1.wav,"Polite ""greeting"""',
    ',Ama,Father,Noun,"Si ama yagapanaw.","Father is walking.",audio/dataset/ama/ama_1.wav,',
    'word_saramat,Duplicate,DupMeaning,Noun,,,,',
  ].join('\n');

  const matrix = parseCsvMatrix(csvWithBom);
  assert.equal(matrix.length, 4);
  assert.equal(matrix[1][2], 'Thank you, friend');
  assert.equal(matrix[1][7], 'Polite "greeting"');

  const parsed = parseVocabularyCsv(csvWithBom, new Set(['word_ama']));
  assert.equal(parsed.missingRequiredColumns.length, 0);
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.validRows.length, 2);
  assert.equal(parsed.invalidCount, 1);

  const first = parsed.validRows[0].entry;
  assert.equal(first.wordId, 'word_saramat');
  assert.equal(first.examples?.length, 2);
  assert.equal(first.exampleSentenceMansaka, 'Saramat kanmo.');
  assert.equal(first.exampleSentenceEnglish, 'Thank you.');

  const auto = parsed.validRows[1].entry;
  assert.equal(auto.wordId, 'word_ama_2');
});

test('resolveSupabaseAudioUrl resolves bucket prefixes and preserves full URLs', () => {
  assert.equal(resolveSupabaseAudioUrl(''), '');
  assert.equal(
    resolveSupabaseAudioUrl('https://cdn.example.com/audio/saramat.mp3'),
    'https://cdn.example.com/audio/saramat.mp3'
  );
  assert.equal(
    resolveSupabaseAudioUrl('audio/dataset/ama/ama_1.wav'),
    'https://ovdwgowtnlujnbcyldkk.supabase.co/storage/v1/object/public/audio/dataset/ama/ama_1.wav'
  );
  assert.equal(
    resolveSupabaseAudioUrl('/dataset/ama/ama_1.wav'),
    'https://ovdwgowtnlujnbcyldkk.supabase.co/storage/v1/object/public/audio/dataset/ama/ama_1.wav'
  );
});

test('computeDescriptiveStats and computePearsonCorrelation calculate exact central tendency, dispersion, and correlation', () => {
  const stats = computeDescriptiveStats([10, 20, 30, 40, 50]);
  assert.equal(stats.count, 5);
  assert.equal(stats.sum, 150);
  assert.equal(stats.mean, 30);
  assert.equal(stats.median, 30);
  assert.equal(stats.min, 10);
  assert.equal(stats.max, 50);
  assert.equal(stats.q1, 20);
  assert.equal(stats.q3, 40);
  assert.equal(stats.iqr, 20);
  assert.equal(stats.stdDev, 15.81);

  const empty = computeDescriptiveStats([]);
  assert.equal(empty.count, 0);
  assert.equal(empty.mean, null);

  assert.equal(computePearsonCorrelation([100, 200, 300], [20, 40, 60]), 1);
  assert.equal(computePearsonCorrelation([100, 200], [20, 40]), null);
});

test('buildLearningAnalytics computes mastery, quiz performance, XP correlation, and pronunciation accuracy', () => {
  const sampleDb: LumadDatabase = {
    users: [
      {
        userId: 'u1',
        name: 'Aira',
        email: 'aira@example.com',
        totalXp: 350,
        level: 3,
        streakDays: 5,
        currentUnitId: 'unit_1',
        currentLessonId: 'lesson_2',
      },
      {
        userId: 'u2',
        name: 'Bong',
        email: 'bong@example.com',
        totalXp: 120,
        level: 1,
        streakDays: 0,
        currentUnitId: 'unit_1',
        currentLessonId: 'lesson_2',
      },
      {
        userId: 'u3',
        name: 'Cara',
        email: 'cara@example.com',
        totalXp: 900,
        level: 5,
        streakDays: 12,
        currentUnitId: 'unit_1',
        currentLessonId: 'lesson_2',
      },
    ],
    learning_units: [
      {
        unitId: 'unit_1',
        unitNumber: 1,
        title: 'Greetings',
        description: '',
        category: 'Basics',
        isUnlocked: true,
      },
    ],
    lessons: [
      {
        lessonId: 'lesson_1',
        unitId: 'unit_1',
        title: 'Hello & Thank You',
        description: '',
        lessonOrder: 1,
        xpReward: 20,
      },
      {
        lessonId: 'lesson_2',
        unitId: 'unit_1',
        title: 'Family Terms',
        description: '',
        lessonOrder: 2,
        xpReward: 25,
      },
    ],
    learning_activities: [
      {
        activityId: 'act_1',
        lessonId: 'lesson_2',
        type: 'pronunciationPractice',
        questionText: 'Say Ama',
        options: [],
        correctOptionIndex: 0,
        correctArrangement: [],
        targetMansaka: 'Ama',
        audioAssetPath: '',
        xpReward: 10,
      },
    ],
    vocabulary: [],
    achievements: [],
    user_progress: [
      {
        userId: 'u1',
        lessonStars: { lesson_1: 3, lesson_2: 2 },
        completedLessonIds: ['lesson_1', 'lesson_2'],
        totalLessonsCompleted: 2,
        overallMasteryPercentage: 84,
      },
      {
        userId: 'u2',
        lessonStars: { lesson_1: 3, lesson_2: 1 },
        completedLessonIds: ['lesson_1'],
        totalLessonsCompleted: 1,
        overallMasteryPercentage: 30,
      },
      {
        userId: 'u3',
        lessonStars: { lesson_1: 3, lesson_2: 3 },
        completedLessonIds: ['lesson_1', 'lesson_2'],
        totalLessonsCompleted: 2,
        overallMasteryPercentage: 95,
      },
    ],
    classrooms: [
      {
        classId: 'c1',
        name: 'Section Mabuhay',
        schoolOrCenter: 'Tagum Center',
        joinCode: 'ABC123',
        educatorEmail: 'teacher@example.com',
        studentIds: ['u2'],
        assignedUnitIds: ['unit_1'],
      },
    ],
  };

  const full = buildLearningAnalytics(sampleDb, {
    quizAttempts: [
      {
        attemptId: 'q1',
        userId: 'u1',
        lessonId: 'lesson_2',
        scorePercentage: 80,
        correctCount: 4,
        totalQuestions: 5,
        xpEarned: 20,
        passed: true,
        createdAt: '2026-11-25T00:00:00Z',
      },
      {
        attemptId: 'q2',
        userId: 'u2',
        lessonId: 'lesson_2',
        scorePercentage: 40,
        correctCount: 2,
        totalQuestions: 5,
        xpEarned: 10,
        passed: false,
        createdAt: '2026-11-25T00:00:00Z',
      },
    ],
    pronunciationAttempts: [
      {
        attemptId: 'p1',
        userId: 'u1',
        lessonId: 'lesson_2',
        targetMansaka: 'Ama',
        accuracyScore: 88,
        algorithm: 'dtw_hmm',
        createdAt: '2026-11-25T00:00:00Z',
      },
      {
        attemptId: 'p2',
        userId: 'u2',
        lessonId: 'lesson_2',
        targetMansaka: 'Ama',
        accuracyScore: 62,
        algorithm: 'dtw_only',
        createdAt: '2026-11-25T00:00:00Z',
      },
    ],
    configuredAlgorithm: 'dtw_hmm',
  });

  assert.equal(full.progressStats.mean, 69.67);
  assert.equal(full.progressStats.median, 84);
  assert.equal(full.masteredLearnerCount, 2);
  assert.equal(full.overallCompletionRatePct, 83);
  assert.equal(full.quizPerformance.source, 'quiz_attempts');
  assert.equal(full.quizPerformance.stats.mean, 60);
  assert.equal(full.quizPerformance.passRatePct, 50);
  assert.equal(full.xpAnalytics.stats.sum, 1370);
  assert.equal(full.xpAnalytics.stats.median, 350);
  assert.ok((full.xpAnalytics.pearsonR ?? 0) > 0.5);
  assert.equal(full.pronunciationAnalytics.stats.mean, 75);
  assert.equal(full.pronunciationAnalytics.passRatePct, 50);
  assert.equal(full.pronunciationAnalytics.byAlgorithm.length, 2);
  assert.equal(full.pronunciationAnalytics.challengingPhrases[0]?.targetMansaka, 'Ama');

  const scoped = buildLearningAnalytics(sampleDb, { classroomId: 'c1' });
  assert.equal(scoped.progressRecordCount, 1);
  assert.equal(scoped.avgMasteryPct, 30);
  assert.equal(scoped.quizPerformance.source, 'lesson_stars');
});

test('audioHelpers handle Supabase object keys, archive/restore paths, formatting, and multi-recording normalization', () => {
  assert.equal(toSupabaseObjectKey('audio/dataset/ama/ama_1.wav'), 'dataset/ama/ama_1.wav');
  assert.equal(toSupabaseObjectKey('/dataset/ama/ama_1.wav'), 'dataset/ama/ama_1.wav');

  const archived = getArchivedAssetPath('audio/dataset/ama/ama_1.wav');
  assert.equal(archived, 'audio/archived/dataset/ama/ama_1.wav');
  assert.equal(isArchivedAssetPath(archived), true);
  assert.equal(getArchivedAssetPath(archived), archived);

  const restored = getRestoredAssetPath(archived);
  assert.equal(restored, 'audio/dataset/ama/ama_1.wav');
  assert.equal(isArchivedAssetPath(restored), false);

  const docIdA = toAudioMetadataDocId('audio/dataset/ama/ama_1.wav');
  const docIdB = toAudioMetadataDocId('audio/dataset/ama/ama_2.wav');
  assert.ok(docIdA.startsWith('rec_'));
  assert.equal(docIdA.includes('/'), false);
  assert.notEqual(docIdA, docIdB);

  assert.equal(formatAudioDuration(2.45), '2.5s');
  assert.equal(formatAudioDuration(75), '1:15');
  assert.equal(formatAudioDuration(undefined), '—');
  assert.equal(formatFileSize(1536), '1.5 KB');
  assert.equal(formatFileSize(2 * 1024 * 1024), '2.00 MB');

  assert.equal(getAudioFolderPath('audio/dataset/ama/ama_1.wav'), 'dataset/ama');
  assert.equal(getAudioFolderPath('audio/greetings/unit_1/hi.wav'), 'greetings/unit_1');
  assert.equal(getAudioFolderPath('audio/archived/dataset/ama/ama_1.wav'), 'dataset/ama');
  assert.equal(getAudioFolderPath('audio/hello.wav'), 'Root');
  assert.equal(getAudioFolderLabel('audio/dataset/ama/ama_1.wav'), 'ama');
  assert.equal(getAudioFolderLabel('audio/greetings/unit_1/hi.wav'), 'greetings / unit 1');

  const refs = normalizeVocabularyAudioRefs(
    [
      { path: 'audio/dataset/ama/ama_2.wav', speakerName: 'Bae Evelyn', dialect: 'Maragusan' },
      { path: 'audio/dataset/ama/ama_1.wav' },
      { path: 'audio/dataset/ama/ama_2.wav', durationSeconds: 2.3 },
    ],
    'audio/dataset/ama/ama_1.wav'
  );
  assert.equal(refs.length, 2);
  assert.equal(refs[0].path, 'audio/dataset/ama/ama_1.wav');
  assert.equal(refs[0].isPrimary, true);
  assert.equal(refs[1].path, 'audio/dataset/ama/ama_2.wav');
  assert.equal(refs[1].speakerName, 'Bae Evelyn');
  assert.equal(refs[1].durationSeconds, 2.3);
  assert.equal(refs[1].isPrimary, false);

  const promoted = syncVocabularyPrimaryAudio(
    refs.map((r) => ({ ...r, isPrimary: r.path === 'audio/dataset/ama/ama_2.wav' }))
  );
  assert.equal(promoted.audioUrl, 'audio/dataset/ama/ama_2.wav');
  assert.equal(promoted.audioRecordings[0].isPrimary, true);
});

test('calculateModelEvaluation evaluates Mansaka benchmark corpus with accuracy, precision, recall, and confusion matrix', () => {
  assert.equal(DEFAULT_MANSAKA_BENCHMARKS.length, 30);
  const positiveItems = DEFAULT_MANSAKA_BENCHMARKS.filter((i) => i.groundTruth === 'positive');
  const negativeItems = DEFAULT_MANSAKA_BENCHMARKS.filter((i) => i.groundTruth === 'negative');
  const neutralItems = DEFAULT_MANSAKA_BENCHMARKS.filter((i) => i.groundTruth === 'neutral');
  assert.equal(positiveItems.length, 10);
  assert.equal(negativeItems.length, 10);
  assert.equal(neutralItems.length, 10);

  const mockDataset = {
    datasetId: 'test_dataset',
    name: 'Test Lexicon',
    description: 'Test evaluation dictionary',
    keywordsPositive: ['madayaw', 'malipayon', 'maayad', 'saramat', 'kalipay', 'nalipay', 'maayo', 'matarong', 'makatabang'],
    keywordsNegative: ['masakit', 'madaot', 'marat', 'masubo', 'pait', 'kasakit', 'kalisdanan', 'makaluluoy', 'kalisud', 'samok', 'gikaguol'],
    keywordsNeutral: ['mipanaw', 'nagpundo', 'nianhi', 'gisulat', 'nagdala', 'tigum', 'eskwelahan', 'bodega'],
    isActive: true,
  };

  const evalResult = calculateModelEvaluation(DEFAULT_MANSAKA_BENCHMARKS, mockDataset, 'ensemble');
  assert.equal(evalResult.totalSamples, 30);
  assert.ok(evalResult.accuracy >= 0.8, 'Accuracy should be at least 80% on clean benchmark');
  assert.ok(evalResult.macroPrecision > 0.7);
  assert.ok(evalResult.macroRecall > 0.7);
  assert.ok(evalResult.macroF1 > 0.7);
  assert.ok(evalResult.weightedF1 > 0.7);

  // Confusion matrix consistency (each row must sum to class support of 10)
  const matrix = evalResult.confusionMatrix;
  assert.equal(matrix.positive.positive + matrix.positive.negative + matrix.positive.neutral, 10);
  assert.equal(matrix.negative.positive + matrix.negative.negative + matrix.negative.neutral, 10);
  assert.equal(matrix.neutral.positive + matrix.neutral.negative + matrix.neutral.neutral, 10);

  // Per-class metrics
  assert.equal(evalResult.perClass.positive.support, 10);
  assert.equal(evalResult.perClass.negative.support, 10);
  assert.equal(evalResult.perClass.neutral.support, 10);

  // Algorithm matching and formatting helpers
  assert.equal(formatAlgorithmName('ensemble'), 'Ensemble Model');
  assert.equal(formatAlgorithmName('naive_bayes'), 'Naive Bayes');
  assert.equal(formatAlgorithmName('svm'), 'SVM Classifier');
  assert.equal(formatAlgorithmName('bilstm'), 'BiLSTM Neural Net');

  assert.equal(matchesAlgorithm('ensemble', 'all'), true);
  assert.equal(matchesAlgorithm('svm', 'svm'), true);
  assert.equal(matchesAlgorithm('naive_bayes', 'ensemble'), false);
});

