import { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  GraduationCap,
  Lock,
  RefreshCw,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import type { AdminRole, AuditLogEntry, LumadDatabase, NavSection } from '../types/lumad';
import {
  AUDIT_ACTION_LABELS,
  getAuditActionBadgeClasses,
  getRecentAuditLogs,
} from '../lib/auditHelpers';

interface OverviewViewProps {
  db: LumadDatabase;
  adminRole: AdminRole;
  adminRoles?: Record<string, AdminRole>;
  auditLogs?: AuditLogEntry[];
  auditLogsLoading?: boolean;
  auditSyncError?: string | null;
  onRefreshAuditLogs?: () => void;
  onNavigate: (section: NavSection, filterId?: string) => void;
  onOpenHealthAudit?: () => void;
}

export function OverviewView({
  db,
  adminRole,
  adminRoles,
  auditLogs = [],
  auditLogsLoading = false,
  auditSyncError = null,
  onRefreshAuditLogs,
  onNavigate,
  onOpenHealthAudit,
}: OverviewViewProps) {
  const isAdmin = adminRole === 'admin';

  const {
    learnerUsers,
    activeClassrooms,
    archivedClassroomsCount,
    unlockedUnits,
    avgMastery,
    hasMasteryData,
    sortedUnits,
    progressByUserId,
    unitTitleById,
    userById,
    enrolledStudentIds,
    avgClassMastery,
    hasClassMasteryData,
    studentsNeedingSupport,
    studentsNeedingSupportTotal,
    unitCountsById,
    classroomHealthRows,
  } = useMemo(() => {
    const learners = db.users.filter((u) => {
      const r = adminRoles?.[u.userId];
      return !r || r === 'learner';
    });
    const learnerIds = new Set(learners.map((u) => u.userId));
    const progressForLearners = db.user_progress.filter((p) => learnerIds.has(p.userId));

    const activeClasses = db.classrooms.filter((c) => c.status !== 'archived');
    const archivedCount = db.classrooms.length - activeClasses.length;

    const unlocked = db.learning_units.filter((u) => u.isUnlocked).length;
    const masteryDataExists = progressForLearners.length > 0;
    const masteryAvg = masteryDataExists
      ? Math.round(
          progressForLearners.reduce((sum, p) => sum + p.overallMasteryPercentage, 0) /
            progressForLearners.length
        )
      : 0;

    const unitsSorted = [...db.learning_units].sort((a, b) => a.unitNumber - b.unitNumber);

    const progressMap = new Map(db.user_progress.map((p) => [p.userId, p]));
    const unitTitleMap = new Map(db.learning_units.map((u) => [u.unitId, u.title]));
    const userMap = new Map(learners.map((u) => [u.userId, u]));

    const activityCountsByLesson = new Map<string, number>();
    for (const act of db.learning_activities) {
      activityCountsByLesson.set(
        act.lessonId,
        (activityCountsByLesson.get(act.lessonId) ?? 0) + 1
      );
    }

    const countsByUnit = new Map<string, { lessons: number; activities: number }>();
    for (const lesson of db.lessons) {
      const entry = countsByUnit.get(lesson.unitId) ?? { lessons: 0, activities: 0 };
      entry.lessons += 1;
      entry.activities += activityCountsByLesson.get(lesson.lessonId) ?? 0;
      countsByUnit.set(lesson.unitId, entry);
    }

    const enrolledIds = new Set(
      activeClasses
        .flatMap((c) => c.studentIds)
        .filter((id) => {
          const r = adminRoles?.[id];
          return !r || r === 'learner';
        })
    );
    const enrolled = learners.filter((u) => enrolledIds.has(u.userId));
    const cohort = isAdmin ? (enrolled.length > 0 ? enrolled : learners) : enrolled;
    const cohortWithProgress = cohort.filter((u) => progressMap.has(u.userId));
    const classMasteryDataExists = cohort.length > 0 && cohortWithProgress.length > 0;

    const classMasteryAvg =
      cohortWithProgress.length > 0
        ? Math.round(
            cohortWithProgress.reduce(
              (sum, u) => sum + (progressMap.get(u.userId)?.overallMasteryPercentage ?? 0),
              0
            ) / cohortWithProgress.length
          )
        : 0;

    const allNeedingSupport = cohort
      .map((student) => {
        const prog = progressMap.get(student.userId);
        const mastery = prog?.overallMasteryPercentage ?? 0;
        return { student, mastery, completed: prog?.totalLessonsCompleted ?? 0 };
      })
      .filter(({ student, mastery }) => mastery < 50 || student.streakDays === 0)
      .sort((a, b) => a.mastery - b.mastery);
    const needingSupport = allNeedingSupport.slice(0, 6);

    const healthRows = activeClasses
      .map((classroom) => {
        const classLearners = classroom.studentIds
          .map((id) => userMap.get(id))
          .filter((u): u is NonNullable<typeof u> => Boolean(u));
        const classProgressLearners = classLearners.filter((u) => progressMap.has(u.userId));
        const hasClassProgress = classProgressLearners.length > 0;
        const classMastery = hasClassProgress
          ? Math.round(
              classProgressLearners.reduce(
                (sum, u) => sum + (progressMap.get(u.userId)?.overallMasteryPercentage ?? 0),
                0
              ) / classProgressLearners.length
            )
          : 0;
        return {
          classroom,
          enrolledCount: classLearners.length,
          hasClassProgress,
          avgMastery: classMastery,
        };
      })
      .sort((a, b) => b.enrolledCount - a.enrolledCount)
      .slice(0, 5);

    return {
      learnerUsers: learners,
      activeClassrooms: activeClasses,
      archivedClassroomsCount: archivedCount,
      unlockedUnits: unlocked,
      avgMastery: masteryAvg,
      hasMasteryData: masteryDataExists,
      sortedUnits: unitsSorted,
      progressByUserId: progressMap,
      unitTitleById: unitTitleMap,
      userById: userMap,
      enrolledStudentIds: enrolledIds,
      avgClassMastery: classMasteryAvg,
      hasClassMasteryData: classMasteryDataExists,
      studentsNeedingSupport: needingSupport,
      studentsNeedingSupportTotal: allNeedingSupport.length,
      unitCountsById: countsByUnit,
      classroomHealthRows: healthRows,
    };
  }, [db, adminRoles, isAdmin]);

  const recentAuditLogs = useMemo(() => getRecentAuditLogs(auditLogs, 5), [auditLogs]);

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
                {activeClassrooms.length}
              </span>
              <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
                {archivedClassroomsCount > 0
                  ? `${archivedClassroomsCount} archived`
                  : 'active cohorts'}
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
                {studentsNeedingSupportTotal} need support
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('learners')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
            >
              <span>Manage my learners</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="brand-card p-5">
            <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
              Average Class Mastery
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="font-display text-3xl font-bold text-semantic-green-dark tabular-nums">
                {hasClassMasteryData ? `${avgClassMastery}%` : '—'}
              </span>
              <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
                {hasClassMasteryData ? `${db.lessons.length} lessons total` : 'No progress data'}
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
              {activeClassrooms.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-cream-text2">
                  No active classrooms configured yet. Create or restore a cohort in My Classrooms to enroll students.
                </div>
              ) : (
                activeClassrooms.map((classroom) => {
                  const enrolled = classroom.studentIds
                    .map((id) => userById.get(id))
                    .filter((u): u is NonNullable<typeof u> => Boolean(u));
                  const enrolledWithProgress = enrolled.filter((u) =>
                    progressByUserId.has(u.userId)
                  );
                  const hasRowProgress = enrolledWithProgress.length > 0;
                  const classAvgMastery = hasRowProgress
                    ? Math.round(
                        enrolledWithProgress.reduce(
                          (sum, u) =>
                            sum + (progressByUserId.get(u.userId)?.overallMasteryPercentage ?? 0),
                          0
                        ) / enrolledWithProgress.length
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
                        <div className="flex flex-wrap items-center gap-2 text-xs text-cream-text2">
                          <GraduationCap className="h-3.5 w-3.5 text-forest-500" aria-hidden="true" />
                          <span>{classroom.schoolOrCenter || 'Community Learning Center'}</span>
                          {classroom.schoolYear && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-semibold text-forest-700">
                                SY {classroom.schoolYear}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center font-mono font-bold text-gold-800 dark:text-gold-400 bg-gold-500/10 px-1.5 py-0.5 rounded-[6px]">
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
                            {enrolled.length} student{enrolled.length === 1 ? '' : 's'}
                          </div>
                          <div className="text-xs font-mono font-bold text-semantic-green-dark tabular-nums">
                            {enrolled.length === 0
                              ? 'No learners'
                              : hasRowProgress
                                ? `${classAvgMastery}% avg mastery`
                                : 'No progress yet'}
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
                  {studentsNeedingSupportTotal > studentsNeedingSupport.length
                    ? `Showing top ${studentsNeedingSupport.length} of ${studentsNeedingSupportTotal} requiring support.`
                    : 'Learners under 50% mastery or with an inactive study streak.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('learners')}
                className="whitespace-nowrap shrink-0 text-xs font-bold text-forest-500 hover:text-forest-400"
              >
                {studentsNeedingSupportTotal > studentsNeedingSupport.length ? 'View all' : 'My learners'}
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
              {enrolledStudentIds.size} enrolled in classes
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('users')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
          >
            <span>Manage accounts</span>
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
              {hasMasteryData ? `${avgMastery}%` : '—'}
            </span>
            <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
              {hasMasteryData
                ? `${activeClassrooms.length} active classrooms`
                : 'No progress data'}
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
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cream-border bg-cream-tint/45 px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-cream-text">
                  Curriculum Hierarchy
                </h2>
                <p className="mt-0.5 text-xs text-cream-text2">
                  Units ordered by sequence, showing lesson counts and unlock state.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {onOpenHealthAudit && (
                  <button
                    type="button"
                    onClick={onOpenHealthAudit}
                    className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-gold-800 dark:text-gold-400" aria-hidden="true" />
                    <span>Health Audit</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('lessons')}
                  className="whitespace-nowrap shrink-0 text-xs font-bold text-forest-500 hover:text-forest-400"
                >
                  All lessons
                </button>
              </div>
            </div>
          <div className="divide-y divide-cream-border/60">
            {sortedUnits.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-cream-text2">
                No learning units configured yet.
              </div>
            ) : (
              sortedUnits.map((unit) => {
                const counts = unitCountsById.get(unit.unitId) ?? { lessons: 0, activities: 0 };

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
                        {counts.lessons} lessons · {counts.activities} activities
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
                Classroom Cohort Health
              </h2>
              <p className="mt-0.5 text-xs text-cream-text2">
                Active classrooms, lead educators, and cohort mastery overview.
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
            {classroomHealthRows.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-cream-text2">
                No active classrooms registered yet.
              </div>
            ) : (
              classroomHealthRows.map(({ classroom, enrolledCount, hasClassProgress, avgMastery: classMastery }) => (
                <div
                  key={classroom.classId}
                  className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-gold-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-sm text-cream-text truncate">
                      {classroom.name}
                    </div>
                    <div className="mt-0.5 text-xs text-cream-text2 truncate">
                      Lead: {classroom.educatorEmail || 'Unassigned'}
                      {classroom.schoolYear ? ` · SY ${classroom.schoolYear}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs font-bold text-cream-text tabular-nums">
                      {enrolledCount} learner{enrolledCount === 1 ? '' : 's'}
                    </div>
                    <div className="font-mono text-xs font-semibold text-semantic-green-dark tabular-nums">
                      {enrolledCount === 0
                        ? 'No learners'
                        : hasClassProgress
                          ? `${classMastery}% avg mastery`
                          : 'No progress yet'}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <section className="brand-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cream-border bg-cream-tint/45 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-forest-500/12 text-forest-700">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-cream-text">
                Recent Administrative Activity
              </h2>
              <p className="mt-0.5 text-xs text-cream-text2">
                The 5 most recent system updates, curriculum changes, and role actions.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {onRefreshAuditLogs && (
              <button
                type="button"
                onClick={onRefreshAuditLogs}
                disabled={auditLogsLoading}
                className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-bold disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-forest-600 ${auditLogsLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('audit_logs')}
              className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-bold text-forest-500 hover:text-forest-400"
            >
              <span>View full audit log</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {auditSyncError && (
          <div
            className="border-b border-gold-400/50 bg-gold-50 px-5 py-2.5 text-xs font-medium text-gold-900"
            role="status"
          >
            Audit log sync notice: {auditSyncError}.
          </div>
        )}

        <div className="divide-y divide-cream-border/60">
          {auditLogsLoading && recentAuditLogs.length === 0 ? (
            Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={`audit_skeleton_${idx}`}
                className="flex items-center justify-between gap-4 px-5 py-3.5 animate-pulse"
              >
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-28 rounded bg-cream-tint" />
                  <div className="h-3.5 w-2/3 rounded bg-cream-tint/80" />
                </div>
                <div className="h-3.5 w-32 rounded bg-cream-tint" />
              </div>
            ))
          ) : recentAuditLogs.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-cream-text2">
              No administrative audit events recorded yet.
            </div>
          ) : (
            recentAuditLogs.map((entry) => {
              const entryStatus = entry.status ?? 'success';
              const actionLabel = AUDIT_ACTION_LABELS[entry.action] ?? entry.action;
              const actorLabel = entry.actorName?.trim() || entry.actorEmail;

              return (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-gold-50"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-[10px] border px-2 py-0.5 text-[11px] font-bold ${getAuditActionBadgeClasses(
                          entry.action
                        )}`}
                      >
                        {actionLabel}
                      </span>
                      {entryStatus === 'failed' && (
                        <span className="inline-flex items-center rounded-[10px] border border-semantic-red/30 bg-semantic-red/12 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-semantic-red-dark">
                          Failed
                        </span>
                      )}
                      <span className="font-mono text-[11px] font-semibold text-cream-text2">
                        {entry.collection}
                        {entry.targetId ? ` / ${entry.targetId}` : ''}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-cream-text truncate">
                      {entry.summary}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-xs font-semibold text-cream-text">
                      {actorLabel}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-cream-text2 tabular-nums">
                      {new Date(entry.createdAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
