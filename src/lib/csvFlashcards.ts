import type { Lesson, LessonFlashcard, VocabularyEntry } from '../types/lumad';
import { parseCsvMatrix } from './csvVocabulary';

export interface ParsedFlashcardCsvRow {
  rowNumber: number;
  lessonId: string;
  resolvedLessonTitle?: string;
  card: LessonFlashcard;
  errors: string[];
  isDuplicateInTargetDeck: boolean;
  isDuplicateIdInFile: boolean;
}

export interface ParsedFlashcardCsvResult {
  headers: string[];
  rows: ParsedFlashcardCsvRow[];
  validRows: ParsedFlashcardCsvRow[];
  invalidCount: number;
  missingRequiredColumns: string[];
}

type CanonicalFlashcardField =
  | 'id'
  | 'lessonId'
  | 'mansaka'
  | 'english'
  | 'pronunciation'
  | 'partOfSpeech'
  | 'exampleMansaka'
  | 'exampleEnglish'
  | 'audioPath'
  | 'vocabularyWordId';

const HEADER_ALIAS_MAP: Record<string, CanonicalFlashcardField> = {
  id: 'id',
  flashcardid: 'id',
  cardid: 'id',

  lessonid: 'lessonId',
  lesson: 'lessonId',
  lessontitle: 'lessonId',
  parentlesson: 'lessonId',
  parentlessonid: 'lessonId',

  mansaka: 'mansaka',
  mansakaword: 'mansaka',
  mansakaphrase: 'mansaka',
  headword: 'mansaka',
  word: 'mansaka',
  phrase: 'mansaka',
  term: 'mansaka',
  front: 'mansaka',

  english: 'english',
  englishtranslation: 'english',
  translation: 'english',
  meaning: 'english',
  definition: 'english',
  gloss: 'english',
  back: 'english',

  pronunciation: 'pronunciation',
  phonetic: 'pronunciation',
  phoneticguide: 'pronunciation',
  ipa: 'pronunciation',
  syllabification: 'pronunciation',

  partofspeech: 'partOfSpeech',
  pos: 'partOfSpeech',
  grammar: 'partOfSpeech',
  lexicalcategory: 'partOfSpeech',

  examplemansaka: 'exampleMansaka',
  examplesentencemansaka: 'exampleMansaka',
  example: 'exampleMansaka',
  samplesentence: 'exampleMansaka',
  contextmansaka: 'exampleMansaka',

  exampleenglish: 'exampleEnglish',
  examplesentenceenglish: 'exampleEnglish',
  exampletranslation: 'exampleEnglish',
  sampletranslation: 'exampleEnglish',
  contextenglish: 'exampleEnglish',

  audiopath: 'audioPath',
  audioassetpath: 'audioPath',
  audiourl: 'audioPath',
  audio: 'audioPath',

  vocabularywordid: 'vocabularyWordId',
  wordid: 'vocabularyWordId',
  vocabid: 'vocabularyWordId',
};

function normalizeHeaderKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

function slugifyPhrase(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  return slug || 'card';
}

export interface ParseFlashcardsCsvOptions {
  defaultLessonId?: string;
  requireLessonColumn?: boolean;
  vocabulary?: VocabularyEntry[];
}

export function parseFlashcardsCsv(
  csvText: string,
  availableLessons: Lesson[],
  options: ParseFlashcardsCsvOptions = {}
): ParsedFlashcardCsvResult {
  const {
    defaultLessonId = '',
    requireLessonColumn = true,
    vocabulary = [],
  } = options;

  const matrix = parseCsvMatrix(csvText);
  if (matrix.length === 0) {
    const missing = requireLessonColumn
      ? ['lessonId', 'mansaka', 'english']
      : ['mansaka', 'english'];
    return {
      headers: [],
      rows: [],
      validRows: [],
      invalidCount: 0,
      missingRequiredColumns: missing,
    };
  }

  const rawHeaders = matrix[0].map((h) => h.trim());
  const mappedHeaders: (CanonicalFlashcardField | null)[] = rawHeaders.map(
    (h) => HEADER_ALIAS_MAP[normalizeHeaderKey(h)] ?? null
  );

  const hasLessonCol = mappedHeaders.includes('lessonId');
  const hasMansakaCol = mappedHeaders.includes('mansaka');
  const hasEnglishCol = mappedHeaders.includes('english');

  const missingRequiredColumns: string[] = [];
  if (requireLessonColumn && !hasLessonCol) {
    missingRequiredColumns.push('lessonId (or lesson)');
  }
  if (!hasMansakaCol) {
    missingRequiredColumns.push('mansaka (or front / word / headword)');
  }
  if (!hasEnglishCol) {
    missingRequiredColumns.push('english (or back / translation / meaning)');
  }

  if (missingRequiredColumns.length > 0) {
    return {
      headers: rawHeaders,
      rows: [],
      validRows: [],
      invalidCount: 0,
      missingRequiredColumns,
    };
  }

  // Lesson lookup maps
  const lessonById = new Map<string, Lesson>();
  const lessonByTitle = new Map<string, Lesson>();
  for (const lesson of availableLessons) {
    lessonById.set(lesson.lessonId, lesson);
    lessonByTitle.set(lesson.title.trim().toLowerCase(), lesson);
  }

  // Track existing Mansaka phrases per lesson for duplicate detection
  const existingPhrasesByLesson = new Map<string, Set<string>>();
  for (const lesson of availableLessons) {
    const set = new Set<string>();
    for (const c of lesson.flashcards ?? []) {
      const norm = c.mansaka.trim().toLowerCase();
      if (norm) set.add(norm);
    }
    existingPhrasesByLesson.set(lesson.lessonId, set);
  }

  // Dictionary lookup by wordId and normalized mansakaWord
  const vocabById = new Map<string, VocabularyEntry>();
  const vocabByWord = new Map<string, VocabularyEntry>();
  for (const v of vocabulary) {
    vocabById.set(v.wordId, v);
    const norm = v.mansakaWord.trim().toLowerCase();
    if (norm && !vocabByWord.has(norm)) {
      vocabByWord.set(norm, v);
    }
  }

  const seenExplicitIds = new Set<string>();
  const allocatedIds = new Set<string>();
  for (const lesson of availableLessons) {
    for (const c of lesson.flashcards ?? []) {
      allocatedIds.add(c.id);
    }
  }

  const rows: ParsedFlashcardCsvRow[] = [];

  for (let r = 1; r < matrix.length; r += 1) {
    const rawCells = matrix[r];
    const record: Partial<Record<CanonicalFlashcardField, string>> = {};

    for (let c = 0; c < mappedHeaders.length; c += 1) {
      const field = mappedHeaders[c];
      if (!field) continue;
      const cellVal = (rawCells[c] ?? '').trim();
      if (cellVal && !record[field]) {
        record[field] = cellVal;
      }
    }

    const rawLessonInput = (record.lessonId ?? '').trim();
    const mansaka = (record.mansaka ?? '').trim();
    const english = (record.english ?? '').trim();
    const explicitId = (record.id ?? '').trim();

    // Resolve target lesson
    let resolvedLessonId = rawLessonInput || defaultLessonId;
    let resolvedLessonTitle: string | undefined;

    if (!rawLessonInput && defaultLessonId) {
      resolvedLessonId = defaultLessonId;
      resolvedLessonTitle = lessonById.get(defaultLessonId)?.title;
    } else if (rawLessonInput) {
      if (lessonById.has(rawLessonInput)) {
        resolvedLessonTitle = lessonById.get(rawLessonInput)?.title;
      } else if (lessonByTitle.has(rawLessonInput.toLowerCase())) {
        const matched = lessonByTitle.get(rawLessonInput.toLowerCase());
        if (matched) {
          resolvedLessonId = matched.lessonId;
          resolvedLessonTitle = matched.title;
        }
      } else if (availableLessons.length > 0) {
        const lower = rawLessonInput.toLowerCase();
        const partialMatch = availableLessons.find(
          (l) => l.title.toLowerCase().includes(lower) || lower.includes(l.title.toLowerCase())
        );
        if (partialMatch) {
          resolvedLessonId = partialMatch.lessonId;
          resolvedLessonTitle = partialMatch.title;
        }
      }
    }

    // Resolve optional dictionary entry match
    const explicitVocabId = (record.vocabularyWordId ?? '').trim();
    const matchedVocab =
      (explicitVocabId ? vocabById.get(explicitVocabId) : undefined) ??
      (mansaka ? vocabByWord.get(mansaka.toLowerCase()) : undefined);

    // Determine card ID
    let id = explicitId;
    let isDuplicateIdInFile = false;

    if (explicitId) {
      if (seenExplicitIds.has(explicitId)) {
        isDuplicateIdInFile = true;
      }
      seenExplicitIds.add(explicitId);
      allocatedIds.add(explicitId);
    } else {
      const baseSlug = `fc_${slugifyPhrase(mansaka || `row_${r}`)}`;
      let candidate = `${baseSlug}_${r}`;
      let suffix = 2;
      while (allocatedIds.has(candidate)) {
        candidate = `${baseSlug}_${r}_${suffix}`;
        suffix += 1;
      }
      id = candidate;
      allocatedIds.add(id);
    }

    const errors: string[] = [];
    if (requireLessonColumn) {
      if (!rawLessonInput) {
        errors.push('Missing lesson ID');
      } else if (availableLessons.length > 0 && !lessonById.has(resolvedLessonId)) {
        errors.push(`Lesson "${rawLessonInput}" not found`);
      }
    } else if (!resolvedLessonId) {
      errors.push('Missing target lesson');
    }

    if (!mansaka) errors.push('Missing Mansaka phrase');
    if (!english) errors.push('Missing English translation');
    if (isDuplicateIdInFile) errors.push(`Duplicate card id "${explicitId}" in CSV`);

    const pronunciation = (record.pronunciation ?? matchedVocab?.pronunciation ?? '').trim();
    const partOfSpeech = (record.partOfSpeech ?? matchedVocab?.partOfSpeech ?? '').trim();
    const audioPath = (record.audioPath ?? matchedVocab?.audioUrl ?? '').trim();
    const vocabularyWordId = (explicitVocabId || matchedVocab?.wordId || '').trim();

    const card: LessonFlashcard = {
      id,
      mansaka,
      english,
      ...(pronunciation ? { pronunciation } : {}),
      ...(partOfSpeech ? { partOfSpeech } : {}),
      ...(audioPath ? { audioPath } : {}),
      ...(vocabularyWordId ? { vocabularyWordId } : {}),
    };

    const existingSet = existingPhrasesByLesson.get(resolvedLessonId);
    const isDuplicateInTargetDeck = Boolean(
      mansaka && existingSet?.has(mansaka.toLowerCase())
    );

    rows.push({
      rowNumber: r + 1,
      lessonId: resolvedLessonId,
      resolvedLessonTitle,
      card,
      errors,
      isDuplicateInTargetDeck,
      isDuplicateIdInFile,
    });
  }

  const validRows = rows.filter((row) => row.errors.length === 0);
  return {
    headers: rawHeaders,
    rows,
    validRows,
    invalidCount: rows.length - validRows.length,
    missingRequiredColumns: [],
  };
}

export function buildLessonFlashcardsCsvTemplate(defaultLessonId = 'lesson_01'): string {
  return [
    'lessonId,mansaka,english,pronunciation,partOfSpeech,audioPath',
    `${defaultLessonId},"Saramat","Thank you","sa-ra-mat",Interjection,audio/dataset/saramat/saramat_1__RUN-2026-0003.wav`,
    `${defaultLessonId},"Tabi kanmo","Excuse me / Respect to you","ta-bi kan-mo",Phrase,audio/dataset/tabi_kanmo/tabi_kanmo_1__RUN-2026-0003.wav`,
    `${defaultLessonId},"Ama","Father","a-ma",Noun,audio/dataset/ama/ama_1__RUN-2026-0003.wav`,
  ].join('\n');
}

export const FLASHCARDS_CSV_TEMPLATE = buildLessonFlashcardsCsvTemplate('lesson_01');
