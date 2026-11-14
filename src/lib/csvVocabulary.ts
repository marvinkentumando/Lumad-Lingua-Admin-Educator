import type { VocabularyEntry } from '../types/lumad';

export interface ParsedCsvRow {
  rowNumber: number;
  entry: VocabularyEntry;
  errors: string[];
  isExistingId: boolean;
  isDuplicateIdInFile: boolean;
}

export interface ParsedCsvResult {
  headers: string[];
  rows: ParsedCsvRow[];
  validRows: ParsedCsvRow[];
  invalidCount: number;
  missingRequiredColumns: string[];
}

type CanonicalField =
  | 'wordId'
  | 'mansakaWord'
  | 'englishTranslation'
  | 'pronunciation'
  | 'partOfSpeech'
  | 'category'
  | 'exampleSentenceMansaka'
  | 'exampleSentenceEnglish'
  | 'audioUrl'
  | 'notes';

const HEADER_ALIAS_MAP: Record<string, CanonicalField> = {
  wordid: 'wordId',
  id: 'wordId',
  docid: 'wordId',
  documentid: 'wordId',

  headword: 'mansakaWord',
  mansakaword: 'mansakaWord',
  mansaka: 'mansakaWord',
  word: 'mansakaWord',
  term: 'mansakaWord',

  translation: 'englishTranslation',
  englishtranslation: 'englishTranslation',
  english: 'englishTranslation',
  meaning: 'englishTranslation',
  definition: 'englishTranslation',
  gloss: 'englishTranslation',

  pronunciation: 'pronunciation',
  phonetic: 'pronunciation',
  phoneticguide: 'pronunciation',
  ipa: 'pronunciation',
  syllabification: 'pronunciation',

  partofspeech: 'partOfSpeech',
  pos: 'partOfSpeech',
  grammar: 'partOfSpeech',
  lexicalcategory: 'partOfSpeech',

  category: 'category',
  topic: 'category',
  domain: 'category',
  semanticdomain: 'category',
  theme: 'category',

  examplesentencemansaka: 'exampleSentenceMansaka',
  examplemansaka: 'exampleSentenceMansaka',
  examplesentence: 'exampleSentenceMansaka',
  example: 'exampleSentenceMansaka',
  samplesentence: 'exampleSentenceMansaka',

  examplesentenceenglish: 'exampleSentenceEnglish',
  exampleenglish: 'exampleSentenceEnglish',
  exampletranslation: 'exampleSentenceEnglish',
  sampletranslation: 'exampleSentenceEnglish',

  audiourl: 'audioUrl',
  audioassetpath: 'audioUrl',
  audiopath: 'audioUrl',
  audio: 'audioUrl',

  notes: 'notes',
  note: 'notes',
  culturalnote: 'notes',
  usagenote: 'notes',
  etymology: 'notes',
  description: 'notes',
};

function normalizeHeaderKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

/**
 * RFC 4180 compliant CSV parser handling UTF-8 BOM, CRLF/LF,
 * quoted fields with embedded commas/newlines, and escaped quotes ("").
 */
export function parseCsvMatrix(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((cell) => cell.trim().length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

function slugifyHeadword(headword: string): string {
  const slug = headword
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  return slug || 'entry';
}

export function parseVocabularyCsv(
  csvText: string,
  existingIds: Set<string>
): ParsedCsvResult {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length === 0) {
    return {
      headers: [],
      rows: [],
      validRows: [],
      invalidCount: 0,
      missingRequiredColumns: ['headword', 'translation'],
    };
  }

  const rawHeaders = matrix[0].map((h) => h.trim());
  const mappedHeaders: (CanonicalField | null)[] = rawHeaders.map(
    (h) => HEADER_ALIAS_MAP[normalizeHeaderKey(h)] ?? null
  );

  const hasHeadwordCol = mappedHeaders.includes('mansakaWord');
  const hasTranslationCol = mappedHeaders.includes('englishTranslation');
  const missingRequiredColumns: string[] = [];
  if (!hasHeadwordCol) missingRequiredColumns.push('headword (or mansakaWord)');
  if (!hasTranslationCol) missingRequiredColumns.push('translation (or englishTranslation)');

  if (missingRequiredColumns.length > 0) {
    return {
      headers: rawHeaders,
      rows: [],
      validRows: [],
      invalidCount: 0,
      missingRequiredColumns,
    };
  }

  const seenExplicitIds = new Set<string>();
  const allocatedAutoIds = new Set<string>(existingIds);
  const rows: ParsedCsvRow[] = [];

  for (let r = 1; r < matrix.length; r += 1) {
    const rawCells = matrix[r];
    const record: Partial<Record<CanonicalField, string>> = {};

    for (let c = 0; c < mappedHeaders.length; c += 1) {
      const field = mappedHeaders[c];
      if (!field) continue;
      const cellVal = (rawCells[c] ?? '').trim();
      if (cellVal && !record[field]) {
        record[field] = cellVal;
      }
    }

    const mansakaWord = (record.mansakaWord ?? '').trim();
    const englishTranslation = (record.englishTranslation ?? '').trim();
    const explicitId = (record.wordId ?? '').trim();

    let wordId = explicitId;
    let isDuplicateIdInFile = false;

    if (explicitId) {
      if (seenExplicitIds.has(explicitId)) {
        isDuplicateIdInFile = true;
      }
      seenExplicitIds.add(explicitId);
      allocatedAutoIds.add(explicitId);
    } else if (mansakaWord) {
      const baseSlug = `word_${slugifyHeadword(mansakaWord)}`;
      let candidate = baseSlug;
      let suffix = 2;
      while (allocatedAutoIds.has(candidate)) {
        candidate = `${baseSlug}_${suffix}`;
        suffix += 1;
      }
      wordId = candidate;
      allocatedAutoIds.add(wordId);
    } else {
      wordId = `word_row_${r + 1}`;
    }

    const errors: string[] = [];
    if (!mansakaWord) errors.push('Missing headword');
    if (!englishTranslation) errors.push('Missing translation');
    if (isDuplicateIdInFile) errors.push(`Duplicate wordId "${explicitId}" in CSV`);

    const entry: VocabularyEntry = {
      wordId,
      mansakaWord,
      englishTranslation,
      ...(record.pronunciation ? { pronunciation: record.pronunciation } : {}),
      partOfSpeech: record.partOfSpeech || 'Noun',
      category: record.category || 'General',
      exampleSentenceMansaka: record.exampleSentenceMansaka ?? '',
      exampleSentenceEnglish: record.exampleSentenceEnglish ?? '',
      audioUrl: record.audioUrl ?? '',
      ...(record.notes ? { notes: record.notes } : {}),
    };

    rows.push({
      rowNumber: r + 1,
      entry,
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

export const VOCABULARY_CSV_TEMPLATE = [
  'wordId,headword,translation,pronunciation,partOfSpeech,category,exampleSentenceMansaka,exampleSentenceEnglish,audioUrl,notes',
  'word_sample_01,"Saramat","Thank you","sa-ra-mat",Interjection,Greetings,"Madakel na salamat sa tabang mo.","Thank you very much for your help.",audio/dataset/saramat/saramat_1__RUN-2026-0003.wav,"Common courtesy phrase"',
  ',Ama,Father,a-ma,Noun,Family,"Si ama yagapanaw pa bukid.","Father is walking toward the mountain.",audio/dataset/ama/ama_1__RUN-2026-0003.wav,',
].join('\n');
