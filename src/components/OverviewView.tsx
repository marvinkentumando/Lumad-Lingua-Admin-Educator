import { ArrowRight, Lock, Unlock } from 'lucide-react';
import type { LumadDatabase, NavSection } from '../types/lumad';

interface OverviewViewProps {
  db: LumadDatabase;
  onNavigate: (section: NavSection, filterId?: string) => void;
}

export function OverviewView({ db, onNavigate }: OverviewViewProps) {
  const unlockedUnits = db.learning_units.filter((u) => u.isUnlocked).length;
  const avgMastery =
    db.user_progress.length > 0
      ? Math.round(
          db.user_progress.reduce((sum, p) => sum + p.overallMasteryPercentage, 0) /
            db.user_progress.length
        )
      : 0;
  const totalXpSum = db.users.reduce((sum, u) => sum + u.totalXp, 0);

  const sortedUnits = [...db.learning_units].sort((a, b) => a.unitNumber - b.unitNumber);
  const topLearners = [...db.users].sort((a, b) => b.totalXp - a.totalXp).slice(0, 5);

  const progressByUserId = new Map(db.user_progress.map((p) => [p.userId, p]));
  const unitTitleById = new Map(db.learning_units.map((u) => [u.unitId, u.title]));

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Learner Accounts</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {db.users.length}
            </span>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {totalXpSum.toLocaleString()} total XP
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('users')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
          >
            <span>Manage learners</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Curriculum Path</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {db.learning_units.length} units
            </span>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {unlockedUnits} unlocked · {db.lessons.length} lessons
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('learning_units')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
          >
            <span>Open curriculum</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Mansaka Dictionary</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {db.vocabulary.length}
            </span>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {db.learning_activities.length} exercises
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('vocabulary')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
          >
            <span>Browse dictionary</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Average Mastery</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {avgMastery}%
            </span>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {db.achievements.length} badges
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('user_progress')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
          >
            <span>View telemetry</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white xl:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Curriculum Hierarchy</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Units ordered by sequence, showing lesson counts and unlock state.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('lessons')}
              className="whitespace-nowrap shrink-0 text-xs font-medium text-emerald-700 hover:text-emerald-800"
            >
              All lessons
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {sortedUnits.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-slate-500">
                No learning units configured yet.
              </div>
            ) : (
              sortedUnits.map((unit) => {
                const unitLessons = db.lessons.filter((l) => l.unitId === unit.unitId);
                const lessonIdSet = new Set(unitLessons.map((l) => l.lessonId));
                const activityCount = db.learning_activities.filter((a) =>
                  lessonIdSet.has(a.lessonId)
                ).length;

                return (
                  <div
                    key={unit.unitId}
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-slate-50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-medium text-slate-700 tabular-nums">
                          Unit {unit.unitNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{unit.category}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            unit.isUnlocked ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {unit.isUnlocked ? (
                            <>
                              <Unlock className="h-3 w-3" aria-hidden="true" />
                              <span>Unlocked</span>
                            </>
                          ) : (
                            <>
                              <Lock className="h-3 w-3" aria-hidden="true" />
                              <span>Locked</span>
                            </>
                          )}
                        </span>
                      </div>
                      <div className="mt-0.5 text-sm font-medium text-slate-900 truncate">
                        {unit.title}
                      </div>
                    </div>

                    <div className="flex items-center gap-5 shrink-0">
                      <div className="text-right text-xs font-mono text-slate-600 tabular-nums">
                        {unitLessons.length} lessons · {activityCount} activities
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('lessons', unit.unitId)}
                        className="whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Inspect
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white xl:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Learner Standings</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Top learners by XP with mastery and active unit placement.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('user_progress')}
              className="whitespace-nowrap shrink-0 text-xs font-medium text-emerald-700 hover:text-emerald-800"
            >
              Full telemetry
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {topLearners.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-slate-500">
                No learner accounts registered.
              </div>
            ) : (
              topLearners.map((learner) => {
                const prog = progressByUserId.get(learner.userId);
                const mastery = prog ? prog.overallMasteryPercentage : 0;
                const unitTitle = unitTitleById.get(learner.currentUnitId) ?? learner.currentUnitId;

                return (
                  <div
                    key={learner.userId}
                    className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-slate-50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-slate-900 truncate">{learner.name}</div>
                      <div className="mt-0.5 text-xs text-slate-500 truncate">
                        Lvl <span className="font-mono tabular-nums">{learner.level}</span> ·{' '}
                        <span className="font-mono tabular-nums">{learner.streakDays}d</span> streak ·{' '}
                        {unitTitle}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {learner.totalXp.toLocaleString()} XP
                      </div>
                      <div className="font-mono text-xs text-emerald-700 tabular-nums">
                        {mastery}% mastery
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
