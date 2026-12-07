import type { SupabaseAudioObject } from './supabaseClient';
import type { VocabularyEntry } from '../types/lumad';
import { normalizeVocabularyAudioRefs } from './audioHelpers';

export interface AutoMatchCandidate {
  recording: SupabaseAudioObject;
  vocabulary: VocabularyEntry;
  matchType: 'exact_filename' | 'folder_token' | 'word_prefix';
  hasExistingAudio: boolean;
  selected: boolean;
}

export function normalizeWordToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/^(audio_|rec_|voc_|mansaka_)/i, '')
    .replace(/(_\d+|-\d+|\(\d+\))$/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function findBatchAudioMatches(
  recordings: SupabaseAudioObject[],
  vocabulary: VocabularyEntry[],
  wordLinksByPath: Map<string, Array<{ entry: VocabularyEntry; isPrimary: boolean }>>,
  activityLinksByPath: Map<string, unknown[]>
): AutoMatchCandidate[] {
  const unlinkedActive = recordings.filter((item) => {
    if (item.isArchived) return false;
    const words = wordLinksByPath.get(item.assetPath)?.length ?? 0;
    const acts = activityLinksByPath.get(item.assetPath)?.length ?? 0;
    return words === 0 && acts === 0;
  });

  if (unlinkedActive.length === 0 || vocabulary.length === 0) {
    return [];
  }

  const vocabByNormalizedWord = new Map<string, VocabularyEntry>();
  const vocabByWordId = new Map<string, VocabularyEntry>();

  for (const entry of vocabulary) {
    const normWord = normalizeWordToken(entry.mansakaWord);
    if (normWord && !vocabByNormalizedWord.has(normWord)) {
      vocabByNormalizedWord.set(normWord, entry);
    }
    const normId = normalizeWordToken(entry.wordId);
    if (normId && !vocabByWordId.has(normId)) {
      vocabByWordId.set(normId, entry);
    }
  }

  const matches: AutoMatchCandidate[] = [];

  for (const rec of unlinkedActive) {
    const fileNorm = normalizeWordToken(rec.fileName);
    const fileCompact = fileNorm.replace(/\s+/g, '');
    const folderSegments = rec.folderPath
      .split('/')
      .map((seg) => normalizeWordToken(seg))
      .filter((seg) => seg && seg !== 'root' && seg !== 'dataset');
    const lastFolder = folderSegments[folderSegments.length - 1] ?? '';

    let matched: VocabularyEntry | undefined;
    let matchType: AutoMatchCandidate['matchType'] = 'exact_filename';

    if (fileNorm && vocabByNormalizedWord.has(fileNorm)) {
      matched = vocabByNormalizedWord.get(fileNorm);
      matchType = 'exact_filename';
    } else if (fileNorm && vocabByWordId.has(fileNorm)) {
      matched = vocabByWordId.get(fileNorm);
      matchType = 'exact_filename';
    } else if (lastFolder && vocabByNormalizedWord.has(lastFolder)) {
      matched = vocabByNormalizedWord.get(lastFolder);
      matchType = 'folder_token';
    } else if (fileCompact.length >= 3) {
      matched = vocabulary.find((entry) => {
        const wCompact = normalizeWordToken(entry.mansakaWord).replace(/\s+/g, '');
        return wCompact.length >= 3 && (fileCompact.startsWith(wCompact) || fileCompact === wCompact);
      });
      if (matched) matchType = 'word_prefix';
    }

    if (matched) {
      const hasExistingAudio =
        normalizeVocabularyAudioRefs(matched.audioRecordings, matched.audioUrl).length > 0;
      matches.push({
        recording: rec,
        vocabulary: matched,
        matchType,
        hasExistingAudio,
        selected: true,
      });
    }
  }

  return matches;
}
