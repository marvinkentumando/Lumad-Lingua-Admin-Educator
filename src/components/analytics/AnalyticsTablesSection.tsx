import { ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, Download, Eye, Search, Users } from 'lucide-react';
import type { LessonAnalyticsPoint, ScopedLearnerRow } from '../../lib/learningAnalytics';
import { PaginationBar } from '../PaginationBar';
import { SlideOverDrawer } from '../SlideOverDrawer';

export type LessonSortColumn = 'order' | 'title' | 'completions' | 'rate' | 'stars';
export type LearnerSortColumn = 'mastery' | 'name' | 'xp' | 'completed';
export type LearnerTierFilter = 'all' | 'support' | 'mastered';

const SPOTLIGHT_LIMIT = 6;

function SortIcon({
  active,
  dir,
}: {
  active: boolean;
  dir: 'asc' | 'desc';
}) {
  if (!active) return <ArrowUpDown className="h-3 w-3 opacity-65" aria-hidden="true" />;
  return dir === 'asc' ? (
    <ArrowUp className="h-3 w-3 text-forest-600 dark:text-gold-400" aria-hidden="true" />
  ) : (
    <ArrowDown className="h-3 w-3 text-forest-600 dark:text-gold-400" aria-hidden="true" />
  );
}

interface PrioritySupportSpotlightProps {
  learnerRows: ScopedLearnerRow[];
  scopedLessonCount: number;
  supportCount: number;
  onSelectLearner: (userId: string) => void;
  onOpenRosterDrawer: (initialTier?: LearnerTierFilter) => void;
}

export function PrioritySupportSpotlight({
  learnerRows,
  scopedLessonCount,
  supportCount,
  onSelectLearner,
  onOpenRosterDrawer,
}: PrioritySupportSpotlightProps) {
  const sortedLowest = [...learnerRows].sort(
    (a, b) => a.overallMasteryPercentage - b.overallMasteryPercentage
  );
  const supportRows = sortedLowest.filter((r) => r.overallMasteryPercentage < 50);
  const displayRows = (supportRows.length > 0 ? supportRows : sortedLowest).slice(0, SPOTLIGHT_LIMIT);

  return (
    <section className="brand-card flex flex-col justify-between p-4 sm:p-5">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-cream-border/70 pb-3.5">
          <div>
            <h2 className="font-display text-lg font-semibold text-cream-text">
              {supportRows.length > 0 ? 'Priority Support Queue (<50%)' : 'Learner Mastery Watchlist'}
            </h2>
            <p className="mt-0.5 text-xs text-cream-text2">
              {supportRows.length > 0
                ? `${supportCount} learner${supportCount === 1 ? '' : 's'} below 50% mastery · click any row to inspect`
                : learnerRows.length > 0
                  ? 'All scoped learners are at 50%+ mastery · showing lowest scores first'
                  : 'No learners found in this scope yet'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenRosterDrawer('all')}
            disabled={learnerRows.length === 0}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-forest-500 hover:text-forest-400 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Full Learner Roster ({learnerRows.length})</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {learnerRows.length === 0 ? (
          <div className="flex h-64 items-center justify-center px-4 text-center text-xs text-cream-text2">
            Enroll learners or switch classrooms to monitor priority support needs.
          </div>
        ) : (
          <div className="mt-2 divide-y divide-cream-border/60">
            {displayRows.map((row) => (
              <button
                key={row.userId}
                type="button"
                onClick={() => onSelectLearner(row.userId)}
                className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:bg-gold-50/70 dark:hover:bg-cream-tint/40 rounded-[10px] px-2 -mx-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-cream-text">
                    {row.name}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-cream-text2 font-mono tabular-nums">
                    {row.completedLessons}/{scopedLessonCount} lessons ·{' '}
                    {row.avgStars !== null ? `${row.avgStars.toFixed(1)}★` : 'no stars'}
                    {!row.hasProgress ? ' · No progress yet' : ` · ${row.currentUnitTitle}`}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  <div className="hidden w-20 h-1.5 overflow-hidden rounded-full bg-cream-tint sm:block">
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
                  <span
                    className={`w-10 text-right font-mono text-xs font-bold tabular-nums ${
                      row.overallMasteryPercentage < 50 ? 'text-terracotta' : 'text-cream-text'
                    }`}
                  >
                    {row.overallMasteryPercentage}%
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {learnerRows.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-cream-border/70 pt-3 text-xs text-cream-text2">
          <span>
            {supportCount > SPOTLIGHT_LIMIT
              ? `Showing top ${SPOTLIGHT_LIMIT} of ${supportCount} learners under 50%`
              : `Showing ${displayRows.length} of ${learnerRows.length} scoped learners`}
          </span>
          {supportCount > 0 && (
            <button
              type="button"
              onClick={() => onOpenRosterDrawer('support')}
              className="font-bold text-terracotta hover:underline whitespace-nowrap"
            >
              Review All Below 50% ({supportCount})
            </button>
          )}
        </div>
      )}
    </section>
  );
}

interface LessonBreakdownDrawerProps {
  open: boolean;
  totalLessonsCount: number;
  scopedLearnerCount: number;
  progressRecordCount: number;
  paginatedLessonMetrics: LessonAnalyticsPoint[];
  lessonSortBy: LessonSortColumn;
  lessonSortDir: 'asc' | 'desc';
  onSortChange: (col: LessonSortColumn, defaultDir: 'asc' | 'desc') => void;
  currentLessonPage: number;
  totalLessonPages: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onExportLessonsCsv: () => void;
  disableExport?: boolean;
  onClose: () => void;
}

export function LessonBreakdownDrawer({
  open,
  totalLessonsCount,
  scopedLearnerCount,
  progressRecordCount,
  paginatedLessonMetrics,
  lessonSortBy,
  lessonSortDir,
  onSortChange,
  currentLessonPage,
  totalLessonPages,
  pageSize,
  onPageChange,
  onExportLessonsCsv,
  disableExport = false,
  onClose,
}: LessonBreakdownDrawerProps) {
  const ariaSort = (col: LessonSortColumn): 'ascending' | 'descending' | 'none' =>
    lessonSortBy === col ? (lessonSortDir === 'asc' ? 'ascending' : 'descending') : 'none';

  return (
    <SlideOverDrawer
      open={open}
      title="Per-Lesson Completion Telemetry"
      subtitle={`${totalLessonsCount} lessons · ${scopedLearnerCount} scoped learners`}
      maxWidthClass="max-w-4xl"
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-cream-text2">
            Exact completions, completion rates across all {scopedLearnerCount} scoped learners, and mean star ratings.
          </p>
          <button
            type="button"
            onClick={onExportLessonsCsv}
            disabled={disableExport}
            className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-3 py-1.5 text-xs font-bold disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-forest-500" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </div>

        <div className="overflow-x-auto rounded-[16px] border border-cream-border bg-cream-surface">
          <table className="w-full min-w-[560px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                <th className="px-4 py-3" aria-sort={ariaSort('title')}>
                  <button
                    type="button"
                    onClick={() => onSortChange('title', 'asc')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Lesson</span>
                    <SortIcon active={lessonSortBy === 'title'} dir={lessonSortDir} />
                  </button>
                </th>
                <th className="px-4 py-3 text-right whitespace-nowrap" aria-sort={ariaSort('completions')}>
                  <button
                    type="button"
                    onClick={() => onSortChange('completions', 'desc')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Completed Learners</span>
                    <SortIcon active={lessonSortBy === 'completions'} dir={lessonSortDir} />
                  </button>
                </th>
                <th className="px-4 py-3 text-right whitespace-nowrap" aria-sort={ariaSort('rate')}>
                  <button
                    type="button"
                    onClick={() => onSortChange('rate', 'desc')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Completion Rate</span>
                    <SortIcon active={lessonSortBy === 'rate'} dir={lessonSortDir} />
                  </button>
                </th>
                <th className="px-4 py-3 text-right whitespace-nowrap" aria-sort={ariaSort('stars')}>
                  <button
                    type="button"
                    onClick={() => onSortChange('stars', 'desc')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Mean Star Rating</span>
                    <SortIcon active={lessonSortBy === 'stars'} dir={lessonSortDir} />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-border/60">
              {totalLessonsCount === 0 ? (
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
                      {metric.completions} / {scopedLearnerCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-forest-500 tabular-nums">
                      {progressRecordCount > 0 ? `${metric.completionRate}%` : '—'}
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
          <PaginationBar
            currentPage={currentLessonPage}
            totalPages={totalLessonPages}
            totalItems={totalLessonsCount}
            pageSize={pageSize}
            itemLabel="lessons"
            onPageChange={onPageChange}
          />
        )}
      </div>
    </SlideOverDrawer>
  );
}

interface LearnerRosterDrawerProps {
  open: boolean;
  trapFocus?: boolean;
  allLearnerRowsCount: number;
  supportCount: number;
  masteredCount: number;
  filteredLearners: ScopedLearnerRow[];
  paginatedLearners: ScopedLearnerRow[];
  scopedLessonCount: number;
  search: string;
  onSearchChange: (val: string) => void;
  tierFilter: LearnerTierFilter;
  onTierFilterChange: (tier: LearnerTierFilter) => void;
  learnerSortBy: LearnerSortColumn;
  learnerSortDir: 'asc' | 'desc';
  onSortChange: (col: LearnerSortColumn, defaultDir: 'asc' | 'desc') => void;
  currentLearnerPage: number;
  totalLearnerPages: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onResetFilters: () => void;
  onSelectLearner: (userId: string) => void;
  onExportLearnersCsv: () => void;
  onClose: () => void;
}

export function LearnerRosterDrawer({
  open,
  trapFocus = true,
  allLearnerRowsCount,
  supportCount,
  masteredCount,
  filteredLearners,
  paginatedLearners,
  scopedLessonCount,
  search,
  onSearchChange,
  tierFilter,
  onTierFilterChange,
  learnerSortBy,
  learnerSortDir,
  onSortChange,
  currentLearnerPage,
  totalLearnerPages,
  pageSize,
  onPageChange,
  onResetFilters,
  onSelectLearner,
  onExportLearnersCsv,
  onClose,
}: LearnerRosterDrawerProps) {
  const ariaSort = (col: LearnerSortColumn): 'ascending' | 'descending' | 'none' =>
    learnerSortBy === col ? (learnerSortDir === 'asc' ? 'ascending' : 'descending') : 'none';

  return (
    <SlideOverDrawer
      open={open}
      trapFocus={trapFocus}
      title="Learner Mastery Roster"
      subtitle={`${filteredLearners.length} of ${allLearnerRowsCount} learners · sorted by ${learnerSortBy}`}
      maxWidthClass="max-w-4xl"
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative w-full sm:w-52">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cream-text3"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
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
                  { id: 'all', label: `All (${allLearnerRowsCount})` },
                  { id: 'support', label: `Needs Support <50% (${supportCount})` },
                  { id: 'mastered', label: `Mastered 75%+ (${masteredCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={tierFilter === tab.id}
                  onClick={() => onTierFilterChange(tab.id)}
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

          <button
            type="button"
            onClick={onExportLearnersCsv}
            disabled={filteredLearners.length === 0}
            className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-3 py-1.5 text-xs font-bold disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-forest-500" aria-hidden="true" />
            <span>Export Roster CSV</span>
          </button>
        </div>

        <div className="overflow-x-auto rounded-[16px] border border-cream-border bg-cream-surface">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                <th className="px-3 py-3 sm:px-4" aria-sort={ariaSort('name')}>
                  <button
                    type="button"
                    onClick={() => onSortChange('name', 'asc')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Learner</span>
                    <SortIcon active={learnerSortBy === 'name'} dir={learnerSortDir} />
                  </button>
                </th>
                <th className="px-3 py-3 sm:px-4">Current Lesson</th>
                <th className="px-3 py-3 text-right whitespace-nowrap sm:px-4" aria-sort={ariaSort('xp')}>
                  <button
                    type="button"
                    onClick={() => onSortChange('xp', 'desc')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>XP</span>
                    <SortIcon active={learnerSortBy === 'xp'} dir={learnerSortDir} />
                  </button>
                </th>
                <th className="px-3 py-3 text-right whitespace-nowrap sm:px-4" aria-sort={ariaSort('completed')}>
                  <button
                    type="button"
                    onClick={() => onSortChange('completed', 'desc')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Completed</span>
                    <SortIcon active={learnerSortBy === 'completed'} dir={learnerSortDir} />
                  </button>
                </th>
                <th className="px-3 py-3 text-right whitespace-nowrap sm:px-4">Avg Stars</th>
                <th className="px-3 py-3 sm:px-4" aria-sort={ariaSort('mastery')}>
                  <button
                    type="button"
                    onClick={() => onSortChange('mastery', 'asc')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Mastery</span>
                    <SortIcon active={learnerSortBy === 'mastery'} dir={learnerSortDir} />
                  </button>
                </th>
                <th className="px-3 py-3 text-right whitespace-nowrap sm:px-4">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-border/60">
              {filteredLearners.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-xs text-cream-text2 space-y-3">
                    <p className="font-semibold">No learners match your current filters.</p>
                    <button
                      type="button"
                      onClick={onResetFilters}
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
                        {!row.hasProgress ? ' · No progress yet' : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-xs text-cream-text2 sm:px-4">
                      <div className="font-semibold text-cream-text">{row.currentUnitTitle}</div>
                      <div className="max-w-[180px] truncate">{row.currentLessonTitle}</div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-bold text-gold-800 dark:text-gold-400 tabular-nums whitespace-nowrap sm:px-4">
                      {row.totalXp.toLocaleString()} XP
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-medium text-cream-text tabular-nums whitespace-nowrap sm:px-4">
                      {row.completedLessons} / {scopedLessonCount}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-bold text-cream-text tabular-nums whitespace-nowrap sm:px-4">
                      {row.avgStars !== null ? `${row.avgStars.toFixed(1)} / 3.0` : '—'}
                    </td>
                    <td className="px-3 py-3 sm:px-4">
                      <div className="flex min-w-[120px] items-center gap-2">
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
                        onClick={() => onSelectLearner(row.userId)}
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
          <PaginationBar
            currentPage={currentLearnerPage}
            totalPages={totalLearnerPages}
            totalItems={filteredLearners.length}
            pageSize={pageSize}
            itemLabel="learners"
            onPageChange={onPageChange}
          />
        )}
      </div>
    </SlideOverDrawer>
  );
}
