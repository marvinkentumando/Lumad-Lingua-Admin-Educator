import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { fetchPronunciationAttempts, fetchQuizAttempts } from '../lib/firestoreService';
import { toCsvRow } from '../lib/csvExport';
import { buildLearningAnalytics } from '../lib/learningAnalytics';
import type {
  AdminRole,
  LumadDatabase,
  NavSection,
  PronunciationAlgorithm,
  PronunciationAttemptRecord,
  QuizAttemptRecord,
} from '../types/lumad';
import { formatStatValue, useAnalyticsChartPalette } from './analytics/analyticsChartTheme';
import {
  CurriculumQuizzesSection,
  MasteryLearnersSection,
  XpSpeakingSection,
} from './analytics/AnalyticsChartsSections';
import {
  LearnerRosterDrawer,
  type LearnerSortColumn,
  type LearnerTierFilter,
  LessonBreakdownDrawer,
  type LessonSortColumn,
} from './analytics/AnalyticsTablesSection';
import { LearnerMasteryDrawer } from './analytics/LearnerMasteryDrawer';

interface AnalyticsDashboardViewProps {
  db: LumadDatabase;
  userRoles?: Record<string, AdminRole>;
  isEducatorView?: boolean;
  configuredPronunciationAlgorithm?: PronunciationAlgorithm;
  initialFocusUserId?: string;
  onClearFocusUser?: () => void;
  onNavigate: (section: NavSection, filterId?: string) => void;
  onNotify?: (message: string) => void;
}

type DimensionTab = 'mastery' | 'curriculum' | 'engagement';
type DateRangeFilter = 'all' | '7d' | '30d' | '90d';

const ANALYTICS_PAGE_SIZE = 15;

const DATE_RANGE_LABELS: Record<DateRangeFilter, string> = {
  all: 'All Time Attempts',
  '7d': 'Last 7 Days',
  '30d': 'Last 30 Days',
  '90d': 'Last 90 Days',
};

export function AnalyticsDashboardView({
  db,
  userRoles,
  isEducatorView = false,
  configuredPronunciationAlgorithm = 'dtw_hmm',
  initialFocusUserId,
  onClearFocusUser,
  onNavigate,
  onNotify,
}: AnalyticsDashboardViewProps) {
  const chartPalette = useAnalyticsChartPalette();

  const [classroomId, setClassroomId] = useState<string>('all');
  const [unitId, setUnitId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRangeFilter>('all');
  const [dimensionTab, setDimensionTab] = useState<DimensionTab>('mastery');

  const [rosterDrawerOpen, setRosterDrawerOpen] = useState(false);
  const [lessonDrawerOpen, setLessonDrawerOpen] = useState(false);
  const [tierFilter, setTierFilter] = useState<LearnerTierFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(initialFocusUserId ?? null);
  const [lessonSortBy, setLessonSortBy] = useState<LessonSortColumn>('order');
  const [lessonSortDir, setLessonSortDir] = useState<'asc' | 'desc'>('asc');
  const [lessonPage, setLessonPage] = useState(1);
  const [learnerSortBy, setLearnerSortBy] = useState<LearnerSortColumn>('mastery');
  const [learnerSortDir, setLearnerSortDir] = useState<'asc' | 'desc'>('asc');
  const [learnerPage, setLearnerPage] = useState(1);

  const [quizAttempts, setQuizAttempts] = useState<QuizAttemptRecord[]>([]);
  const [pronunciationAttempts, setPronunciationAttempts] = useState<PronunciationAttemptRecord[]>([]);
  const [telemetryLoading, setTelemetryLoading] = useState(true);
  const [telemetryInitialized, setTelemetryInitialized] = useState(false);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [telemetryRestricted, setTelemetryRestricted] = useState(false);
  const [telemetryTruncated, setTelemetryTruncated] = useState(false);
  const telemetryRequestIdRef = useRef(0);

  useEffect(() => {
    if (initialFocusUserId) {
      setSelectedUserId(initialFocusUserId);
    }
  }, [initialFocusUserId]);

  useEffect(() => {
    if (classroomId !== 'all' && !db.classrooms.some((c) => c.classId === classroomId)) {
      setClassroomId('all');
    }
  }, [classroomId, db.classrooms]);

  useEffect(() => {
    if (unitId !== 'all' && !db.learning_units.some((u) => u.unitId === unitId)) {
      setUnitId('all');
    }
  }, [unitId, db.learning_units]);

  const isLearnerId = useCallback(
    (uid: string) => {
      const role = userRoles?.[uid];
      return !role || role === 'learner';
    },
    [userRoles]
  );

  const learnerUsers = useMemo(
    () => db.users.filter((u) => isLearnerId(u.userId)),
    [db.users, isLearnerId]
  );

  const scopedUserIdsKey = useMemo(() => {
    if (classroomId !== 'all') {
      const selectedClass = db.classrooms.find((c) => c.classId === classroomId);
      const ids = selectedClass ? selectedClass.studentIds.filter(isLearnerId) : [];
      return `scoped:${Array.from(new Set(ids)).sort().join(',')}`;
    }
    if (isEducatorView) {
      const ids = learnerUsers.map((u) => u.userId);
      return `scoped:${Array.from(new Set(ids)).sort().join(',')}`;
    }
    return 'global';
  }, [classroomId, db.classrooms, isEducatorView, isLearnerId, learnerUsers]);

  const stableScopedUserIds = useMemo<string[] | undefined>(() => {
    if (scopedUserIdsKey === 'global') return undefined;
    const raw = scopedUserIdsKey.slice('scoped:'.length);
    return raw ? raw.split(',') : [];
  }, [scopedUserIdsKey]);

  const loadExtendedTelemetry = useCallback(
    async (forceRefresh = false) => {
      const requestId = ++telemetryRequestIdRef.current;
      setTelemetryLoading(true);
      setTelemetryError(null);
      try {
        const [quizRes, pronRes] = await Promise.all([
          fetchQuizAttempts({ forceRefresh, scopedUserIds: stableScopedUserIds }),
          fetchPronunciationAttempts({ forceRefresh, scopedUserIds: stableScopedUserIds }),
        ]);
        if (requestId !== telemetryRequestIdRef.current) return;
        setQuizAttempts(quizRes.records);
        setPronunciationAttempts(pronRes.records);
        setTelemetryRestricted(Boolean(quizRes.restricted || pronRes.restricted));
        setTelemetryTruncated(Boolean(quizRes.truncated || pronRes.truncated));
      } catch (err) {
        if (requestId !== telemetryRequestIdRef.current) return;
        setTelemetryError(
          err instanceof Error
            ? err.message
            : 'Unable to load extended quiz and pronunciation telemetry.'
        );
      } finally {
        if (requestId === telemetryRequestIdRef.current) {
          setTelemetryLoading(false);
          setTelemetryInitialized(true);
        }
      }
    },
    [stableScopedUserIds]
  );

  useEffect(() => {
    void loadExtendedTelemetry(false);
  }, [loadExtendedTelemetry]);

  const sortedUnits = useMemo(
    () => [...db.learning_units].sort((a, b) => a.unitNumber - b.unitNumber),
    [db.learning_units]
  );

  const selectedClassroom = useMemo(
    () => (classroomId !== 'all' ? db.classrooms.find((c) => c.classId === classroomId) : undefined),
    [classroomId, db.classrooms]
  );

  const sortedClassrooms = useMemo(
    () =>
      [...db.classrooms].sort((a, b) => {
        const aArch = a.status === 'archived' ? 1 : 0;
        const bArch = b.status === 'archived' ? 1 : 0;
        if (aArch !== bArch) return aArch - bArch;
        return a.name.localeCompare(b.name);
      }),
    [db.classrooms]
  );

  const dateRangeApplied = dateRange !== 'all';

  const scopedQuizAttempts = useMemo(() => {
    if (dateRange === 'all') return quizAttempts;
    const days = dateRange === '7d' ? 7 : dateRange === '30d' ? 30 : 90;
    const cutoff = Date.now() - days * 86_400_000;
    return quizAttempts.filter((a) => {
      const ts = new Date(a.createdAt).getTime();
      return !Number.isNaN(ts) && ts >= cutoff;
    });
  }, [quizAttempts, dateRange]);

  const scopedPronunciationAttempts = useMemo(() => {
    if (dateRange === 'all') return pronunciationAttempts;
    const days = dateRange === '7d' ? 7 : dateRange === '30d' ? 30 : 90;
    const cutoff = Date.now() - days * 86_400_000;
    return pronunciationAttempts.filter((a) => {
      const ts = new Date(a.createdAt).getTime();
      return !Number.isNaN(ts) && ts >= cutoff;
    });
  }, [pronunciationAttempts, dateRange]);

  const analytics = useMemo(
    () =>
      buildLearningAnalytics(db, {
        classroomId,
        unitId,
        dateRangeApplied,
        quizAttempts: scopedQuizAttempts,
        pronunciationAttempts: scopedPronunciationAttempts,
        configuredAlgorithm: configuredPronunciationAlgorithm,
        userRoles,
      }),
    [
      db,
      classroomId,
      unitId,
      dateRangeApplied,
      scopedQuizAttempts,
      scopedPronunciationAttempts,
      configuredPronunciationAlgorithm,
      userRoles,
    ]
  );

  const sortedLessonMetrics = useMemo(() => {
    if (lessonSortBy === 'order') {
      return lessonSortDir === 'asc' ? analytics.lessonMetrics : [...analytics.lessonMetrics].reverse();
    }
    const dir = lessonSortDir === 'asc' ? 1 : -1;
    return [...analytics.lessonMetrics].sort((a, b) => {
      if (lessonSortBy === 'title') return a.title.localeCompare(b.title) * dir;
      if (lessonSortBy === 'completions') return (a.completions - b.completions) * dir;
      if (lessonSortBy === 'rate') return (a.completionRate - b.completionRate) * dir;
      return ((a.avgStars ?? -1) - (b.avgStars ?? -1)) * dir;
    });
  }, [analytics.lessonMetrics, lessonSortBy, lessonSortDir]);

  const totalLessonPages = Math.max(1, Math.ceil(sortedLessonMetrics.length / ANALYTICS_PAGE_SIZE));
  const currentLessonPage = Math.min(lessonPage, totalLessonPages);
  const paginatedLessonMetrics = useMemo(() => {
    const start = (currentLessonPage - 1) * ANALYTICS_PAGE_SIZE;
    return sortedLessonMetrics.slice(start, start + ANALYTICS_PAGE_SIZE);
  }, [sortedLessonMetrics, currentLessonPage]);

  const supportCount = useMemo(
    () => analytics.learnerRows.filter((r) => r.overallMasteryPercentage < 50).length,
    [analytics.learnerRows]
  );

  const masteredCount = useMemo(
    () => analytics.learnerRows.filter((r) => r.overallMasteryPercentage >= 75).length,
    [analytics.learnerRows]
  );

  const filteredLearners = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = analytics.learnerRows.filter((row) => {
      if (tierFilter === 'support' && row.overallMasteryPercentage >= 50) return false;
      if (tierFilter === 'mastered' && row.overallMasteryPercentage < 75) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q) ||
        row.currentUnitTitle.toLowerCase().includes(q)
      );
    });
    const dir = learnerSortDir === 'asc' ? 1 : -1;
    if (learnerSortBy === 'mastery') {
      return [...filtered].sort((a, b) => (a.overallMasteryPercentage - b.overallMasteryPercentage) * dir);
    }
    if (learnerSortBy === 'name') {
      return [...filtered].sort((a, b) => a.name.localeCompare(b.name) * dir);
    }
    if (learnerSortBy === 'xp') {
      return [...filtered].sort((a, b) => (a.totalXp - b.totalXp) * dir);
    }
    return [...filtered].sort((a, b) => (a.completedLessons - b.completedLessons) * dir);
  }, [analytics.learnerRows, tierFilter, search, learnerSortBy, learnerSortDir]);

  const totalLearnerPages = Math.max(1, Math.ceil(filteredLearners.length / ANALYTICS_PAGE_SIZE));
  const currentLearnerPage = Math.min(learnerPage, totalLearnerPages);
  const paginatedLearners = useMemo(() => {
    const start = (currentLearnerPage - 1) * ANALYTICS_PAGE_SIZE;
    return filteredLearners.slice(start, start + ANALYTICS_PAGE_SIZE);
  }, [filteredLearners, currentLearnerPage]);

  useEffect(() => {
    setLessonPage(1);
    setLearnerPage(1);
  }, [classroomId, unitId, dateRange, tierFilter, search, lessonSortBy, lessonSortDir, learnerSortBy, learnerSortDir]);

  const handleLessonSortChange = (col: LessonSortColumn, defaultDir: 'asc' | 'desc') => {
    if (lessonSortBy !== col) {
      setLessonSortBy(col);
      setLessonSortDir(defaultDir);
    } else {
      setLessonSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    }
  };

  const handleLearnerSortChange = (col: LearnerSortColumn, defaultDir: 'asc' | 'desc') => {
    if (learnerSortBy !== col) {
      setLearnerSortBy(col);
      setLearnerSortDir(defaultDir);
    } else {
      setLearnerSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    }
  };

  const downloadCsv = (filename: string, lines: string[]) => {
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const lines: string[] = [
      'Lesson ID,Unit Number,Lesson Code,Lesson Title,Completed Learners,Scoped Learners,Attempted Learners,Completion Rate (%),Full 3-Star Rate (%),Below-3-Star Rate (%),Average Stars,Quiz Avg Score (%),Paused Learners',
      ...analytics.lessonMetrics.map((m) =>
        toCsvRow([
          m.lessonId,
          m.unitNumber,
          m.shortLabel,
          m.title,
          m.completions,
          analytics.scopedLearnerCount,
          m.attempts,
          m.completionRate,
          m.perfectRate,
          m.errorRate,
          m.avgStars ?? '',
          m.quizAvgScore ?? '',
          m.stalledLearners,
        ])
      ),
    ];

    const scopeSlug = classroomId === 'all' ? 'all_learners' : classroomId;
    downloadCsv(`lumad_lingua_analytics_${scopeSlug}.csv`, lines);
    onNotify?.(`Analytics report exported to CSV (${analytics.lessonMetrics.length} lessons).`);
  };

  const handleExportLearnersCsv = () => {
    const lines: string[] = [
      'Learner ID,Name,Email,Level,Total XP,Streak Days,Current Unit,Current Lesson,Completed Lessons,Scoped Total Lessons,Average Stars,Below 3-Star Lessons,Mastery (%),Mastery Tier,Has Progress',
      ...filteredLearners.map((r) =>
        toCsvRow([
          r.userId,
          r.name,
          r.email,
          r.level,
          r.totalXp,
          r.streakDays,
          r.currentUnitTitle,
          r.currentLessonTitle,
          r.completedLessons,
          analytics.scopedLessonCount,
          r.avgStars ?? '',
          r.subPerfectCount,
          r.overallMasteryPercentage,
          r.tier,
          r.hasProgress ? 'yes' : 'no',
        ])
      ),
    ];

    const scopeSlug = classroomId === 'all' ? 'all_learners' : classroomId;
    downloadCsv(`lumad_lingua_learner_mastery_${scopeSlug}.csv`, lines);
    onNotify?.(`Learner mastery roster exported to CSV (${filteredLearners.length} learners).`);
  };

  const openRosterWithTier = (initialTier: LearnerTierFilter = 'all') => {
    setTierFilter(initialTier);
    setRosterDrawerOpen(true);
  };

  const hasBaseTelemetry =
    analytics.scopedLearnerCount > 0 &&
    (analytics.progressRecordCount > 0 || analytics.scopedLessonCount > 0);

  const activeDrawerUserId =
    selectedUserId && isLearnerId(selectedUserId) ? selectedUserId : null;
  const selectedDrawerUser = activeDrawerUserId
    ? learnerUsers.find((u) => u.userId === activeDrawerUserId)
    : undefined;
  const selectedDrawerProgress = activeDrawerUserId
    ? db.user_progress.find((p) => p.userId === activeDrawerUserId)
    : undefined;
  const selectedDrawerRow = activeDrawerUserId
    ? analytics.learnerRows.find((r) => r.userId === activeDrawerUserId)
    : undefined;

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          {sortedClassrooms.length > 0 && (
            <select
              value={classroomId}
              onChange={(e) => setClassroomId(e.target.value)}
              aria-label="Filter analytics by classroom"
              className="brand-input w-full px-3.5 py-2 text-xs font-semibold sm:w-auto sm:max-w-[260px]"
            >
              <option value="all">
                {isEducatorView ? 'All My Classrooms & Learners' : 'All Classrooms & Learners'} (
                {learnerUsers.length})
              </option>
              {sortedClassrooms.map((c) => (
                <option key={c.classId} value={c.classId}>
                  {c.name}
                  {c.schoolYear ? ` · SY ${c.schoolYear}` : ''}
                  {c.status === 'archived' ? ' (Archived)' : ''} (
                  {c.studentIds.filter(isLearnerId).length})
                </option>
              ))}
            </select>
          )}

          {sortedUnits.length > 0 && (
            <select
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              aria-label="Filter lesson charts by learning unit"
              className="brand-input w-full px-3.5 py-2 text-xs font-semibold sm:w-auto sm:max-w-[260px]"
            >
              <option value="all">All Learning Units ({db.lessons.length} lessons)</option>
              {sortedUnits.map((u) => {
                const isAssigned = selectedClassroom?.assignedUnitIds.includes(u.unitId);
                return (
                  <option key={u.unitId} value={u.unitId}>
                    Unit {u.unitNumber}: {u.title}
                    {selectedClassroom && isAssigned ? ' (Assigned)' : ''}
                  </option>
                );
              })}
            </select>
          )}

          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as DateRangeFilter)}
            aria-label="Filter quiz and speaking attempts by date range"
            className="brand-input w-full px-3.5 py-2 text-xs font-semibold sm:w-auto"
          >
            <option value="all">Attempts: All Time</option>
            <option value="7d">Attempts: Last 7 Days</option>
            <option value="30d">Attempts: Last 30 Days</option>
            <option value="90d">Attempts: Last 90 Days</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadExtendedTelemetry(true)}
            disabled={telemetryLoading}
            className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-3 py-2 text-xs font-bold disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-forest-500 ${telemetryLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh Data</span>
          </button>
        </div>
      </div>

      <div
        className="flex items-center gap-1.5 overflow-x-auto rounded-[16px] border border-cream-border bg-cream-surface p-1.5"
        role="tablist"
        aria-label="Analytics sections"
      >
        {(
          [
            { id: 'mastery', label: 'Mastery & Learners' },
            { id: 'curriculum', label: 'Curriculum & Quizzes' },
            { id: 'engagement', label: 'XP & Speaking' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={dimensionTab === tab.id}
            onClick={() => setDimensionTab(tab.id)}
            className={`rounded-[12px] px-4 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
              dimensionTab === tab.id
                ? 'bg-forest-500 text-gold-50 shadow-[0_2px_0_0_#0D1E0D] dark:bg-gold-500 dark:text-forest-900 dark:shadow-[0_2px_0_0_#B88500]'
                : 'text-cream-text2 hover:bg-cream-tint/60 hover:text-cream-text'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {telemetryError && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 px-4 py-3 text-sm font-medium text-semantic-red-dark"
          role="alert"
        >
          <span>{telemetryError}</span>
          <button
            type="button"
            onClick={() => void loadExtendedTelemetry(true)}
            disabled={telemetryLoading}
            className="rounded-[10px] border border-semantic-red/30 bg-cream-surface px-3 py-1 text-xs font-bold text-semantic-red-dark hover:bg-cream-tint disabled:opacity-50"
          >
            Retry Telemetry
          </button>
        </div>
      )}

      {!telemetryError && telemetryRestricted && (
        <div
          className="rounded-[16px] border border-gold-400/50 bg-gold-50 px-4 py-2.5 text-xs font-medium text-forest-800 dark:bg-gold-500/15 dark:text-gold-200"
          role="status"
        >
          Detailed quiz and pronunciation attempt history is unavailable with the current permissions; unit mastery and user progress remain active.
        </div>
      )}

      {!telemetryError && !telemetryRestricted && telemetryTruncated && (
        <div
          className="rounded-[16px] border border-cream-border bg-cream-tint/60 px-4 py-2 text-xs font-medium text-cream-text2"
          role="status"
        >
          Showing the most recent quiz and speaking attempt records in scope; select a classroom to inspect full class attempt history.
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <div className="brand-card p-4 sm:p-5">
          <div className="text-xs font-bold text-cream-text2">Average Mastery</div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="font-display text-3xl font-bold text-semantic-green-dark tabular-nums">
              {formatStatValue(analytics.progressStats.mean, '%', 1)}
            </span>
            <span className="font-mono text-xs font-medium text-cream-text2 tabular-nums">
              {analytics.progressRecordCount > 0
                ? `typical ${formatStatValue(analytics.progressStats.median, '%', 1)} · ${analytics.overallCompletionRatePct}% finished`
                : 'No progress saved yet'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openRosterWithTier(supportCount > 0 ? 'support' : 'all')}
          disabled={analytics.scopedLearnerCount === 0}
          className="brand-card p-4 text-left transition-colors hover:border-forest-400/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500 disabled:opacity-75 sm:p-5"
        >
          <div className="text-xs font-bold text-cream-text2">Needs Support (&lt;50%)</div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span
              className={`font-display text-3xl font-bold tabular-nums ${
                supportCount > 0 ? 'text-terracotta' : 'text-semantic-green-dark'
              }`}
            >
              {supportCount}
            </span>
            <span className="font-mono text-xs font-medium text-cream-text2 tabular-nums">
              {analytics.scopedLearnerCount > 0
                ? `${masteredCount} mastered 75%+ · ${analytics.scopedLearnerCount} total`
                : 'No learners in scope'}
            </span>
          </div>
        </button>

        <div className="brand-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-cream-text2">
            <span>Average Quiz Score</span>
            {dateRangeApplied && (
              <span className="font-normal text-cream-text3">{DATE_RANGE_LABELS[dateRange]}</span>
            )}
          </div>
          {telemetryLoading && !telemetryInitialized ? (
            <div className="mt-2.5 flex items-baseline justify-between gap-3 animate-pulse">
              <div className="h-8 w-20 rounded-lg bg-cream-tint" />
              <div className="h-3.5 w-28 rounded-md bg-cream-tint/80" />
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
                {formatStatValue(analytics.quizPerformance.stats.mean, '%', 1)}
              </span>
              <span className="font-mono text-xs font-medium text-cream-text2 tabular-nums">
                {analytics.quizPerformance.stats.count > 0
                  ? `${analytics.quizPerformance.passRatePct}% passed · ${
                      analytics.meanStars !== null ? `${analytics.meanStars.toFixed(2)}★ avg` : '—'
                    }`
                  : dateRangeApplied
                    ? 'No attempts in window'
                    : 'No quiz attempts yet'}
              </span>
            </div>
          )}
        </div>

        <div className="brand-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-cream-text2">
            <span>Speaking Accuracy</span>
            {dateRangeApplied && (
              <span className="font-normal text-cream-text3">{DATE_RANGE_LABELS[dateRange]}</span>
            )}
          </div>
          {telemetryLoading && !telemetryInitialized ? (
            <div className="mt-2.5 flex items-baseline justify-between gap-3 animate-pulse">
              <div className="h-8 w-20 rounded-lg bg-cream-tint" />
              <div className="h-3.5 w-28 rounded-md bg-cream-tint/80" />
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="font-display text-3xl font-bold text-gold-800 dark:text-gold-400 tabular-nums">
                {formatStatValue(analytics.pronunciationAnalytics.stats.mean, '%', 1)}
              </span>
              <span className="font-mono text-xs font-medium text-cream-text2 tabular-nums">
                {analytics.pronunciationAnalytics.stats.count > 0
                  ? `${analytics.pronunciationAnalytics.stats.count} tries · ${analytics.pronunciationAnalytics.passRatePct}% scored 75%+`
                  : dateRangeApplied
                    ? 'No attempts in window'
                    : 'No speaking data yet'}
              </span>
            </div>
          )}
        </div>
      </div>

      {dimensionTab === 'mastery' && (
        <MasteryLearnersSection
          analytics={analytics}
          chartPalette={chartPalette}
          supportCount={supportCount}
          onSelectLearner={setSelectedUserId}
          onOpenRosterDrawer={openRosterWithTier}
        />
      )}

      {dimensionTab === 'curriculum' && (
        <CurriculumQuizzesSection
          analytics={analytics}
          chartPalette={chartPalette}
          unitId={unitId}
          dateRangeApplied={dateRangeApplied}
          totalLessonsCount={sortedLessonMetrics.length}
          onOpenLessonDrawer={() => setLessonDrawerOpen(true)}
        />
      )}

      {dimensionTab === 'engagement' && (
        <XpSpeakingSection
          analytics={analytics}
          chartPalette={chartPalette}
          isEducatorView={isEducatorView}
          telemetryLoading={telemetryLoading}
          telemetryInitialized={telemetryInitialized}
          dateRangeApplied={dateRangeApplied}
          onSelectLearner={setSelectedUserId}
          onNavigate={onNavigate}
        />
      )}

      <LearnerRosterDrawer
        open={rosterDrawerOpen}
        trapFocus={!activeDrawerUserId}
        allLearnerRowsCount={analytics.learnerRows.length}
        supportCount={supportCount}
        masteredCount={masteredCount}
        filteredLearners={filteredLearners}
        paginatedLearners={paginatedLearners}
        scopedLessonCount={analytics.scopedLessonCount}
        search={search}
        onSearchChange={setSearch}
        tierFilter={tierFilter}
        onTierFilterChange={setTierFilter}
        learnerSortBy={learnerSortBy}
        learnerSortDir={learnerSortDir}
        onSortChange={handleLearnerSortChange}
        currentLearnerPage={currentLearnerPage}
        totalLearnerPages={totalLearnerPages}
        pageSize={ANALYTICS_PAGE_SIZE}
        onPageChange={setLearnerPage}
        onResetFilters={() => {
          setClassroomId('all');
          setUnitId('all');
          setDateRange('all');
          setTierFilter('all');
          setSearch('');
        }}
        onSelectLearner={setSelectedUserId}
        onExportLearnersCsv={handleExportLearnersCsv}
        onClose={() => setRosterDrawerOpen(false)}
      />

      <LessonBreakdownDrawer
        open={lessonDrawerOpen}
        totalLessonsCount={sortedLessonMetrics.length}
        scopedLearnerCount={analytics.scopedLearnerCount}
        progressRecordCount={analytics.progressRecordCount}
        paginatedLessonMetrics={paginatedLessonMetrics}
        lessonSortBy={lessonSortBy}
        lessonSortDir={lessonSortDir}
        onSortChange={handleLessonSortChange}
        currentLessonPage={currentLessonPage}
        totalLessonPages={totalLessonPages}
        pageSize={ANALYTICS_PAGE_SIZE}
        onPageChange={setLessonPage}
        onExportLessonsCsv={handleExportCsv}
        disableExport={!hasBaseTelemetry}
        onClose={() => setLessonDrawerOpen(false)}
      />

      <LearnerMasteryDrawer
        userId={activeDrawerUserId}
        selectedUser={selectedDrawerUser}
        selectedProgress={selectedDrawerProgress}
        selectedRow={selectedDrawerRow}
        activeUnitId={unitId}
        units={db.learning_units}
        lessons={db.lessons}
        quizAttempts={scopedQuizAttempts}
        pronunciationAttempts={scopedPronunciationAttempts}
        onClose={() => {
          setSelectedUserId(null);
          onClearFocusUser?.();
        }}
      />
    </div>
  );
}
