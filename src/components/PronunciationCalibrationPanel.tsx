import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Plus,
  RotateCcw,
  Search,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  PronunciationAlgorithm,
  PronunciationAttemptRecord,
  PronunciationCalibrationEntry,
} from '../types/lumad';
import {
  type PronunciationEvaluationReport,
  CORE_PRONUNCIATION_ALGORITHMS,
} from '../lib/pronunciationEvaluation';
import { SPEECH_ALGORITHM_LABELS } from '../lib/learningAnalytics';
import { PaginationBar } from './PaginationBar';

interface PronunciationCalibrationPanelProps {
  report: PronunciationEvaluationReport;
  attempts: PronunciationAttemptRecord[];
  calibrationEntries: Record<string, PronunciationCalibrationEntry>;
  passThreshold: number;
  configuredAlgorithm: PronunciationAlgorithm;
  referenceAudioByPhrase: Map<string, string>;
  playingId: string | null;
  onPlayReference: (audioPath: string | undefined, phrase: string, key: string) => void;
  onAnnotateAttempt: (
    attempt: {
      attemptId: string;
      targetMansaka: string;
      algorithm: string;
      modelScore: number;
    },
    expectedPass: boolean,
    humanScore?: number
  ) => void;
  onClearAnnotation: (attemptId: string) => void;
  onAddCalibrationSample: (sample: {
    targetMansaka: string;
    algorithm: PronunciationAlgorithm;
    modelScore: number;
    expectedPass: boolean;
    humanScore?: number;
    reviewerNote?: string;
  }) => void;
}

type QueueFilter = 'all' | 'unreviewed' | 'reviewed' | 'mismatch';

const QUEUE_PAGE_SIZE = 12;

export function PronunciationCalibrationPanel({
  report,
  attempts,
  calibrationEntries,
  passThreshold,
  configuredAlgorithm,
  referenceAudioByPhrase,
  playingId,
  onPlayReference,
  onAnnotateAttempt,
  onClearAnnotation,
  onAddCalibrationSample,
}: PronunciationCalibrationPanelProps) {
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [algFilter, setAlgFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [addOpen, setAddOpen] = useState(false);
  const [newPhrase, setNewPhrase] = useState('');
  const [newAlgorithm, setNewAlgorithm] = useState<PronunciationAlgorithm>(configuredAlgorithm);
  const [newModelScore, setNewModelScore] = useState('82');
  const [newExpectedPass, setNewExpectedPass] = useState(true);
  const [newHumanScore, setNewHumanScore] = useState('');
  const [newNote, setNewNote] = useState('');

  // Combine telemetry attempts + any standalone manual calibration samples not in attempts
  const unifiedItems = useMemo(() => {
    const attemptIds = new Set(attempts.map((a) => a.attemptId));
    const list = attempts.map((a) => ({
      attemptId: a.attemptId,
      targetMansaka: a.targetMansaka,
      algorithm: a.algorithm || configuredAlgorithm,
      modelScore: a.accuracyScore,
      durationMs: a.durationMs,
      createdAt: a.createdAt,
      isCustomSample: false,
      calibration: calibrationEntries[a.attemptId],
    }));

    for (const cal of Object.values(calibrationEntries)) {
      if (!attemptIds.has(cal.attemptId)) {
        list.unshift({
          attemptId: cal.attemptId,
          targetMansaka: cal.targetMansaka,
          algorithm: cal.algorithm,
          modelScore: cal.modelScore,
          durationMs: undefined,
          createdAt: cal.updatedAt,
          isCustomSample: true,
          calibration: cal,
        });
      }
    }

    return list;
  }, [attempts, calibrationEntries, configuredAlgorithm]);

  const filteredQueue = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unifiedItems.filter((item) => {
      if (algFilter !== 'all' && item.algorithm !== algFilter) return false;
      const cal = item.calibration;
      const modelPass = item.modelScore >= passThreshold;
      const isMismatch = cal ? modelPass !== cal.expectedPass : false;

      if (queueFilter === 'unreviewed' && cal) return false;
      if (queueFilter === 'reviewed' && !cal) return false;
      if (queueFilter === 'mismatch' && !isMismatch) return false;

      if (!q) return true;
      return (
        item.targetMansaka.toLowerCase().includes(q) ||
        item.algorithm.toLowerCase().includes(q) ||
        (cal?.reviewerNote?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [unifiedItems, algFilter, queueFilter, passThreshold, search]);

  const totalPages = Math.max(1, Math.ceil(filteredQueue.length / QUEUE_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginatedQueue = useMemo(() => {
    const start = (currentPage - 1) * QUEUE_PAGE_SIZE;
    return filteredQueue.slice(start, start + QUEUE_PAGE_SIZE);
  }, [filteredQueue, currentPage]);

  const handleSubmitNewSample = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPhrase.trim()) return;
    const score = Math.min(100, Math.max(0, Number(newModelScore) || 0));
    const parsedHuman = newHumanScore.trim() ? Number(newHumanScore) : undefined;
    const humanScore =
      parsedHuman !== undefined && Number.isFinite(parsedHuman)
        ? Math.min(100, Math.max(0, Math.round(parsedHuman)))
        : undefined;

    onAddCalibrationSample({
      targetMansaka: newPhrase.trim(),
      algorithm: newAlgorithm,
      modelScore: score,
      expectedPass: newExpectedPass,
      humanScore,
      reviewerNote: newNote.trim() || undefined,
    });
    setNewPhrase('');
    setNewModelScore('82');
    setNewExpectedPass(true);
    setNewHumanScore('');
    setNewNote('');
    setAddOpen(false);
    setPage(1);
  };

  const overall = report.calibrationOverall;

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="brand-card p-5 xl:col-span-5 space-y-4">
          <div className="border-b border-cream-border/70 pb-3">
            <h2 className="font-display text-lg font-semibold text-cream-text">
              2×2 Calibration Confusion Matrix
            </h2>
            <p className="mt-0.5 text-xs text-cream-text2">
              Compares model verdicts at a <strong className="font-mono">{passThreshold}%</strong> cutoff against native-speaker / linguist labels.
            </p>
          </div>

          {overall.sampleCount === 0 ? (
            <div className="rounded-[16px] border border-cream-border bg-cream-tint/40 p-6 text-center text-xs text-cream-text2">
              Label pronunciation attempts below as <strong>Pass</strong> or <strong>Fail</strong> to compute precision, recall, F1, false-accept, and false-reject rates.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-[14px] border border-semantic-green/35 bg-semantic-green/10 p-3.5">
                  <div className="font-semibold text-cream-text2">True Pass (TP)</div>
                  <div className="mt-1 font-display text-2xl font-bold text-semantic-green-dark tabular-nums">
                    {overall.tp}
                  </div>
                  <div className="mt-0.5 text-[11px] text-cream-text2">Model &amp; human agree: Pass</div>
                </div>
                <div className="rounded-[14px] border border-terracotta/40 bg-terracotta/10 p-3.5">
                  <div className="font-semibold text-cream-text2">False Accept (FP)</div>
                  <div className="mt-1 font-display text-2xl font-bold text-terracotta tabular-nums">
                    {overall.fp}
                  </div>
                  <div className="mt-0.5 text-[11px] text-cream-text2">Model passed; human failed</div>
                </div>
                <div className="rounded-[14px] border border-gold-400/50 bg-gold-50 p-3.5 dark:bg-gold-500/15">
                  <div className="font-semibold text-cream-text2">False Reject (FN)</div>
                  <div className="mt-1 font-display text-2xl font-bold text-gold-800 dark:text-gold-300 tabular-nums">
                    {overall.fn}
                  </div>
                  <div className="mt-0.5 text-[11px] text-cream-text2">Model failed; human passed</div>
                </div>
                <div className="rounded-[14px] border border-cream-border bg-cream-tint/50 p-3.5">
                  <div className="font-semibold text-cream-text2">True Fail (TN)</div>
                  <div className="mt-1 font-display text-2xl font-bold text-cream-text tabular-nums">
                    {overall.tn}
                  </div>
                  <div className="mt-0.5 text-[11px] text-cream-text2">Model &amp; human agree: Fail</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-cream-border/70 pt-3 text-xs sm:grid-cols-3">
                <div>
                  <div className="text-cream-text2">Accuracy</div>
                  <div className="font-mono text-sm font-bold text-cream-text tabular-nums">
                    {overall.accuracyPct}%
                  </div>
                </div>
                <div>
                  <div className="text-cream-text2">Precision</div>
                  <div className="font-mono text-sm font-bold text-cream-text tabular-nums">
                    {overall.precisionPct}%
                  </div>
                </div>
                <div>
                  <div className="text-cream-text2">Recall</div>
                  <div className="font-mono text-sm font-bold text-cream-text tabular-nums">
                    {overall.recallPct}%
                  </div>
                </div>
                <div>
                  <div className="text-cream-text2">F1 Score</div>
                  <div className="font-mono text-sm font-bold text-semantic-green-dark tabular-nums">
                    {overall.f1Pct}%
                  </div>
                </div>
                <div>
                  <div className="text-cream-text2">False Accept Rate</div>
                  <div className="font-mono text-sm font-bold text-terracotta tabular-nums">
                    {overall.falseAcceptRatePct}%
                  </div>
                </div>
                <div>
                  <div className="text-cream-text2">False Reject Rate</div>
                  <div className="font-mono text-sm font-bold text-gold-800 dark:text-gold-400 tabular-nums">
                    {overall.falseRejectRatePct}%
                  </div>
                </div>
              </div>
              {overall.maeHumanScore !== null && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-cream-border/60 pt-2.5 text-xs text-cream-text2">
                  <span>
                    Mean Human Score Gap (MAE):{' '}
                    <strong className="font-mono text-cream-text tabular-nums">
                      ±{overall.maeHumanScore}%
                    </strong>
                  </span>
                  {overall.humanCorrelationR !== null && (
                    <span>
                      Human Correlation r:{' '}
                      <strong className="font-mono text-forest-600 dark:text-gold-400 tabular-nums">
                        {overall.humanCorrelationR.toFixed(2)}
                      </strong>
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        <section className="brand-card overflow-hidden xl:col-span-7">
          <div className="border-b border-cream-border bg-cream-tint/40 px-5 py-3.5">
            <h2 className="font-display text-lg font-semibold text-cream-text">
              Per-Algorithm Calibration Agreement
            </h2>
            <p className="mt-0.5 text-xs text-cream-text2">
              Compare how accurately each speech engine aligns with verified Mansaka judgments.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-cream-border bg-cream-tint/60 text-[11px] font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                  <th className="px-4 py-3">Algorithm</th>
                  <th className="px-4 py-3 text-right">Verified</th>
                  <th className="px-4 py-3 text-right">Accuracy</th>
                  <th className="px-4 py-3 text-right">F1</th>
                  <th className="px-4 py-3 text-right">False Accept</th>
                  <th className="px-4 py-3 text-right">False Reject</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-border/60">
                {report.calibrationByAlgorithm.map((row) => (
                  <tr key={row.algorithm} className="hover:bg-gold-50">
                    <td className="px-4 py-3 font-semibold text-cream-text">
                      {row.label}
                      {row.algorithm === configuredAlgorithm ? ' · Active' : ''}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-cream-text">
                      {row.metrics.sampleCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-cream-text">
                      {row.metrics.sampleCount > 0 ? `${row.metrics.accuracyPct}%` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-semantic-green-dark">
                      {row.metrics.sampleCount > 0 ? `${row.metrics.f1Pct}%` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-terracotta">
                      {row.metrics.sampleCount > 0 ? `${row.metrics.falseAcceptRatePct}%` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-gold-800 dark:text-gold-400">
                      {row.metrics.sampleCount > 0 ? `${row.metrics.falseRejectRatePct}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="brand-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-cream-border bg-cream-tint/40 px-4 py-3.5 sm:px-5 sm:py-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-cream-text">
              Human Verification &amp; Calibration Queue
            </h2>
            <p className="mt-0.5 text-xs text-cream-text2">
              Play native-speaker dictionary audio where linked and label whether each attempt should pass or fail.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative w-full sm:w-48">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cream-text3"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search Mansaka phrase..."
                aria-label="Filter calibration queue"
                className="brand-input w-full py-1.5 pl-8 pr-3 text-xs"
              />
            </div>

            <select
              value={algFilter}
              onChange={(e) => {
                setAlgFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter calibration queue by algorithm"
              className="brand-input px-3 py-1.5 text-xs font-semibold"
            >
              <option value="all">All Models</option>
              {CORE_PRONUNCIATION_ALGORITHMS.map((alg) => (
                <option key={alg} value={alg}>
                  {SPEECH_ALGORITHM_LABELS[alg]}
                </option>
              ))}
            </select>

            <div
              className="flex items-center gap-1 rounded-[12px] border border-cream-border bg-cream-surface p-1 text-xs"
              role="group"
              aria-label="Filter by review status"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'unreviewed', label: 'Unreviewed' },
                  { id: 'reviewed', label: 'Verified' },
                  { id: 'mismatch', label: 'Disagreements' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={queueFilter === tab.id}
                  onClick={() => {
                    setQueueFilter(tab.id);
                    setPage(1);
                  }}
                  className={`rounded-[9px] px-2.5 py-1 font-bold transition-colors whitespace-nowrap ${
                    queueFilter === tab.id
                      ? 'bg-forest-500 text-gold-50 dark:bg-gold-500 dark:text-forest-900'
                      : 'text-cream-text2 hover:text-cream-text'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAddOpen((prev) => !prev)}
              className="brand-btn-primary inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Calibration Case</span>
            </button>
          </div>
        </div>

        {addOpen && (
          <form
            onSubmit={handleSubmitNewSample}
            className="grid grid-cols-1 gap-3 border-b border-cream-border bg-cream-tint/30 p-4 sm:grid-cols-2 lg:grid-cols-6"
          >
            <div className="lg:col-span-2">
              <label htmlFor="cal-phrase-input" className="block text-[11px] font-bold text-cream-text">
                Mansaka Phrase *
              </label>
              <input
                id="cal-phrase-input"
                type="text"
                required
                value={newPhrase}
                onChange={(e) => setNewPhrase(e.target.value)}
                placeholder="e.g. Madyaw na allaw"
                className="brand-input mt-1 w-full px-3 py-1.5 text-xs"
              />
            </div>

            <div>
              <label htmlFor="cal-alg-select" className="block text-[11px] font-bold text-cream-text">
                Algorithm
              </label>
              <select
                id="cal-alg-select"
                value={newAlgorithm}
                onChange={(e) => setNewAlgorithm(e.target.value as PronunciationAlgorithm)}
                className="brand-input mt-1 w-full px-2.5 py-1.5 text-xs font-semibold"
              >
                {CORE_PRONUNCIATION_ALGORITHMS.map((alg) => (
                  <option key={alg} value={alg}>
                    {SPEECH_ALGORITHM_LABELS[alg]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cal-score-input" className="block text-[11px] font-bold text-cream-text">
                Model Score (%)
              </label>
              <input
                id="cal-score-input"
                type="number"
                min={0}
                max={100}
                value={newModelScore}
                onChange={(e) => setNewModelScore(e.target.value)}
                className="brand-input mt-1 w-full px-2.5 py-1.5 font-mono text-xs"
              />
            </div>

            <div>
              <label htmlFor="cal-verdict-select" className="block text-[11px] font-bold text-cream-text">
                Human Ground Truth
              </label>
              <select
                id="cal-verdict-select"
                value={newExpectedPass ? 'pass' : 'fail'}
                onChange={(e) => setNewExpectedPass(e.target.value === 'pass')}
                className="brand-input mt-1 w-full px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="pass">Acceptable (Pass)</option>
                <option value="fail">Needs Correction (Fail)</option>
              </select>
            </div>

            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label htmlFor="cal-human-input" className="block text-[11px] font-bold text-cream-text">
                  Human % (opt)
                </label>
                <input
                  id="cal-human-input"
                  type="number"
                  min={0}
                  max={100}
                  placeholder="0-100"
                  value={newHumanScore}
                  onChange={(e) => setNewHumanScore(e.target.value)}
                  className="brand-input mt-1 w-full px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <button type="submit" className="brand-btn-primary px-3.5 py-1.5 text-xs">
                Save
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-cream-border bg-cream-tint/60 text-[11px] font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                <th className="px-4 py-3">Mansaka Phrase &amp; Reference</th>
                <th className="px-4 py-3">Algorithm</th>
                <th className="px-4 py-3 text-right">Model Score</th>
                <th className="px-4 py-3">Model Verdict</th>
                <th className="px-4 py-3">Human Label</th>
                <th className="px-4 py-3 text-right">Calibrate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-border/60">
              {paginatedQueue.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-xs text-cream-text2">
                    No pronunciation attempts or calibration cases match the current filters.
                  </td>
                </tr>
              ) : (
                paginatedQueue.map((item) => {
                  const refAudio = referenceAudioByPhrase.get(
                    item.targetMansaka.trim().toLowerCase()
                  );
                  const playKey = `cal_${item.attemptId}`;
                  const isPlaying = playingId === playKey;
                  const modelPass = item.modelScore >= passThreshold;
                  const cal = item.calibration;
                  const isMismatch = cal ? cal.expectedPass !== modelPass : false;

                  return (
                    <tr key={item.attemptId} className="transition-colors hover:bg-gold-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => onPlayReference(refAudio, item.targetMansaka, playKey)}
                            aria-label={`Listen to reference audio for ${item.targetMansaka}`}
                            className={`rounded-[10px] border p-1.5 transition-colors shrink-0 ${
                              isPlaying
                                ? 'border-gold-500 bg-gold-100 text-forest-800'
                                : 'border-cream-border bg-cream-surface text-forest-600 hover:bg-gold-50 dark:text-gold-400'
                            }`}
                          >
                            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-cream-text">
                              {item.targetMansaka}
                            </div>
                            <div className="font-mono text-[11px] text-cream-text2">
                              {refAudio ? 'Reference audio linked' : 'Browser speech preview'} ·{' '}
                              {new Date(item.createdAt).toLocaleDateString()}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium text-cream-text">
                        {SPEECH_ALGORITHM_LABELS[item.algorithm] ?? item.algorithm}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-cream-text tabular-nums">
                        {item.modelScore.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3 font-semibold">
                        <span className={modelPass ? 'text-semantic-green-dark' : 'text-terracotta'}>
                          {modelPass ? 'Pass' : 'Fail'}
                        </span>
                        {isMismatch && (
                          <span className="ml-1.5 text-[11px] font-bold text-terracotta">
                            (Mismatch)
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {cal ? (
                          <div className="font-semibold">
                            <span
                              className={
                                cal.expectedPass ? 'text-semantic-green-dark' : 'text-terracotta'
                              }
                            >
                              {cal.expectedPass ? 'Verified Pass' : 'Verified Fail'}
                            </span>
                            {typeof cal.humanScore === 'number' && (
                              <span className="ml-1.5 font-mono text-[11px] text-cream-text2 tabular-nums">
                                ({cal.humanScore}%)
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-cream-text3">Unreviewed</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onAnnotateAttempt(
                                {
                                  attemptId: item.attemptId,
                                  targetMansaka: item.targetMansaka,
                                  algorithm: item.algorithm,
                                  modelScore: item.modelScore,
                                },
                                true,
                                cal?.humanScore
                              )
                            }
                            aria-pressed={cal?.expectedPass === true}
                            className={`inline-flex items-center gap-1 rounded-[10px] border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                              cal?.expectedPass === true
                                ? 'border-semantic-green bg-semantic-green/15 text-semantic-green-dark'
                                : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
                            }`}
                          >
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            <span>Pass</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onAnnotateAttempt(
                                {
                                  attemptId: item.attemptId,
                                  targetMansaka: item.targetMansaka,
                                  algorithm: item.algorithm,
                                  modelScore: item.modelScore,
                                },
                                false,
                                cal?.humanScore
                              )
                            }
                            aria-pressed={cal?.expectedPass === false}
                            className={`inline-flex items-center gap-1 rounded-[10px] border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                              cal?.expectedPass === false
                                ? 'border-semantic-red bg-semantic-red/15 text-semantic-red-dark'
                                : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
                            }`}
                          >
                            <XCircle className="h-3 w-3" aria-hidden="true" />
                            <span>Fail</span>
                          </button>
                          {cal && (
                            <button
                              type="button"
                              onClick={() => onClearAnnotation(item.attemptId)}
                              aria-label={`Clear calibration label for ${item.targetMansaka}`}
                              className="rounded-[10px] border border-cream-border p-1 text-cream-text2 hover:bg-cream-tint hover:text-cream-text"
                            >
                              <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="border-t border-cream-border bg-cream-tint/20 p-3">
            <PaginationBar
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={filteredQueue.length}
              pageSize={QUEUE_PAGE_SIZE}
              itemLabel="attempts"
              onPageChange={setPage}
            />
          </div>
        )}
      </section>
    </div>
  );
}
