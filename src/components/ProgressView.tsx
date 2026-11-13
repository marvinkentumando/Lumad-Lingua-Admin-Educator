import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, Search, Star } from 'lucide-react';
import type { LearnerUser, Lesson, UserProgress } from '../types/lumad';
import { SlideOverDrawer } from './SlideOverDrawer';

interface ProgressViewProps {
  progressList: UserProgress[];
  users: LearnerUser[];
  lessons: Lesson[];
  initialUserId?: string;
}

export function ProgressView({
  progressList,
  users,
  lessons,
  initialUserId,
}: ProgressViewProps) {
  const [search, setSearch] = useState('');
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

  const filteredProgress = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...progressList]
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
  }, [progressList, search, userMap]);

  const lessonMetrics = useMemo(() => {
    return lessons.map((lesson) => {
      let completions = 0;
      let starSum = 0;
      let starEntries = 0;

      for (const prog of progressList) {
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
        progressList.length > 0 ? Math.round((completions / progressList.length) * 100) : 0;

      return {
        lesson,
        completions,
        avgStars,
        completionRate,
      };
    });
  }, [lessons, progressList]);

  const selectedUser = selectedProgress ? userMap.get(selectedProgress.userId) : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 max-w-sm min-w-[220px]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter telemetry by learner name or UID..."
            className="w-full rounded-md border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
            aria-label="Search learner progress telemetry"
          />
        </div>
        <div className="text-xs font-mono text-slate-500 tabular-nums">
          Showing {filteredProgress.length} of {progressList.length} learner telemetry records
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="px-4 py-3">Learner</th>
                <th className="px-4 py-3">Document ID (`userId`)</th>
                <th className="px-4 py-3 text-right">Lessons Completed</th>
                <th className="px-4 py-3 text-right">Avg Stars</th>
                <th className="px-4 py-3">Overall Mastery</th>
                <th className="px-4 py-3 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProgress.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-sm text-slate-500">
                    No user_progress telemetry records found.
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
                    <tr key={prog.userId} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">
                          {user ? user.name : 'Unknown Learner'}
                        </div>
                        <div className="text-xs text-slate-500">{user?.email ?? '—'}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{prog.userId}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-800 tabular-nums">
                        {prog.totalLessonsCompleted} / {lessons.length}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-800 tabular-nums">
                        {avgStars} / 3.0
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3 min-w-[160px]">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full bg-emerald-700 transition-all"
                              style={{
                                width: `${Math.min(100, Math.max(0, prog.overallMasteryPercentage))}%`,
                              }}
                            />
                          </div>
                          <span className="w-10 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums">
                            {prog.overallMasteryPercentage}%
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedProgress(prog)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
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

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">Per-Lesson Completion Telemetry</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Aggregated completions and mean star ratings across all learners.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="px-4 py-3">Lesson</th>
                <th className="px-4 py-3 text-right">Completed Learners</th>
                <th className="px-4 py-3 text-right">Completion Rate</th>
                <th className="px-4 py-3 text-right">Mean Star Rating</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lessonMetrics.map(({ lesson, completions, avgStars, completionRate }) => (
                <tr key={lesson.lessonId} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{lesson.title}</div>
                    <div className="font-mono text-[11px] text-slate-400">{lesson.lessonId}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-800 tabular-nums">
                    {completions} / {progressList.length}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-800 tabular-nums">
                    {completionRate}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-amber-700 tabular-nums">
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
        subtitle={selectedProgress ? `Document ID: user_progress/${selectedProgress.userId}` : undefined}
        onClose={() => setSelectedProgress(null)}
      >
        {selectedProgress && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 rounded-md border border-slate-200 bg-slate-50 p-4">
              <div>
                <div className="text-xs text-slate-500">Total Lessons Completed</div>
                <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                  {selectedProgress.totalLessonsCompleted}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Overall Mastery</div>
                <div className="mt-1 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
                  {selectedProgress.overallMasteryPercentage}%
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Lesson Stars (`lessonStars` &amp; `completedLessonIds`)
              </h3>
              <div className="mt-3 divide-y divide-slate-100 rounded-md border border-slate-200">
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
                              completed ? 'text-emerald-700' : 'text-slate-300'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="text-sm font-medium text-slate-900 truncate">
                            {lesson.title}
                          </span>
                        </div>
                        <div className="ml-6 font-mono text-[11px] text-slate-400">
                          {lesson.lessonId} · {completed ? 'Completed' : 'Pending'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0" aria-label={`${stars} out of 3 stars`}>
                        {[1, 2, 3].map((n) => (
                          <Star
                            key={n}
                            className={`h-4 w-4 ${
                              n <= stars
                                ? 'fill-amber-400 text-amber-500'
                                : 'text-slate-200'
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
