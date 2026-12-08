import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Star } from 'lucide-react';
import type {
  LearnerUser,
  LearningUnit,
  Lesson,
  PronunciationAttemptRecord,
  QuizAttemptRecord,
  UserProgress,
} from '../../types/lumad';
import type { ScopedLearnerRow } from '../../lib/learningAnalytics';
import { SPEECH_ALGORITHM_LABELS } from '../../lib/learningAnalytics';
import { SlideOverDrawer } from '../SlideOverDrawer';

interface LearnerMasteryDrawerProps {
  userId: string | null;
  selectedUser?: LearnerUser;
  selectedProgress?: UserProgress;
  selectedRow?: ScopedLearnerRow;
  activeUnitId: string;
  units: LearningUnit[];
  lessons: Lesson[];
  quizAttempts: QuizAttemptRecord[];
  pronunciationAttempts: PronunciationAttemptRecord[];
  zIndexClass?: string;
  onClose: () => void;
}

type DrawerTab = 'lessons' | 'quizzes' | 'speaking';

export function LearnerMasteryDrawer({
  userId,
  selectedUser,
  selectedProgress,
  selectedRow,
  activeUnitId,
  units,
  lessons,
  quizAttempts,
  pronunciationAttempts,
  zIndexClass = 'z-50',
  onClose,
}: LearnerMasteryDrawerProps) {
  const [scopeToActiveUnit, setScopeToActiveUnit] = useState(activeUnitId !== 'all');
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('lessons');

  useEffect(() => {
    setScopeToActiveUnit(activeUnitId !== 'all');
  }, [activeUnitId, userId]);

  useEffect(() => {
    setDrawerTab('lessons');
  }, [userId]);

  const sortedUnits = useMemo(
    () => [...units].sort((a, b) => a.unitNumber - b.unitNumber),
    [units]
  );

  const unitOrderMap = useMemo(
    () => new Map(sortedUnits.map((u) => [u.unitId, u.unitNumber])),
    [sortedUnits]
  );

  const activeUnit = useMemo(
    () => (activeUnitId !== 'all' ? sortedUnits.find((u) => u.unitId === activeUnitId) : undefined),
    [activeUnitId, sortedUnits]
  );

  const showUnitScoped = Boolean(activeUnit) && scopeToActiveUnit;

  const displayedLessons = useMemo(() => {
    const filtered = showUnitScoped
      ? lessons.filter((l) => l.unitId === activeUnitId)
      : lessons;
    return [...filtered].sort((a, b) => {
      const ua = unitOrderMap.get(a.unitId) ?? 999;
      const ub = unitOrderMap.get(b.unitId) ?? 999;
      if (ua !== ub) return ua - ub;
      return a.lessonOrder - b.lessonOrder;
    });
  }, [activeUnitId, lessons, showUnitScoped, unitOrderMap]);

  const displayedLessonIdSet = useMemo(
    () => new Set(displayedLessons.map((l) => l.lessonId)),
    [displayedLessons]
  );

  const lessonsByUnit = useMemo(() => {
    const groups: Array<{ unit?: LearningUnit; lessons: Lesson[] }> = [];
    const byUnit = new Map<string, Lesson[]>();
    for (const lesson of displayedLessons) {
      const arr = byUnit.get(lesson.unitId) ?? [];
      arr.push(lesson);
      byUnit.set(lesson.unitId, arr);
    }
    for (const u of sortedUnits) {
      const unitLessons = byUnit.get(u.unitId);
      if (unitLessons && unitLessons.length > 0) {
        groups.push({ unit: u, lessons: unitLessons });
        byUnit.delete(u.unitId);
      }
    }
    for (const remaining of byUnit.values()) {
      if (remaining.length > 0) {
        groups.push({ lessons: remaining });
      }
    }
    return groups;
  }, [displayedLessons, sortedUnits]);

  const completedLessonIds = selectedProgress?.completedLessonIds ?? [];
  const lessonStars = selectedProgress?.lessonStars ?? {};

  const totalCompleted = showUnitScoped
    ? displayedLessons.filter((l) => completedLessonIds.includes(l.lessonId)).length
    : selectedProgress?.totalLessonsCompleted ?? selectedRow?.completedLessons ?? 0;

  const masteryPct = showUnitScoped
    ? displayedLessons.length > 0
      ? Math.min(100, Math.round((totalCompleted / displayedLessons.length) * 100))
      : 0
    : selectedProgress?.overallMasteryPercentage ?? selectedRow?.overallMasteryPercentage ?? 0;

  const learnerQuizAttempts = useMemo(() => {
    if (!userId) return [];
    return quizAttempts.filter((qa) => {
      if (qa.userId !== userId) return false;
      if (showUnitScoped && qa.lessonId && !displayedLessonIdSet.has(qa.lessonId)) return false;
      return true;
    });
  }, [displayedLessonIdSet, quizAttempts, showUnitScoped, userId]);

  const learnerPronAttempts = useMemo(() => {
    if (!userId) return [];
    return pronunciationAttempts.filter((pa) => {
      if (pa.userId !== userId) return false;
      if (showUnitScoped && pa.lessonId && !displayedLessonIdSet.has(pa.lessonId)) return false;
      return true;
    });
  }, [displayedLessonIdSet, pronunciationAttempts, showUnitScoped, userId]);

  const lessonTitleMap = useMemo(
    () => new Map(lessons.map((l) => [l.lessonId, l.title])),
    [lessons]
  );

  return (
    <SlideOverDrawer
      open={Boolean(userId)}
      title={
        selectedUser
          ? `${selectedUser.name} — Mastery`
          : selectedRow
            ? `${selectedRow.name} — Mastery`
            : 'Learner Mastery Breakdown'
      }
      zIndexClass={zIndexClass}
      onClose={onClose}
    >
      {userId && (
        <div className="space-y-5">
          {activeUnit && (
            <div
              className="flex items-center gap-1 rounded-[12px] border border-cream-border bg-cream-surface p-1 text-xs"
              role="group"
              aria-label="Mastery drawer curriculum scope"
            >
              <button
                type="button"
                aria-pressed={scopeToActiveUnit}
                onClick={() => setScopeToActiveUnit(true)}
                className={`flex-1 rounded-[9px] px-2.5 py-1.5 font-bold transition-colors truncate ${
                  scopeToActiveUnit
                    ? 'bg-forest-500 text-gold-50 dark:bg-gold-500 dark:text-forest-900'
                    : 'text-cream-text2 hover:text-cream-text'
                }`}
              >
                Unit {activeUnit.unitNumber} Only
              </button>
              <button
                type="button"
                aria-pressed={!scopeToActiveUnit}
                onClick={() => setScopeToActiveUnit(false)}
                className={`flex-1 rounded-[9px] px-2.5 py-1.5 font-bold transition-colors whitespace-nowrap ${
                  !scopeToActiveUnit
                    ? 'bg-forest-500 text-gold-50 dark:bg-gold-500 dark:text-forest-900'
                    : 'text-cream-text2 hover:text-cream-text'
                }`}
              >
                All Units
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 rounded-[20px] border border-cream-border bg-cream-tint/50 p-4">
            <div>
              <div className="text-xs font-semibold text-cream-text2">
                {showUnitScoped ? `Unit ${activeUnit?.unitNumber} Completed` : 'Total Lessons Completed'}
              </div>
              <div className="mt-1 font-display text-2xl font-bold text-cream-text tabular-nums">
                {totalCompleted}
                {showUnitScoped ? ` / ${displayedLessons.length}` : ''}
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-cream-text2">
                {showUnitScoped ? 'Unit Mastery' : 'Overall Mastery'}
              </div>
              <div className="mt-1 font-display text-2xl font-bold text-semantic-green-dark tabular-nums">
                {masteryPct}%
              </div>
            </div>
          </div>

          <div
            className="flex items-center gap-1 rounded-[12px] border border-cream-border bg-cream-surface p-1 text-xs"
            role="tablist"
            aria-label="Learner telemetry views"
          >
            {(
              [
                { id: 'lessons', label: `Lesson Stars (${displayedLessons.length})` },
                { id: 'quizzes', label: `Quizzes (${learnerQuizAttempts.length})` },
                { id: 'speaking', label: `Speaking (${learnerPronAttempts.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={drawerTab === tab.id}
                onClick={() => setDrawerTab(tab.id)}
                className={`flex-1 rounded-[9px] px-2 py-1.5 font-bold transition-colors whitespace-nowrap ${
                  drawerTab === tab.id
                    ? 'bg-forest-500 text-gold-50 dark:bg-gold-500 dark:text-forest-900'
                    : 'text-cream-text2 hover:text-cream-text'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {drawerTab === 'lessons' && (
            <div className="space-y-4">
              {lessonsByUnit.length === 0 ? (
                <div className="rounded-[16px] border border-cream-border bg-cream-surface p-6 text-center text-xs text-cream-text2">
                  No lessons available in this view.
                </div>
              ) : (
                lessonsByUnit.map((group, groupIdx) => (
                  <div key={group.unit?.unitId ?? `ungrouped-${groupIdx}`}>
                    <h3 className="font-display text-sm font-semibold text-cream-text">
                      {group.unit
                        ? `Unit ${group.unit.unitNumber}: ${group.unit.title}`
                        : 'Other Lessons'}
                    </h3>
                    <div className="mt-2 divide-y divide-cream-border/60 rounded-[18px] border border-cream-border bg-cream-surface">
                      {group.lessons.map((lesson) => {
                        const completed = completedLessonIds.includes(lesson.lessonId);
                        const stars = lessonStars[lesson.lessonId] ?? 0;

                        return (
                          <div
                            key={lesson.lessonId}
                            className="flex items-center justify-between gap-3 px-4 py-3"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <CheckCircle2
                                  className={`h-4 w-4 shrink-0 ${
                                    completed ? 'text-semantic-green-dark' : 'text-cream-border'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="truncate text-sm font-semibold text-cream-text">
                                  {lesson.title}
                                </span>
                              </div>
                              <div className="ml-6 text-xs text-cream-text2">
                                {completed ? 'Completed' : 'Pending'}
                              </div>
                            </div>

                            <div
                              className="flex shrink-0 items-center gap-1"
                              aria-label={`${stars} out of 3 stars`}
                            >
                              {[1, 2, 3].map((n) => (
                                <Star
                                  key={n}
                                  className={`h-4 w-4 ${
                                    n <= stars
                                      ? 'fill-gold-500 text-gold-800 dark:text-gold-400'
                                      : 'text-cream-border'
                                  }`}
                                  aria-hidden="true"
                                />
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {drawerTab === 'quizzes' && (
            <div className="divide-y divide-cream-border/60 rounded-[18px] border border-cream-border bg-cream-surface">
              {learnerQuizAttempts.length === 0 ? (
                <div className="p-6 text-center text-xs text-cream-text2">
                  No quiz attempts recorded for this learner under the active filter.
                </div>
              ) : (
                learnerQuizAttempts.map((qa) => (
                  <div
                    key={qa.attemptId}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-cream-text">
                        {lessonTitleMap.get(qa.lessonId) ?? qa.lessonId}
                      </div>
                      <div className="font-mono text-[11px] text-cream-text2 tabular-nums">
                        {qa.correctCount}/{qa.totalQuestions} correct · {qa.passed ? 'Passed' : 'Needs Review'} ·{' '}
                        {new Date(qa.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div
                      className={`shrink-0 font-mono text-sm font-bold tabular-nums ${
                        qa.passed ? 'text-semantic-green-dark' : 'text-terracotta'
                      }`}
                    >
                      {Math.round(qa.scorePercentage)}%
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {drawerTab === 'speaking' && (
            <div className="divide-y divide-cream-border/60 rounded-[18px] border border-cream-border bg-cream-surface">
              {learnerPronAttempts.length === 0 ? (
                <div className="p-6 text-center text-xs text-cream-text2">
                  No speaking attempts recorded for this learner under the active filter.
                </div>
              ) : (
                learnerPronAttempts.map((pa) => (
                  <div
                    key={pa.attemptId}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-cream-text">
                        {pa.targetMansaka}
                      </div>
                      <div className="font-mono text-[11px] text-cream-text2 tabular-nums">
                        {(pa.algorithm && SPEECH_ALGORITHM_LABELS[pa.algorithm]) || pa.algorithm || 'Speech check'} ·{' '}
                        {new Date(pa.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div
                      className={`shrink-0 font-mono text-sm font-bold tabular-nums ${
                        pa.accuracyScore >= 75 ? 'text-semantic-green-dark' : 'text-terracotta'
                      }`}
                    >
                      {pa.accuracyScore.toFixed(1)}%
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </SlideOverDrawer>
  );
}
