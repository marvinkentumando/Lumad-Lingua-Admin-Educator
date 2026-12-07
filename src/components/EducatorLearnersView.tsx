import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Check,
  Copy,
  Download,
  Flame,
  GraduationCap,
  Search,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AdminRole,
  Classroom,
  LearnerUser,
  LearningUnit,
  Lesson,
  UserProgress,
} from '../types/lumad';
import { toCsvRow } from '../lib/csvExport';
import {
  buildEducatorLearnerRows,
  type EducatorLearnerRow,
  type LearnerLookupResult,
} from '../lib/educatorLearnerHelpers';
import { ConfirmDialog } from './ConfirmDialog';
import { PaginationBar } from './PaginationBar';
import { SlideOverDrawer } from './SlideOverDrawer';

interface EducatorLearnersViewProps {
  classrooms: Classroom[];
  users: LearnerUser[];
  userRoles?: Record<string, AdminRole>;
  units: LearningUnit[];
  lessons: Lesson[];
  progressList: UserProgress[];
  onUpdateClassroom: (classId: string, patch: Partial<Classroom>) => Promise<void>;
  onLookupLearner: (identifier: string) => Promise<LearnerLookupResult>;
  onInspectProgress: (userId: string) => void;
  onNavigateToClassrooms: () => void;
  onNotify?: (message: string) => void;
}

const PAGE_SIZE = 25;

function getInitials(name: string, email: string): string {
  const source = name.trim() || email.trim() || 'L';
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function EducatorLearnersView({
  classrooms,
  users,
  userRoles,
  units,
  lessons,
  progressList,
  onUpdateClassroom,
  onLookupLearner,
  onInspectProgress,
  onNavigateToClassrooms,
  onNotify,
}: EducatorLearnersViewProps) {
  const [search, setSearch] = useState('');
  const [classroomFilter, setClassroomFilter] = useState<string>('all');
  const [schoolYearFilter, setSchoolYearFilter] = useState<string>('all');
  const [supportFilter, setSupportFilter] = useState<'all' | 'needs_support' | 'on_track'>('all');
  const [sortBy, setSortBy] = useState<'default' | 'name' | 'xp' | 'mastery'>('default');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeClassrooms = useMemo(
    () => classrooms.filter((c) => c.status !== 'archived'),
    [classrooms]
  );

  const [enrollDrawerOpen, setEnrollDrawerOpen] = useState(false);
  const [enrollTargetClassId, setEnrollTargetClassId] = useState<string>(
    () => classrooms.find((c) => c.status !== 'archived')?.classId ?? ''
  );
  const [enrollIdentifier, setEnrollIdentifier] = useState('');
  const [enrollSaving, setEnrollSaving] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);

  const [managingLearnerId, setManagingLearnerId] = useState<string | null>(null);
  const [membershipSavingId, setMembershipSavingId] = useState<string | null>(null);
  const [membershipError, setMembershipError] = useState<string | null>(null);
  const [pendingLastRemoval, setPendingLastRemoval] = useState<{
    classroom: Classroom;
    learner: LearnerUser;
  } | null>(null);

  const sortedClassrooms = useMemo(
    () => [...activeClassrooms].sort((a, b) => a.name.localeCompare(b.name)),
    [activeClassrooms]
  );

  useEffect(() => {
    if (sortedClassrooms.length === 0) {
      setEnrollTargetClassId('');
      return;
    }
    if (!sortedClassrooms.some((c) => c.classId === enrollTargetClassId)) {
      setEnrollTargetClassId(sortedClassrooms[0].classId);
    }
  }, [sortedClassrooms, enrollTargetClassId]);

  const availableSchoolYears = useMemo(() => {
    const years = new Set<string>();
    for (const c of activeClassrooms) {
      const sy = (c.schoolYear ?? '').trim();
      if (sy) years.add(sy);
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [activeClassrooms]);

  const allLearnerRows = useMemo(
    () =>
      buildEducatorLearnerRows({
        users,
        classrooms: activeClassrooms,
        progressList,
        lessonsCount: lessons.length,
        units,
        userRoles,
      }),
    [users, activeClassrooms, progressList, lessons.length, units, userRoles]
  );

  const summaryStats = useMemo(() => {
    const total = allLearnerRows.length;
    const avgMastery =
      total > 0
        ? Math.round(allLearnerRows.reduce((sum, r) => sum + r.mastery, 0) / total)
        : 0;
    const needsSupportCount = allLearnerRows.filter((r) => r.needsSupport).length;
    const activeStreaksCount = allLearnerRows.filter((r) => r.user.streakDays > 0).length;
    return { total, avgMastery, needsSupportCount, activeStreaksCount };
  }, [allLearnerRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = allLearnerRows.filter((row) => {
      if (
        classroomFilter !== 'all' &&
        !row.enrolledClassrooms.some((c) => c.classId === classroomFilter)
      ) {
        return false;
      }
      if (schoolYearFilter !== 'all' && !row.schoolYears.includes(schoolYearFilter)) {
        return false;
      }
      if (supportFilter === 'needs_support' && !row.needsSupport) return false;
      if (supportFilter === 'on_track' && row.needsSupport) return false;
      if (!q) return true;
      return (
        row.user.name.toLowerCase().includes(q) ||
        row.user.email.toLowerCase().includes(q) ||
        row.user.userId.toLowerCase().includes(q) ||
        row.enrolledClassrooms.some((c) => c.name.toLowerCase().includes(q))
      );
    });

    if (sortBy === 'default') return filtered;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortBy === 'name') {
        return a.user.name.localeCompare(b.user.name) * dir;
      }
      if (sortBy === 'xp') {
        return (a.user.totalXp - b.user.totalXp) * dir;
      }
      return (a.mastery - b.mastery) * dir;
    });
  }, [allLearnerRows, search, classroomFilter, schoolYearFilter, supportFilter, sortBy, sortDir]);

  const toggleSort = (column: 'name' | 'xp' | 'mastery') => {
    if (sortBy !== column) {
      setSortBy(column);
      setSortDir(column === 'name' ? 'asc' : 'desc');
      return;
    }
    setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
  };

  useEffect(() => {
    setPage(1);
  }, [search, classroomFilter, schoolYearFilter, supportFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, currentPage]);

  const managingLearnerRow = useMemo<EducatorLearnerRow | null>(() => {
    if (!managingLearnerId) return null;
    return allLearnerRows.find((r) => r.user.userId === managingLearnerId) ?? null;
  }, [allLearnerRows, managingLearnerId]);

  const handleCopyId = async (userId: string) => {
    try {
      await navigator.clipboard.writeText(userId);
      setCopiedId(userId);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard errors in restricted environments
    }
  };

  const handleEnrollSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const targetClassroom = sortedClassrooms.find((c) => c.classId === enrollTargetClassId);
    if (!targetClassroom) {
      setEnrollError('Select a classroom to enroll this learner into.');
      return;
    }
    const clean = enrollIdentifier.trim();
    if (!clean) {
      setEnrollError('Enter the learner’s exact email address or User ID (UID).');
      return;
    }

    setEnrollSaving(true);
    setEnrollError(null);
    try {
      const lookup = await onLookupLearner(clean);
      if (!lookup.user) {
        setEnrollError(
          lookup.reason ?? 'No learner account found matching that email address or User ID.'
        );
        return;
      }
      if (targetClassroom.studentIds.includes(lookup.user.userId)) {
        setEnrollError(
          `${lookup.user.name || lookup.user.email} is already enrolled in "${targetClassroom.name}".`
        );
        return;
      }

      await onUpdateClassroom(targetClassroom.classId, {
        studentIds: [...targetClassroom.studentIds, lookup.user.userId],
      });
      setEnrollIdentifier('');
      setEnrollDrawerOpen(false);
      onNotify?.(
        `Enrolled ${lookup.user.name || lookup.user.email} into "${targetClassroom.name}".`
      );
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : 'Unable to enroll learner.');
    } finally {
      setEnrollSaving(false);
    }
  };

  const handleToggleClassroomMembership = async (
    classroom: Classroom,
    learner: LearnerUser,
    isCurrentlyEnrolled: boolean
  ) => {
    if (isCurrentlyEnrolled) {
      const learnerClassCount =
        allLearnerRows.find((r) => r.user.userId === learner.userId)?.enrolledClassrooms.length ??
        0;
      if (learnerClassCount <= 1) {
        setPendingLastRemoval({ classroom, learner });
        return;
      }
    }

    await applyClassroomMembershipChange(classroom, learner, isCurrentlyEnrolled);
  };

  const applyClassroomMembershipChange = async (
    classroom: Classroom,
    learner: LearnerUser,
    remove: boolean
  ) => {
    setMembershipSavingId(classroom.classId);
    setMembershipError(null);
    try {
      const nextIds = remove
        ? classroom.studentIds.filter((id) => id !== learner.userId)
        : classroom.studentIds.includes(learner.userId)
          ? classroom.studentIds
          : [...classroom.studentIds, learner.userId];

      await onUpdateClassroom(classroom.classId, { studentIds: nextIds });
      onNotify?.(
        remove
          ? `Removed ${learner.name || learner.email} from "${classroom.name}".`
          : `Added ${learner.name || learner.email} to "${classroom.name}".`
      );
      if (remove) {
        const remainingCount =
          (allLearnerRows.find((r) => r.user.userId === learner.userId)?.enrolledClassrooms
            .length ?? 1) - 1;
        if (remainingCount <= 0) {
          setManagingLearnerId(null);
        }
      }
    } catch (err) {
      setMembershipError(
        err instanceof Error ? err.message : 'Unable to update classroom enrollment.'
      );
    } finally {
      setMembershipSavingId(null);
    }
  };

  const handleExportCsv = () => {
    const lines = [
      'Learner Name,Email,User ID,Classrooms,School Years,Level,Total XP,Streak Days,Lessons Completed,Total Lessons,Overall Mastery %,Status',
      ...filteredRows.map((row) =>
        toCsvRow([
          row.user.name,
          row.user.email,
          row.user.userId,
          row.enrolledClassrooms.map((c) => c.name).join(' | '),
          row.schoolYears.join(' | '),
          row.user.level,
          row.user.totalXp,
          row.user.streakDays,
          row.completedLessons,
          row.totalLessons,
          row.mastery,
          row.needsSupport ? 'Needs Support' : 'On Track',
        ])
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `lumad-my-learners-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${filteredRows.length} learner record(s) to CSV.`);
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="brand-card p-5">
          <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
            Enrolled Learners
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
              {summaryStats.total}
            </span>
            <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
              across {activeClassrooms.length} class{activeClassrooms.length === 1 ? '' : 'es'}
            </span>
          </div>
        </div>

        <div className="brand-card p-5">
          <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
            Cohort Avg Mastery
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-semantic-green-dark tabular-nums">
              {summaryStats.total > 0 ? `${summaryStats.avgMastery}%` : '—'}
            </span>
            <span className="text-xs font-mono font-medium text-cream-text2 tabular-nums">
              {summaryStats.total > 0 ? `${lessons.length} lessons` : 'No learners'}
            </span>
          </div>
        </div>

        <div className="brand-card p-5">
          <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
            Needs Support
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span
              className={`font-display text-3xl font-bold tabular-nums ${
                summaryStats.needsSupportCount > 0 ? 'text-terracotta' : 'text-cream-text'
              }`}
            >
              {summaryStats.needsSupportCount}
            </span>
            <span className="text-xs font-mono font-medium text-cream-text2">
              &lt;50% mastery or 0d streak
            </span>
          </div>
        </div>

        <div className="brand-card p-5">
          <div className="text-xs font-extrabold uppercase tracking-[1px] text-cream-text2">
            Active Study Streaks
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-gold-800 tabular-nums">
              {summaryStats.activeStreaksCount}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-mono font-medium text-cream-text2 tabular-nums">
              <Flame className="h-3.5 w-3.5 text-gold-600" aria-hidden="true" />
              <span>
                {summaryStats.total > 0
                  ? `${Math.round((summaryStats.activeStreaksCount / summaryStats.total) * 100)}% active`
                  : 'No learners'}
              </span>
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-[240px]">
          <div className="relative w-full sm:flex-1 sm:max-w-xs sm:min-w-[200px]">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cream-text3"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search learners by name, email, UID, or class..."
              className="brand-input w-full py-2 pl-10 pr-3 text-sm"
              aria-label="Search enrolled learners"
            />
          </div>

          {sortedClassrooms.length > 0 && (
            <select
              value={classroomFilter}
              onChange={(e) => setClassroomFilter(e.target.value)}
              aria-label="Filter learners by classroom"
              className="brand-input w-full px-3.5 py-2 text-sm font-medium sm:w-auto"
            >
              <option value="all">All Classrooms</option>
              {sortedClassrooms.map((c) => (
                <option key={c.classId} value={c.classId}>
                  {c.name}
                  {c.schoolYear ? ` (SY ${c.schoolYear})` : ''}
                </option>
              ))}
            </select>
          )}

          {availableSchoolYears.length > 0 && (
            <select
              value={schoolYearFilter}
              onChange={(e) => setSchoolYearFilter(e.target.value)}
              aria-label="Filter learners by school year"
              className="brand-input w-full px-3.5 py-2 text-sm font-medium sm:w-auto"
            >
              <option value="all">All School Years</option>
              {availableSchoolYears.map((sy) => (
                <option key={sy} value={sy}>
                  SY {sy}
                </option>
              ))}
            </select>
          )}

          <select
            value={supportFilter}
            onChange={(e) =>
              setSupportFilter(e.target.value as 'all' | 'needs_support' | 'on_track')
            }
            aria-label="Filter learners by support status"
            className="brand-input w-full px-3.5 py-2 text-sm font-medium sm:w-auto"
          >
            <option value="all">All Statuses</option>
            <option value="needs_support">Needs Support</option>
            <option value="on_track">On Track</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredRows.length === 0}
            className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEnrollError(null);
              setEnrollIdentifier('');
              setEnrollDrawerOpen(true);
            }}
            disabled={sortedClassrooms.length === 0}
            className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap px-4 py-2 text-xs disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4 text-gold-400" aria-hidden="true" />
            <span>Enroll Learner</span>
          </button>
        </div>
      </div>

      {sortedClassrooms.length === 0 ? (
        <div className="brand-card px-6 py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[16px] border border-forest-200 bg-forest-50 text-forest-500">
            <GraduationCap className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-cream-text">
            Create a classroom first
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-cream-text2">
            Learners appear here once they enroll using a classroom join code or are added to one of your classes by email or User ID.
          </p>
          <button
            type="button"
            onClick={onNavigateToClassrooms}
            className="brand-btn-primary mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm"
          >
            <GraduationCap className="h-4 w-4 text-gold-400" aria-hidden="true" />
            <span>Go to My Classrooms</span>
          </button>
        </div>
      ) : allLearnerRows.length === 0 ? (
        <div className="brand-card px-6 py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[16px] border border-gold-300 bg-gold-50 text-gold-800">
            <Users className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-cream-text">
            No enrolled learners yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-cream-text2">
            Share a classroom join code from My Classrooms, or enroll an existing student directly by their exact email address or User ID.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setEnrollError(null);
                setEnrollIdentifier('');
                setEnrollDrawerOpen(true);
              }}
              className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm"
            >
              <UserPlus className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>Enroll by Email or UID</span>
            </button>
            <button
              type="button"
              onClick={onNavigateToClassrooms}
              className="brand-btn-secondary px-4 py-2 text-sm"
            >
              View Join Codes
            </button>
          </div>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="brand-card px-6 py-10 text-center">
          <p className="text-sm text-cream-text2">
            No enrolled learners match your current search or filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setClassroomFilter('all');
              setSchoolYearFilter('all');
              setSupportFilter('all');
            }}
            className="brand-btn-secondary mt-4 px-4 py-2 text-xs"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="brand-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-cream-border bg-cream-tint/55 text-[11px] font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('name')}
                      className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                    >
                      <span>Learner</span>
                      <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="px-4 py-3">Classrooms</th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('xp')}
                      className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                    >
                      <span>Progress &amp; Streak</span>
                      <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('mastery')}
                      className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                    >
                      <span>Mastery</span>
                      <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-border/60">
                {paginatedRows.map((row) => {
                  const { user } = row;
                  return (
                    <tr
                      key={user.userId}
                      className="transition-colors hover:bg-gold-50/70"
                    >
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex items-start gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border border-forest-200 bg-forest-50 font-display text-xs font-bold text-forest-700">
                            {getInitials(user.name, user.email)}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-cream-text truncate max-w-[220px]">
                              {user.name || 'Unnamed Learner'}
                            </div>
                            <div
                              className="text-xs text-cream-text2 truncate max-w-[220px]"
                              title={user.email}
                            >
                              {user.email || 'No email recorded'}
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleCopyId(user.userId)}
                              className="mt-1 inline-flex items-center gap-1 font-mono text-[11px] text-cream-text3 hover:text-cream-text"
                              title="Copy Student User ID"
                            >
                              <span>UID: {user.userId.slice(0, 12)}{user.userId.length > 12 ? '…' : ''}</span>
                              {copiedId === user.userId ? (
                                <Check className="h-3 w-3 text-semantic-green-dark" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3 w-3" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-wrap gap-1.5 max-w-[260px]">
                          {row.enrolledClassrooms.map((c) => (
                            <span
                              key={c.classId}
                              className="inline-flex items-center gap-1 rounded-[10px] border border-cream-border bg-cream-tint/60 px-2 py-0.5 text-xs font-semibold text-cream-text"
                            >
                              <span className="truncate max-w-[140px]">{c.name}</span>
                              {c.schoolYear && (
                                <span className="font-mono text-[10px] text-forest-700">
                                  {c.schoolYear}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="font-mono text-xs font-bold text-cream-text tabular-nums">
                          Lvl {user.level} ·{' '}
                          <span className="text-gold-800">{user.totalXp.toLocaleString()} XP</span>
                        </div>
                        <div className="mt-0.5 text-xs text-cream-text2 tabular-nums">
                          <span className="font-mono">{user.streakDays}d</span> streak ·{' '}
                          <span className="font-mono">
                            {row.completedLessons}/{row.totalLessons}
                          </span>{' '}
                          lessons
                        </div>
                        <div className="mt-0.5 text-[11px] text-cream-text3 truncate max-w-[210px]">
                          Unit: {row.currentUnitTitle}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`font-mono text-sm font-bold tabular-nums ${
                              row.mastery >= 70
                                ? 'text-semantic-green-dark'
                                : row.mastery >= 40
                                  ? 'text-gold-800'
                                  : 'text-terracotta'
                            }`}
                          >
                            {row.mastery}%
                          </span>
                          {row.needsSupport ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-terracotta">
                              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>Needs support</span>
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-semantic-green-dark">
                              On track
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onInspectProgress(user.userId)}
                            className="brand-btn-secondary inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-1.5 text-xs text-forest-600"
                          >
                            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Progress</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMembershipError(null);
                              setManagingLearnerId(user.userId);
                            }}
                            className="brand-btn-secondary inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-1.5 text-xs"
                          >
                            <GraduationCap className="h-3.5 w-3.5 text-forest-500" aria-hidden="true" />
                            <span>Classes</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="border-t border-cream-border bg-cream-tint/20 p-3">
            <PaginationBar
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={filteredRows.length}
              pageSize={PAGE_SIZE}
              itemLabel="learners"
              onPageChange={setPage}
            />
          </div>
        </div>
      )}

      {/* Enroll Learner by Exact Email or UID Drawer */}
      <SlideOverDrawer
        open={enrollDrawerOpen}
        title="Enroll Learner in Classroom"
        subtitle="Add an existing student by exact Email or User ID"
        hasUnsavedChanges={Boolean(enrollIdentifier.trim())}
        onClose={() => setEnrollDrawerOpen(false)}
      >
        <form onSubmit={handleEnrollSubmit} className="space-y-4">
          <div className="rounded-[16px] border border-cream-border bg-cream-tint/45 p-3.5 text-xs leading-relaxed text-cream-text2">
            For student privacy, educators cannot browse the global user directory. Enter a learner&apos;s exact registered email address or Firebase User ID (UID) to enroll them, or share your classroom join code so they can join from the mobile app.
          </div>

          <div>
            <label htmlFor="enroll-target-class" className="block text-xs font-bold text-cream-text">
              Destination Classroom
            </label>
            <select
              id="enroll-target-class"
              value={enrollTargetClassId}
              onChange={(e) => {
                setEnrollTargetClassId(e.target.value);
                if (enrollError) setEnrollError(null);
              }}
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
              required
            >
              {sortedClassrooms.map((c) => (
                <option key={c.classId} value={c.classId}>
                  {c.name}
                  {c.schoolYear ? ` · SY ${c.schoolYear}` : ''} ({c.studentIds.length} enrolled)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="enroll-identifier" className="block text-xs font-bold text-cream-text">
              Learner Email or User ID (UID)
            </label>
            <input
              id="enroll-identifier"
              type="text"
              value={enrollIdentifier}
              onChange={(e) => {
                setEnrollIdentifier(e.target.value);
                if (enrollError) setEnrollError(null);
              }}
              placeholder="e.g., learner@example.com or Firebase UID"
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
              required
            />
          </div>

          {enrollError && (
            <p
              className="rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 px-3.5 py-2.5 text-sm font-medium text-semantic-red-dark"
              role="alert"
            >
              {enrollError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-cream-border/70 pt-4">
            <button
              type="button"
              onClick={() => setEnrollDrawerOpen(false)}
              className="brand-btn-secondary px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={enrollSaving || sortedClassrooms.length === 0}
              className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50"
            >
              <UserPlus className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>{enrollSaving ? 'Enrolling...' : 'Find & Enroll'}</span>
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      {/* Manage Learner Classroom Enrollments Drawer */}
      <SlideOverDrawer
        open={Boolean(managingLearnerRow)}
        title={managingLearnerRow ? managingLearnerRow.user.name || 'Learner Enrollment' : 'Learner Enrollment'}
        subtitle={managingLearnerRow ? managingLearnerRow.user.email || managingLearnerRow.user.userId : undefined}
        copyId={managingLearnerRow?.user.userId}
        onClose={() => setManagingLearnerId(null)}
      >
        {managingLearnerRow && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-3 rounded-[20px] border border-cream-border bg-cream-tint/50 p-4">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.6px] text-cream-text2">
                  Mastery
                </div>
                <div className="mt-0.5 font-display text-xl font-bold text-semantic-green-dark tabular-nums">
                  {managingLearnerRow.mastery}%
                </div>
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.6px] text-cream-text2">
                  XP / Level
                </div>
                <div className="mt-0.5 font-display text-xl font-bold text-gold-800 tabular-nums">
                  Lvl {managingLearnerRow.user.level}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.6px] text-cream-text2">
                  Streak
                </div>
                <div className="mt-0.5 font-display text-xl font-bold text-cream-text tabular-nums">
                  {managingLearnerRow.user.streakDays}d
                </div>
              </div>
            </div>

            {membershipError && (
              <p
                className="rounded-[12px] border border-semantic-red/30 bg-semantic-red/10 px-3 py-2 text-xs font-medium text-semantic-red-dark"
                role="alert"
              >
                {membershipError}
              </p>
            )}

            <div>
              <h3 className="font-display text-sm font-semibold text-cream-text">
                Your Classrooms ({sortedClassrooms.length})
              </h3>
              <p className="mt-0.5 text-xs text-cream-text2">
                Add or remove this learner from the classrooms you manage.
              </p>
              <div className="mt-3 divide-y divide-cream-border/60 rounded-[20px] border border-cream-border bg-cream-surface">
                {sortedClassrooms.map((classroom) => {
                  const isEnrolled = classroom.studentIds.includes(managingLearnerRow.user.userId);
                  const isBusy = membershipSavingId === classroom.classId;
                  return (
                    <div
                      key={classroom.classId}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-cream-text truncate">
                          {classroom.name}
                        </div>
                        <div className="text-xs text-cream-text2">
                          {classroom.schoolOrCenter}
                          {classroom.schoolYear ? ` · SY ${classroom.schoolYear}` : ''}
                        </div>
                      </div>
                      {isEnrolled ? (
                        <button
                          type="button"
                          disabled={Boolean(membershipSavingId)}
                          onClick={() =>
                            void handleToggleClassroomMembership(
                              classroom,
                              managingLearnerRow.user,
                              true
                            )
                          }
                          className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs text-semantic-red-dark disabled:opacity-50"
                        >
                          <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isBusy ? 'Removing...' : 'Remove'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(membershipSavingId)}
                          onClick={() =>
                            void handleToggleClassroomMembership(
                              classroom,
                              managingLearnerRow.user,
                              false
                            )
                          }
                          className="brand-btn-gold inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs disabled:opacity-50"
                        >
                          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isBusy ? 'Adding...' : 'Enroll'}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-cream-border/70 pt-4">
              <button
                type="button"
                onClick={() => {
                  const uid = managingLearnerRow.user.userId;
                  setManagingLearnerId(null);
                  onInspectProgress(uid);
                }}
                className="brand-btn-primary inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm"
              >
                <BarChart3 className="h-4 w-4 text-gold-400" aria-hidden="true" />
                <span>Inspect Full Progress &amp; Lesson Stars</span>
              </button>
            </div>
          </div>
        )}
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(pendingLastRemoval)}
        title="Remove Learner from Last Classroom"
        description={
          pendingLastRemoval
            ? `Removing "${pendingLastRemoval.learner.name || pendingLastRemoval.learner.email}" from "${pendingLastRemoval.classroom.name}" will unenroll them from all of your classrooms. Their Lumad Lingua account and learning progress will not be deleted.`
            : ''
        }
        confirmLabel="Remove from Class"
        isLoading={Boolean(membershipSavingId)}
        onCancel={() => setPendingLastRemoval(null)}
        onConfirm={() => {
          if (!pendingLastRemoval) return;
          const { classroom, learner } = pendingLastRemoval;
          setPendingLastRemoval(null);
          void applyClassroomMembershipChange(classroom, learner, true);
        }}
      />
    </div>
  );
}
