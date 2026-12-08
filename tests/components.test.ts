import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ActivitiesView } from '../src/components/ActivitiesView';
import { AnalyticsDashboardView } from '../src/components/AnalyticsDashboardView';
import { AudioAutoMatchModal } from '../src/components/AudioAutoMatchModal';
import { AudioMetadataDrawer } from '../src/components/AudioMetadataDrawer';
import { AudioUploadDrawer } from '../src/components/AudioUploadDrawer';
import { ConfirmDialog } from '../src/components/ConfirmDialog';
import {
  LearnerRosterDrawer,
  LessonBreakdownDrawer,
} from '../src/components/analytics/AnalyticsTablesSection';
import { LearnerMasteryDrawer } from '../src/components/analytics/LearnerMasteryDrawer';
import { LessonsView } from '../src/components/LessonsView';
import { PaginationBar } from '../src/components/PaginationBar';
import { PronunciationEvaluationView } from '../src/components/PronunciationEvaluationView';
import { SentimentBenchmarkModal } from '../src/components/SentimentBenchmarkModal';
import { SentimentOverviewView } from '../src/components/SentimentOverviewView';
import { SlideOverDrawer } from '../src/components/SlideOverDrawer';
import { UnitsView } from '../src/components/UnitsView';
import { buildLearningAnalytics } from '../src/lib/learningAnalytics';
import type {
  LearningActivity,
  LearningUnit,
  Lesson,
  LumadDatabase,
  PronunciationAttemptRecord,
  PronunciationCalibrationEntry,
  SentimentDataset,
  SentimentLog,
  VocabularyEntry,
} from '../src/types/lumad';
import type { SupabaseAudioObject } from '../src/lib/supabaseClient';

const noopAsync = async () => {};

test('PaginationBar renders item range, active page ARIA marker, and page-size selector', () => {
  const singlePageHtml = renderToStaticMarkup(
    React.createElement(PaginationBar, {
      currentPage: 1,
      totalPages: 1,
      totalItems: 5,
      pageSize: 12,
      onPageChange: () => {},
    })
  );
  assert.equal(singlePageHtml, '');

  const html = renderToStaticMarkup(
    React.createElement(PaginationBar, {
      currentPage: 2,
      totalPages: 4,
      totalItems: 42,
      pageSize: 12,
      itemLabel: 'units',
      onPageChange: () => {},
      pageSizeOptions: [12, 24, 48],
      onPageSizeChange: () => {},
    })
  );

  assert.ok(html.includes('Showing'));
  assert.ok(html.includes('13–24'));
  assert.ok(html.includes('42'));
  assert.ok(html.includes('units'));
  assert.ok(html.includes('Page 2 / 4'));
  assert.ok(html.includes('aria-label="units rows per page"'));
});

test('ConfirmDialog and SlideOverDrawer render accessible dialog semantics when open', () => {
  const closedHtml = renderToStaticMarkup(
    React.createElement(ConfirmDialog, {
      open: false,
      title: 'Hidden',
      description: 'Hidden desc',
      onConfirm: () => {},
      onCancel: () => {},
    })
  );
  assert.equal(closedHtml, '');

  const dialogHtml = renderToStaticMarkup(
    React.createElement(ConfirmDialog, {
      open: true,
      title: 'Delete Benchmark',
      description: 'Are you sure you want to remove this entry?',
      confirmLabel: 'Remove Entry',
      isLoading: true,
      onConfirm: () => {},
      onCancel: () => {},
    })
  );
  assert.ok(dialogHtml.includes('role="dialog"'));
  assert.ok(dialogHtml.includes('aria-modal="true"'));
  assert.ok(dialogHtml.includes('Delete Benchmark'));
  assert.ok(dialogHtml.includes('Removing...'));

  const drawerHtml = renderToStaticMarkup(
    React.createElement(SlideOverDrawer, {
      open: true,
      title: 'Edit Unit',
      subtitle: 'Unit metadata',
      copyId: 'unit_01',
      onClose: () => {},
      children: React.createElement('div', null, 'Drawer body content'),
    })
  );
  assert.ok(drawerHtml.includes('role="dialog"'));
  assert.ok(drawerHtml.includes('Edit Unit'));
  assert.ok(drawerHtml.includes('unit_01'));
  assert.ok(drawerHtml.includes('Drawer body content'));
});

test('SentimentBenchmarkModal distinguishes create and edit modes', () => {
  const createHtml = renderToStaticMarkup(
    React.createElement(SentimentBenchmarkModal, {
      open: true,
      mode: 'create',
      text: '',
      onTextChange: () => {},
      translation: '',
      onTranslationChange: () => {},
      groundTruth: 'positive',
      onGroundTruthChange: () => {},
      dialect: 'Mansaka',
      onDialectChange: () => {},
      domain: 'Community',
      onDomainChange: () => {},
      onSubmit: () => {},
      onClose: () => {},
    })
  );
  assert.ok(createHtml.includes('Add Benchmark Test Sentence'));
  assert.ok(createHtml.includes('Add to Benchmark Suite'));

  const editHtml = renderToStaticMarkup(
    React.createElement(SentimentBenchmarkModal, {
      open: true,
      mode: 'edit',
      text: 'Madyaw na allaw kanmo',
      onTextChange: () => {},
      translation: 'Good day to you',
      onTranslationChange: () => {},
      groundTruth: 'positive',
      onGroundTruthChange: () => {},
      dialect: 'Mansaka',
      onDialectChange: () => {},
      domain: 'Community',
      onDomainChange: () => {},
      onSubmit: () => {},
      onClose: () => {},
    })
  );
  assert.ok(editHtml.includes('Edit Custom Benchmark Sentence'));
  assert.ok(editHtml.includes('Save Changes'));
  assert.ok(editHtml.includes('Madyaw na allaw kanmo'));
});

test('AudioAutoMatchModal, AudioUploadDrawer, and AudioMetadataDrawer render audio workflows cleanly', () => {
  const emptyMatchHtml = renderToStaticMarkup(
    React.createElement(AudioAutoMatchModal, {
      open: true,
      candidates: [],
      makePrimary: false,
      applying: false,
      onMakePrimaryChange: () => {},
      onToggleAll: () => {},
      onToggleCandidate: () => {},
      onApply: () => {},
      onClose: () => {},
    })
  );
  assert.ok(emptyMatchHtml.includes('No automatic matches found right now.'));

  const vocab: VocabularyEntry = {
    wordId: 'word_ama',
    mansakaWord: 'Ama',
    englishTranslation: 'Father',
    partOfSpeech: 'Noun',
    category: 'Family',
    exampleSentenceMansaka: '',
    exampleSentenceEnglish: '',
    audioUrl: 'audio/dataset/ama/ama_01.mp3',
  };

  const recording: SupabaseAudioObject = {
    assetPath: 'audio/dataset/ama/ama_01.mp3',
    objectKey: 'dataset/ama/ama_01.mp3',
    fileName: 'ama_01.mp3',
    folder: 'ama',
    folderPath: 'dataset/ama',
    isArchived: false,
    sizeBytes: 24576,
  };

  const matchHtml = renderToStaticMarkup(
    React.createElement(AudioAutoMatchModal, {
      open: true,
      candidates: [
        {
          recording,
          vocabulary: vocab,
          matchType: 'exact_filename',
          hasExistingAudio: false,
          selected: true,
        },
      ],
      makePrimary: true,
      applying: false,
      onMakePrimaryChange: () => {},
      onToggleAll: () => {},
      onToggleCandidate: () => {},
      onApply: () => {},
      onClose: () => {},
    })
  );
  assert.ok(matchHtml.includes('ama_01.mp3'));
  assert.ok(matchHtml.includes('Ama'));
  assert.ok(matchHtml.includes('Link 1 Selected'));

  const uploadHtml = renderToStaticMarkup(
    React.createElement(AudioUploadDrawer, {
      open: true,
      bucketName: 'audio',
      hasUnsavedChanges: false,
      uploading: false,
      uploadFile: null,
      uploadFolder: 'dataset/ama',
      uploadDuration: '1.8',
      uploadSpeaker: 'Bae Evelyn',
      uploadDialect: 'Mansaka (Maragusan)',
      uploadNotes: '',
      uploadWordSearch: '',
      uploadLinkedWordIds: ['word_ama'],
      uploadAsPrimary: true,
      availableFolders: [{ folderPath: 'dataset/ama', count: 3 }],
      matchingWords: [vocab],
      onFileSelected: () => {},
      onFolderChange: () => {},
      onDurationChange: () => {},
      onSpeakerChange: () => {},
      onDialectChange: () => {},
      onNotesChange: () => {},
      onWordSearchChange: () => {},
      onAsPrimaryChange: () => {},
      onToggleWord: () => {},
      onSubmit: () => {},
      onClose: () => {},
    })
  );
  assert.ok(uploadHtml.includes('Upload Native-Speaker Recording'));
  assert.ok(uploadHtml.includes('Link to Dictionary Words (1 selected)'));
  assert.ok(uploadHtml.includes('Bae Evelyn'));

  const metadataHtml = renderToStaticMarkup(
    React.createElement(AudioMetadataDrawer, {
      editingItem: recording,
      hasUnsavedChanges: false,
      playingPath: null,
      playCurrentTime: 0,
      playDuration: 0,
      editSpeaker: 'Datu Ramon',
      editDialect: 'Mansaka (Mainline)',
      editDuration: '2.1',
      editNotes: 'Clear studio sample',
      editWordSearch: '',
      detectingDuration: false,
      savingMeta: false,
      linkedWords: [{ entry: vocab, isPrimary: true }],
      matchingEditWords: [],
      onTogglePlay: () => {},
      onSeek: () => {},
      onSpeakerChange: () => {},
      onDialectChange: () => {},
      onDurationChange: () => {},
      onNotesChange: () => {},
      onWordSearchChange: () => {},
      onAutoDetectDuration: () => {},
      onSaveMetadata: () => {},
      onLinkWord: () => {},
      onUnlinkWord: () => {},
      onClose: () => {},
    })
  );
  assert.ok(metadataHtml.includes('Recording: ama_01.mp3'));
  assert.ok(metadataHtml.includes('Linked Dictionary Entries (1)'));
  assert.ok(metadataHtml.includes('Primary recording'));
  assert.ok(metadataHtml.includes('Save Speaker Metadata'));
});

test('UnitsView, LessonsView, and ActivitiesView render paginated tables, CSV export controls, and readOnly guards', () => {
  const units: LearningUnit[] = Array.from({ length: 14 }, (_, idx) => ({
    unitId: `unit_${idx + 1}`,
    unitNumber: idx + 1,
    title: `Mansaka Unit ${idx + 1}`,
    description: `Unit description ${idx + 1}`,
    category: 'Foundations',
    isUnlocked: idx % 2 === 0,
  }));

  const lessons: Lesson[] = Array.from({ length: 16 }, (_, idx) => ({
    lessonId: `lesson_${idx + 1}`,
    unitId: units[0].unitId,
    title: `Mansaka Lesson ${idx + 1}`,
    description: 'Lesson description',
    lessonOrder: idx + 1,
    xpReward: 40,
    flashcards: [{ id: `fc_${idx}`, mansaka: 'Saramat', english: 'Thank you' }],
  }));

  const activities: LearningActivity[] = [
    {
      activityId: 'act_1',
      lessonId: 'lesson_1',
      activityOrder: 1,
      type: 'listeningExercise',
      questionText: 'Select what Saramat means',
      options: ['Thank you', 'Goodbye'],
      correctOptionIndex: 0,
      correctArrangement: [],
      targetMansaka: 'Saramat',
      audioAssetPath: 'audio/dataset/saramat/saramat.mp3',
      xpReward: 20,
    },
  ];

  const unitsHtml = renderToStaticMarkup(
    React.createElement(UnitsView, {
      units,
      lessons,
      activities,
      readOnly: false,
      onCreate: noopAsync,
      onUpdate: noopAsync,
      onDelete: noopAsync,
      onOpenUnitLessons: () => {},
    })
  );
  assert.ok(unitsHtml.includes('Mansaka Unit 1'));
  assert.ok(!unitsHtml.includes('Mansaka Unit 14')); // Paginated at 12 items per page
  assert.ok(unitsHtml.includes('Export CSV'));
  assert.ok(unitsHtml.includes('New Unit'));

  const readOnlyUnitsHtml = renderToStaticMarkup(
    React.createElement(UnitsView, {
      units,
      lessons,
      activities,
      readOnly: true,
      onCreate: noopAsync,
      onUpdate: noopAsync,
      onDelete: noopAsync,
      onOpenUnitLessons: () => {},
    })
  );
  assert.ok(!readOnlyUnitsHtml.includes('New Unit'));

  const lessonsHtml = renderToStaticMarkup(
    React.createElement(LessonsView, {
      lessons,
      units,
      activities,
      readOnly: false,
      onCreate: noopAsync,
      onUpdate: noopAsync,
      onDelete: noopAsync,
      onOpenLessonActivities: () => {},
    })
  );
  assert.ok(lessonsHtml.includes('Mansaka Lesson 1'));
  assert.ok(!lessonsHtml.includes('Mansaka Lesson 16')); // Paginated at 15 items per page
  assert.ok(lessonsHtml.includes('Page 1 / 2'));
  assert.ok(lessonsHtml.includes('Export CSV'));

  const activitiesHtml = renderToStaticMarkup(
    React.createElement(ActivitiesView, {
      activities,
      lessons,
      units,
      readOnly: false,
      onCreate: noopAsync,
      onUpdate: noopAsync,
      onDelete: noopAsync,
    })
  );
  assert.ok(activitiesHtml.includes('Saramat'));
  assert.ok(activitiesHtml.includes('Export CSV'));
});

test('SentimentOverviewView renders KPI summary cards from provided logs and datasets', () => {
  const initialLogs: SentimentLog[] = [
    {
      id: 'l1',
      text: 'Madyaw na allaw kaninyo tanan!',
      detectedSentiment: 'positive',
      confidenceScore: 0.92,
      languageClassification: 'Mansaka',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'l2',
      text: 'Lisud yang byahe koman',
      detectedSentiment: 'negative',
      confidenceScore: 0.88,
      languageClassification: 'Mansaka',
      createdAt: new Date().toISOString(),
    },
  ];
  const initialDatasets: SentimentDataset[] = [
    {
      datasetId: 'mansaka_v1',
      name: 'Mansaka v1',
      description: 'Test lexicon',
      keywordsPositive: ['madyaw'],
      keywordsNegative: ['lisud'],
      keywordsNeutral: ['yang'],
      isActive: true,
    },
  ];

  const html = renderToStaticMarkup(
    React.createElement(SentimentOverviewView, {
      sentimentModel: 'ensemble',
      logs: initialLogs,
      datasets: initialDatasets,
    })
  );

  assert.ok(html.includes('Sentiment Analytics &amp; Model Intelligence'));
  assert.ok(html.includes('Total Analyzed'));
  assert.ok(html.includes('50%')); // 1/2 positive, 1/2 negative
  assert.ok(html.includes('90%')); // avg confidence (92+88)/2
  assert.ok(html.includes('Sentiment Simulator'));
});

test('AnalyticsDashboardView and LearnerMasteryDrawer render KPIs, ARIA sort controls, CSV exports, and grouped unit mastery', () => {
  const sampleDb: LumadDatabase = {
    users: [
      {
        userId: 'learner_1',
        name: 'Aira Lumad',
        email: 'aira@example.com',
        totalXp: 420,
        level: 4,
        streakDays: 6,
        currentUnitId: 'unit_1',
        currentLessonId: 'lesson_1',
      },
      {
        userId: 'learner_2',
        name: 'Bong Mansaka',
        email: 'bong@example.com',
        totalXp: 0,
        level: 1,
        streakDays: 0,
        currentUnitId: 'unit_1',
        currentLessonId: 'lesson_1',
      },
    ],
    learning_units: [
      {
        unitId: 'unit_1',
        unitNumber: 1,
        title: 'Greetings & Respect',
        description: '',
        category: 'Foundations',
        isUnlocked: true,
      },
      {
        unitId: 'unit_2',
        unitNumber: 2,
        title: 'Family Terms',
        description: '',
        category: 'Family',
        isUnlocked: true,
      },
    ],
    lessons: [
      {
        lessonId: 'lesson_1',
        unitId: 'unit_1',
        title: 'Maayad na Allaw',
        description: '',
        lessonOrder: 1,
        xpReward: 20,
      },
      {
        lessonId: 'lesson_2',
        unitId: 'unit_2',
        title: 'Ama & Ina',
        description: '',
        lessonOrder: 1,
        xpReward: 25,
      },
    ],
    learning_activities: [],
    vocabulary: [],
    user_progress: [
      {
        userId: 'learner_1',
        lessonStars: { lesson_1: 3 },
        completedLessonIds: ['lesson_1'],
        totalLessonsCompleted: 1,
        overallMasteryPercentage: 85,
      },
    ],
    classrooms: [],
  };

  const dashboardHtml = renderToStaticMarkup(
    React.createElement(AnalyticsDashboardView, {
      db: sampleDb,
      onNavigate: () => {},
    })
  );

  // 3 focused tabs without All Insights stack
  assert.ok(dashboardHtml.includes('Mastery &amp; Learners'));
  assert.ok(dashboardHtml.includes('Curriculum &amp; Quizzes'));
  assert.ok(dashboardHtml.includes('XP &amp; Speaking'));
  assert.ok(!dashboardHtml.includes('All Insights'));

  // Immediate focus on struggling learners & mastery first
  assert.ok(dashboardHtml.includes('Average Mastery'));
  assert.ok(dashboardHtml.includes('Needs Support (&lt;50%)'));
  assert.ok(dashboardHtml.includes('Priority Support Queue (&lt;50%)'));
  assert.ok(dashboardHtml.includes('Bong Mansaka'));
  assert.ok(dashboardHtml.includes('Full Learner Roster (2)'));
  assert.ok(dashboardHtml.includes('Average Quiz Score'));
  assert.ok(dashboardHtml.includes('Speaking Accuracy'));
  // Heavy tables tucked into drawers, not stacked on main canvas
  assert.ok(!dashboardHtml.includes('Export Roster CSV'));
  assert.ok(!dashboardHtml.includes('Lessons Needing Review'));

  const analyticsSummary = buildLearningAnalytics(sampleDb);
  const rosterDrawerHtml = renderToStaticMarkup(
    React.createElement(LearnerRosterDrawer, {
      open: true,
      allLearnerRowsCount: analyticsSummary.learnerRows.length,
      supportCount: 1,
      masteredCount: 1,
      filteredLearners: analyticsSummary.learnerRows,
      paginatedLearners: analyticsSummary.learnerRows,
      scopedLessonCount: analyticsSummary.scopedLessonCount,
      search: '',
      onSearchChange: () => {},
      tierFilter: 'all',
      onTierFilterChange: () => {},
      learnerSortBy: 'mastery',
      learnerSortDir: 'asc',
      onSortChange: () => {},
      currentLearnerPage: 1,
      totalLearnerPages: 1,
      pageSize: 15,
      onPageChange: () => {},
      onResetFilters: () => {},
      onSelectLearner: () => {},
      onExportLearnersCsv: () => {},
      onClose: () => {},
    })
  );

  assert.ok(rosterDrawerHtml.includes('Learner Mastery Roster'));
  assert.ok(rosterDrawerHtml.includes('Export Roster CSV'));
  assert.ok(rosterDrawerHtml.includes('aria-sort="ascending"'));
  assert.ok(rosterDrawerHtml.includes('No progress yet'));
  assert.ok(rosterDrawerHtml.includes('Needs Support &lt;50% (1)'));
  assert.ok(rosterDrawerHtml.includes('Mastered 75%+ (1)'));

  const lessonDrawerHtml = renderToStaticMarkup(
    React.createElement(LessonBreakdownDrawer, {
      open: true,
      totalLessonsCount: analyticsSummary.lessonMetrics.length,
      scopedLearnerCount: analyticsSummary.scopedLearnerCount,
      progressRecordCount: analyticsSummary.progressRecordCount,
      paginatedLessonMetrics: analyticsSummary.lessonMetrics,
      lessonSortBy: 'order',
      lessonSortDir: 'asc',
      onSortChange: () => {},
      currentLessonPage: 1,
      totalLessonPages: 1,
      pageSize: 15,
      onPageChange: () => {},
      onExportLessonsCsv: () => {},
      onClose: () => {},
    })
  );

  assert.ok(lessonDrawerHtml.includes('Per-Lesson Completion Telemetry'));
  assert.ok(lessonDrawerHtml.includes('Export CSV'));
  assert.ok(lessonDrawerHtml.includes('Maayad na Allaw'));

  const drawerHtml = renderToStaticMarkup(
    React.createElement(LearnerMasteryDrawer, {
      userId: 'learner_1',
      selectedUser: sampleDb.users[0],
      selectedProgress: sampleDb.user_progress[0],
      activeUnitId: 'unit_1',
      units: sampleDb.learning_units,
      lessons: sampleDb.lessons,
      quizAttempts: [
        {
          attemptId: 'qa_1',
          userId: 'learner_1',
          lessonId: 'lesson_1',
          scorePercentage: 90,
          correctCount: 9,
          totalQuestions: 10,
          xpEarned: 20,
          passed: true,
          createdAt: '2026-12-05T00:00:00Z',
        },
      ],
      pronunciationAttempts: [],
      onClose: () => {},
    })
  );

  assert.ok(drawerHtml.includes('Aira Lumad — Mastery'));
  assert.ok(drawerHtml.includes('Unit 1 Only'));
  assert.ok(drawerHtml.includes('All Units'));
  assert.ok(drawerHtml.includes('Unit 1 Completed'));
  assert.ok(drawerHtml.includes('100%')); // 1 / 1 completed in unit_1!
  assert.ok(drawerHtml.includes('Unit 1: Greetings &amp; Respect'));
  assert.ok(!drawerHtml.includes('Ama &amp; Ina')); // unit_2 filtered out when scoped to unit_1
  assert.ok(drawerHtml.includes('Quizzes (1)'));
});

test('PronunciationEvaluationView renders cross-algorithm model comparison, threshold controls, calibration tab, and phrase matrix', () => {
  const sampleDb: LumadDatabase = {
    users: [
      {
        userId: 'learner_1',
        name: 'Aira Lumad',
        email: 'aira@example.com',
        totalXp: 320,
        level: 3,
        streakDays: 4,
        currentUnitId: 'unit_1',
        currentLessonId: 'lesson_1',
      },
    ],
    learning_units: [],
    lessons: [],
    learning_activities: [],
    vocabulary: [
      {
        wordId: 'v1',
        mansakaWord: 'Saramat',
        englishTranslation: 'Thank you',
        partOfSpeech: 'Expression',
        category: 'Greetings',
        exampleSentenceMansaka: 'Saramat kaninyo.',
        exampleSentenceEnglish: 'Thank you all.',
        audioUrl: 'audio/dataset/saramat.mp3',
      },
    ],
    user_progress: [],
    classrooms: [],
  };

  const initialAttempts: PronunciationAttemptRecord[] = [
    {
      attemptId: 'pa_1',
      userId: 'learner_1',
      targetMansaka: 'Saramat',
      algorithm: 'dtw_hmm',
      accuracyScore: 88,
      durationMs: 920,
      createdAt: '2026-12-06T08:00:00Z',
    },
    {
      attemptId: 'pa_2',
      userId: 'learner_1',
      targetMansaka: 'Saramat',
      algorithm: 'dtw_only',
      accuracyScore: 76,
      durationMs: 510,
      createdAt: '2026-12-06T08:05:00Z',
    },
    {
      attemptId: 'pa_3',
      userId: 'learner_1',
      targetMansaka: 'Maayad na Allaw',
      algorithm: 'hmm_only',
      accuracyScore: 62,
      durationMs: 640,
      createdAt: '2026-12-06T08:10:00Z',
    },
  ];

  const initialCalibrationEntries: Record<string, PronunciationCalibrationEntry> = {
    pa_1: {
      attemptId: 'pa_1',
      targetMansaka: 'Saramat',
      algorithm: 'dtw_hmm',
      modelScore: 88,
      expectedPass: true,
      humanScore: 85,
      updatedAt: '2026-12-06T09:00:00Z',
    },
  };

  const html = renderToStaticMarkup(
    React.createElement(PronunciationEvaluationView, {
      db: sampleDb,
      configuredAlgorithm: 'dtw_hmm',
      initialAttempts,
      initialCalibrationEntries,
      onNavigate: () => {},
    })
  );

  assert.ok(html.includes('Hybrid DTW + HMM'));
  assert.ok(html.includes('DTW Alignment'));
  assert.ok(html.includes('HMM Alignment'));
  assert.ok(html.includes('Passing Cutoff Sensitivity (60%–90%)'));
  assert.ok(html.includes('Per-Phrase Cross-Algorithm Comparison'));
  assert.ok(html.includes('Ground-Truth Calibration &amp; Confusion Matrix (1)'));
  assert.ok(html.includes('Saramat'));
  assert.ok(html.includes('75%'));
  assert.ok(html.includes('Speech Settings'));
});


