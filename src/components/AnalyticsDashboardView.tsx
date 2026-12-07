import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  CheckCircle2,
  Download,
  Eye,
  RefreshCw,
  Search,
  Star,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { fetchPronunciationAttempts, fetchQuizAttempts } from '../lib/firestoreService';
import { toCsvRow } from '../lib/csvExport';
import {
  buildLearningAnalytics,
  SPEECH_ALGORITHM_LABELS,
} from '../lib/learningAnalytics';
import type {
  AdminRole,
  LumadDatabase,
  NavSection,
  PronunciationAlgorithm,
  PronunciationAttemptRecord,
  QuizAttemptRecord,
} from '../types/lumad';
import { PaginationBar } from './PaginationBar';
import { SlideOverDrawer } from './SlideOverDrawer';
import { ChartCardSkeleton } from './SkeletonLoaders';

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

type DimensionTab = 'all' | 'progress' | 'quiz' | 'xp' | 'pronunciation';
type TierFilter = 'all' | 'support' | 'mastered';
type DateRangeFilter = 'all' | '7d' | '30d' | '90d';

const ANALYTICS_PAGE_SIZE = 15;

function useIsDarkMode(): boolean {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains('dark'));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return isDark;
}

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
  payload?: Record<string, unknown>;
}

function AnalyticsTooltip({
  active,
  payload,
  label,
  titleKey,
  suffix = '%',
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  label?: string;
  titleKey?: string;
  suffix?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  const resolvedTitle =
    (titleKey && row && typeof row[titleKey] === 'string' ? String(row[titleKey]) : undefined) ||
    label;

  return (
    <div className="rounded-[12px] border border-cream-border bg-cream-surface px-3.5 py-2.5 text-xs shadow-md">
      {resolvedTitle && (
        <div className="font-display font-bold text-cream-text">{resolvedTitle}</div>
      )}
      <div className="mt-1.5 space-y-1">
        {payload.map((entry, idx) => (
          <div key={`${entry.name ?? idx}`} className="flex items-center justify-between gap-4">
            <span className="font-semibold text-cream-text2">{entry.name}:</span>
            <span className="font-mono font-bold text-cream-text tabular-nums">
              {entry.value}
              {entry.name === 'Learners' || entry.name === 'Total XP' ? '' : suffix}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ScatterEffectivenessTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as
    | { name?: string; totalXp?: number; masteryPct?: number; completedLessons?: number; level?: number }
    | undefined;
  if (!row) return null;

  return (
    <div className="rounded-[12px] border border-cream-border bg-cream-surface px-3.5 py-2.5 text-xs shadow-md">
      <div className="font-display font-bold text-cream-text">{row.name}</div>
      <div className="mt-1.5 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-cream-text2">Total XP:</span>
          <span className="font-mono font-bold text-gold-800 tabular-nums">
            {Number(row.totalXp ?? 0).toLocaleString()} XP
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-cream-text2">Mastery:</span>
          <span className="font-mono font-bold text-semantic-green-dark tabular-nums">
            {row.masteryPct}%
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-cream-text2">Lessons:</span>
          <span className="font-mono font-semibold text-cream-text tabular-nums">
            {row.completedLessons} · Level {row.level}
          </span>
        </div>
      </div>
    </div>
  );
}

function formatStatValue(val: number | null, unit = '', decimals = 1): string {
  if (val === null) return '—';
  const formatted =
    Number.isInteger(val) && decimals === 0
      ? val.toLocaleString()
      : val.toLocaleString(undefined, {
          minimumFractionDigits: 0,
          maximumFractionDigits: decimals,
        });
  return unit ? `${formatted}${unit}` : formatted;
}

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
  const isDark = useIsDarkMode();
  const chartPalette = useMemo(
    () => ({
      grid: isDark ? '#2B422E' : '#E0CFA8',
      axis: isDark ? '#A7C3AA' : '#7A5C3A',
      primaryBar: isDark ? '#54B368' : '#1E3A22',
      goldBar: isDark ? '#FFD347' : '#FFC200',
      greenBar: isDark ? '#6EE787' : '#3DAF5C',
      rightAxis: isDark ? '#6EE787' : '#227B3B',
      errorLine: isDark ? '#F27E76' : '#C42B2B',
      terracottaLine: isDark ? '#FF9466' : '#C84E1A',
    }),
    [isDark]
  );

  const [classroomId, setClassroomId] = useState<string>('all');
  const [unitId, setUnitId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRangeFilter>('all');
  const [dimensionTab, setDimensionTab] = useState<DimensionTab>('all');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(initialFocusUserId ?? null);
  const [lessonSortBy, setLessonSortBy] = useState<'order' | 'title' | 'completions' | 'rate' | 'stars'>('order');
  const [lessonSortDir, setLessonSortDir] = useState<'asc' | 'desc'>('asc');
  const [lessonPage, setLessonPage] = useState(1);
  const [learnerSortBy, setLearnerSortBy] = useState<'mastery' | 'name' | 'xp' | 'completed'>('mastery');
  const [learnerSortDir, setLearnerSortDir] = useState<'asc' | 'desc'>('asc');
  const [learnerPage, setLearnerPage] = useState(1);

  const [quizAttempts, setQuizAttempts] = useState<QuizAttemptRecord[]>([]);
  const [pronunciationAttempts, setPronunciationAttempts] = useState<PronunciationAttemptRecord[]>([]);
  const [telemetryLoading, setTelemetryLoading] = useState(true);
  const [telemetryInitialized, setTelemetryInitialized] = useState(false);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [telemetryRestricted, setTelemetryRestricted] = useState(false);

  useEffect(() => {
    if (initialFocusUserId) {
      setSelectedUserId(initialFocusUserId);
    }
  }, [initialFocusUserId]);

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
      setTelemetryLoading(true);
      setTelemetryError(null);
      try {
        const [quizRes, pronRes] = await Promise.all([
          fetchQuizAttempts({ forceRefresh, scopedUserIds: stableScopedUserIds }),
          fetchPronunciationAttempts({ forceRefresh, scopedUserIds: stableScopedUserIds }),
        ]);
        setQuizAttempts(quizRes.records);
        setPronunciationAttempts(pronRes.records);
        setTelemetryRestricted(Boolean(quizRes.restricted || pronRes.restricted));
      } catch (err) {
        setTelemetryError(
          err instanceof Error
            ? err.message
            : 'Unable to load extended quiz and pronunciation telemetry.'
        );
      } finally {
        setTelemetryLoading(false);
        setTelemetryInitialized(true);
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
        quizAttempts: scopedQuizAttempts,
        pronunciationAttempts: scopedPronunciationAttempts,
        configuredAlgorithm: configuredPronunciationAlgorithm,
        userRoles,
      }),
    [
      db,
      classroomId,
      unitId,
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

  const handleExportCsv = () => {
    const lines: string[] = [
      'Lesson ID,Unit Number,Lesson Code,Lesson Title,Completed Learners,Attempted Learners,Completion Rate (%),Full 3-Star Rate (%),Below-3-Star Rate (%),Average Stars,Quiz Avg Score (%),Paused Learners',
      ...analytics.lessonMetrics.map((m) =>
        toCsvRow([
          m.lessonId,
          m.unitNumber,
          m.shortLabel,
          m.title,
          m.completions,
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

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const scopeSlug = classroomId === 'all' ? 'all_learners' : classroomId;
    link.download = `lumad_lingua_analytics_${scopeSlug}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify?.(`Analytics report exported to CSV (${analytics.lessonMetrics.length} lessons).`);
  };

  const showProgress = dimensionTab === 'all' || dimensionTab === 'progress';
  const showQuiz = dimensionTab === 'all' || dimensionTab === 'quiz';
  const showXp = dimensionTab === 'all' || dimensionTab === 'xp';
  const showPronunciation = dimensionTab === 'all' || dimensionTab === 'pronunciation';

  const hasBaseTelemetry =
    analytics.scopedLearnerCount > 0 &&
    (analytics.progressRecordCount > 0 || analytics.scopedLessonCount > 0);

  const speechModelDisplayName =
    SPEECH_ALGORITHM_LABELS[analytics.pronunciationAnalytics.configuredAlgorithm] ??
    analytics.pronunciationAnalytics.configuredAlgorithm;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Scope Filters & Actions */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          {db.classrooms.length > 0 && (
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
              {db.classrooms.map((c) => (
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
              {sortedUnits.map((u) => (
                <option key={u.unitId} value={u.unitId}>
                  Unit {u.unitNumber}: {u.title}
                </option>
              ))}
            </select>
          )}

          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as DateRangeFilter)}
            aria-label="Filter quiz and speaking attempts by date range"
            className="brand-input w-full px-3.5 py-2 text-xs font-semibold sm:w-auto"
          >
            <option value="all">All Time Attempts</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="90d">Last 90 Days</option>
          </select>

          <span className="font-mono text-xs font-medium text-cream-text2 tabular-nums">
            {analytics.scopedLearnerCount} learners · {analytics.progressRecordCount} with progress ·{' '}
            {scopedQuizAttempts.length} quiz attempts · {scopedPronunciationAttempts.length} speaking attempts
          </span>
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

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!hasBaseTelemetry}
            className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-3.5 py-2 text-xs font-bold disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-forest-500" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Dimension Filter Tabs (single scrollable strip on mobile) */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto rounded-[16px] border border-cream-border bg-cream-surface p-1.5"
        role="tablist"
        aria-label="Analytics sections"
      >
        {(
          [
            { id: 'all', label: 'All Insights' },
            { id: 'progress', label: 'Learning Progress' },
            { id: 'quiz', label: 'Quizzes & Mistakes' },
            { id: 'xp', label: 'XP & Engagement' },
            { id: 'pronunciation', label: 'Pronunciation' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={dimensionTab === tab.id}
            onClick={() => setDimensionTab(tab.id)}
            className={`rounded-[12px] px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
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
          className="rounded-[16px] border border-gold-400/50 bg-gold-50 px-4 py-2.5 text-xs font-medium text-forest-800"
          role="status"
        >
          Detailed quiz and pronunciation attempt history is unavailable with the current permissions; unit mastery and user progress remain active.
        </div>
      )}

      {/* 4-Column Executive KPI Strip */}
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

        <div className="brand-card p-4 sm:p-5">
          <div className="text-xs font-bold text-cream-text2">Average Quiz Score</div>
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
                  : 'No quiz attempts yet'}
              </span>
            </div>
          )}
        </div>

        <div className="brand-card p-4 sm:p-5">
          <div className="text-xs font-bold text-cream-text2">Average Learner XP</div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="font-display text-3xl font-bold text-gold-800 dark:text-gold-400 tabular-nums">
              {formatStatValue(analytics.xpAnalytics.stats.mean, ' XP', 0)}
            </span>
            <span className="font-mono text-xs font-medium text-cream-text2 tabular-nums">
              {analytics.xpAnalytics.stats.count > 0
                ? `total ${analytics.xpAnalytics.stats.sum.toLocaleString()} XP`
                : 'No learners in scope'}
            </span>
          </div>
        </div>

        <div className="brand-card p-4 sm:p-5">
          <div className="text-xs font-bold text-cream-text2">Speaking Accuracy</div>
          {telemetryLoading && !telemetryInitialized ? (
            <div className="mt-2.5 flex items-baseline justify-between gap-3 animate-pulse">
              <div className="h-8 w-20 rounded-lg bg-cream-tint" />
              <div className="h-3.5 w-28 rounded-md bg-cream-tint/80" />
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="font-display text-3xl font-bold text-terracotta tabular-nums">
                {formatStatValue(analytics.pronunciationAnalytics.stats.mean, '%', 1)}
              </span>
              <span className="font-mono text-xs font-medium text-cream-text2 tabular-nums">
                {analytics.pronunciationAnalytics.stats.count > 0
                  ? `${analytics.pronunciationAnalytics.stats.count} tries · ${analytics.pronunciationAnalytics.passRatePct}% scored 75%+`
                  : 'No speaking data yet'}
              </span>
            </div>
          )}
        </div>
      </div>


      {/* Learning Progress & Completion Charts */}
      {showProgress && (
        <>
          <div className="grid grid-cols-1 gap-5 sm:gap-6 xl:grid-cols-12">
            <section className="brand-card flex flex-col p-4 sm:p-5 xl:col-span-5">
              <div className="border-b border-cream-border/70 pb-3.5">
                <h2 className="font-display text-lg font-semibold text-cream-text">
                  Student Mastery Tiers
                </h2>
                <p className="mt-0.5 text-xs text-cream-text2">
                  How many learners fall into each overall mastery level.
                </p>
              </div>

              <div
                className="mt-4 h-64 w-full"
                role="img"
                aria-label={`Student mastery distribution across ${analytics.progressRecordCount} learners: ${analytics.masteryDistribution
                  .map((b) => `${b.label} ${b.count}`)
                  .join(', ')}`}
              >
                {analytics.progressRecordCount === 0 ? (
                  <div className="flex h-full items-center justify-center px-4 text-center text-xs text-cream-text2">
                    No learner progress saved for this selection yet.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 240 }}>
                    <BarChart
                      data={analytics.masteryDistribution}
                      margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} opacity={0.45} />
                      <XAxis dataKey="range" stroke={chartPalette.axis} tick={{ fontSize: 11 }} />
                      <YAxis stroke={chartPalette.axis} tick={{ fontSize: 11 }} allowDecimals={false} />
                      <Tooltip content={<AnalyticsTooltip titleKey="label" suffix=" learners" />} />
                      <Bar dataKey="count" name="Learners" radius={[8, 8, 0, 0]} maxBarSize={52}>
                        {analytics.masteryDistribution.map((entry) => (
                          <Cell key={entry.key} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-x-4 gap-y-2 border-t border-cream-border/70 pt-3.5 text-xs sm:grid-cols-2">
                {analytics.masteryDistribution.map((bucket) => (
                  <div key={bucket.key} className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-cream-text2">
                      {bucket.label} ({bucket.range})
                    </span>
                    <span className="shrink-0 font-mono font-bold text-cream-text tabular-nums">
                      {bucket.count} · {bucket.percentage}%
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="brand-card flex flex-col p-4 sm:p-5 xl:col-span-7">
              <div className="border-b border-cream-border/70 pb-3.5">
                <h2 className="font-display text-lg font-semibold text-cream-text">
                  Unit Progress &amp; Review Needs
                </h2>
                <p className="mt-0.5 text-xs text-cream-text2">
                  Lessons completed, star mastery, and lessons finished below 3 stars in each unit.
                </p>
              </div>

              <div
                className="mt-4 h-72 w-full"
                role="img"
                aria-label={`Unit progress comparison across ${analytics.unitMetrics.length} units`}
              >
                {analytics.unitMetrics.length === 0 ? (
                  <div className="flex h-full items-center justify-center px-4 text-center text-xs text-cream-text2">
                    No learning units created yet.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 240 }}>
                    <ComposedChart
                      data={analytics.unitMetrics}
                      margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} opacity={0.45} />
                      <XAxis dataKey="shortLabel" stroke={chartPalette.axis} tick={{ fontSize: 11 }} />
                      <YAxis stroke={chartPalette.axis} tick={{ fontSize: 11 }} domain={[0, 100]} unit="%" />
                      <Tooltip content={<AnalyticsTooltip titleKey="title" suffix="%" />} />
                      <Legend wrapperStyle={{ fontSize: '12px', fontWeight: 700 }} />
                      <Bar
                        dataKey="completionRate"
                        name="Completed"
                        fill={chartPalette.primaryBar}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={28}
                      />
                      <Bar
                        dataKey="masteryRate"
                        name="Star Mastery"
                        fill={chartPalette.goldBar}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={28}
                      />
                      <Line
                        type="monotone"
                        dataKey="errorRate"
                        name="Needs Review (<3★)"
                        stroke={chartPalette.errorLine}
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: chartPalette.errorLine }}
                        activeDot={{ r: 6 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>
            </section>
          </div>

          <section className="brand-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cream-border/70 pb-3.5">
              <div>
                <h2 className="font-display text-lg font-semibold text-cream-text">
                  Lesson Completion &amp; 3-Star Mastery
                </h2>
                <p className="mt-0.5 text-xs text-cream-text2">
                  How many learners finished each lesson compared to how many earned a full 3 stars.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('lessons')}
                className="inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
              >
                <span>Open Lessons</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {analytics.lessonMetrics.length === 0 || analytics.progressRecordCount === 0 ? (
              <div className="flex h-64 items-center justify-center px-4 text-center text-xs text-cream-text2">
                No lesson activity recorded for this selection yet.
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto pb-2">
                <div
                  className="h-72"
                  role="img"
                  aria-label={`Lesson completion and 3-star mastery chart across ${analytics.lessonMetrics.length} lessons`}
                  style={{
                    minWidth:
                      analytics.lessonMetrics.length > 8
                        ? `${Math.max(480, analytics.lessonMetrics.length * 46)}px`
                        : '100%',
                  }}
                >
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 240 }}>
                    <ComposedChart
                      data={analytics.lessonMetrics}
                      margin={{ top: 10, right: 16, left: -16, bottom: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} opacity={0.45} />
                      <XAxis dataKey="shortLabel" stroke={chartPalette.axis} tick={{ fontSize: 11 }} interval={0} />
                      <YAxis stroke={chartPalette.axis} tick={{ fontSize: 11 }} domain={[0, 100]} unit="%" />
                      <Tooltip content={<AnalyticsTooltip titleKey="title" suffix="%" />} />
                      <Legend wrapperStyle={{ fontSize: '12px', fontWeight: 700 }} />
                      <Bar
                        dataKey="completionRate"
                        name="Completed"
                        fill={chartPalette.greenBar}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={26}
                      />
                      <Bar
                        dataKey="perfectRate"
                        name="Full 3 Stars"
                        fill={chartPalette.primaryBar}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={26}
                      />
                      <Line
                        type="monotone"
                        dataKey="errorRate"
                        name="Needs Review (<3★)"
                        stroke={chartPalette.terracottaLine}
                        strokeWidth={2}
                        dot={{ r: 3, fill: chartPalette.terracottaLine }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </section>

          {/* Per-Lesson Completion Telemetry Table */}
          <section className="brand-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cream-border bg-cream-tint/40 px-4 py-3.5 sm:px-5 sm:py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-cream-text">
                  Per-Lesson Completion Telemetry
                </h2>
                <p className="mt-0.5 text-xs text-cream-text2">
                  Exact completions, completion rates, and mean star ratings across the current filter.
                </p>
              </div>
              <span className="font-mono text-xs font-medium text-cream-text2 tabular-nums">
                {analytics.lessonMetrics.length} lessons
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[580px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (lessonSortBy !== 'title') {
                            setLessonSortBy('title');
                            setLessonSortDir('asc');
                          } else {
                            setLessonSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                          }
                        }}
                        className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                      >
                        <span>Lesson</span>
                        <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          if (lessonSortBy !== 'completions') {
                            setLessonSortBy('completions');
                            setLessonSortDir('desc');
                          } else {
                            setLessonSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                          }
                        }}
                        className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                      >
                        <span>Completed Learners</span>
                        <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          if (lessonSortBy !== 'rate') {
                            setLessonSortBy('rate');
                            setLessonSortDir('desc');
                          } else {
                            setLessonSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                          }
                        }}
                        className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                      >
                        <span>Completion Rate</span>
                        <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          if (lessonSortBy !== 'stars') {
                            setLessonSortBy('stars');
                            setLessonSortDir('desc');
                          } else {
                            setLessonSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                          }
                        }}
                        className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                      >
                        <span>Mean Star Rating</span>
                        <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-border/60">
                  {sortedLessonMetrics.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-10 text-center text-xs text-cream-text2">
                        No lessons found for this selection.
                      </td>
                    </tr>
                  ) : (
                    paginatedLessonMetrics.map((metric) => (
                      <tr key={metric.lessonId} className="transition-colors hover:bg-gold-50">
                        <td className="px-4 py-3">
                          <div className="font-display text-sm font-semibold text-cream-text">
                            {metric.title}
                          </div>
                          <div className="text-xs text-cream-text2">{metric.shortLabel}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-medium text-cream-text tabular-nums">
                          {metric.completions} / {analytics.scopedLearnerCount}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-forest-500 tabular-nums">
                          {analytics.progressRecordCount > 0 ? `${metric.completionRate}%` : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-bold text-gold-800 dark:text-gold-400 tabular-nums">
                          {metric.avgStars !== null ? `${metric.avgStars.toFixed(1)} / 3.0` : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {totalLessonPages > 1 && (
              <div className="border-t border-cream-border bg-cream-tint/20 p-3">
                <PaginationBar
                  currentPage={currentLessonPage}
                  totalPages={totalLessonPages}
                  totalItems={sortedLessonMetrics.length}
                  pageSize={ANALYTICS_PAGE_SIZE}
                  itemLabel="lessons"
                  onPageChange={setLessonPage}
                />
              </div>
            )}
          </section>
        </>
      )}

      {/* Quiz Performance & Challenging Lessons */}
      {showQuiz && (
        <div className="grid grid-cols-1 gap-5 sm:gap-6 xl:grid-cols-12">
          <section className="brand-card flex flex-col p-4 sm:p-5 xl:col-span-4">
            <div className="border-b border-cream-border/70 pb-3.5">
              <h2 className="font-display text-lg font-semibold text-cream-text">
                Quiz Score Breakdown
              </h2>
              <p className="mt-0.5 text-xs text-cream-text2">
                {analytics.quizPerformance.source === 'quiz_attempts'
                  ? `Based on ${analytics.quizPerformance.stats.count} recorded quiz attempts`
                  : analytics.quizPerformance.source === 'lesson_stars'
                    ? 'Estimated from lesson star ratings (1★ = 33%, 2★ = 67%, 3★ = 100%)'
                    : 'No quiz scores or star ratings recorded yet'}
              </p>
            </div>

            <div
              className="mt-4 h-60 w-full"
              role="img"
              aria-label={`Quiz score breakdown across ${analytics.quizPerformance.stats.count} scored attempts`}
            >
              {analytics.quizPerformance.stats.count === 0 ? (
                <div className="flex h-full items-center justify-center px-4 text-center text-xs text-cream-text2">
                  Quiz score bands will appear here once learners finish quizzes or lessons.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 240 }}>
                  <BarChart
                    data={analytics.quizPerformance.scoreBands}
                    margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} opacity={0.45} />
                    <XAxis dataKey="range" stroke={chartPalette.axis} tick={{ fontSize: 11 }} />
                    <YAxis stroke={chartPalette.axis} tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip content={<AnalyticsTooltip titleKey="label" suffix=" attempts" />} />
                    <Bar dataKey="count" name="Attempts" radius={[8, 8, 0, 0]} maxBarSize={48}>
                      {analytics.quizPerformance.scoreBands.map((b) => (
                        <Cell key={b.range} fill={b.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            <div className="mt-4 divide-y divide-cream-border/60 border-t border-cream-border/70 text-xs">
              <div className="flex items-center justify-between gap-2 py-2">
                <span className="font-semibold text-cream-text2">Passed (70%+ or 2+ stars)</span>
                <span className="font-mono font-bold text-semantic-green-dark tabular-nums">
                  {analytics.quizPerformance.stats.count > 0
                    ? `${analytics.quizPerformance.passRatePct}%`
                    : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 py-2">
                <span className="font-semibold text-cream-text2">Perfect Score (100% or 3 stars)</span>
                <span className="font-mono font-bold text-cream-text tabular-nums">
                  {analytics.quizPerformance.stats.count > 0
                    ? `${analytics.quizPerformance.perfectRatePct}%`
                    : '—'}
                </span>
              </div>
            </div>
          </section>

          <section className="brand-card flex flex-col p-4 sm:p-5 xl:col-span-4">
            <div className="border-b border-cream-border/70 pb-3.5">
              <h2 className="font-display text-lg font-semibold text-cream-text">
                Lessons Needing Review
              </h2>
              <p className="mt-0.5 text-xs text-cream-text2">
                Lessons where learners most often earned fewer than 3 stars or paused.
              </p>
            </div>

            {analytics.commonErrorLessons.length === 0 ? (
              <div className="flex flex-1 items-center justify-center px-4 py-12 text-center text-xs text-cream-text2">
                Every attempted lesson earned 3 stars with no paused learners.
              </div>
            ) : (
              <div
                className="mt-4 h-68 w-full"
                role="img"
                aria-label={`Horizontal bar chart of ${analytics.commonErrorLessons.length} lessons needing review`}
              >
                <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 240 }}>
                  <BarChart
                    data={analytics.commonErrorLessons}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} opacity={0.45} />
                    <XAxis type="number" domain={[0, 100]} unit="%" stroke={chartPalette.axis} tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="shortLabel" width={54} stroke={chartPalette.axis} tick={{ fontSize: 11 }} />
                    <Tooltip content={<AnalyticsTooltip titleKey="title" suffix="%" />} />
                    <Bar
                      dataKey="errorRate"
                      name="Below 3 Stars (%)"
                      fill={chartPalette.errorLine}
                      radius={[0, 6, 6, 0]}
                      maxBarSize={18}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section className="brand-card flex flex-col p-4 sm:p-5 xl:col-span-4">
            <div className="border-b border-cream-border/70 pb-3.5">
              <h2 className="font-display text-lg font-semibold text-cream-text">
                Activity Types in Challenging Lessons
              </h2>
              <p className="mt-0.5 text-xs text-cream-text2">
                Exercise formats appearing most inside lessons where learners scored below 3 stars.
              </p>
            </div>

            <div
              className="mt-4 h-48 w-full"
              role="img"
              aria-label="Exercise format distribution inside challenging lessons"
            >
              <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 240 }}>
                <BarChart
                  data={analytics.activityFormatErrors}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 2, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} opacity={0.45} />
                  <XAxis type="number" domain={[0, 100]} unit="%" stroke={chartPalette.axis} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="shortLabel" width={92} stroke={chartPalette.axis} tick={{ fontSize: 11 }} />
                  <Tooltip content={<AnalyticsTooltip titleKey="label" suffix="%" />} />
                  <Bar
                    dataKey="errorSharePct"
                    name="Share of Challenging Lessons"
                    radius={[0, 6, 6, 0]}
                    maxBarSize={18}
                  >
                    {analytics.activityFormatErrors.map((entry) => (
                      <Cell key={entry.type} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-3 divide-y divide-cream-border/60 border-t border-cream-border/70 text-xs">
              {analytics.activityFormatErrors.map((fmt) => (
                <div key={fmt.type} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="truncate font-semibold text-cream-text">{fmt.label}</span>
                  <span className="shrink-0 font-mono text-cream-text2 tabular-nums">
                    {fmt.activityCount} activities ·{' '}
                    <strong className="text-cream-text">{fmt.errorSharePct}%</strong>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Experience Points (XP) & Learning Effectiveness */}
      {showXp && (
        <div className="grid grid-cols-1 gap-5 sm:gap-6 xl:grid-cols-12">
          <section className="brand-card flex flex-col p-4 sm:p-5 xl:col-span-6">
            <div className="border-b border-cream-border/70 pb-3.5">
              <h2 className="font-display text-lg font-semibold text-cream-text">
                XP Groups vs. Average Mastery
              </h2>
              <p className="mt-0.5 text-xs text-cream-text2">
                Compares how many learners are in each XP group against their average mastery score.
              </p>
            </div>

            <div
              className="mt-4 h-68 w-full"
              role="img"
              aria-label="XP groups versus average mastery comparison chart"
            >
              {analytics.scopedLearnerCount === 0 ? (
                <div className="flex h-full items-center justify-center px-4 text-center text-xs text-cream-text2">
                  No learner XP data available for this selection yet.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 240 }}>
                  <ComposedChart
                    data={analytics.xpAnalytics.xpBands}
                    margin={{ top: 10, right: 12, left: -14, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} opacity={0.45} />
                    <XAxis dataKey="range" stroke={chartPalette.axis} tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="left" stroke={chartPalette.axis} tick={{ fontSize: 11 }} allowDecimals={false} />
                    <YAxis yAxisId="right" orientation="right" stroke={chartPalette.rightAxis} tick={{ fontSize: 11 }} domain={[0, 100]} unit="%" />
                    <Tooltip content={<AnalyticsTooltip titleKey="label" suffix="%" />} />
                    <Legend wrapperStyle={{ fontSize: '12px', fontWeight: 700 }} />
                    <Bar
                      yAxisId="left"
                      dataKey="learners"
                      name="Learners"
                      fill={chartPalette.goldBar}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={42}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="avgMasteryPct"
                      name="Average Mastery"
                      stroke={chartPalette.primaryBar}
                      strokeWidth={3}
                      dot={{ r: 4, fill: chartPalette.primaryBar }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>

          <section className="brand-card flex flex-col p-4 sm:p-5 xl:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cream-border/70 pb-3.5">
              <div>
                <h2 className="font-display text-lg font-semibold text-cream-text">
                  Does Higher XP Lead to Higher Mastery?
                </h2>
                <p className="mt-0.5 text-xs text-cream-text2">
                  {analytics.xpAnalytics.effectivenessLabel}
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-forest-500 tabular-nums shrink-0">
                Link strength:{' '}
                {analytics.xpAnalytics.pearsonR !== null
                  ? analytics.xpAnalytics.pearsonR.toFixed(2)
                  : '—'}
              </span>
            </div>

            <div
              className="mt-4 h-68 w-full"
              role="img"
              aria-label={`Scatter plot comparing total XP and mastery percentage for ${analytics.xpAnalytics.scatterPoints.length} learners`}
            >
              {analytics.xpAnalytics.scatterPoints.length === 0 ? (
                <div className="flex h-full items-center justify-center px-4 text-center text-xs text-cream-text2">
                  Need learners with both XP and lesson progress to compare how XP relates to mastery.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 240 }}>
                  <ScatterChart margin={{ top: 12, right: 20, left: -12, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} opacity={0.45} />
                    <XAxis
                      type="number"
                      dataKey="totalXp"
                      name="Total XP"
                      stroke={chartPalette.axis}
                      tick={{ fontSize: 11 }}
                    />
                    <YAxis
                      type="number"
                      dataKey="masteryPct"
                      name="Mastery %"
                      domain={[0, 100]}
                      unit="%"
                      stroke={chartPalette.axis}
                      tick={{ fontSize: 11 }}
                    />
                    <ZAxis type="number" dataKey="completedLessons" range={[60, 260]} />
                    <Tooltip content={<ScatterEffectivenessTooltip />} />
                    <Scatter
                      name="Learners"
                      data={analytics.xpAnalytics.scatterPoints}
                      fill={chartPalette.primaryBar}
                    />
                  </ScatterChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Pronunciation & Speaking Accuracy */}
      {showPronunciation && (
        <section className="brand-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cream-border/70 pb-3.5">
            <div>
              <h2 className="font-display text-lg font-semibold text-cream-text">
                Pronunciation &amp; Speaking Accuracy
              </h2>
              <p className="mt-0.5 text-xs text-cream-text2">
                Tracks how accurately learners pronounce Mansaka words using{' '}
                <span className="font-semibold text-cream-text">{speechModelDisplayName}</span>.
              </p>
            </div>
            {!isEducatorView && (
              <button
                type="button"
                onClick={() => onNavigate('system_settings')}
                className="inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap"
              >
                <span>Speech Settings</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {telemetryLoading && !telemetryInitialized ? (
            <div className="mt-5 grid grid-cols-1 gap-6 xl:grid-cols-12" aria-busy="true">
              <div className="xl:col-span-5">
                <ChartCardSkeleton heightClass="h-52" />
              </div>
              <div className="xl:col-span-3 brand-card p-4 animate-pulse space-y-3">
                <div className="h-3.5 w-32 rounded-md bg-cream-tint" />
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-10 rounded-lg bg-cream-tint/70" />
                ))}
              </div>
              <div className="xl:col-span-4 brand-card p-4 animate-pulse space-y-3">
                <div className="h-3.5 w-44 rounded-md bg-cream-tint" />
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-9 rounded-lg bg-cream-tint/70" />
                ))}
              </div>
            </div>
          ) : analytics.pronunciationAnalytics.stats.count === 0 ? (
            <div className="px-2 py-8 text-center">
              <p className="text-sm font-semibold text-cream-text">
                No speaking practice attempts recorded yet
              </p>
              <p className="mx-auto mt-1.5 max-w-2xl text-xs leading-relaxed text-cream-text2">
                As learners complete speaking drills in the mobile app, average accuracy scores,
                speech model comparisons, and Mansaka phrases needing extra practice will appear
                here automatically.
              </p>
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-1 gap-6 xl:grid-cols-12">
              <div className="xl:col-span-5">
                <h3 className="text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                  Score Distribution
                </h3>
                <div
                  className="mt-3 h-56 w-full"
                  role="img"
                  aria-label={`Pronunciation score distribution across ${analytics.pronunciationAnalytics.stats.count} speaking attempts`}
                >
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 240 }}>
                    <BarChart
                      data={analytics.pronunciationAnalytics.accuracyBands}
                      margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} opacity={0.45} />
                      <XAxis dataKey="range" stroke={chartPalette.axis} tick={{ fontSize: 11 }} />
                      <YAxis stroke={chartPalette.axis} tick={{ fontSize: 11 }} allowDecimals={false} />
                      <Tooltip content={<AnalyticsTooltip titleKey="label" suffix=" attempts" />} />
                      <Bar dataKey="count" name="Attempts" radius={[8, 8, 0, 0]} maxBarSize={44}>
                        {analytics.pronunciationAnalytics.accuracyBands.map((b) => (
                          <Cell key={b.range} fill={b.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="xl:col-span-3">
                <h3 className="text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                  By Speech Model
                </h3>
                <div className="mt-3 divide-y divide-cream-border/60 border-t border-b border-cream-border/70 text-xs">
                  {analytics.pronunciationAnalytics.byAlgorithm.map((alg) => (
                    <div key={alg.algorithm} className="flex items-center justify-between gap-2 py-2.5">
                      <div>
                        <div className="font-semibold text-cream-text">{alg.label}</div>
                        <div className="font-mono text-[11px] text-cream-text2 tabular-nums">
                          {alg.attempts} tries · {alg.passRatePct}% scored 75%+
                        </div>
                      </div>
                      <div className="font-mono text-sm font-bold text-forest-500 tabular-nums">
                        {alg.meanAccuracy.toFixed(1)}%
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="xl:col-span-4">
                <h3 className="text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                  Phrases Needing Extra Practice
                </h3>
                <div className="mt-3 divide-y divide-cream-border/60 border-t border-b border-cream-border/70 text-xs">
                  {analytics.pronunciationAnalytics.challengingPhrases.map((phrase) => (
                    <div
                      key={phrase.targetMansaka}
                      className="flex items-center justify-between gap-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-cream-text">
                          {phrase.targetMansaka}
                        </div>
                        <div className="font-mono text-[11px] text-cream-text2 tabular-nums">
                          {phrase.attempts} tries · {phrase.minAccuracy}–{phrase.maxAccuracy}%
                        </div>
                      </div>
                      <div className="shrink-0 font-mono font-bold text-terracotta tabular-nums">
                        {phrase.meanAccuracy.toFixed(1)}%
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Actionable Learner Mastery & Support Breakdown */}
      <section className="brand-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-cream-border bg-cream-tint/40 px-4 py-3.5 sm:px-5 sm:py-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-cream-text">
              Learner Mastery &amp; Support Breakdown
            </h2>
            <p className="mt-0.5 text-xs text-cream-text2">
              Sorted from lowest mastery first so teachers can quickly spot who needs support.
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative w-full sm:w-52">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cream-text3"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, unit..."
                aria-label="Filter learner breakdown table"
                className="brand-input w-full py-1.5 pl-8 pr-3 text-xs"
              />
            </div>

            <div
              className="flex max-w-full items-center gap-1 overflow-x-auto rounded-[14px] border border-cream-border bg-cream-surface p-1"
              role="group"
              aria-label="Filter learners by mastery level"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'support', label: 'Needs Support (<50%)' },
                  { id: 'mastered', label: 'Mastered (75%+)' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTierFilter(tab.id)}
                  className={`rounded-[10px] px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    tierFilter === tab.id
                      ? 'bg-forest-500 text-gold-50 dark:bg-gold-500 dark:text-forest-900'
                      : 'text-cream-text2 hover:text-cream-text'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                <th className="px-3 py-3 sm:px-4">
                  <button
                    type="button"
                    onClick={() => {
                      if (learnerSortBy !== 'name') {
                        setLearnerSortBy('name');
                        setLearnerSortDir('asc');
                      } else {
                        setLearnerSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      }
                    }}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Learner</span>
                    <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-3 py-3 sm:px-4">Current Lesson</th>
                <th className="px-3 py-3 text-right whitespace-nowrap sm:px-4">
                  <button
                    type="button"
                    onClick={() => {
                      if (learnerSortBy !== 'xp') {
                        setLearnerSortBy('xp');
                        setLearnerSortDir('desc');
                      } else {
                        setLearnerSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      }
                    }}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>XP</span>
                    <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right whitespace-nowrap sm:px-4">
                  <button
                    type="button"
                    onClick={() => {
                      if (learnerSortBy !== 'completed') {
                        setLearnerSortBy('completed');
                        setLearnerSortDir('desc');
                      } else {
                        setLearnerSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      }
                    }}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Completed</span>
                    <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right whitespace-nowrap sm:px-4">Avg Stars</th>
                <th className="px-3 py-3 text-right whitespace-nowrap sm:px-4">Below 3★</th>
                <th className="px-3 py-3 sm:px-4">
                  <button
                    type="button"
                    onClick={() => {
                      if (learnerSortBy !== 'mastery') {
                        setLearnerSortBy('mastery');
                        setLearnerSortDir('asc');
                      } else {
                        setLearnerSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      }
                    }}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Mastery</span>
                    <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right whitespace-nowrap sm:px-4">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-border/60">
              {filteredLearners.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-xs text-cream-text2 space-y-3">
                    <p className="font-semibold">No learners match your current filters.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setClassroomId('all');
                        setUnitId('all');
                        setDateRange('all');
                        setTierFilter('all');
                        setSearch('');
                      }}
                      className="brand-btn-secondary px-3.5 py-1.5 text-xs font-bold"
                    >
                      Reset All Filters
                    </button>
                  </td>
                </tr>
              ) : (
                paginatedLearners.map((row) => (
                  <tr key={row.userId} className="transition-colors hover:bg-gold-50">
                    <td className="px-3 py-3 sm:px-4">
                      <div className="font-semibold text-cream-text">{row.name}</div>
                      <div className="text-xs text-cream-text2">
                        {row.email} · Level{' '}
                        <span className="font-mono tabular-nums">{row.level}</span> ·{' '}
                        <span className="font-mono tabular-nums">{row.streakDays}d</span> streak
                      </div>
                    </td>
                    <td className="px-3 py-3 text-xs text-cream-text2 sm:px-4">
                      <div className="font-semibold text-cream-text">{row.currentUnitTitle}</div>
                      <div className="max-w-[200px] truncate">{row.currentLessonTitle}</div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-bold text-gold-800 dark:text-gold-400 tabular-nums whitespace-nowrap sm:px-4">
                      {row.totalXp.toLocaleString()} XP
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-medium text-cream-text tabular-nums whitespace-nowrap sm:px-4">
                      {row.completedLessons} / {analytics.scopedLessonCount}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-bold text-cream-text tabular-nums whitespace-nowrap sm:px-4">
                      {row.avgStars !== null ? `${row.avgStars.toFixed(1)} / 3.0` : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-terracotta tabular-nums sm:px-4">
                      {row.subPerfectCount}
                    </td>
                    <td className="px-3 py-3 sm:px-4">
                      <div className="flex min-w-[130px] items-center gap-2.5">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-cream-tint">
                          <div
                            className={`h-full rounded-full ${
                              row.overallMasteryPercentage >= 75
                                ? 'bg-semantic-green-dark'
                                : row.overallMasteryPercentage >= 50
                                  ? 'bg-gold-600'
                                  : 'bg-terracotta'
                            }`}
                            style={{ width: `${row.overallMasteryPercentage}%` }}
                          />
                        </div>
                        <span className="w-10 text-right font-mono text-xs font-bold text-cream-text tabular-nums">
                          {row.overallMasteryPercentage}%
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right sm:px-4">
                      <button
                        type="button"
                        onClick={() => setSelectedUserId(row.userId)}
                        className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1 text-xs text-forest-500"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Lesson Stars</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {totalLearnerPages > 1 && (
          <div className="border-t border-cream-border bg-cream-tint/20 p-3">
            <PaginationBar
              currentPage={currentLearnerPage}
              totalPages={totalLearnerPages}
              totalItems={filteredLearners.length}
              pageSize={ANALYTICS_PAGE_SIZE}
              itemLabel="learners"
              onPageChange={setLearnerPage}
            />
          </div>
        )}
      </section>

      {(() => {
        const activeDrawerUserId =
          selectedUserId && isLearnerId(selectedUserId) ? selectedUserId : null;
        const selectedUser = activeDrawerUserId
          ? learnerUsers.find((u) => u.userId === activeDrawerUserId)
          : undefined;
        const selectedProgress = activeDrawerUserId
          ? db.user_progress.find((p) => p.userId === activeDrawerUserId)
          : undefined;
        const selectedRow = activeDrawerUserId
          ? analytics.learnerRows.find((r) => r.userId === activeDrawerUserId)
          : undefined;

        const completedLessonIds = selectedProgress?.completedLessonIds ?? [];
        const lessonStars = selectedProgress?.lessonStars ?? {};
        const totalCompleted =
          selectedProgress?.totalLessonsCompleted ?? selectedRow?.completedLessons ?? 0;
        const masteryPct =
          selectedProgress?.overallMasteryPercentage ?? selectedRow?.overallMasteryPercentage ?? 0;

        const unitOrderMap = new Map(db.learning_units.map((u) => [u.unitId, u.unitNumber]));
        const orderedLessons = [...db.lessons].sort((a, b) => {
          const ua = unitOrderMap.get(a.unitId) ?? 999;
          const ub = unitOrderMap.get(b.unitId) ?? 999;
          if (ua !== ub) return ua - ub;
          return a.lessonOrder - b.lessonOrder;
        });

        return (
          <SlideOverDrawer
            open={Boolean(activeDrawerUserId)}
            title={
              selectedUser
                ? `${selectedUser.name} — Mastery`
                : selectedRow
                  ? `${selectedRow.name} — Mastery`
                  : 'Learner Mastery Breakdown'
            }
            subtitle={activeDrawerUserId ? `ID: ${activeDrawerUserId}` : undefined}
            copyId={activeDrawerUserId ?? undefined}
            onClose={() => {
              setSelectedUserId(null);
              onClearFocusUser?.();
            }}
          >
            {activeDrawerUserId && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4 rounded-[20px] border border-cream-border bg-cream-tint/50 p-4">
                  <div>
                    <div className="text-xs font-semibold text-cream-text2">
                      Total Lessons Completed
                    </div>
                    <div className="mt-1 font-display text-2xl font-bold text-cream-text tabular-nums">
                      {totalCompleted}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-cream-text2">Overall Mastery</div>
                    <div className="mt-1 font-display text-2xl font-bold text-semantic-green-dark tabular-nums">
                      {masteryPct}%
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="font-display text-base font-semibold text-cream-text">
                    Lesson Stars &amp; Completed Lessons
                  </h3>
                  <div className="mt-3 divide-y divide-cream-border/60 rounded-[20px] border border-cream-border bg-cream-surface">
                    {orderedLessons.map((lesson) => {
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
              </div>
            )}
          </SlideOverDrawer>
        );
      })()}
    </div>
  );
}
