import type { ActivityType, LearningActivity, Lesson } from '../types/lumad';
import { parseCsvMatrix } from './csvVocabulary';

export interface ParsedActivityCsvRow {
  rowNumber: number;
  entry: LearningActivity;
  resolvedLessonTitle?: string;
  errors: string[];
  isExistingId: boolean;
  isDuplicateIdInFile: boolean;
}

export interface ParsedActivityCsvResult {
  headers: string[];
  rows: ParsedActivityCsvRow[];
  validRows: ParsedActivityCsvRow[];
  invalidCount: number;
  missingRequiredColumns: string[];
}

type CanonicalActivityField =
  | 'activityId'
  | 'lessonId'
  | 'type'
  | 'questionText'
  | 'options'
  | 'correctOptionIndex'
  | 'correctArrangement'
  | 'targetMansaka'
  | 'audioAssetPath'
  | 'xpReward';

const HEADER_ALIAS_MAP: Record<string, CanonicalActivityField> = {
  activityid: 'activityId',
  id: 'activityId',
  docid: 'activityId',
  documentid: 'activityId',

  lessonid: 'lessonId',
  lesson: 'lessonId',
  parentlesson: 'lessonId',
  parentlessonid: 'lessonId',
  lessontitle: 'lessonId',

  type: 'type',
  activitytype: 'type',
  exercisetype: 'type',
  kind: 'type',

  questiontext: 'questionText',
  question: 'questionText',
  prompt: 'questionText',
  instruction: 'questionText',
  title: 'questionText',

  options: 'options',
  choices: 'options',
  answers: 'options',
  wordbank: 'options',

  correctoptionindex: 'correctOptionIndex',
  correctoption: 'correctOptionIndex',
  correctanswer: 'correctOptionIndex',
  correctindex: 'correctOptionIndex',
  answerindex: 'correctOptionIndex',
  correct: 'correctOptionIndex',

  correctarrangement: 'correctArrangement',
  arrangement: 'correctArrangement',
  wordsorder: 'correctArrangement',
  orderedtokens: 'correctArrangement',
  sequence: 'correctArrangement',

  targetmansaka: 'targetMansaka',
  mansaka: 'targetMansaka',
  targetphrase: 'targetMansaka',
  target: 'targetMansaka',
  phrase: 'targetMansaka',

  audioassetpath: 'audioAssetPath',
  audiopath: 'audioAssetPath',
  audiourl: 'audioAssetPath',
  audio: 'audioAssetPath',

  xpreward: 'xpReward',
  xp: 'xpReward',
  points: 'xpReward',
  reward: 'xpReward',
};

function normalizeHeaderKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

function normalizeType(raw: string): ActivityType {
  const norm = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (norm === 'listening' || norm === 'listeningexercise') return 'listeningExercise';
  if (norm === 'arrangement' || norm === 'wordarrangement') return 'wordArrangement';
  if (norm === 'matching' || norm === 'wordmatching') return 'wordMatching';
  if (
    norm === 'pronunciation' ||
    norm === 'pronunciationpractice' ||
    norm === 'speaking' ||
    norm === 'speech'
  ) {
    return 'pronunciationPractice';
  }
  return 'multipleChoice';
}

function parseDelimitedList(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  const text = raw.trim();
  if (text.includes('|')) {
    return text.split('|').map((s) => s.trim()).filter(Boolean);
  }
  if (text.includes(';') && !text.includes('&#')) {
    return text.split(';').map((s) => s.trim()).filter(Boolean);
  }
  if (text.includes('->') || text.includes('→')) {
    return text.split(/->|→/).map((s) => s.trim()).filter(Boolean);
  }
  return [text];
}

export function parseActivitiesCsv(
  csvText: string,
  existingIds: Set<string>,
  availableLessons: Lesson[]
): ParsedActivityCsvResult {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length === 0) {
    return {
      headers: [],
      rows: [],
      validRows: [],
      invalidCount: 0,
      missingRequiredColumns: ['lessonId', 'questionText'],
    };
  }

  const rawHeaders = matrix[0].map((h) => h.trim());
  const mappedHeaders: (CanonicalActivityField | null)[] = rawHeaders.map(
    (h) => HEADER_ALIAS_MAP[normalizeHeaderKey(h)] ?? null
  );

  const hasLessonCol = mappedHeaders.includes('lessonId');
  const hasQuestionCol = mappedHeaders.includes('questionText');
  const missingRequiredColumns: string[] = [];
  if (!hasLessonCol) missingRequiredColumns.push('lessonId (or lesson)');
  if (!hasQuestionCol) missingRequiredColumns.push('questionText (or question / prompt)');

  if (missingRequiredColumns.length > 0) {
    return {
      headers: rawHeaders,
      rows: [],
      validRows: [],
      invalidCount: 0,
      missingRequiredColumns,
    };
  }

  // Build lookup maps for lessons
  const lessonById = new Map<string, Lesson>();
  const lessonByTitle = new Map<string, Lesson>();
  for (const lesson of availableLessons) {
    lessonById.set(lesson.lessonId, lesson);
    lessonByTitle.set(lesson.title.trim().toLowerCase(), lesson);
  }

  const seenExplicitIds = new Set<string>();
  const allocatedAutoIds = new Set<string>(existingIds);
  const rows: ParsedActivityCsvRow[] = [];

  for (let r = 1; r < matrix.length; r += 1) {
    const rawCells = matrix[r];
    const record: Partial<Record<CanonicalActivityField, string>> = {};

    for (let c = 0; c < mappedHeaders.length; c += 1) {
      const field = mappedHeaders[c];
      if (!field) continue;
      const cellVal = (rawCells[c] ?? '').trim();
      if (cellVal && !record[field]) {
        record[field] = cellVal;
      }
    }

    const explicitId = (record.activityId ?? '').trim();
    const rawLessonInput = (record.lessonId ?? '').trim();
    const rawType = (record.type ?? '').trim();
    const type = rawType ? normalizeType(rawType) : 'multipleChoice';
    const questionText = (record.questionText ?? '').trim();
    const rawOptions = (record.options ?? '').trim();
    const rawCorrectOption = (record.correctOptionIndex ?? '').trim();
    const rawArrangement = (record.correctArrangement ?? '').trim();
    const targetMansaka = (record.targetMansaka ?? '').trim();
    const audioAssetPath = (record.audioAssetPath ?? '').trim();
    const xpReward = Math.max(0, Number(record.xpReward) || (type === 'pronunciationPractice' ? 25 : 15));

    // Resolve parent lesson
    let resolvedLessonId = rawLessonInput;
    let resolvedLessonTitle: string | undefined;

    if (lessonById.has(rawLessonInput)) {
      resolvedLessonTitle = lessonById.get(rawLessonInput)?.title;
    } else if (lessonByTitle.has(rawLessonInput.toLowerCase())) {
      const matched = lessonByTitle.get(rawLessonInput.toLowerCase());
      if (matched) {
        resolvedLessonId = matched.lessonId;
        resolvedLessonTitle = matched.title;
      }
    } else if (availableLessons.length > 0) {
      // Check partial match
      const lower = rawLessonInput.toLowerCase();
      const partialMatch = availableLessons.find(
        (l) => l.title.toLowerCase().includes(lower) || lower.includes(l.title.toLowerCase())
      );
      if (partialMatch) {
        resolvedLessonId = partialMatch.lessonId;
        resolvedLessonTitle = partialMatch.title;
      }
    }

    // Determine activity ID
    let activityId = explicitId;
    let isDuplicateIdInFile = false;

    if (explicitId) {
      if (seenExplicitIds.has(explicitId)) {
        isDuplicateIdInFile = true;
      }
      seenExplicitIds.add(explicitId);
      allocatedAutoIds.add(explicitId);
    } else {
      const typePrefix =
        type === 'listeningExercise'
          ? 'listen'
          : type === 'wordArrangement'
            ? 'arrange'
            : type === 'wordMatching'
              ? 'match'
              : type === 'pronunciationPractice'
                ? 'pron'
                : 'mc';
      const baseSlug = `act_${typePrefix}_${r}`;
      let candidate = baseSlug;
      let suffix = 2;
      while (allocatedAutoIds.has(candidate)) {
        candidate = `${baseSlug}_${suffix}`;
        suffix += 1;
      }
      activityId = candidate;
      allocatedAutoIds.add(activityId);
    }

    // Parse options & arrangements
    let options = parseDelimitedList(rawOptions);
    let correctArrangement = parseDelimitedList(rawArrangement);

    if (type === 'wordArrangement' && correctArrangement.length === 0 && targetMansaka) {
      correctArrangement = targetMansaka.split(/\s+/).filter(Boolean);
    }

    if (type === 'wordArrangement' && options.length === 0 && correctArrangement.length > 0) {
      options = [...correctArrangement];
    }

    // Determine correct option index
    let correctOptionIndex = 0;
    if (rawCorrectOption) {
      const numericIndex = Number(rawCorrectOption);
      if (!Number.isNaN(numericIndex)) {
        if (numericIndex >= 1 && numericIndex <= options.length && numericIndex === Math.floor(numericIndex)) {
          // If 1-based index was given
          correctOptionIndex = numericIndex - 1;
        } else if (numericIndex >= 0 && numericIndex < options.length) {
          correctOptionIndex = numericIndex;
        }
      } else {
        // Try exact text match among options
        const matchIdx = options.findIndex(
          (opt) => opt.toLowerCase() === rawCorrectOption.toLowerCase()
        );
        if (matchIdx !== -1) {
          correctOptionIndex = matchIdx;
        }
      }
    }

    const errors: string[] = [];
    if (!rawLessonInput) {
      errors.push('Missing lesson ID');
    } else if (availableLessons.length > 0 && !lessonById.has(resolvedLessonId)) {
      errors.push(`Lesson "${rawLessonInput}" not found`);
    }

    if (!questionText) {
      errors.push('Missing question text');
    }

    if (
      (type === 'multipleChoice' || type === 'listeningExercise' || type === 'wordMatching') &&
      options.length < 2
    ) {
      errors.push('Requires at least 2 options (separated by | or ;)');
    }

    if (type === 'wordArrangement' && correctArrangement.length < 2) {
      errors.push('Requires at least 2 tokens in correct arrangement');
    }

    if (type === 'pronunciationPractice' && !targetMansaka) {
      errors.push('Target Mansaka phrase required for pronunciation');
    }

    if (isDuplicateIdInFile) {
      errors.push(`Duplicate activityId "${explicitId}" in CSV`);
    }

    const entry: LearningActivity = {
      activityId,
      lessonId: resolvedLessonId,
      type,
      questionText,
      options,
      correctOptionIndex,
      correctArrangement,
      targetMansaka,
      audioAssetPath,
      xpReward,
    };

    rows.push({
      rowNumber: r + 1,
      entry,
      resolvedLessonTitle,
      errors,
      isExistingId: Boolean(explicitId && existingIds.has(explicitId)),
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

export const ACTIVITIES_CSV_TEMPLATE = [
  'activityId,lessonId,type,questionText,options,correctOptionIndex,correctArrangement,targetMansaka,audioAssetPath,xpReward',
  'act_sample_01,lesson_01,multipleChoice,"What is the Mansaka greeting for \'Good day\'?","Maayad na allaw | Salamat | Madyaw | Madayaw",1,,"Maayad na allaw",,15',
  'act_sample_02,lesson_01,listeningExercise,"Listen and select the phrase you hear:","Saramat | Kumusta ka | Tabi kanmo",1,,"Saramat",audio/dataset/saramat/saramat_1__RUN-2026-0003.wav,15',
  'act_sample_03,lesson_01,wordArrangement,"Arrange the words to say \'Good day to all of you\':","allaw | Maayad | tanan | na | kaninyo",,Maayad | na | allaw | kaninyo | tanan,"Maayad na allaw kaninyo tanan",,20',
  'act_sample_04,lesson_01,pronunciationPractice,"Speak the polite Mansaka greeting clearly into the microphone:",,,,,"Tabi kanmo",audio/dataset/tabi_kanmo/tabi_kanmo_1__RUN-2026-0003.wav,25',
  'act_sample_05,lesson_01,wordMatching,"Match the Mansaka word with its English meaning:","Maayad = Good | Allaw = Day | Saramat = Thank you",1,,,15',
].join('\n');
