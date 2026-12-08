import type { LearningActivity, LearningUnit, Lesson } from '../types/lumad';
import { toCsvRow } from './csvExport.ts';

export function buildUnitsCsv(
  units: LearningUnit[],
  unitCountsById?: Map<string, { lessons: number; activities: number }>
): string {
  const header = toCsvRow([
    'unitId',
    'unitNumber',
    'title',
    'category',
    'description',
    'isUnlocked',
    'lessonCount',
    'activityCount',
  ]);
  const rows = units.map((unit) => {
    const counts = unitCountsById?.get(unit.unitId);
    return toCsvRow([
      unit.unitId,
      unit.unitNumber,
      unit.title,
      unit.category,
      unit.description,
      unit.isUnlocked ? 'true' : 'false',
      counts?.lessons ?? 0,
      counts?.activities ?? 0,
    ]);
  });
  return [header, ...rows].join('\n');
}

export function buildLessonsCsv(
  lessons: Lesson[],
  unitMap: Map<string, LearningUnit>,
  activityCountByLessonId?: Map<string, number>
): string {
  const header = toCsvRow([
    'lessonId',
    'unitId',
    'unitNumber',
    'unitTitle',
    'lessonOrder',
    'title',
    'description',
    'xpReward',
    'flashcardCount',
    'activityCount',
  ]);
  const rows = lessons.map((lesson) => {
    const unit = unitMap.get(lesson.unitId);
    return toCsvRow([
      lesson.lessonId,
      lesson.unitId,
      unit?.unitNumber ?? '',
      unit?.title ?? '',
      lesson.lessonOrder,
      lesson.title,
      lesson.description,
      lesson.xpReward,
      lesson.flashcards?.length ?? 0,
      activityCountByLessonId?.get(lesson.lessonId) ?? 0,
    ]);
  });
  return [header, ...rows].join('\n');
}

export function buildActivitiesCsv(
  activities: LearningActivity[],
  lessonMap: Map<string, Lesson>,
  unitMap: Map<string, LearningUnit>
): string {
  const header = toCsvRow([
    'activityId',
    'lessonId',
    'lessonTitle',
    'unitNumber',
    'activityOrder',
    'type',
    'questionText',
    'options',
    'correctOption',
    'correctArrangement',
    'targetMansaka',
    'audioAssetPath',
    'xpReward',
  ]);
  const rows = activities.map((act) => {
    const lesson = lessonMap.get(act.lessonId);
    const unit = lesson ? unitMap.get(lesson.unitId) : undefined;
    const isChoice =
      act.type === 'multipleChoice' ||
      act.type === 'listeningExercise' ||
      act.type === 'wordMatching';
    return toCsvRow([
      act.activityId,
      act.lessonId,
      lesson?.title ?? '',
      unit?.unitNumber ?? '',
      act.activityOrder ?? '',
      act.type,
      act.questionText,
      (act.options ?? []).join(' | '),
      isChoice ? (act.correctOptionIndex ?? 0) + 1 : '',
      (act.correctArrangement ?? []).join(' | '),
      act.targetMansaka,
      act.audioAssetPath,
      act.xpReward,
    ]);
  });
  return [header, ...rows].join('\n');
}
