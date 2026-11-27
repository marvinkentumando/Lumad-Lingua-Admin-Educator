import { AlertTriangle, ArrowRight, GraduationCap, Lock, Unlock } from 'lucide-react';
import type { AdminRole, LumadDatabase, NavSection } from '../types/lumad';

interface OverviewViewProps {
  db: LumadDatabase;
  adminRole: AdminRole;
  adminRoles?: Record<string, AdminRole>;
  onNavigate: (section: NavSection, filterId?: string) => void;
}

export function OverviewView({ db, adminRole, adminRoles, onNavigate }: OverviewViewProps) {
  const isAdmin = adminRole === 'admin';
  const learnerUsers = db.users.filter((u) => {
    const r = adminRoles?.[u.userId];
    return !r || r === 'learner';
  });
  const learnerUserIds = new Set(learnerUsers.map((u) => u.userId));
  const learnerProgress = db.user_progress.filter((p) => learnerUserIds.has(p.userId));

  const unlockedUnits = db.learning_units.filter((u) => u.isUnlocked).length;
  const avgMastery =
    learnerProgress.length > 0
      ? Math.round(
          learnerProgress.reduce((sum, p) => sum + p.overallMasteryPercentage, 0) /
            learnerProgress.length
        )
      : 0;
  const totalXpSum = learnerUsers.reduce((sum, u) => sum + u.totalXp, 0);

  const sortedUnits = [...db.learning_units].sort((a, b) => a.unitNumber - b.unitNumber);
  const topLearners = [...learnerUsers].sort((a, b) => b.totalXp - a.totalXp).slice(0, 5);

  const progressByUserId = new Map(db.user_progress.map((p) => [p.userId, p]));
  const unitTitleById = new Map(db.learning_units.map((u) => [u.unitId, u.title]));
  const userById = new Map(db.users.map((u) => [u.userId, u]));

  // Educator cohort metrics
  const enrolledStudentIds = new Set(db.classrooms.flatMap((c) => c.studentIds));
  const enrolledStudents = learnerUsers.filter((u) => enrolledStudentIds.has(u.userId));
  const cohortStudents = enrolledStudents.length > 0 ? enrolledStudents : learnerUsers;

  const avgClassMastery =
    cohortStudents.length > 0
      ? Math.round(
          cohortStudents.reduce(
            (sum, u) => sum + (progressByUserId.get(u.userId)?.overallMasteryPercentage ?? 0),
            0
          ) / cohortStudents.length
        )
      : avgMastery;

  const studentsNeedingSupport = cohortStudents
    .map((student) => {
      const prog = progressByUserId.get(student.userId);
      const mastery = prog?.overallMasteryPercentage ?? 0;
      return { student, mastery, completed: prog?.totalLessonsCompleted ?? 0 };
    })
    .filter(({ student, mastery }) => mastery < 50 || student.streakDays === 0)
    .sort((a, b) => a.mastery - b.mastery)
    .slice(0, 6);

  if (!isAdmin) {
    return (
      <div className="space-y-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="brand-card p-5">
            <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
              My Classrooms
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
                {db.classrooms.length}
              </span>
              <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
                active cohorts
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('classrooms')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
            >
              <span>Manage classrooms</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="brand-card p-5">
            <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
              Enrolled Students
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
                {enrolledStudentIds.size}
              </span>
              <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
                {studentsNeedingSupport.length} need support
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('classrooms')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
            >
              <span>Open class rosters</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="brand-card p-5">
            <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
              Average Class Mastery
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="font-display text-3xl font-bold text-semantic-green-dark tabular-nums">
                {avgClassMastery}%
              </span>
              <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
                {db.lessons.length} lessons total
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics_dashboard')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
            >
              <span>Inspect student progress</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="brand-card p-5">
            <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
              Mansaka Dictionary
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
                {db.vocabulary.length}
              </span>
              <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
                {db.learning_units.length} units
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('vocabulary')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
            >
              <span>Open dictionary reference</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <section className="brand-card overflow-hidden xl:col-span-7">
            <div className="flex items-center justify-between border-b border-cream-border bg-cream-tint/45 px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-cream-text">
                  Classrooms &amp; Unit Pacing
                </h2>
                <p className="mt-0.5 text-xs text-cream-text2">
                  Active Mansaka cohorts, join codes, and assigned learning units.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('classrooms')}
                className="whitespace-nowrap shrink-0 text-xs font-bold text-forest-500 hover:text-forest-400"
              >
                All classrooms
              </button>
            </div>
            <div className="divide-y divide-cream-border/60">
              {db.classrooms.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-cream-text2">
                  No classrooms configured yet. Create a cohort in My Classrooms to enroll students.
                </div>
              ) : (
                db.classrooms.map((classroom) => {
                  const enrolled = classroom.studentIds
                    .map((id) => userById.get(id))
                    .filter((u): u is NonNullable<typeof u> => Boolean(u));
                  const classAvgMastery =
                    enrolled.length > 0
                      ? Math.round(
                          enrolled.reduce(
                            (sum, u) =>
                              sum + (progressByUserId.get(u.userId)?.overallMasteryPercentage ?? 0),
                            0
                          ) / enrolled.length
                        )
                      : 0;
                  const assignedTitles = classroom.assignedUnitIds
                    .map((id) => unitTitleById.get(id))
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <div
                      key={classroom.classId}
                      className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-gold-50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-xs text-cream-text2">
                          <GraduationCap className="h-3.5 w-3.5 text-forest-500" aria-hidden="true" />
                          <span>{classroom.schoolOrCenter || 'Community Learning Center'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-bold text-gold-800">
                            {classroom.joinCode}
                          </span>
                        </div>
                        <div className="mt-0.5 font-display text-base font-semibold text-cream-text truncate">
                          {classroom.name}
                        </div>
                        {assignedTitles && (
                          <div className="mt-0.5 text-xs text-cream-text2 truncate">
                            Units: {assignedTitles}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-4 shrink-0">
                        <div className="text-right">
                          <div className="text-xs font-mono font-semibold text-cream-text tabular-nums">
                            {enrolled.length} students
                          </div>
                          <div className="text-xs font-mono font-bold text-semantic-green-dark tabular-nums">
                            {classAvgMastery}% avg mastery
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onNavigate('classrooms')}
                          className="brand-btn-secondary whitespace-nowrap px-3.5 py-1.5 text-xs"
                        >
                          Roster
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="brand-card overflow-hidden xl:col-span-5">
            <div className="flex items-center justify-between border-b border-cream-border bg-cream-tint/45 px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-cream-text">
                  Students Needing Support
                </h2>
                <p className="mt-0.5 text-xs text-cream-text2">
                  Learners under 50% mastery or with an inactive study streak.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('analytics_dashboard')}
                className="whitespace-nowrap shrink-0 text-xs font-bold text-forest-500 hover:text-forest-400"
              >
                Full analytics
              </button>
            </div>
            <div className="divide-y divide-cream-border/60">
              {studentsNeedingSupport.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-cream-text2">
                  All enrolled learners are on track with active streaks and ≥ 50% mastery.
                </div>
              ) : (
                studentsNeedingSupport.map(({ student, mastery, completed }) => {
                  const unitTitle = unitTitleById.get(student.currentUnitId) ?? 'Unassigned';
                  return (
                    <div
                      key={student.userId}
                      className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-gold-50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <AlertTriangle
                            className="h-3.5 w-3.5 shrink-0 text-terracotta"
                            aria-hidden="true"
                          />
                          <span className="font-semibold text-sm text-cream-text truncate">
                            {student.name}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-cream-text2 truncate">
                          {unitTitle} ·{' '}
                          <span className="font-mono tabular-nums">{completed}</span> lessons ·{' '}
                          <span className="font-mono tabular-nums">{student.streakDays}d</span> streak
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="font-mono text-xs font-bold text-terracotta tabular-nums">
                          {mastery}%
                        </span>
                        <button
                          type="button"
                          onClick={() => onNavigate('analytics_dashboard', student.userId)}
                          className="brand-btn-secondary whitespace-nowrap px-2.5 py-1 text-xs"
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
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="brand-card p-5">
          <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
            Learner Accounts
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
              {learnerUsers.length}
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

        <div className="brand-card p-5">
          <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
            Average Mastery
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
              {avgMastery}%
            </span>
            <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
              {db.classrooms.length} classrooms
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('analytics_dashboard')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
          >
            <span>Open analytics</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="brand-card overflow-hidden xl:col-span-7">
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
              onClick={() => onNavigate('analytics_dashboard')}
              className="whitespace-nowrap shrink-0 text-xs font-bold text-forest-500 hover:text-forest-400"
            >
              Full analytics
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
      </div>
    </div>
  );
}
