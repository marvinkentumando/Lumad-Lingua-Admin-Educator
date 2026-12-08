import { useEffect, useMemo, useState } from 'react';
import type { ActivityType } from '../../types/lumad';
import type { MasteryBucket } from '../../lib/learningAnalytics';

export interface AnalyticsChartPalette {
  grid: string;
  axis: string;
  primaryBar: string;
  goldBar: string;
  greenBar: string;
  rightAxis: string;
  errorLine: string;
  terracottaLine: string;
  masteryColors: Record<MasteryBucket['key'], string>;
  scoreBandColors: Record<string, string>;
  activityColors: Record<ActivityType, string>;
}

export function useIsDarkMode(): boolean {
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

export function useAnalyticsChartPalette(): AnalyticsChartPalette {
  const isDark = useIsDarkMode();
  return useMemo(
    () => ({
      grid: isDark ? '#2B422E' : '#E0CFA8',
      axis: isDark ? '#A7C3AA' : '#7A5C3A',
      primaryBar: isDark ? '#54B368' : '#1E3A22',
      goldBar: isDark ? '#FFD347' : '#FFC200',
      greenBar: isDark ? '#6EE787' : '#3DAF5C',
      rightAxis: isDark ? '#6EE787' : '#227B3B',
      errorLine: isDark ? '#F27E76' : '#C42B2B',
      terracottaLine: isDark ? '#FF9466' : '#C84E1A',
      masteryColors: {
        needs_support: isDark ? '#F27E76' : '#C42B2B',
        developing: isDark ? '#FF9466' : '#C84E1A',
        proficient: isDark ? '#FFD347' : '#D4A000',
        mastered: isDark ? '#6EE787' : '#227B3B',
      },
      scoreBandColors: {
        '0–49%': isDark ? '#F27E76' : '#C42B2B',
        '50–69%': isDark ? '#FF9466' : '#C84E1A',
        '50–74%': isDark ? '#FF9466' : '#C84E1A',
        '70–84%': isDark ? '#FFD347' : '#D4A000',
        '75–89%': isDark ? '#FFD347' : '#D4A000',
        '85–100%': isDark ? '#6EE787' : '#227B3B',
        '90–100%': isDark ? '#6EE787' : '#227B3B',
      },
      activityColors: {
        multipleChoice: isDark ? '#54B368' : '#1E3A22',
        listeningExercise: isDark ? '#60A5FA' : '#3B91E0',
        wordArrangement: isDark ? '#FFD347' : '#D4A000',
        wordMatching: isDark ? '#6EE787' : '#3DAF5C',
        pronunciationPractice: isDark ? '#FF9466' : '#C84E1A',
      },
    }),
    [isDark]
  );
}

export interface CustomTooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
  payload?: Record<string, unknown>;
}

export function AnalyticsTooltip({
  active,
  payload,
  label,
  titleKey,
  suffix = '%',
  plainCountNames = [],
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  label?: string;
  titleKey?: string;
  suffix?: string;
  plainCountNames?: string[];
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
        {payload.map((entry, idx) => {
          const skipSuffix =
            entry.name === 'Total XP' ||
            (entry.name !== undefined && plainCountNames.includes(entry.name));
          return (
            <div key={`${entry.name ?? idx}`} className="flex items-center justify-between gap-4">
              <span className="font-semibold text-cream-text2">{entry.name}:</span>
              <span className="font-mono font-bold text-cream-text tabular-nums">
                {entry.value}
                {skipSuffix ? '' : suffix}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ScatterEffectivenessTooltip({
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
          <span className="font-mono font-bold text-gold-800 dark:text-gold-400 tabular-nums">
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

export function formatStatValue(val: number | null, unit = '', decimals = 1): string {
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
