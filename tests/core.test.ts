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
  countKeywordMatches,
  DEFAULT_MANSAKA_BENCHMARKS,
  formatAlgorithmName,
  matchesAlgorithm,
} from '../src/lib/sentimentEvaluation.ts';
import {
  IncrementalPostDeduplicator,
  normalizeApifyPostItem,
  runWithConcurrencyLimit,
} from '../src/lib/apifyPostHelpers.ts';
import { parseActivitiesCsv } from '../src/lib/csvActivities.ts';
import { sanitizeCsvCell, toCsvRow } from '../src/lib/csvExport.ts';
import { parseFlashcardsCsv } from '../src/lib/csvFlashcards.ts';
import { resolveLessonFlashcards } from '../src/lib/lessonFlashcards.ts';
import {
  buildAdminTempCredentialsEmail,
  buildPasswordResetEmail,
  buildVerificationEmail,
} from '../src/lib/emailTemplates.ts';
import { getRecentAuditLogs } from '../src/lib/auditHelpers.ts';
import type { AuditLogEntry, LumadDatabase } from '../src/types/lumad.ts';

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
  assert.equal(formatAlgorithmName('logistic_regression'), 'Logistic Regression');

  assert.equal(matchesAlgorithm('ensemble', 'all'), true);
  assert.equal(matchesAlgorithm('svm', 'svm'), true);
  assert.equal(matchesAlgorithm('logistic_regression', 'logistic_regression'), true);
  assert.equal(matchesAlgorithm('naive_bayes', 'ensemble'), false);
});

test('IncrementalPostDeduplicator and runWithConcurrencyLimit process large post batches with bounded memory and concurrency', async () => {
  const dedup = new IncrementalPostDeduplicator(3);
  const p1 = normalizeApifyPostItem(
    { id: 'post_1', text: 'Madyaw na allaw kanmo!', authorName: 'Aira', time: '2026-11-26T10:00:00Z' },
    0,
    'ds_1'
  );
  const p1Dup = normalizeApifyPostItem(
    { id: 'post_1', text: 'Madyaw na allaw kanmo!', authorName: 'Aira', time: '2026-11-26T10:00:00Z' },
    1,
    'ds_2'
  );
  const p2 = normalizeApifyPostItem(
    { text: 'Saramat kanmo lomon', authorName: 'Bong', time: '2026-11-27T08:00:00Z', url: 'https://fb.com/p2' },
    2,
    'ds_2'
  );
  const p2PermalinkDup = normalizeApifyPostItem(
    { text: 'Saramat kanmo lomon (repost)', authorName: 'Other', url: 'https://fb.com/p2' },
    3,
    'ds_2'
  );
  const p3 = normalizeApifyPostItem(
    { id: 'post_3', text: 'Yagapanaw si ama', authorName: 'Cara', time: '2026-11-25T12:00:00Z' },
    4,
    'ds_3'
  );
  const p4 = normalizeApifyPostItem(
    { id: 'post_4', text: 'Overflow post beyond limit', authorName: 'Dan', time: '2026-11-27T12:00:00Z' },
    5,
    'ds_3'
  );

  assert.ok(p1 && p1Dup && p2 && p2PermalinkDup && p3 && p4);
  const batch1 = dedup.addBatch([p1, p1Dup, p2]);
  assert.equal(batch1.length, 2);
  assert.equal(dedup.isFull, false);

  const batch2 = dedup.addBatch([p2PermalinkDup, p3, p4]);
  assert.equal(batch2.length, 1);
  assert.equal(dedup.isFull, true);
  assert.equal(dedup.truncated, true);

  const sorted = dedup.toSortedArray();
  assert.deepEqual(
    sorted.map((p) => p.author),
    ['Bong', 'Aira', 'Cara']
  );

  let active = 0;
  let peakActive = 0;
  const results = await runWithConcurrencyLimit([1, 2, 3, 4, 5, 6], 2, async (item) => {
    active += 1;
    peakActive = Math.max(peakActive, active);
    await new Promise((r) => setTimeout(r, 10));
    active -= 1;
    return item * 10;
  });

  assert.ok(peakActive <= 2, `Expected peak concurrency <= 2, got ${peakActive}`);
  assert.deepEqual(results, [10, 20, 30, 40, 50, 60]);
});

test('parseActivitiesCsv validates lesson mapping, 1-based options, and pronunciation requirements', () => {
  const lessons = [
    {
      lessonId: 'lesson_01',
      unitId: 'unit_01',
      title: 'Greetings & Respect',
      description: 'Polite phrases',
      lessonOrder: 1,
      xpReward: 20,
    },
  ];
  const csv = [
    'activityId,lesson,type,question,options,correctOption,correctArrangement,targetMansaka,xpReward',
    'act_1,Greetings & Respect,multipleChoice,"Meaning of Saramat?","Thank you | Goodbye",1,,,15',
    ',lesson_01,wordArrangement,"Arrange phrase:",,,"Maayad | na | allaw",,20',
    ',lesson_01,pronunciation,"Speak aloud:",,,,,"",25',
  ].join('\n');

  const result = parseActivitiesCsv(csv, new Set(), lessons);
  assert.equal(result.missingRequiredColumns.length, 0);
  assert.equal(result.rows.length, 3);
  assert.equal(result.validRows.length, 2);
  assert.equal(result.invalidCount, 1);

  assert.equal(result.validRows[0].entry.lessonId, 'lesson_01');
  assert.equal(result.validRows[0].entry.correctOptionIndex, 0);
  assert.deepEqual(result.validRows[1].entry.correctArrangement, ['Maayad', 'na', 'allaw']);
  assert.deepEqual(result.validRows[1].entry.options, ['Maayad', 'na', 'allaw']);
});

test('parseFlashcardsCsv and resolveLessonFlashcards enrich cards from dictionary entries', () => {
  const lessons = [
    {
      lessonId: 'lesson_01',
      unitId: 'unit_01',
      title: 'Family & Roots',
      description: 'Core family words',
      lessonOrder: 1,
      xpReward: 20,
      flashcards: [
        {
          id: 'fc_existing',
          mansaka: 'Ama',
          english: 'Father',
          vocabularyWordId: 'word_ama',
        },
      ],
    },
  ];
  const vocab = [
    {
      wordId: 'word_ama',
      mansakaWord: 'Ama',
      englishTranslation: 'Father',
      pronunciation: 'a-ma',
      partOfSpeech: 'Noun',
      category: 'Family',
      exampleSentenceMansaka: 'Si ama yagapanaw.',
      exampleSentenceEnglish: 'Father is walking.',
      audioUrl: 'audio/dataset/ama/ama_1.wav',
    },
    {
      wordId: 'word_ina',
      mansakaWord: 'Ina',
      englishTranslation: 'Mother',
      pronunciation: 'i-na',
      partOfSpeech: 'Noun',
      category: 'Family',
      exampleSentenceMansaka: 'Si ina madyaw.',
      exampleSentenceEnglish: 'Mother is kind.',
      audioUrl: 'audio/dataset/ina/ina_1.wav',
    },
  ];

  const csv = [
    'lessonId,mansaka,english',
    'lesson_01,Ina,Mother',
    'lesson_01,Ama,Father',
  ].join('\n');

  const parsed = parseFlashcardsCsv(csv, lessons, { vocabulary: vocab });
  assert.equal(parsed.validRows.length, 2);
  assert.equal(parsed.validRows[0].card.vocabularyWordId, 'word_ina');
  assert.equal(parsed.validRows[0].card.audioPath, 'audio/dataset/ina/ina_1.wav');
  assert.equal(parsed.validRows[0].isDuplicateInTargetDeck, false);
  assert.equal(parsed.validRows[1].isDuplicateInTargetDeck, true);

  const resolved = resolveLessonFlashcards(lessons[0], undefined, [], vocab);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].source, 'curated');
  assert.equal(resolved[0].audioPath, 'audio/dataset/ama/ama_1.wav');
  assert.equal(resolved[0].exampleMansaka, 'Si ama yagapanaw.');
});

test('sanitizeCsvCell and toCsvRow neutralize spreadsheet formula prefixes while preserving numbers', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(sanitizeCsvCell('+1+1'), '"\'+1+1"');
  assert.equal(sanitizeCsvCell('-5'), '"\'-5"');
  assert.equal(sanitizeCsvCell('@SUM(A1:A2)'), '"\'@SUM(A1:A2)"');
  assert.equal(sanitizeCsvCell('\t=2*2'), '"\'\t=2*2"');
  assert.equal(sanitizeCsvCell(-42), '"-42"');
  assert.equal(sanitizeCsvCell(null), '""');
  assert.equal(toCsvRow(['Madyaw', '=1+1', 95]), '"Madyaw","\'=1+1","95"');
});

test('classifyLanguage recognizes Mansaka ako and koman without flagging pure Mansaka as mixed', () => {
  const res = classifyLanguage('Malipayon ako koman kay madyaw an allaw');
  assert.equal(res.isAccepted, true);
  assert.equal(res.language, 'Mansaka');
  assert.ok(res.mansakaWordsFound.includes('koman'));
  assert.equal(res.externalWordsFound.includes('ako'), false);
});

test('classifySentimentText distinguishes models and handles Logistic Regression negation reversal', () => {
  const dataset = {
    datasetId: 'ds_neg_test',
    name: 'Negation Test',
    description: '',
    keywordsPositive: ['maayo', 'madayaw', 'saramat'],
    keywordsNegative: ['masakit', 'samok'],
    keywordsNeutral: ['tigum', 'baray'],
    isActive: true,
  };

  // "Dili maayo" reverses positive "maayo" in Logistic Regression/Ensemble, while bag-of-words Naive Bayes stays positive
  const nb = classifySentimentText('Dili maayo an serbisyo', dataset, 'naive_bayes');
  const lr = classifySentimentText('Dili maayo an serbisyo', dataset, 'logistic_regression');
  const ensemble = classifySentimentText('Dili maayo an serbisyo', dataset, 'ensemble');
  assert.equal(nb.detected, 'positive');
  assert.equal(lr.detected, 'negative');
  assert.equal(ensemble.detected, 'negative');

  // SVM neutral anchor damping differentiates marginal signals from strong positive
  const svmMarginal = classifySentimentText('Maayo sa baray tigum baray tigum', dataset, 'svm');
  assert.equal(svmMarginal.detected, 'neutral');
});

test('buildLearningAnalytics scopes learnerRows completions, stars, and mastery when unitId is set', () => {
  const db: LumadDatabase = {
    users: [
      {
        userId: 'u1',
        name: 'Learner 1',
        email: 'l1@example.com',
        totalXp: 200,
        level: 2,
        streakDays: 3,
        currentUnitId: 'u_2',
        currentLessonId: 'l_2',
      },
    ],
    learning_units: [
      { unitId: 'u_1', unitNumber: 1, title: 'Unit 1', description: '', category: 'Basics', isUnlocked: true },
      { unitId: 'u_2', unitNumber: 2, title: 'Unit 2', description: '', category: 'Family', isUnlocked: true },
    ],
    lessons: [
      { lessonId: 'l_1', unitId: 'u_1', title: 'L1', description: '', lessonOrder: 1, xpReward: 20 },
      { lessonId: 'l_2', unitId: 'u_2', title: 'L2', description: '', lessonOrder: 1, xpReward: 20 },
      { lessonId: 'l_3', unitId: 'u_2', title: 'L3', description: '', lessonOrder: 2, xpReward: 20 },
    ],
    learning_activities: [],
    vocabulary: [],
    user_progress: [
      {
        userId: 'u1',
        lessonStars: { l_1: 3, l_2: 1 },
        completedLessonIds: ['l_1', 'l_2'],
        totalLessonsCompleted: 2,
        overallMasteryPercentage: 67,
      },
    ],
    classrooms: [],
  };

  const unit1 = buildLearningAnalytics(db, { unitId: 'u_1' });
  assert.equal(unit1.scopedLessonCount, 1);
  assert.equal(unit1.learnerRows[0].completedLessons, 1);
  assert.equal(unit1.learnerRows[0].avgStars, 3);
  assert.equal(unit1.learnerRows[0].subPerfectCount, 0);
  assert.equal(unit1.learnerRows[0].overallMasteryPercentage, 100);

  const unit2 = buildLearningAnalytics(db, { unitId: 'u_2' });
  assert.equal(unit2.scopedLessonCount, 2);
  assert.equal(unit2.learnerRows[0].completedLessons, 1);
  assert.equal(unit2.learnerRows[0].avgStars, 1);
  assert.equal(unit2.learnerRows[0].subPerfectCount, 1);
  assert.equal(unit2.learnerRows[0].overallMasteryPercentage, 50);
});

test('emailTemplates render Lumad Lingua branding, clear instructions, expiry notices, and escape unsafe input', () => {
  const verify = buildVerificationEmail({
    recipientName: 'Bae <script>alert(1)</script>',
    email: 'bae@example.com',
    verifyUrl: 'https://lumadlingua.app/?mode=verifyEmail&oobCode=abc123',
    expiresInLabel: '24 hours',
    logoSrc: 'cid:lumad-lingua-logo',
  });
  assert.ok(verify.subject.includes('Lumad Lingua'));
  assert.ok(verify.html.includes('#1B3B20'));
  assert.ok(verify.html.includes('#D4A000'));
  assert.ok(verify.html.includes('#FDFCF9'));
  assert.ok(verify.html.includes('LUMAD LINGUA'));
  assert.ok(verify.html.includes('cid:lumad-lingua-logo'));
  assert.ok(verify.html.includes('24 hours'));
  assert.ok(!verify.html.includes('<script>alert(1)</script>'));
  assert.ok(verify.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(verify.text.includes('Verify Email Address') || verify.text.includes('Action Link:'));

  const tempCreds = buildAdminTempCredentialsEmail({
    recipientName: 'Teacher Maria',
    email: 'maria@example.com',
    roleLabel: 'Educator',
    tempPassword: 'TempPass!23498',
    expiresAtLabel: 'Nov 30, 2026, 8:00 AM',
    loginUrl: 'https://lumadlingua.app',
    verifyUrl: 'https://lumadlingua.app/?mode=verifyEmail&oobCode=xyz',
    logoSrc: 'https://lumadlingua.app/assets/aistudio/Untitled_Design__4__64ed2115.png',
  });
  assert.ok(tempCreds.html.includes('TempPass!23498'));
  assert.ok(tempCreds.html.includes('Educator'));
  assert.ok(tempCreds.html.includes('Nov 30, 2026, 8:00 AM'));
  assert.ok(tempCreds.html.includes('required to set a new personal password'));
  assert.ok(tempCreds.html.includes('Verify Email Address'));
  assert.ok(tempCreds.html.includes('oobCode=xyz'));
  assert.ok(tempCreds.text.includes('One-Time Temporary Password: TempPass!23498'));
  assert.ok(tempCreds.text.includes('Verification Link: https://lumadlingua.app/?mode=verifyEmail&oobCode=xyz'));

  const reset = buildPasswordResetEmail({
    email: 'user@example.com',
    resetUrl: 'javascript:alert(1)',
    logoSrc: 'javascript:alert(2)',
  });
  assert.ok(!reset.html.includes('javascript:alert(1)'));
  assert.ok(!reset.html.includes('javascript:alert(2)'));
  assert.ok(reset.html.includes('expires in 1 hour'));
  assert.ok(reset.html.includes('used once'));
});

test('getRecentAuditLogs returns up to 5 newest audit log events sorted descending by createdAt', () => {
  const sampleLogs: AuditLogEntry[] = [1, 3, 6, 2, 7, 4, 5].map((n) => ({
    id: `log_${n}`,
    action: 'update',
    collection: 'lessons',
    summary: `Updated lesson ${n}`,
    actorUid: 'uid_1',
    actorEmail: 'admin@example.com',
    actorRole: 'admin',
    createdAt: `2026-12-0${n}T10:00:00.000Z`,
  }));

  const recent = getRecentAuditLogs(sampleLogs, 5);
  assert.equal(recent.length, 5);
  assert.deepEqual(
    recent.map((e) => e.id),
    ['log_7', 'log_6', 'log_5', 'log_4', 'log_3']
  );
  assert.deepEqual(getRecentAuditLogs([], 5), []);
});

test('countKeywordMatches scores single words, multi-word phrases, hyphenated terms, and word boundaries accurately', () => {
  const keywords = ['maayo', 'madayaw', 'matin-aw', 'way labot'];
  // Single word matches respect boundaries ('maayong' should not match 'maayo')
  assert.equal(countKeywordMatches('Maayo, maayo gayed! Maayong allaw.', keywords), 2);
  // Multi-word phrases receive 1.5x weight and hyphenated compounds match cleanly
  assert.equal(countKeywordMatches('Matin-aw yang tubig, way labot sa samok.', keywords), 2.5);
  // Empty text or missing keywords returns 0
  assert.equal(countKeywordMatches('   ', keywords), 0);
  assert.equal(countKeywordMatches('Maayo allaw', undefined), 0);
});




