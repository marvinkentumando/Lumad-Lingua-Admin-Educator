import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Download, RefreshCw, Search, Volume2 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  fetchPronunciationAttempts,
  fetchPronunciationCalibration,
  savePronunciationCalibration,
} from '../lib/firestoreService';
import { toCsvRow } from '../lib/csvExport';
import { SPEECH_ALGORITHM_LABELS } from '../lib/learningAnalytics';
import { evaluatePronunciationModels } from '../lib/pronunciationEvaluation';
import { useAudioPlayback } from '../lib/useAudioPlayback';
import type {
  AdminRole,
  LumadDatabase,
  NavSection,
  PronunciationAlgorithm,
  PronunciationAttemptRecord,
  PronunciationCalibrationEntry,
} from '../types/lumad';
import {
  AnalyticsTooltip,
  useAnalyticsChartPalette,
} from './analytics/analyticsChartTheme';
import { PaginationBar } from './PaginationBar';
import { PronunciationCalibrationPanel } from './PronunciationCalibrationPanel';
import { ChartCardSkeleton } from './SkeletonLoaders';

interface PronunciationEvaluationViewProps {
  db: LumadDatabase;
  userRoles?: Record<string, AdminRole>;
  configuredAlgorithm?: PronunciationAlgorithm;
  initialAttempts?: PronunciationAttemptRecord[];
  initialCalibrationEntries?: Record<string, PronunciationCalibrationEntry>;
  onNavigate: (section: NavSection, filterId?: string) => void;
  onAuditEvent?: (event: {
    summary: string;
    targetId?: string;
    details?: Record<string, unknown>;
  }) => void;
  onNotify?: (message: string) => void;
}

type DateRangeFilter = 'all' | '7d' | '30d' | '90d';
type EvaluationTab = 'comparison' | 'calibration';

const PHRASE_MATRIX_PAGE_SIZE = 12;

export function PronunciationEvaluationView({
  db,
  userRoles,
  configuredAlgorithm = 'dtw_hmm',
  initialAttempts,
  initialCalibrationEntries,
  onNavigate,
  onAuditEvent,
  onNotify,
}: PronunciationEvaluationViewProps) {
  const chartPalette = useAnalyticsChartPalette();
  const { playingId, playAudio } = useAudioPlayback();

  const [activeTab, setActiveTab] = useState<EvaluationTab>('comparison');
  const [classroomId, setClassroomId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRangeFilter>('all');
  const [passThreshold, setPassThreshold] = useState<number>(75);
  const [phraseSearch, setPhraseSearch] = useState('');
  const [phrasePage, setPhrasePage] = useState(1);

  const [attempts, setAttempts] = useState<PronunciationAttemptRecord[]>(initialAttempts ?? []);
  const [calibrationEntries, setCalibrationEntries] = useState<
    Record<string, PronunciationCalibrationEntry>
  >(initialCalibrationEntries ?? {});
  const [loading, setLoading] = useState(initialAttempts === undefined);
  const [initialized, setInitialized] = useState(initialAttempts !== undefined);
  const [error, setError] = useState<string | null>(null);
  const [restricted, setRestricted] = useState(false);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);
  const requestIdRef = useRef(0);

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

  useEffect(() => {
    if (classroomId !== 'all' && !db.classrooms.some((c) => c.classId === classroomId)) {
      setClassroomId('all');
    }
  }, [classroomId, db.classrooms]);

  const scopedUserIds = useMemo<string[] | undefined>(() => {
    if (classroomId === 'all') return undefined;
    const cls = db.classrooms.find((c) => c.classId === classroomId);
    return cls ? Array.from(new Set(cls.studentIds.filter(isLearnerId))).sort() : [];
  }, [classroomId, db.classrooms, isLearnerId]);

  const loadEvaluationData = useCallback(
    async (forceRefresh = false) => {
      if (initialAttempts !== undefined && !forceRefresh) return;
      const reqId = ++requestIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const [pronRes, calRes] = await Promise.all([
          fetchPronunciationAttempts({ forceRefresh, scopedUserIds }),
          initialCalibrationEntries === undefined
            ? fetchPronunciationCalibration()
            : Promise.resolve({ entries: initialCalibrationEntries, cloudAvailable: true }),
        ]);
        if (reqId !== requestIdRef.current) return;
        setAttempts(pronRes.records);
        setRestricted(pronRes.restricted);
        if (initialCalibrationEntries === undefined) {
          setCalibrationEntries(calRes.entries);
          if (!calRes.cloudAvailable) {
            setCloudNotice(
              'Calibration labels are saved in this browser; cloud sync will resume when Firestore config permissions are active.'
            );
          } else {
            setCloudNotice(null);
          }
        }
      } catch (err) {
        if (reqId !== requestIdRef.current) return;
        setError(
          err instanceof Error ? err.message : 'Unable to load pronunciation telemetry.'
        );
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
          setInitialized(true);
        }
      }
    },
    [initialAttempts, initialCalibrationEntries, scopedUserIds]
  );

  useEffect(() => {
    void loadEvaluationData(false);
  }, [loadEvaluationData]);

  const scopedAttempts = useMemo(() => {
    const classSet = scopedUserIds ? new Set(scopedUserIds) : null;
    const cutoff =
      dateRange === 'all'
        ? null
        : Date.now() - (dateRange === '7d' ? 7 : dateRange === '30d' ? 30 : 90) * 86_400_000;

    return attempts.filter((a) => {
      if (classSet) {
        if (!a.userId || !classSet.has(a.userId)) return false;
      } else if (a.userId && !isLearnerId(a.userId)) {
        return false;
      }
      if (cutoff !== null) {
        const ts = new Date(a.createdAt).getTime();
        if (Number.isNaN(ts) || ts < cutoff) return false;
      }
      return true;
    });
  }, [attempts, dateRange, isLearnerId, scopedUserIds]);

  const report = useMemo(
    () =>
      evaluatePronunciationModels(scopedAttempts, calibrationEntries, {
        passThreshold,
        configuredAlgorithm,
      }),
    [scopedAttempts, calibrationEntries, passThreshold, configuredAlgorithm]
  );

  const referenceAudioByPhrase = useMemo(() => {
    const map = new Map<string, string>();
    for (const word of db.vocabulary) {
      const key = word.mansakaWord.trim().toLowerCase();
      const audio = word.audioUrl?.trim();
      if (key && audio && !map.has(key)) {
        map.set(key, audio);
      }
    }
    for (const act of db.learning_activities) {
      const key = act.targetMansaka?.trim().toLowerCase();
      const audio = act.audioAssetPath?.trim();
      if (key && audio && !map.has(key)) {
        map.set(key, audio);
      }
    }
    return map;
  }, [db.learning_activities, db.vocabulary]);

  const filteredPhraseMatrix = useMemo(() => {
    const q = phraseSearch.trim().toLowerCase();
    if (!q) return report.phraseMatrix;
    return report.phraseMatrix.filter((row) => row.targetMansaka.toLowerCase().includes(q));
  }, [phraseSearch, report.phraseMatrix]);

  const totalPhrasePages = Math.max(
    1,
    Math.ceil(filteredPhraseMatrix.length / PHRASE_MATRIX_PAGE_SIZE)
  );
  const currentPhrasePage = Math.min(phrasePage, totalPhrasePages);
  const paginatedPhraseMatrix = useMemo(() => {
    const start = (currentPhrasePage - 1) * PHRASE_MATRIX_PAGE_SIZE;
    return filteredPhraseMatrix.slice(start, start + PHRASE_MATRIX_PAGE_SIZE);
  }, [filteredPhraseMatrix, currentPhrasePage]);

  const persistCalibration = async (
    nextMap: Record<string, PronunciationCalibrationEntry>,
    summary: string,
    targetId?: string
  ) => {
    setCalibrationEntries(nextMap);
    const { savedToCloud } = await savePronunciationCalibration(nextMap);
    if (!savedToCloud) {
      setCloudNotice(
        'Calibration label saved locally in this browser (cloud sync unavailable under current permissions).'
      );
    } else {
      setCloudNotice(null);
    }
    onAuditEvent?.({
      summary,
      targetId,
      details: { calibratedCount: Object.keys(nextMap).length, passThreshold },
    });
  };

  const handleAnnotateAttempt = (
    target: {
      attemptId: string;
      targetMansaka: string;
      algorithm: string;
      modelScore: number;
    },
    expectedPass: boolean,
    humanScore?: number
  ) => {
    const entry: PronunciationCalibrationEntry = {
      attemptId: target.attemptId,
      targetMansaka: target.targetMansaka,
      algorithm: target.algorithm,
      modelScore: target.modelScore,
      expectedPass,
      humanScore,
      updatedAt: new Date().toISOString(),
    };
    const next = { ...calibrationEntries, [target.attemptId]: entry };
    void persistCalibration(
      next,
      `Calibrated pronunciation attempt "${target.targetMansaka}" as ${expectedPass ? 'Pass' : 'Fail'}`,
      target.attemptId
    );
  };

  const handleClearAnnotation = (attemptId: string) => {
    const removed = calibrationEntries[attemptId];
    const next = { ...calibrationEntries };
    delete next[attemptId];
    void persistCalibration(
      next,
      `Removed calibration label for "${removed?.targetMansaka ?? attemptId}"`,
      attemptId
    );
  };

  const handleAddCalibrationSample = (sample: {
    targetMansaka: string;
    algorithm: PronunciationAlgorithm;
    modelScore: number;
    expectedPass: boolean;
    humanScore?: number;
    reviewerNote?: string;
  }) => {
    const attemptId = `cal_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const entry: PronunciationCalibrationEntry = {
      attemptId,
      targetMansaka: sample.targetMansaka,
      algorithm: sample.algorithm,
      modelScore: sample.modelScore,
      expectedPass: sample.expectedPass,
      humanScore: sample.humanScore,
      reviewerNote: sample.reviewerNote,
      updatedAt: new Date().toISOString(),
    };
    const next = { ...calibrationEntries, [attemptId]: entry };
    void persistCalibration(
      next,
      `Added custom pronunciation calibration sample "${sample.targetMansaka}"`,
      attemptId
    );
    onNotify?.(`Added "${sample.targetMansaka}" to pronunciation calibration suite.`);
  };

  const handleExportCsv = () => {
    const lines: string[] = [
      'Algorithm,Label,Attempts,Mean Score (%),Median Score (%),Std Dev,IQR,Pass Rate (%),Threshold (%),Mean Latency (ms),Calibrated Samples,Calibration Accuracy (%),Precision (%),Recall (%),F1 (%),False Accept Rate (%),False Reject Rate (%)',
      ...report.models.map((m) => {
        const cal = report.calibrationByAlgorithm.find((c) => c.algorithm === m.algorithm)?.metrics;
        return toCsvRow([
          m.algorithm,
          m.label,
          m.attempts,
          m.scoreStats.mean ?? '',
          m.scoreStats.median ?? '',
          m.scoreStats.stdDev ?? '',
          m.scoreStats.iqr ?? '',
          m.passRatePct,
          passThreshold,
          m.latencyStats.mean ?? '',
          cal?.sampleCount ?? 0,
          cal && cal.sampleCount > 0 ? cal.accuracyPct : '',
          cal && cal.sampleCount > 0 ? cal.precisionPct : '',
          cal && cal.sampleCount > 0 ? cal.recallPct : '',
          cal && cal.sampleCount > 0 ? cal.f1Pct : '',
          cal && cal.sampleCount > 0 ? cal.falseAcceptRatePct : '',
          cal && cal.sampleCount > 0 ? cal.falseRejectRatePct : '',
        ]);
      }),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lumad_pronunciation_evaluation_${passThreshold}pct.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify?.('Pronunciation model evaluation report exported to CSV.');
  };

  const activeModelSummary =
    report.models.find((m) => m.algorithm === configuredAlgorithm) ?? report.models[0];

  const allScoresMean = useMemo(() => {
    if (scopedAttempts.length === 0) return null;
    const total = scopedAttempts.reduce((sum, a) => sum + a.accuracyScore, 0);
    return Number((total / scopedAttempts.length).toFixed(1));
  }, [scopedAttempts]);

  const overallPassRate = useMemo(() => {
    if (scopedAttempts.length === 0) return null;
    const passed = scopedAttempts.filter((a) => a.accuracyScore >= passThreshold).length;
    return Number(((passed / scopedAttempts.length) * 100).toFixed(1));
  }, [scopedAttempts, passThreshold]);

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          {db.classrooms.length > 0 && (
            <select
              value={classroomId}
              onChange={(e) => setClassroomId(e.target.value)}
              aria-label="Filter pronunciation evaluation by classroom"
              className="brand-input w-full px-3.5 py-2 text-xs font-semibold sm:w-auto sm:max-w-[240px]"
            >
              <option value="all">All Classrooms &amp; Learners ({learnerUsers.length})</option>
              {db.classrooms.map((c) => (
                <option key={c.classId} value={c.classId}>
                  {c.name} ({c.studentIds.filter(isLearnerId).length})
                </option>
              ))}
            </select>
          )}

          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as DateRangeFilter)}
            aria-label="Filter speaking attempts by date range"
            className="brand-input w-full px-3.5 py-2 text-xs font-semibold sm:w-auto"
          >
            <option value="all">All Time Attempts</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="90d">Last 90 Days</option>
          </select>

          <label className="flex items-center gap-2.5 rounded-[14px] border border-cream-border bg-cream-surface px-3.5 py-1.5 text-xs font-semibold text-cream-text">
            <span className="whitespace-nowrap">Pass Threshold:</span>
            <input
              type="range"
              min={50}
              max={90}
              step={5}
              value={passThreshold}
              onChange={(e) => setPassThreshold(Number(e.target.value))}
              aria-label="Passing accuracy threshold percentage"
              className="w-24 accent-forest-600 dark:accent-gold-500"
            />
            <span className="w-9 font-mono font-bold text-forest-700 dark:text-gold-400 tabular-nums">
              {passThreshold}%
            </span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadEvaluationData(true)}
            disabled={loading}
            className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs font-bold disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-forest-500 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh Data</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs font-bold"
          >
            <Download className="h-3.5 w-3.5 text-forest-500" aria-hidden="true" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('system_settings')}
            className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs font-bold text-forest-700 dark:text-gold-400"
          >
            <span>Speech Settings</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {error && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 px-4 py-3 text-sm font-medium text-semantic-red-dark"
          role="alert"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadEvaluationData(true)}
            className="rounded-[10px] border border-semantic-red/30 bg-cream-surface px-3 py-1 text-xs font-bold"
          >
            Retry
          </button>
        </div>
      )}

      {!error && restricted && (
        <div
          className="rounded-[16px] border border-gold-400/50 bg-gold-50 px-4 py-2.5 text-xs font-medium text-forest-800 dark:bg-gold-500/15 dark:text-gold-200"
          role="status"
        >
          Live speaking telemetry is restricted under current Firestore permissions. You can still inspect calibration metrics using manually added test samples.
        </div>
      )}

      {cloudNotice && (
        <div
          className="rounded-[16px] border border-cream-border bg-cream-tint/60 px-4 py-2 text-xs font-medium text-cream-text2"
          role="status"
        >
          {cloudNotice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <div className="brand-card p-4 sm:p-5">
          <div className="text-xs font-bold text-cream-text2">Active Mobile Engine</div>
          <div className="mt-2 font-display text-xl font-bold text-cream-text">
            {SPEECH_ALGORITHM_LABELS[configuredAlgorithm] ?? configuredAlgorithm}
          </div>
          <div className="mt-1 font-mono text-xs text-cream-text2 tabular-nums">
            {activeModelSummary?.attempts ?? 0} attempts logged
          </div>
        </div>

        <div className="brand-card p-4 sm:p-5">
          <div className="text-xs font-bold text-cream-text2">Evaluated Attempts</div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-cream-text tabular-nums">
              {report.totalAttempts}
            </span>
            <span className="font-mono text-xs text-cream-text2 tabular-nums">
              {report.phraseMatrix.length} unique phrases
            </span>
          </div>
        </div>

        <div className="brand-card p-4 sm:p-5">
          <div className="text-xs font-bold text-cream-text2">Pass Rate @{passThreshold}%</div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-semantic-green-dark tabular-nums">
              {overallPassRate !== null ? `${overallPassRate}%` : '—'}
            </span>
            <span className="font-mono text-xs text-cream-text2 tabular-nums">
              {allScoresMean !== null ? `mean ${allScoresMean}%` : 'No attempts yet'}
            </span>
          </div>
        </div>

        <div className="brand-card p-4 sm:p-5">
          <div className="text-xs font-bold text-cream-text2">Human Calibration (F1)</div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-terracotta tabular-nums">
              {report.calibrationOverall.sampleCount > 0
                ? `${report.calibrationOverall.f1Pct}%`
                : '—'}
            </span>
            <span className="font-mono text-xs text-cream-text2 tabular-nums">
              {report.calibrationOverall.sampleCount > 0
                ? `${report.calibrationOverall.sampleCount} verified · FAR ${report.calibrationOverall.falseAcceptRatePct}%`
                : '0 verified yet'}
            </span>
          </div>
        </div>
      </div>

      <div
        className="flex items-center gap-1.5 overflow-x-auto rounded-[16px] border border-cream-border bg-cream-surface p-1.5"
        role="tablist"
        aria-label="Pronunciation evaluation views"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'comparison'}
          onClick={() => setActiveTab('comparison')}
          className={`rounded-[12px] px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'comparison'
              ? 'bg-forest-500 text-gold-50 shadow-[0_2px_0_0_#0D1E0D] dark:bg-gold-500 dark:text-forest-900 dark:shadow-[0_2px_0_0_#B88500]'
              : 'text-cream-text2 hover:bg-cream-tint/60 hover:text-cream-text'
          }`}
        >
          Algorithm Comparison &amp; Sensitivity
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'calibration'}
          onClick={() => setActiveTab('calibration')}
          className={`rounded-[12px] px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'calibration'
              ? 'bg-forest-500 text-gold-50 shadow-[0_2px_0_0_#0D1E0D] dark:bg-gold-500 dark:text-forest-900 dark:shadow-[0_2px_0_0_#B88500]'
              : 'text-cream-text2 hover:bg-cream-tint/60 hover:text-cream-text'
          }`}
        >
          Ground-Truth Calibration &amp; Confusion Matrix ({report.calibrationOverall.sampleCount})
        </button>
      </div>

      {activeTab === 'comparison' ? (
        <div className="space-y-5 sm:space-y-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {report.models.map((m) => {
              const isConfigured = m.algorithm === configuredAlgorithm;
              return (
                <section key={m.algorithm} className="brand-card flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-start justify-between gap-2 border-b border-cream-border/70 pb-3">
                      <div>
                        <h3 className="font-display text-base font-bold text-cream-text">
                          {m.label}
                        </h3>
                        <p className="mt-0.5 font-mono text-[11px] text-cream-text2 tabular-nums">
                          {m.attempts} tries · {m.uniquePhrasesCount} phrases · {m.uniqueLearnersCount} learners
                        </p>
                      </div>
                      {isConfigured && (
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-semantic-green-dark shrink-0">
                          Active
                        </span>
                      )}
                    </div>

                    <div className="mt-3.5 grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <div className="text-cream-text2">Mean ± Std Dev</div>
                        <div className="mt-0.5 font-mono text-base font-bold text-cream-text tabular-nums">
                          {m.scoreStats.mean !== null
                            ? `${m.scoreStats.mean.toFixed(1)}% ± ${(m.scoreStats.stdDev ?? 0).toFixed(1)}`
                            : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-cream-text2">Median (IQR)</div>
                        <div className="mt-0.5 font-mono text-base font-bold text-cream-text tabular-nums">
                          {m.scoreStats.median !== null
                            ? `${m.scoreStats.median.toFixed(1)}% (${(m.scoreStats.iqr ?? 0).toFixed(1)})`
                            : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-cream-text2">Pass Rate @{passThreshold}%</div>
                        <div className="mt-0.5 font-mono text-sm font-bold text-semantic-green-dark tabular-nums">
                          {m.attempts > 0 ? `${m.passRatePct}%` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-cream-text2">Avg Latency</div>
                        <div className="mt-0.5 font-mono text-sm font-bold text-cream-text tabular-nums">
                          {m.latencyStats.mean !== null ? `${Math.round(m.latencyStats.mean)} ms` : '—'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-cream-border/60 pt-2.5 font-mono text-[11px] text-cream-text2 tabular-nums">
                    <span>Native-like (90%+): {m.attempts > 0 ? `${m.nativeLikeRatePct}%` : '—'}</span>
                    <span>Low (&lt;50%): {m.attempts > 0 ? `${m.needsPracticeRatePct}%` : '—'}</span>
                  </div>
                </section>
              );
            })}
          </div>

          {loading && !initialized ? (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <div className="xl:col-span-6">
                <ChartCardSkeleton heightClass="h-64" />
              </div>
              <div className="xl:col-span-6">
                <ChartCardSkeleton heightClass="h-64" />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:gap-6 xl:grid-cols-12">
              <section className="brand-card p-5 xl:col-span-6">
                <div className="border-b border-cream-border/70 pb-3.5">
                  <h2 className="font-display text-lg font-semibold text-cream-text">
                    Score Distribution by Algorithm
                  </h2>
                  <p className="mt-0.5 text-xs text-cream-text2">
                    Percentage of each model&apos;s attempts falling into every pronunciation accuracy band.
                  </p>
                </div>

                <div
                  className="mt-4 h-68 w-full"
                  role="img"
                  aria-label="Grouped bar chart comparing pronunciation score distributions across DTW+HMM, DTW, and HMM"
                >
                  {report.totalAttempts === 0 ? (
                    <div className="flex h-full items-center justify-center px-4 text-center text-xs text-cream-text2">
                      No speaking attempts recorded under the current filters yet.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 240 }}>
                      <BarChart
                        data={report.scoreDistributionByModel}
                        margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} opacity={0.45} />
                        <XAxis dataKey="range" stroke={chartPalette.axis} tick={{ fontSize: 11 }} />
                        <YAxis stroke={chartPalette.axis} tick={{ fontSize: 11 }} domain={[0, 100]} unit="%" />
                        <Tooltip content={<AnalyticsTooltip titleKey="label" suffix="%" />} />
                        <Legend wrapperStyle={{ fontSize: '12px', fontWeight: 700 }} />
                        <Bar
                          dataKey="dtw_hmm"
                          name="Hybrid DTW + HMM"
                          fill={chartPalette.primaryBar}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={24}
                        />
                        <Bar
                          dataKey="dtw_only"
                          name="DTW Alignment"
                          fill={chartPalette.goldBar}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={24}
                        />
                        <Bar
                          dataKey="hmm_only"
                          name="HMM Alignment"
                          fill={chartPalette.terracottaLine}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={24}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </section>

              <section className="brand-card p-5 xl:col-span-6">
                <div className="border-b border-cream-border/70 pb-3.5">
                  <h2 className="font-display text-lg font-semibold text-cream-text">
                    Passing Cutoff Sensitivity (60%–90%)
                  </h2>
                  <p className="mt-0.5 text-xs text-cream-text2">
                    Shows how adjusting the passing threshold changes pass rates across speech engines.
                  </p>
                </div>

                <div
                  className="mt-4 h-68 w-full"
                  role="img"
                  aria-label="Line chart of algorithm pass rates across thresholds from 60% to 90%"
                >
                  {report.totalAttempts === 0 ? (
                    <div className="flex h-full items-center justify-center px-4 text-center text-xs text-cream-text2">
                      Threshold sensitivity curves will appear once speaking telemetry is recorded.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 240 }}>
                      <LineChart
                        data={report.sensitivityCurve}
                        margin={{ top: 10, right: 16, left: -16, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} opacity={0.45} />
                        <XAxis dataKey="label" stroke={chartPalette.axis} tick={{ fontSize: 11 }} />
                        <YAxis stroke={chartPalette.axis} tick={{ fontSize: 11 }} domain={[0, 100]} unit="%" />
                        <Tooltip content={<AnalyticsTooltip titleKey="label" suffix="%" />} />
                        <Legend wrapperStyle={{ fontSize: '12px', fontWeight: 700 }} />
                        <Line
                          type="monotone"
                          dataKey="dtw_hmm"
                          name="Hybrid DTW + HMM"
                          stroke={chartPalette.primaryBar}
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: chartPalette.primaryBar }}
                          connectNulls
                        />
                        <Line
                          type="monotone"
                          dataKey="dtw_only"
                          name="DTW Alignment"
                          stroke={chartPalette.goldBar}
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: chartPalette.goldBar }}
                          connectNulls
                        />
                        <Line
                          type="monotone"
                          dataKey="hmm_only"
                          name="HMM Alignment"
                          stroke={chartPalette.terracottaLine}
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: chartPalette.terracottaLine }}
                          connectNulls
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </section>
            </div>
          )}

          <section className="brand-card overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-cream-border bg-cream-tint/40 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-cream-text">
                  Per-Phrase Cross-Algorithm Comparison
                </h2>
                <p className="mt-0.5 text-xs text-cream-text2">
                  Compares mean scores on identical Mansaka phrases across DTW + HMM, DTW, and HMM.
                </p>
              </div>
              <div className="relative w-full sm:w-56">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cream-text3"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={phraseSearch}
                  onChange={(e) => {
                    setPhraseSearch(e.target.value);
                    setPhrasePage(1);
                  }}
                  placeholder="Filter Mansaka phrase..."
                  aria-label="Filter phrase matrix"
                  className="brand-input w-full py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-cream-border bg-cream-tint/60 text-[11px] font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                    <th className="px-4 py-3">Mansaka Phrase</th>
                    <th className="px-4 py-3 text-right">Attempts</th>
                    <th className="px-4 py-3 text-right">DTW + HMM</th>
                    <th className="px-4 py-3 text-right">DTW Only</th>
                    <th className="px-4 py-3 text-right">HMM Only</th>
                    <th className="px-4 py-3 text-right">Model Spread</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-border/60">
                  {paginatedPhraseMatrix.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-xs text-cream-text2">
                        No Mansaka phrases match this selection yet.
                      </td>
                    </tr>
                  ) : (
                    paginatedPhraseMatrix.map((row) => {
                      const refAudio = referenceAudioByPhrase.get(
                        row.targetMansaka.trim().toLowerCase()
                      );
                      const playKey = `phrase_${row.targetMansaka}`;
                      const isPlaying = playingId === playKey;

                      return (
                        <tr key={row.targetMansaka} className="transition-colors hover:bg-gold-50">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => playAudio(refAudio, row.targetMansaka, playKey)}
                                aria-label={`Listen to reference audio for ${row.targetMansaka}`}
                                className={`rounded-[10px] border p-1.5 transition-colors shrink-0 ${
                                  isPlaying
                                    ? 'border-gold-500 bg-gold-100 text-forest-800'
                                    : 'border-cream-border bg-cream-surface text-forest-600 hover:bg-gold-50 dark:text-gold-400'
                                }`}
                              >
                                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <span className="font-semibold text-cream-text">
                                {row.targetMansaka}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-cream-text tabular-nums">
                            {row.totalAttempts}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-cream-text tabular-nums">
                            {row.dtwHmmMean !== null
                              ? `${row.dtwHmmMean}% (${row.dtwHmmCount})`
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold text-cream-text tabular-nums">
                            {row.dtwOnlyMean !== null
                              ? `${row.dtwOnlyMean}% (${row.dtwOnlyCount})`
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold text-cream-text tabular-nums">
                            {row.hmmOnlyMean !== null
                              ? `${row.hmmOnlyMean}% (${row.hmmOnlyCount})`
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-terracotta tabular-nums">
                            {row.crossModelSpread !== null ? `${row.crossModelSpread}%` : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {totalPhrasePages > 1 && (
              <div className="border-t border-cream-border bg-cream-tint/20 p-3">
                <PaginationBar
                  currentPage={currentPhrasePage}
                  totalPages={totalPhrasePages}
                  totalItems={filteredPhraseMatrix.length}
                  pageSize={PHRASE_MATRIX_PAGE_SIZE}
                  itemLabel="phrases"
                  onPageChange={setPhrasePage}
                />
              </div>
            )}
          </section>
        </div>
      ) : (
        <PronunciationCalibrationPanel
          report={report}
          attempts={scopedAttempts}
          calibrationEntries={calibrationEntries}
          passThreshold={passThreshold}
          configuredAlgorithm={configuredAlgorithm}
          referenceAudioByPhrase={referenceAudioByPhrase}
          playingId={playingId}
          onPlayReference={playAudio}
          onAnnotateAttempt={handleAnnotateAttempt}
          onClearAnnotation={handleClearAnnotation}
          onAddCalibrationSample={handleAddCalibrationSample}
        />
      )}
    </div>
  );
}
