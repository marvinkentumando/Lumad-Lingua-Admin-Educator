import { ArrowRight, Lock, Unlock } from 'lucide-react';
import type { AdminRole, LumadDatabase, NavSection } from '../types/lumad';

interface OverviewViewProps {
  db: LumadDatabase;
  adminRole: AdminRole;
  onNavigate: (section: NavSection, filterId?: string) => void;
}

export function OverviewView({ db, adminRole, onNavigate }: OverviewViewProps) {
  const isSuperAdmin = adminRole === 'superAdmin';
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
        {isSuperAdmin && (
          <div className="brand-card p-5">
            <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
              Learner Accounts
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
                {db.users.length}
              </span>
              <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
                {totalXpSum.toLocaleString()} total XP
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('users')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
            >
              <span>Manage learners</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="brand-card p-5">
          <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
            Learning Units
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
              {db.learning_units.length}
            </span>
            <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
              {unlockedUnits} unlocked
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('learning_units')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
          >
            <span>Open curriculum</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {!isSuperAdmin && (
          <div className="brand-card p-5">
            <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
              Lessons &amp; Activities
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
                {db.lessons.length}
              </span>
              <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
                {db.learning_activities.length} exercises
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('lessons')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
            >
              <span>Manage lessons</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="brand-card p-5">
          <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
            Mansaka Dictionary
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
              {db.vocabulary.length}
            </span>
            <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
              {db.learning_activities.length} exercises
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('vocabulary')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
          >
            <span>Browse dictionary</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {isSuperAdmin ? (
          <div className="brand-card p-5">
            <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
              Average Mastery
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
                {avgMastery}%
              </span>
              <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
                {db.achievements.length} badges
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('user_progress')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
            >
              <span>View telemetry</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="brand-card p-5">
            <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
              Achievements
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
                {db.achievements.length}
              </span>
              <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
                gamification badges
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('achievements')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
            >
              <span>Manage badges</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section
          className={`brand-card overflow-hidden ${
            isSuperAdmin ? 'xl:col-span-7' : 'xl:col-span-12'
          }`}
        >
          <div className="flex items-center justify-between border-b border-cream-border bg-cream-tint/45 px-5 py-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-cream-text">
                Curriculum Hierarchy
              </h2>
              <p className="mt-0.5 text-xs text-cream-text2">
                Units ordered by sequence, showing lesson counts and unlock state.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('lessons')}
              className="whitespace-nowrap shrink-0 text-xs font-bold text-forest-500 hover:text-forest-400"
            >
              All lessons
            </button>
          </div>
          <div className="divide-y divide-cream-border/60">
            {sortedUnits.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-cream-text2">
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
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-gold-50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs text-cream-text2">
                        <span className="font-mono font-semibold text-cream-text tabular-nums">
                          Unit {unit.unitNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{unit.category}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`inline-flex items-center gap-1 font-bold ${
                            unit.isUnlocked ? 'text-semantic-green-dark' : 'text-terracotta'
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
                      <div className="mt-0.5 font-display text-base font-semibold text-cream-text truncate">
                        {unit.title}
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right text-xs font-mono text-cream-text2 tabular-nums">
                        {unitLessons.length} lessons · {activityCount} activities
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('lessons', unit.unitId)}
                        className="brand-btn-secondary whitespace-nowrap px-3.5 py-1.5 text-xs"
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

        {isSuperAdmin && (
          <section className="brand-card overflow-hidden xl:col-span-5">
            <div className="flex items-center justify-between border-b border-cream-border bg-cream-tint/45 px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-cream-text">
                  Learner Standings
                </h2>
                <p className="mt-0.5 text-xs text-cream-text2">
                  Top learners by XP with mastery and active unit placement.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('user_progress')}
                className="whitespace-nowrap shrink-0 text-xs font-bold text-forest-500 hover:text-forest-400"
              >
                Full telemetry
              </button>
            </div>
            <div className="divide-y divide-cream-border/60">
              {topLearners.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-cream-text2">
                  No learner accounts registered.
                </div>
              ) : (
                topLearners.map((learner) => {
                  const prog = progressByUserId.get(learner.userId);
                  const mastery = prog ? prog.overallMasteryPercentage : 0;
                  const unitTitle = unitTitleById.get(learner.currentUnitId) ?? 'Unassigned';

                  return (
                    <div
                      key={learner.userId}
                      className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-gold-50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-sm text-cream-text truncate">
                          {learner.name}
                        </div>
                        <div className="mt-0.5 text-xs text-cream-text2 truncate">
                          Lvl <span className="font-mono tabular-nums">{learner.level}</span> ·{' '}
                          <span className="font-mono tabular-nums">{learner.streakDays}d</span> streak ·{' '}
                          {unitTitle}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-sm font-bold text-gold-800 tabular-nums">
                          {learner.totalXp.toLocaleString()} XP
                        </div>
                        <div className="font-mono text-xs font-semibold text-semantic-green-dark tabular-nums">
                          {mastery}% mastery
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}


