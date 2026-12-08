import { useState } from 'react';
import { ArrowRight, ListChecks } from 'lucide-react';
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
import type { NavSection } from '../../types/lumad';
import {
  type LearningAnalyticsSummary,
  SPEECH_ALGORITHM_LABELS,
} from '../../lib/learningAnalytics';
import { ChartCardSkeleton } from '../SkeletonLoaders';
import {
  type AnalyticsChartPalette,
  AnalyticsTooltip,
  formatStatValue,
  ScatterEffectivenessTooltip,
} from './analyticsChartTheme';
import {
  type LearnerTierFilter,
  PrioritySupportSpotlight,
} from './AnalyticsTablesSection';

interface MasteryLearnersSectionProps {
  analytics: LearningAnalyticsSummary;
  chartPalette: AnalyticsChartPalette;
  supportCount: number;
  onSelectLearner: (userId: string) => void;
  onOpenRosterDrawer: (initialTier?: LearnerTierFilter) => void;
}

export function MasteryLearnersSection({
  analytics,
  chartPalette,
  supportCount,
  onSelectLearner,
  onOpenRosterDrawer,
}: MasteryLearnersSectionProps) {
  return (
    <div className="grid grid-cols-1 gap-5 sm:gap-6 xl:grid-cols-12">
      <section className="brand-card flex flex-col p-4 sm:p-5 xl:col-span-6">
        <div className="border-b border-cream-border/70 pb-3.5">
          <h2 className="font-display text-lg font-semibold text-cream-text">
            Student Mastery Tiers
          </h2>
          <p className="mt-0.5 text-xs text-cream-text2">
            All {analytics.scopedLearnerCount} learners in scope ({analytics.progressRecordCount} with saved progress).
          </p>
        </div>

        <div
          className="mt-4 h-64 w-full"
          role="img"
          aria-label={`Student mastery distribution across ${analytics.scopedLearnerCount} learners: ${analytics.masteryDistribution
            .map((b) => `${b.label} ${b.count}`)
            .join(', ')}`}
        >
          {analytics.scopedLearnerCount === 0 || analytics.progressRecordCount === 0 ? (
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
                    <Cell key={entry.key} fill={chartPalette.masteryColors[entry.key]} />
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

      <div className="xl:col-span-6">
        <PrioritySupportSpotlight
          learnerRows={analytics.learnerRows}
          scopedLessonCount={analytics.scopedLessonCount}
          supportCount={supportCount}
          onSelectLearner={onSelectLearner}
          onOpenRosterDrawer={onOpenRosterDrawer}
        />
      </div>
    </div>
  );
}

interface CurriculumQuizzesSectionProps {
  analytics: LearningAnalyticsSummary;
  chartPalette: AnalyticsChartPalette;
  unitId: string;
  dateRangeApplied: boolean;
  totalLessonsCount: number;
  onOpenLessonDrawer: () => void;
}

export function CurriculumQuizzesSection({
  analytics,
  chartPalette,
  unitId,
  dateRangeApplied,
  totalLessonsCount,
  onOpenLessonDrawer,
}: CurriculumQuizzesSectionProps) {
  const displayedUnitMetrics =
    unitId !== 'all'
      ? analytics.unitMetrics.filter((u) => u.unitId === unitId)
      : analytics.unitMetrics;

  return (
    <div className="space-y-5 sm:space-y-6">
      <section className="brand-card flex flex-col p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-cream-border/70 pb-3.5">
          <div>
            <h2 className="font-display text-lg font-semibold text-cream-text">
              Unit Progress &amp; Review Needs
            </h2>
            <p className="mt-0.5 text-xs text-cream-text2">
              {unitId !== 'all'
                ? 'Showing the selected learning unit across scoped learners.'
                : 'Lessons completed, star mastery, and lessons finished below 3 stars in each unit.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenLessonDrawer}
            disabled={totalLessonsCount === 0}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-forest-500 hover:text-forest-400 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Per-Lesson Breakdown ({totalLessonsCount})</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div
          className="mt-4 h-72 w-full"
          role="img"
          aria-label={`Unit progress comparison across ${displayedUnitMetrics.length} units`}
        >
          {displayedUnitMetrics.length === 0 ? (
            <div className="flex h-full items-center justify-center px-4 text-center text-xs text-cream-text2">
              No learning units created yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 240 }}>
              <ComposedChart
                data={displayedUnitMetrics}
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
                  maxBarSize={32}
                />
                <Bar
                  dataKey="masteryRate"
                  name="Star Mastery"
                  fill={chartPalette.goldBar}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={32}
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

      <div className="grid grid-cols-1 gap-5 sm:gap-6 xl:grid-cols-12">
        <section className="brand-card flex flex-col p-4 sm:p-5 xl:col-span-6">
          <div className="border-b border-cream-border/70 pb-3.5">
            <h2 className="font-display text-lg font-semibold text-cream-text">
              Quiz Score Breakdown
            </h2>
            <p className="mt-0.5 text-xs text-cream-text2">
              {analytics.quizPerformance.source === 'quiz_attempts'
                ? `Based on ${analytics.quizPerformance.stats.count} recorded quiz attempts`
                : analytics.quizPerformance.source === 'lesson_stars'
                  ? 'Estimated from all-time lesson star ratings (1★ = 33%, 2★ = 67%, 3★ = 100%)'
                  : dateRangeApplied
                    ? 'No quiz attempts recorded in the selected date window'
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
                {dateRangeApplied
                  ? 'No quiz attempts fall inside this date range. Try widening the date filter to All Time.'
                  : 'Quiz score bands will appear here once learners finish quizzes or lessons.'}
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
                      <Cell key={b.range} fill={chartPalette.scoreBandColors[b.range] ?? b.color} />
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

        <section className="brand-card flex flex-col p-4 sm:p-5 xl:col-span-6">
          <div className="border-b border-cream-border/70 pb-3.5">
            <h2 className="font-display text-lg font-semibold text-cream-text">
              Activity Types in Challenging Lessons
            </h2>
            <p className="mt-0.5 text-xs text-cream-text2">
              {analytics.activityFormatAttributionSource === 'quiz_attempts'
                ? 'Weighted from recorded quiz attempt mistakes across each exercise format.'
                : 'Unique exercise formats weighted evenly per lesson where learners scored below 3 stars.'}
            </p>
          </div>

          <div
            className="mt-4 h-64 w-full"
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
                  name="Share of Challenging Attempts"
                  radius={[0, 6, 6, 0]}
                  maxBarSize={18}
                >
                  {analytics.activityFormatErrors.map((entry) => (
                    <Cell
                      key={entry.type}
                      fill={chartPalette.activityColors[entry.type] ?? entry.color}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
    </div>
  );
}

interface XpSpeakingSectionProps {
  analytics: LearningAnalyticsSummary;
  chartPalette: AnalyticsChartPalette;
  isEducatorView: boolean;
  telemetryLoading: boolean;
  telemetryInitialized: boolean;
  dateRangeApplied: boolean;
  onSelectLearner: (userId: string) => void;
  onNavigate: (section: NavSection, filterId?: string) => void;
}

export function XpSpeakingSection({
  analytics,
  chartPalette,
  isEducatorView,
  telemetryLoading,
  telemetryInitialized,
  dateRangeApplied,
  onSelectLearner,
  onNavigate,
}: XpSpeakingSectionProps) {
  const [xpViewMode, setXpViewMode] = useState<'bands' | 'scatter'>('bands');
  const [speakingViewMode, setSpeakingViewMode] = useState<'bands' | 'phrases'>('bands');

  const speechModelDisplayName =
    SPEECH_ALGORITHM_LABELS[analytics.pronunciationAnalytics.configuredAlgorithm] ??
    analytics.pronunciationAnalytics.configuredAlgorithm;

  return (
    <div className="grid grid-cols-1 gap-5 sm:gap-6 xl:grid-cols-12">
      <section className="brand-card flex flex-col p-4 sm:p-5 xl:col-span-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-cream-border/70 pb-3.5">
          <div>
            <h2 className="font-display text-lg font-semibold text-cream-text">
              XP &amp; Mastery Impact
            </h2>
            <p className="mt-0.5 text-xs text-cream-text2 font-mono tabular-nums">
              Avg {formatStatValue(analytics.xpAnalytics.stats.mean, ' XP', 0)} · Link strength{' '}
              {analytics.xpAnalytics.pearsonR !== null
                ? analytics.xpAnalytics.pearsonR.toFixed(2)
                : '—'}
            </p>
          </div>

          <div
            className="inline-flex items-center gap-1 rounded-[12px] border border-cream-border bg-cream-tint/40 p-1 text-xs"
            role="group"
            aria-label="XP chart mode"
          >
            <button
              type="button"
              aria-pressed={xpViewMode === 'bands'}
              onClick={() => setXpViewMode('bands')}
              className={`rounded-[9px] px-2.5 py-1 font-bold transition-colors whitespace-nowrap ${
                xpViewMode === 'bands'
                  ? 'bg-forest-500 text-gold-50 dark:bg-gold-500 dark:text-forest-900'
                  : 'text-cream-text2 hover:text-cream-text'
              }`}
            >
              By XP Group
            </button>
            <button
              type="button"
              aria-pressed={xpViewMode === 'scatter'}
              onClick={() => setXpViewMode('scatter')}
              className={`rounded-[9px] px-2.5 py-1 font-bold transition-colors whitespace-nowrap ${
                xpViewMode === 'scatter'
                  ? 'bg-forest-500 text-gold-50 dark:bg-gold-500 dark:text-forest-900'
                  : 'text-cream-text2 hover:text-cream-text'
              }`}
            >
              Learner Scatter
            </button>
          </div>
        </div>

        <p className="mt-3 text-xs text-cream-text2">
          {xpViewMode === 'bands'
            ? 'Compares learner counts in each XP bracket against average lesson mastery.'
            : `${analytics.xpAnalytics.effectivenessLabel} Click any point to inspect that learner.`}
        </p>

        <div
          className="mt-3 h-68 w-full"
          role="img"
          aria-label={
            xpViewMode === 'bands'
              ? 'XP groups versus average mastery comparison chart'
              : `Scatter plot comparing total XP and mastery percentage for ${analytics.xpAnalytics.scatterPoints.length} learners`
          }
        >
          {xpViewMode === 'bands' ? (
            analytics.scopedLearnerCount === 0 ? (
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
                  <Tooltip
                    content={
                      <AnalyticsTooltip
                        titleKey="label"
                        suffix="%"
                        plainCountNames={['Learners']}
                      />
                    }
                  />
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
            )
          ) : analytics.xpAnalytics.scatterPoints.length === 0 ? (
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
                  className="cursor-pointer"
                  onClick={(entry) => {
                    const userId =
                      (entry as { userId?: string; payload?: { userId?: string } })?.userId ??
                      (entry as { payload?: { userId?: string } })?.payload?.userId;
                    if (userId) onSelectLearner(userId);
                  }}
                />
              </ScatterChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      <section className="brand-card flex flex-col p-4 sm:p-5 xl:col-span-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-cream-border/70 pb-3.5">
          <div>
            <h2 className="font-display text-lg font-semibold text-cream-text">
              Pronunciation &amp; Speaking Accuracy
            </h2>
            <p className="mt-0.5 text-xs text-cream-text2">
              Active engine: <span className="font-semibold text-cream-text">{speechModelDisplayName}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center gap-1 rounded-[12px] border border-cream-border bg-cream-tint/40 p-1 text-xs"
              role="group"
              aria-label="Speaking accuracy view mode"
            >
              <button
                type="button"
                aria-pressed={speakingViewMode === 'bands'}
                onClick={() => setSpeakingViewMode('bands')}
                className={`rounded-[9px] px-2.5 py-1 font-bold transition-colors whitespace-nowrap ${
                  speakingViewMode === 'bands'
                    ? 'bg-forest-500 text-gold-50 dark:bg-gold-500 dark:text-forest-900'
                    : 'text-cream-text2 hover:text-cream-text'
                }`}
              >
                Score Bands
              </button>
              <button
                type="button"
                aria-pressed={speakingViewMode === 'phrases'}
                onClick={() => setSpeakingViewMode('phrases')}
                className={`rounded-[9px] px-2.5 py-1 font-bold transition-colors whitespace-nowrap ${
                  speakingViewMode === 'phrases'
                    ? 'bg-forest-500 text-gold-50 dark:bg-gold-500 dark:text-forest-900'
                    : 'text-cream-text2 hover:text-cream-text'
                }`}
              >
                Practice Phrases ({analytics.pronunciationAnalytics.challengingPhrases.length})
              </button>
            </div>

            {!isEducatorView && (
              <button
                type="button"
                onClick={() => onNavigate('pronunciation_evaluation')}
                className="inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400 whitespace-nowrap shrink-0"
              >
                <span>Model Evaluation</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {telemetryLoading && !telemetryInitialized ? (
          <div className="mt-4" aria-busy="true">
            <ChartCardSkeleton heightClass="h-64" />
          </div>
        ) : analytics.pronunciationAnalytics.stats.count === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-2 py-12 text-center">
            <p className="text-sm font-semibold text-cream-text">
              {dateRangeApplied
                ? 'No speaking practice attempts in this date window'
                : 'No speaking practice attempts recorded yet'}
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-cream-text2">
              {dateRangeApplied
                ? 'Switch the attempts date filter to All Time or a wider window to inspect historical speaking scores.'
                : 'As learners complete speaking drills in the mobile app, score distributions and Mansaka phrases needing extra practice will appear here.'}
            </p>
          </div>
        ) : speakingViewMode === 'bands' ? (
          <>
            <p className="mt-3 text-xs text-cream-text2">
              Distribution across {analytics.pronunciationAnalytics.stats.count} speaking attempts.
            </p>
            <div
              className="mt-3 h-68 w-full"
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
                      <Cell key={b.range} fill={chartPalette.scoreBandColors[b.range] ?? b.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <div className="mt-3 flex-1">
            <p className="text-xs text-cream-text2">
              Prioritizes recurring Mansaka phrases (2+ tries) with lowest mean accuracy.
            </p>
            <div className="mt-3 divide-y divide-cream-border/60 border-t border-b border-cream-border/70 text-xs">
              {analytics.pronunciationAnalytics.challengingPhrases.map((phrase) => (
                <div
                  key={phrase.targetMansaka}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-cream-text">
                      {phrase.targetMansaka}
                    </div>
                    <div className="font-mono text-[11px] text-cream-text2 tabular-nums">
                      {phrase.attempts} tries ({phrase.lowScoreCount} &lt;75%) · {phrase.minAccuracy}–{phrase.maxAccuracy}%
                    </div>
                  </div>
                  <div className="shrink-0 font-mono font-bold text-terracotta tabular-nums">
                    {phrase.meanAccuracy.toFixed(1)}%
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
