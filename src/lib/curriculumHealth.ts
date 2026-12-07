import { normalizeVocabularyAudioRefs } from './audioHelpers';
import type {
  LearningActivity,
  LearningUnit,
  Lesson,
  LumadDatabase,
  NavSection,
  VocabularyEntry,
} from '../types/lumad';

export type HealthIssueSeverity = 'error' | 'warning' | 'info';

export interface CurriculumHealthIssue {
  id: string;
  category:
    | 'empty_unit'
    | 'empty_lesson'
    | 'missing_flashcards'
    | 'vocab_missing_audio'
    | 'activity_missing_audio'
    | 'broken_audio_link';
  severity: HealthIssueSeverity;
  title: string;
  detail: string;
  targetSection: NavSection;
  filterId?: string;
}

export interface CurriculumHealthReport {
  issues: CurriculumHealthIssue[];
  counts: {
    emptyUnits: number;
    emptyLessons: number;
    missingFlashcards: number;
    vocabMissingAudio: number;
    activityMissingAudio: number;
    brokenAudioLinks: number;
  };
  audioCheckedAgainstStorage: boolean;
}

export function analyzeCurriculumHealth(
  db: LumadDatabase,
  availableStoragePaths?: Set<string> | null
): CurriculumHealthReport {
  const issues: CurriculumHealthIssue[] = [];

  const lessonsByUnit = new Map<string, Lesson[]>();
  for (const lesson of db.lessons) {
    const list = lessonsByUnit.get(lesson.unitId) ?? [];
    list.push(lesson);
    lessonsByUnit.set(lesson.unitId, list);
  }

  const activitiesByLesson = new Map<string, LearningActivity[]>();
  for (const act of db.learning_activities) {
    const list = activitiesByLesson.get(act.lessonId) ?? [];
    list.push(act);
    activitiesByLesson.set(act.lessonId, list);
  }

  let emptyUnits = 0;
  for (const unit of db.learning_units) {
    const unitLessons = lessonsByUnit.get(unit.unitId) ?? [];
    if (unitLessons.length === 0) {
      emptyUnits += 1;
      issues.push({
        id: `empty_unit_${unit.unitId}`,
        category: 'empty_unit',
        severity: 'warning',
        title: `Unit ${unit.unitNumber}: ${unit.title} has no lessons`,
        detail: `Add lessons or hide this unit until content is ready.`,
        targetSection: 'lessons',
        filterId: unit.unitId,
      });
    }
  }

  const unitMap = new Map<string, LearningUnit>(db.learning_units.map((u) => [u.unitId, u]));

  let emptyLessons = 0;
  let missingFlashcards = 0;
  for (const lesson of db.lessons) {
    const parent = unitMap.get(lesson.unitId);
    const parentLabel = parent ? `Unit ${parent.unitNumber} · ` : '';
    const lessonActs = activitiesByLesson.get(lesson.lessonId) ?? [];

    if (lessonActs.length === 0) {
      emptyLessons += 1;
      issues.push({
        id: `empty_lesson_${lesson.lessonId}`,
        category: 'empty_lesson',
        severity: 'error',
        title: `Lesson "${lesson.title}" has 0 exercises`,
        detail: `${parentLabel}Lesson #${lesson.lessonOrder} needs at least one activity for learners.`,
        targetSection: 'learning_activities',
        filterId: lesson.lessonId,
      });
    }

    if (!lesson.flashcards || lesson.flashcards.length === 0) {
      missingFlashcards += 1;
      issues.push({
        id: `no_fc_${lesson.lessonId}`,
        category: 'missing_flashcards',
        severity: 'info',
        title: `Lesson "${lesson.title}" has no custom flashcards`,
        detail: `${parentLabel}Lesson #${lesson.lessonOrder} currently relies on auto-detected cards.`,
        targetSection: 'lessons',
        filterId: lesson.unitId,
      });
    }
  }

  let vocabMissingAudio = 0;
  let brokenAudioLinks = 0;

  const isMissingFromStorage = (path: string): boolean => {
    if (!availableStoragePaths) return false;
    const trimmed = path.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return false;
    return !availableStoragePaths.has(trimmed);
  };

  for (const word of db.vocabulary as VocabularyEntry[]) {
    const refs = normalizeVocabularyAudioRefs(word.audioRecordings, word.audioUrl);
    if (refs.length === 0) {
      vocabMissingAudio += 1;
      issues.push({
        id: `vocab_no_audio_${word.wordId}`,
        category: 'vocab_missing_audio',
        severity: 'warning',
        title: `"${word.mansakaWord}" (${word.englishTranslation}) has no audio`,
        detail: `Link a native-speaker recording in Dictionary or Audio Recordings.`,
        targetSection: 'vocabulary',
      });
    } else if (availableStoragePaths) {
      for (const ref of refs) {
        if (isMissingFromStorage(ref.path)) {
          brokenAudioLinks += 1;
          issues.push({
            id: `broken_vocab_${word.wordId}_${ref.path}`,
            category: 'broken_audio_link',
            severity: 'error',
            title: `Broken audio on word "${word.mansakaWord}"`,
            detail: `Missing Supabase object: ${ref.path}`,
            targetSection: 'audio_recordings',
          });
        }
      }
    }
  }

  let activityMissingAudio = 0;
  for (const act of db.learning_activities) {
    const needsAudio =
      act.type === 'listeningExercise' || act.type === 'pronunciationPractice';
    const trimmed = act.audioAssetPath.trim();
    if (needsAudio && !trimmed) {
      activityMissingAudio += 1;
      issues.push({
        id: `act_no_audio_${act.activityId}`,
        category: 'activity_missing_audio',
        severity: 'error',
        title: `Activity "${act.questionText}" is missing audio`,
        detail: `${act.type} (${act.activityId}) requires an audioAssetPath.`,
        targetSection: 'learning_activities',
        filterId: act.lessonId,
      });
    } else if (trimmed && isMissingFromStorage(trimmed)) {
      brokenAudioLinks += 1;
      issues.push({
        id: `broken_act_${act.activityId}`,
        category: 'broken_audio_link',
        severity: 'error',
        title: `Broken audio on activity "${act.questionText}"`,
        detail: `Missing Supabase object: ${trimmed}`,
        targetSection: 'learning_activities',
        filterId: act.lessonId,
      });
    }
  }

  if (availableStoragePaths) {
    for (const lesson of db.lessons) {
      for (const fc of lesson.flashcards ?? []) {
        const fcPath = (fc.audioPath ?? '').trim();
        if (fcPath && isMissingFromStorage(fcPath)) {
          brokenAudioLinks += 1;
          issues.push({
            id: `broken_fc_${lesson.lessonId}_${fc.id}`,
            category: 'broken_audio_link',
            severity: 'error',
            title: `Broken flashcard audio in "${lesson.title}"`,
            detail: `Card "${fc.mansaka}" points to missing object: ${fcPath}`,
            targetSection: 'lessons',
            filterId: lesson.unitId,
          });
        }
      }
    }
  }

  const severityOrder: Record<HealthIssueSeverity, number> = {
    error: 0,
    warning: 1,
    info: 2,
  };
  issues.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return {
    issues,
    counts: {
      emptyUnits,
      emptyLessons,
      missingFlashcards,
      vocabMissingAudio,
      activityMissingAudio,
      brokenAudioLinks,
    },
    audioCheckedAgainstStorage: Boolean(availableStoragePaths),
  };
}
