import assert from 'node:assert/strict';
import test from 'node:test';
import { findBatchAudioMatches, normalizeWordToken } from '../src/lib/audioBatchMatch';
import { analyzeCurriculumHealth } from '../src/lib/curriculumHealth';
import type { LumadDatabase, VocabularyEntry } from '../src/types/lumad';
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
