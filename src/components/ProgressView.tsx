import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, Search, Star } from 'lucide-react';
import type { Classroom, LearnerUser, Lesson, UserProgress } from '../types/lumad';
import { SlideOverDrawer } from './SlideOverDrawer';

interface ProgressViewProps {
  progressList: UserProgress[];
  users: LearnerUser[];
  lessons: Lesson[];
  classrooms?: Classroom[];
  initialUserId?: string;
}

export function ProgressView({
  progressList,
  users,
  lessons,
  classrooms = [],
  initialUserId,
}: ProgressViewProps) {
  const [search, setSearch] = useState('');
  const [classroomFilter, setClassroomFilter] = useState<string>('all');
  const [selectedProgress, setSelectedProgress] = useState<UserProgress | null>(null);

  const userMap = useMemo(() => new Map(users.map((u) => [u.userId, u])), [users]);
  const lessonMap = useMemo(() => new Map(lessons.map((l) => [l.lessonId, l])), [lessons]);

  useEffect(() => {
    if (initialUserId) {
      const found = progressList.find((p) => p.userId === initialUserId);
      if (found) {
        setSelectedProgress(found);
      }
    }
  }, [initialUserId, progressList]);

  const classroomScopedProgress = useMemo(() => {
    if (classroomFilter === 'all') return progressList;
    const selectedClass = classrooms.find((c) => c.classId === classroomFilter);
    if (!selectedClass) return progressList;
    const allowedIds = new Set(selectedClass.studentIds);
    return progressList.filter((p) => allowedIds.has(p.userId));
  }, [progressList, classrooms, classroomFilter]);

  const filteredProgress = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...classroomScopedProgress]
      .sort((a, b) => b.overallMasteryPercentage - a.overallMasteryPercentage)
      .filter((p) => {
        if (!q) return true;
        const user = userMap.get(p.userId);
        return (
          p.userId.toLowerCase().includes(q) ||
          (user?.name.toLowerCase().includes(q) ?? false) ||
          (user?.email.toLowerCase().includes(q) ?? false)
        );
      });
  }, [classroomScopedProgress, search, userMap]);

  const lessonMetrics = useMemo(() => {
    return lessons.map((lesson) => {
      let completions = 0;
      let starSum = 0;
      let starEntries = 0;

      for (const prog of classroomScopedProgress) {
        if (prog.completedLessonIds.includes(lesson.lessonId)) {
          completions += 1;
        }
        const stars = prog.lessonStars[lesson.lessonId];
        if (typeof stars === 'number') {
          starSum += stars;
          starEntries += 1;
        }
      }

      const avgStars = starEntries > 0 ? (starSum / starEntries).toFixed(1) : '—';
      const completionRate =
        classroomScopedProgress.length > 0
          ? Math.round((completions / classroomScopedProgress.length) * 100)
          : 0;

      return {
        lesson,
        completions,
        avgStars,
        completionRate,
      };
    });
  }, [lessons, classroomScopedProgress]);

  const selectedUser = selectedProgress ? userMap.get(selectedProgress.userId) : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm min-w-[220px]">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cream-text3"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter telemetry by learner name or email..."
              className="brand-input w-full py-2 pl-10 pr-3 text-sm"
              aria-label="Search learner progress telemetry"
            />
          </div>

          {classrooms.length > 0 && (
            <select
              value={classroomFilter}
              onChange={(e) => setClassroomFilter(e.target.value)}
              aria-label="Filter progress by classroom"
              className="brand-input px-3.5 py-2 text-sm font-medium"
            >
              <option value="all">All Learners ({progressList.length})</option>
              {classrooms.map((c) => (
                <option key={c.classId} value={c.classId}>
                  {c.name} ({c.studentIds.length})
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
          Showing {filteredProgress.length} of {classroomScopedProgress.length} learner telemetry records
        </div>
      </div>

      <div className="brand-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                <th className="px-4 py-3">Learner</th>
                <th className="px-4 py-3 text-right">Lessons Completed</th>
                <th className="px-4 py-3 text-right">Avg Stars</th>
                <th className="px-4 py-3">Overall Mastery</th>
                <th className="px-4 py-3 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-border/60">
              {filteredProgress.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-sm text-cream-text2">
                    No learner mastery telemetry records found.
                  </td>
                </tr>
              ) : (
                filteredProgress.map((prog) => {
                  const user = userMap.get(prog.userId);
                  const starVals = Object.values(prog.lessonStars);
                  const avgStars =
                    starVals.length > 0
                      ? (starVals.reduce((a, b) => a + b, 0) / starVals.length).toFixed(1)
                      : '0.0';

                  return (
                    <tr key={prog.userId} className="transition-colors hover:bg-gold-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-cream-text">
                          {user ? user.name : 'Unknown Learner'}
                        </div>
                        <div className="text-xs text-cream-text2">{user?.email ?? '—'}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium text-cream-text tabular-nums">
                        {prog.totalLessonsCompleted} / {lessons.length}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-gold-800 tabular-nums">
                        {avgStars} / 3.0
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3 min-w-[160px]">
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-cream-tint">
                            <div
                              className="h-full rounded-full bg-forest-500 transition-all"
                              style={{
                                width: `${Math.min(100, Math.max(0, prog.overallMasteryPercentage))}%`,
                              }}
                            />
                          </div>
                          <span className="w-10 text-right font-mono text-xs font-bold text-cream-text tabular-nums">
                            {prog.overallMasteryPercentage}%
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedProgress(prog)}
                          className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs text-forest-500"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Lesson Stars</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <section className="brand-card overflow-hidden">
        <div className="border-b border-cream-border bg-cream-tint/40 px-5 py-4">
          <h2 className="font-display text-lg font-semibold text-cream-text">
            Per-Lesson Completion Telemetry
          </h2>
          <p className="mt-0.5 text-xs text-cream-text2">
            Aggregated completions and mean star ratings across all learners.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                <th className="px-4 py-3">Lesson</th>
                <th className="px-4 py-3 text-right">Completed Learners</th>
                <th className="px-4 py-3 text-right">Completion Rate</th>
                <th className="px-4 py-3 text-right">Mean Star Rating</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-border/60">
              {lessonMetrics.map(({ lesson, completions, avgStars, completionRate }) => (
                <tr key={lesson.lessonId} className="transition-colors hover:bg-gold-50">
                  <td className="px-4 py-3">
                    <div className="font-display text-base font-semibold text-cream-text">
                      {lesson.title}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-medium text-cream-text tabular-nums">
                    {completions} / {classroomScopedProgress.length}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-forest-500 tabular-nums">
                    {completionRate}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-bold text-gold-800 tabular-nums">
                    {avgStars}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <SlideOverDrawer
        open={Boolean(selectedProgress)}
        title={selectedUser ? `${selectedUser.name} — Mastery` : 'Learner Mastery Breakdown'}
        subtitle={selectedProgress ? `ID: ${selectedProgress.userId}` : undefined}
        copyId={selectedProgress?.userId}
        onClose={() => setSelectedProgress(null)}
      >
        {selectedProgress && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 rounded-[20px] border border-cream-border bg-cream-tint/50 p-4">
              <div>
                <div className="text-xs font-semibold text-cream-text2">
                  Total Lessons Completed
                </div>
                <div className="mt-1 font-display text-2xl font-bold text-cream-text tabular-nums">
                  {selectedProgress.totalLessonsCompleted}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold text-cream-text2">Overall Mastery</div>
                <div className="mt-1 font-display text-2xl font-bold text-semantic-green-dark tabular-nums">
                  {selectedProgress.overallMasteryPercentage}%
                </div>
              </div>
            </div>

            <div>
              <h3 className="font-display text-base font-semibold text-cream-text">
                Lesson Stars &amp; Completed Lessons
              </h3>
              <div className="mt-3 divide-y divide-cream-border/60 rounded-[20px] border border-cream-border bg-cream-surface">
                {lessons.map((lesson) => {
                  const completed = selectedProgress.completedLessonIds.includes(lesson.lessonId);
                  const stars = selectedProgress.lessonStars[lesson.lessonId] ?? 0;

                  return (
                    <div
                      key={lesson.lessonId}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <CheckCircle2
                            className={`h-4 w-4 shrink-0 ${
                              completed ? 'text-semantic-green' : 'text-cream-border'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="text-sm font-semibold text-cream-text truncate">
                            {lesson.title}
                          </span>
                        </div>
                        <div className="ml-6 text-xs text-cream-text2">
                          {completed ? 'Completed' : 'Pending'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0" aria-label={`${stars} out of 3 stars`}>
                        {[1, 2, 3].map((n) => (
                          <Star
                            key={n}
                            className={`h-4 w-4 ${
                              n <= stars
                                ? 'fill-gold-500 text-gold-700'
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
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
}
