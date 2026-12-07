import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart2,
  Calendar,
  CheckCircle2,
  Download,
  Filter,
  Frown,
  Layers,
  Meh,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Sliders,
  Smile,
  Sparkles,
  Target,
  XCircle,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type {
  NavSection,
  SentimentAnalysisModel,
  SentimentDataset,
  SentimentLog,
  SentimentType,
} from '../types/lumad';
import {
  classifySentimentText,
  formatAlgorithmName,
  DEFAULT_MANSAKA_BENCHMARKS,
  calculateModelEvaluation,
  type SentimentBenchmarkItem,
} from '../lib/sentimentEvaluation';
import { classifyLanguage } from '../lib/mansakaClassifier';
import { fetchSentimentDatasets, logSentimentResult } from '../lib/firestoreService';
import { PaginationBar } from './PaginationBar';
import { SentimentBenchmarkModal } from './SentimentBenchmarkModal';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';

interface SentimentOverviewViewProps {
  sentimentModel?: SentimentAnalysisModel;
  logs?: SentimentLog[];
  datasets?: SentimentDataset[];
  onNavigate?: (section: NavSection) => void;
  onAuditEvent?: (event: {
    summary: string;
    targetId?: string;
    status?: 'success' | 'failed';
    details?: Record<string, unknown>;
  }) => void;
}

const BENCHMARKS_PAGE_SIZE = 20;

export function SentimentOverviewView({
  sentimentModel = 'ensemble',
  logs: initialLogs,
  datasets: initialDatasets,
  onNavigate,
  onAuditEvent,
}: SentimentOverviewViewProps) {
  const [activeTab, setActiveTab] = useState<'simulator' | 'benchmarks'>('simulator');
  const [logs, setLogs] = useState<SentimentLog[]>(initialLogs ?? []);
  const [datasets, setDatasets] = useState<SentimentDataset[]>(initialDatasets ?? []);
  const [loading, setLoading] = useState(true);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Date Range and Confidence Filters
  const [dateRangeFilter, setDateRangeFilter] = useState<'7d' | '30d' | 'all'>('all');
  const [minConfidenceFilter, setMinConfidenceFilter] = useState<number>(0);

  // Simulator state
  const [simText, setSimText] = useState('');
  const [simLang, setSimLang] = useState<'auto' | 'Mansaka' | 'Mixed Mansaka'>('auto');
  const [simulating, setSimulating] = useState(false);
  const [simResult, setSimResult] = useState<SentimentLog | null>(null);

  // Benchmarks state
  const [evalModel, setEvalModel] = useState<SentimentAnalysisModel>(sentimentModel);
  const [evalDialectFilter, setEvalDialectFilter] = useState<'all' | 'Mansaka' | 'Mixed Mansaka'>('all');
  const [evalOutcomeFilter, setEvalOutcomeFilter] = useState<'all' | 'correct' | 'incorrect'>('all');
  const [evalSearchQuery, setEvalSearchQuery] = useState('');
  const [benchmarksPage, setBenchmarksPage] = useState(1);
  const [benchmarkModalOpen, setBenchmarkModalOpen] = useState(false);

  // New benchmark item form state
  const [newBmText, setNewBmText] = useState('');
  const [newBmGroundTruth, setNewBmGroundTruth] = useState<SentimentType>('positive');
  const [newBmDialect, setNewBmDialect] = useState<'Mansaka' | 'Mixed Mansaka'>('Mansaka');
  const [newBmTranslation, setNewBmTranslation] = useState('');
  const [newBmDomain, setNewBmDomain] = useState<'Community' | 'Cultural Heritage' | 'Education' | 'Everyday Life'>('Community');

  const [customBenchmarkItems, setCustomBenchmarkItems] = useState<SentimentBenchmarkItem[]>(() => {
    try {
      const raw = localStorage.getItem('lumad_sentiment_benchmarks_custom');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const isMountedRef = useRef(true);

  const showTempSuccess = (msg: string, durationMs = 4000) => {
    setSuccessMessage(msg);
    setTimeout(() => {
      if (isMountedRef.current) setSuccessMessage(null);
    }, durationMs);
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Sync real-time sentiment logs from Firestore
  useEffect(() => {
    setLoading(true);
    const orderedQuery = query(collection(db, 'sentiment_logs'), orderBy('createdAt', 'desc'), limit(250));
    const unsub = onSnapshot(
      orderedQuery,
      (snapshot) => {
        if (!isMountedRef.current) return;
        const list: SentimentLog[] = [];
        snapshot.forEach((d) => {
          const data = d.data();
          const txt = String(data.text ?? data.inputText ?? '');
          list.push({
            id: d.id,
            logId: d.id,
            text: txt,
            inputText: txt,
            detectedSentiment: (data.detectedSentiment ?? 'neutral') as SentimentType,
            confidenceScore: Number(data.confidenceScore ?? 0.85),
            languageClassification: String(data.languageClassification ?? 'Mansaka'),
            modelUsed: String(data.modelUsed ?? 'ensemble'),
            userEmail: String(data.userEmail ?? 'anonymous'),
            timestamp: data.timestamp as SentimentLog['timestamp'],
            createdAt: String(data.createdAt ?? new Date().toISOString()),
          });
        });
        setLogs(list);
        setLoading(false);
      },
      () => {
        if (isMountedRef.current) setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  // Fetch sentiment datasets from Firestore
  useEffect(() => {
    fetchSentimentDatasets()
      .then((res) => {
        if (!isMountedRef.current) return;
        setDatasets(res);
      })
      .catch(() => {});
  }, []);

  const activeClassifierDataset = useMemo(
    () => datasets.find((d) => d.isActive) ?? datasets[0],
    [datasets]
  );

  // Filter logs by date range & confidence threshold
  const filteredTimelineLogs = useMemo(() => {
    const now = Date.now();
    return logs.filter((l) => {
      const ts = l.createdAt ? new Date(l.createdAt).getTime() : 0;
      if (dateRangeFilter === '7d' && now - ts > 7 * 86400000) return false;
      if (dateRangeFilter === '30d' && now - ts > 30 * 86400000) return false;
      if ((l.confidenceScore ?? 0) * 100 < minConfidenceFilter) return false;
      return true;
    });
  }, [logs, dateRangeFilter, minConfidenceFilter]);

  const allEvaluationItems = useMemo(() => {
    return [...DEFAULT_MANSAKA_BENCHMARKS, ...customBenchmarkItems];
  }, [customBenchmarkItems]);

  const filteredBenchmarkItems = useMemo(() => {
    if (evalDialectFilter === 'all') return allEvaluationItems;
    return allEvaluationItems.filter((item) => item.dialect === evalDialectFilter);
  }, [allEvaluationItems, evalDialectFilter]);

  const activeModelEval = useMemo(() => {
    return calculateModelEvaluation(filteredBenchmarkItems, activeClassifierDataset, evalModel);
  }, [filteredBenchmarkItems, activeClassifierDataset, evalModel]);

  const allModelEvaluations = useMemo(() => {
    const models: SentimentAnalysisModel[] = ['ensemble', 'naive_bayes', 'svm', 'logistic_regression'];
    return models.map((m) =>
      calculateModelEvaluation(filteredBenchmarkItems, activeClassifierDataset, m)
    );
  }, [filteredBenchmarkItems, activeClassifierDataset]);

  const comparisonChartData = useMemo(() => {
    if (allModelEvaluations.length === 0) return [];
    const ens = allModelEvaluations.find((e) => e.model === 'ensemble');
    const nb = allModelEvaluations.find((e) => e.model === 'naive_bayes');
    const svm = allModelEvaluations.find((e) => e.model === 'svm');
    const lr = allModelEvaluations.find((e) => e.model === 'logistic_regression');

    return [
      {
        metric: 'Accuracy',
        Ensemble: Math.round((ens?.accuracy ?? 0) * 100),
        'Naive Bayes': Math.round((nb?.accuracy ?? 0) * 100),
        SVM: Math.round((svm?.accuracy ?? 0) * 100),
        'Logistic Regression': Math.round((lr?.accuracy ?? 0) * 100),
      },
      {
        metric: 'Precision',
        Ensemble: Math.round((ens?.macroPrecision ?? 0) * 100),
        'Naive Bayes': Math.round((nb?.macroPrecision ?? 0) * 100),
        SVM: Math.round((svm?.macroPrecision ?? 0) * 100),
        'Logistic Regression': Math.round((lr?.macroPrecision ?? 0) * 100),
      },
      {
        metric: 'Recall',
        Ensemble: Math.round((ens?.macroRecall ?? 0) * 100),
        'Naive Bayes': Math.round((nb?.macroRecall ?? 0) * 100),
        SVM: Math.round((svm?.macroRecall ?? 0) * 100),
        'Logistic Regression': Math.round((lr?.macroRecall ?? 0) * 100),
      },
      {
        metric: 'Macro F1',
        Ensemble: Math.round((ens?.macroF1 ?? 0) * 100),
        'Naive Bayes': Math.round((nb?.macroF1 ?? 0) * 100),
        SVM: Math.round((svm?.macroF1 ?? 0) * 100),
        'Logistic Regression': Math.round((lr?.macroF1 ?? 0) * 100),
      },
    ];
  }, [allModelEvaluations]);

  const displayedPredictions = useMemo(() => {
    const q = evalSearchQuery.trim().toLowerCase();
    return activeModelEval.predictions.filter((p) => {
      if (evalOutcomeFilter === 'correct' && !p.isCorrect) return false;
      if (evalOutcomeFilter === 'incorrect' && p.isCorrect) return false;
      if (!q) return true;
      return (
        p.item.text.toLowerCase().includes(q) ||
        p.item.translation.toLowerCase().includes(q) ||
        p.item.domain.toLowerCase().includes(q) ||
        p.item.dialect.toLowerCase().includes(q)
      );
    });
  }, [activeModelEval.predictions, evalOutcomeFilter, evalSearchQuery]);

  const totalBenchmarkPages = Math.max(1, Math.ceil(displayedPredictions.length / BENCHMARKS_PAGE_SIZE));
  const safeBenchmarksPage = Math.min(benchmarksPage, totalBenchmarkPages);
  const paginatedPredictions = useMemo(() => {
    const start = (safeBenchmarksPage - 1) * BENCHMARKS_PAGE_SIZE;
    return displayedPredictions.slice(start, start + BENCHMARKS_PAGE_SIZE);
  }, [displayedPredictions, safeBenchmarksPage]);

  const totalAnalyzed = filteredTimelineLogs.length;
  const avgConfidence = useMemo(() => {
    if (totalAnalyzed === 0) return 0;
    const sum = filteredTimelineLogs.reduce((acc, curr) => acc + (curr.confidenceScore ?? 0), 0);
    return Math.round((sum / totalAnalyzed) * 100);
  }, [filteredTimelineLogs, totalAnalyzed]);

  const sentimentCounts = useMemo(() => {
    const counts = { positive: 0, negative: 0, neutral: 0 };
    for (const log of filteredTimelineLogs) {
      if (log.detectedSentiment === 'positive') counts.positive++;
      else if (log.detectedSentiment === 'negative') counts.negative++;
      else counts.neutral++;
    }
    return counts;
  }, [filteredTimelineLogs]);

  const positivePct = totalAnalyzed > 0 ? Math.round((sentimentCounts.positive / totalAnalyzed) * 100) : 0;
  const negativePct = totalAnalyzed > 0 ? Math.round((sentimentCounts.negative / totalAnalyzed) * 100) : 0;
  const neutralPct = totalAnalyzed > 0 ? Math.round((sentimentCounts.neutral / totalAnalyzed) * 100) : 0;

  const trendData = useMemo(() => {
    const map = new Map<string, { date: string; positive: number; negative: number; neutral: number }>();
    const sorted = [...filteredTimelineLogs].sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeA - timeB;
    });

    for (const log of sorted) {
      if (!log.createdAt) continue;
      const dateKey = new Date(log.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' });
      let entry = map.get(dateKey);
      if (!entry) {
        entry = { date: dateKey, positive: 0, negative: 0, neutral: 0 };
        map.set(dateKey, entry);
      }
      if (log.detectedSentiment === 'positive') entry.positive++;
      else if (log.detectedSentiment === 'negative') entry.negative++;
      else entry.neutral++;
    }

    return Array.from(map.values());
  }, [filteredTimelineLogs]);

  const handleRunSimulator = async () => {
    if (!simText.trim()) return;
    setSimulating(true);
    try {
      const dataset = activeClassifierDataset;
      const langCheck = classifyLanguage(simText, dataset);
      if (!langCheck.isAccepted && simLang === 'auto') {
        setSimResult({
          id: 'sim_rejected',
          logId: 'sim_rejected',
          text: simText,
          inputText: simText,
          detectedSentiment: 'neutral',
          confidenceScore: 0,
          languageClassification: 'Not Mansaka (Rejected)',
          modelUsed: sentimentModel,
          userEmail: 'simulator',
          createdAt: new Date().toISOString(),
        });
        setSimulating(false);
        return;
      }

      const { detected, confidence } = classifySentimentText(simText, dataset, sentimentModel);
      const res: SentimentLog = {
        id: 'sim_' + Date.now(),
        logId: 'sim_' + Date.now(),
        text: simText,
        inputText: simText,
        detectedSentiment: detected,
        confidenceScore: confidence,
        languageClassification: simLang !== 'auto' ? simLang : langCheck.language,
        modelUsed: sentimentModel,
        userEmail: 'simulator@lumadlingua.test',
        createdAt: new Date().toISOString(),
      };
      setSimResult(res);
      await logSentimentResult(res);
      showTempSuccess(`Simulated and logged as ${detected.toUpperCase()}!`);
      onAuditEvent?.({
        summary: `Simulated sentiment for text as ${detected.toUpperCase()} (${res.languageClassification})`,
        status: 'success',
        details: { text: simText, sentiment: detected, confidence, model: sentimentModel },
      });
    } catch (err) {
      console.error(err);
    } finally {
      setSimulating(false);
    }
  };

  const handleAddCustomBenchmark = () => {
    if (!newBmText.trim()) return;
    const newItem: SentimentBenchmarkItem = {
      id: `bm_custom_${Date.now()}`,
      text: newBmText.trim(),
      groundTruth: newBmGroundTruth,
      dialect: newBmDialect,
      translation: newBmTranslation.trim() || newBmText.trim(),
      domain: newBmDomain,
    };
    const updated = [newItem, ...customBenchmarkItems];
    setCustomBenchmarkItems(updated);
    try {
      localStorage.setItem('lumad_sentiment_benchmarks_custom', JSON.stringify(updated));
    } catch {}
    setBenchmarkModalOpen(false);
    setNewBmText('');
    setNewBmTranslation('');
    showTempSuccess('Added new custom sentence to benchmark suite!');
  };

  const cm = activeModelEval.confusionMatrix;

  return (
    <div className="space-y-6">
      {/* Top Banner & Cross-Navigation Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-4">
        <div>
          <h2 className="font-display text-xl font-bold text-cream-text">Sentiment Analytics &amp; Model Intelligence</h2>
          <p className="text-xs text-cream-text2">
            Overview metrics, timeline trend filters, interactive confusion matrix, and benchmark evaluations for Mansaka.
          </p>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('sentiment_logs')}
            className="brand-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold"
          >
            <span>Open Sentiment Logs &amp; Feed</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex border-b border-cream-border">
        <button
          type="button"
          onClick={() => setActiveTab('simulator')}
          className={`px-5 py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'simulator'
              ? 'border-forest-700 text-forest-900'
              : 'border-transparent text-cream-text2 hover:text-cream-text'
          }`}
        >
          Overview &amp; Simulator
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('benchmarks')}
          className={`px-5 py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'benchmarks'
              ? 'border-forest-700 text-forest-900'
              : 'border-transparent text-cream-text2 hover:text-cream-text'
          }`}
        >
          Model Evaluation &amp; Benchmarks ({allEvaluationItems.length})
        </button>
      </div>

      {successMessage && (
        <div className="rounded-[14px] bg-semantic-green/10 border border-semantic-green/30 p-4 text-xs font-bold text-semantic-green-dark">
          {successMessage}
        </div>
      )}

      {activeTab === 'simulator' && (
        <div className="space-y-6">
          {/* Controls: Date Range Presets & Confidence Slider */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-cream-border bg-cream-tint/40 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-bold text-cream-text flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-forest-600" />
                <span>Date Range:</span>
              </span>
              <div className="inline-flex rounded-[10px] border border-cream-border bg-cream-surface p-0.5">
                {(['all', '30d', '7d'] as const).map((range) => (
                  <button
                    key={range}
                    type="button"
                    onClick={() => setDateRangeFilter(range)}
                    className={`rounded-[8px] px-3 py-1 text-xs font-bold transition-colors ${
                      dateRangeFilter === range
                        ? 'bg-forest-600 text-white dark:bg-gold-500 dark:text-forest-900'
                        : 'text-cream-text2 hover:text-cream-text'
                    }`}
                  >
                    {range === 'all' ? 'All Time' : range === '30d' ? 'Past 30 Days' : 'Past 7 Days'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs font-bold text-cream-text flex items-center gap-1.5">
                <Sliders className="h-4 w-4 text-gold-600" />
                <span>Min Confidence:</span>
                <span className="font-mono text-forest-800 tabular-nums">{minConfidenceFilter}%</span>
              </span>
              <input
                type="range"
                min="0"
                max="90"
                step="10"
                value={minConfidenceFilter}
                onChange={(e) => setMinConfidenceFilter(Number(e.target.value))}
                className="w-28 accent-forest-600"
                title={`Filter telemetry with confidence >= ${minConfidenceFilter}%`}
              />
              {minConfidenceFilter > 0 && (
                <button
                  type="button"
                  onClick={() => setMinConfidenceFilter(0)}
                  className="text-[11px] font-semibold text-semantic-red-dark hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Summary KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="brand-card p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">Total Analyzed</span>
                <Activity className="h-4 w-4 text-forest-600" />
              </div>
              <p className="font-display text-2xl font-bold text-cream-text tabular-nums">{totalAnalyzed}</p>
              <p className="text-[11px] text-cream-text2">Filtered telemetry stream</p>
            </div>

            <div className="brand-card p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">Positive Polarity</span>
                <Smile className="h-4 w-4 text-semantic-green" />
              </div>
              <p className="font-display text-2xl font-bold text-semantic-green-dark tabular-nums">{positivePct}%</p>
              <p className="text-[11px] text-cream-text2">{sentimentCounts.positive} positive entries</p>
            </div>

            <div className="brand-card p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">Negative Polarity</span>
                <Frown className="h-4 w-4 text-semantic-red" />
              </div>
              <p className="font-display text-2xl font-bold text-semantic-red-dark tabular-nums">{negativePct}%</p>
              <p className="text-[11px] text-cream-text2">{sentimentCounts.negative} negative entries</p>
            </div>

            <div className="brand-card p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">Avg Confidence</span>
                <Target className="h-4 w-4 text-gold-600" />
              </div>
              <p className="font-display text-2xl font-bold text-cream-text tabular-nums">{avgConfidence}%</p>
              <p className="text-[11px] text-cream-text2">Classification certainty</p>
            </div>
          </div>

          {/* Trend Chart & Simulator Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 brand-card p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-cream-text">Sentiment Trend Over Time</h3>
                <span className="text-xs text-cream-text2">Active Model: {formatAlgorithmName(sentimentModel)}</span>
              </div>
              <div className="h-72 w-full">
                {trendData.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs text-cream-text2">
                    {loading ? 'Loading timeline data...' : 'No timeline log data matches current filters.'}
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trendData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E0CFA8" />
                      <XAxis dataKey="date" stroke="#536A56" fontSize={11} />
                      <YAxis stroke="#536A56" fontSize={11} allowDecimals={false} />
                      <Tooltip />
                      <Legend />
                      <Line type="monotone" dataKey="positive" stroke="#227B3B" strokeWidth={2} name="Positive" />
                      <Line type="monotone" dataKey="neutral" stroke="#B88500" strokeWidth={2} name="Neutral" />
                      <Line type="monotone" dataKey="negative" stroke="#C42B2B" strokeWidth={2} name="Negative" />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Real-time Simulator */}
            <div className="lg:col-span-4 brand-card p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-cream-text flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-gold-600" />
                <span>Sentiment Simulator</span>
              </h3>
              <p className="text-xs text-cream-text2">
                Test Mansaka or Mixed Mansaka sentences against active dictionary weights.
              </p>

              <div className="space-y-3">
                <textarea
                  value={simText}
                  onChange={(e) => setSimText(e.target.value)}
                  placeholder="Type Mansaka sentence (e.g., 'Mayad na adlaw, malipayon ako koman')..."
                  rows={4}
                  className="brand-input w-full p-3 text-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleRunSimulator()}
                  disabled={simulating || !simText.trim()}
                  className="brand-btn-primary w-full py-2.5 text-xs font-bold flex items-center justify-center gap-2"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>{simulating ? 'Analyzing...' : 'Classify Sentiment'}</span>
                </button>
              </div>

              {simResult && (
                <div className="rounded-[14px] border border-cream-border bg-cream-tint/50 p-4 space-y-2 animate-fadeIn">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-cream-text">Result</span>
                    <span
                      className={`px-2.5 py-0.5 text-[10px] font-extrabold uppercase rounded-full ${
                        simResult.detectedSentiment === 'positive'
                          ? 'bg-semantic-green/20 text-semantic-green-dark'
                          : simResult.detectedSentiment === 'negative'
                          ? 'bg-semantic-red/20 text-semantic-red-dark'
                          : 'bg-gold-500/20 text-gold-900'
                      }`}
                    >
                      {simResult.detectedSentiment}
                    </span>
                  </div>
                  <p className="text-xs text-cream-text2 font-mono">
                    Confidence: {Math.round((simResult.confidenceScore ?? 0) * 100)}% · {simResult.languageClassification}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'benchmarks' && (
        <div className="space-y-6">
          <div className="brand-card p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-cream-text">Model Evaluation &amp; Benchmark Corpus</h3>
                <p className="text-xs text-cream-text2">
                  Evaluate accuracy, precision, recall, confusion matrix, and F1 scores against the curated Mansaka benchmark test set.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBenchmarkModalOpen(true)}
                className="brand-btn-primary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold"
              >
                <Plus className="h-4 w-4" />
                <span>Add Benchmark Sentence</span>
              </button>
            </div>

            {/* Metric KPI cards */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="rounded-[14px] bg-forest-500/10 p-4 border border-forest-500/20">
                <span className="text-xs font-bold text-forest-900">Accuracy</span>
                <p className="font-display text-2xl font-bold text-forest-900 tabular-nums">
                  {Math.round(activeModelEval.accuracy * 100)}%
                </p>
              </div>
              <div className="rounded-[14px] bg-forest-500/10 p-4 border border-forest-500/20">
                <span className="text-xs font-bold text-forest-900">Macro Precision</span>
                <p className="font-display text-2xl font-bold text-forest-900 tabular-nums">
                  {Math.round(activeModelEval.macroPrecision * 100)}%
                </p>
              </div>
              <div className="rounded-[14px] bg-forest-500/10 p-4 border border-forest-500/20">
                <span className="text-xs font-bold text-forest-900">Macro Recall</span>
                <p className="font-display text-2xl font-bold text-forest-900 tabular-nums">
                  {Math.round(activeModelEval.macroRecall * 100)}%
                </p>
              </div>
              <div className="rounded-[14px] bg-forest-500/10 p-4 border border-forest-500/20">
                <span className="text-xs font-bold text-forest-900">Macro F1 Score</span>
                <p className="font-display text-2xl font-bold text-forest-900 tabular-nums">
                  {Math.round(activeModelEval.macroF1 * 100)}%
                </p>
              </div>
            </div>

            {/* Model Comparison Bar Chart and Visual Confusion Matrix Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
              <div className="lg:col-span-7 space-y-3">
                <h4 className="font-display text-sm font-bold text-cream-text">Algorithm Performance Comparison</h4>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={comparisonChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E0CFA8" />
                      <XAxis dataKey="metric" stroke="#536A56" fontSize={11} />
                      <YAxis stroke="#536A56" fontSize={11} unit="%" domain={[0, 100]} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="Ensemble" fill="#227B3B" />
                      <Bar dataKey="Naive Bayes" fill="#d97706" />
                      <Bar dataKey="SVM" fill="#2563eb" />
                      <Bar dataKey="Logistic Regression" fill="#7c3aed" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 3x3 Confusion Matrix Grid */}
              <div className="lg:col-span-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-display text-sm font-bold text-cream-text">3×3 Confusion Matrix</h4>
                  <span className="text-[11px] font-semibold text-cream-text2">
                    Model: {formatAlgorithmName(evalModel)}
                  </span>
                </div>
                <div className="rounded-[14px] border border-cream-border bg-cream-surface p-3 overflow-x-auto">
                  <table className="w-full text-center text-xs">
                    <thead>
                      <tr>
                        <th className="p-1.5 text-left text-[10px] text-cream-text2 font-bold uppercase">Actual ↓ \ Pred →</th>
                        <th className="p-1.5 text-semantic-green-dark font-bold">Pos</th>
                        <th className="p-1.5 text-gold-800 font-bold">Neu</th>
                        <th className="p-1.5 text-semantic-red-dark font-bold">Neg</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-border">
                      <tr>
                        <td className="p-2 text-left font-bold text-semantic-green-dark">Positive</td>
                        <td className="p-2 font-mono font-bold bg-semantic-green/15 text-semantic-green-dark rounded">
                          {cm?.positive?.positive ?? 0}
                        </td>
                        <td className="p-2 font-mono text-cream-text2">{cm?.positive?.neutral ?? 0}</td>
                        <td className="p-2 font-mono text-semantic-red-dark">{cm?.positive?.negative ?? 0}</td>
                      </tr>
                      <tr>
                        <td className="p-2 text-left font-bold text-gold-800">Neutral</td>
                        <td className="p-2 font-mono text-cream-text2">{cm?.neutral?.positive ?? 0}</td>
                        <td className="p-2 font-mono font-bold bg-gold-500/15 text-gold-800 rounded">
                          {cm?.neutral?.neutral ?? 0}
                        </td>
                        <td className="p-2 font-mono text-cream-text2">{cm?.neutral?.negative ?? 0}</td>
                      </tr>
                      <tr>
                        <td className="p-2 text-left font-bold text-semantic-red-dark">Negative</td>
                        <td className="p-2 font-mono text-semantic-red-dark">{cm?.negative?.positive ?? 0}</td>
                        <td className="p-2 font-mono text-cream-text2">{cm?.negative?.neutral ?? 0}</td>
                        <td className="p-2 font-mono font-bold bg-semantic-red/15 text-semantic-red-dark rounded">
                          {cm?.negative?.negative ?? 0}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <p className="mt-2 text-[10px] text-center text-cream-text3">
                    Diagonal cells indicate accurate ground-truth alignments.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Test Sentence Evaluation Predictions Table */}
          <div className="brand-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h3 className="font-display text-base font-bold text-cream-text">Benchmark Predictions Analysis</h3>
              <div className="flex items-center gap-2">
                <select
                  value={evalDialectFilter}
                  onChange={(e) => {
                    setEvalDialectFilter(e.target.value as 'all' | 'Mansaka' | 'Mixed Mansaka');
                    setBenchmarksPage(1);
                  }}
                  className="brand-input px-3 py-1.5 text-xs font-semibold"
                >
                  <option value="all">All Dialects</option>
                  <option value="Mansaka">Pure Mansaka</option>
                  <option value="Mixed Mansaka">Mixed Mansaka</option>
                </select>
                <select
                  value={evalOutcomeFilter}
                  onChange={(e) => {
                    setEvalOutcomeFilter(e.target.value as 'all' | 'correct' | 'incorrect');
                    setBenchmarksPage(1);
                  }}
                  className="brand-input px-3 py-1.5 text-xs font-semibold"
                >
                  <option value="all">All Outcomes</option>
                  <option value="correct">Correct Only</option>
                  <option value="incorrect">Mismatches Only</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-cream-border text-cream-text2 uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Sentence</th>
                    <th className="py-3 px-4">Ground Truth</th>
                    <th className="py-3 px-4">Predicted</th>
                    <th className="py-3 px-4">Dialect</th>
                    <th className="py-3 px-4">Match Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-border">
                  {paginatedPredictions.map((pred) => (
                    <tr key={pred.item.id} className="hover:bg-cream-tint/40">
                      <td className="py-3 px-4 max-w-sm">
                        <p className="font-semibold text-cream-text">"{pred.item.text}"</p>
                        <p className="text-[11px] text-cream-text3">{pred.item.translation}</p>
                      </td>
                      <td className="py-3 px-4 uppercase font-bold text-cream-text">{pred.item.groundTruth}</td>
                      <td className="py-3 px-4 uppercase font-bold">{pred.predicted}</td>
                      <td className="py-3 px-4 text-cream-text2">{pred.item.dialect}</td>
                      <td className="py-3 px-4">
                        {pred.isCorrect ? (
                          <span className="inline-flex items-center gap-1 text-semantic-green-dark font-bold">
                            <CheckCircle2 className="h-4 w-4" /> Correct
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-semantic-red-dark font-bold">
                            <XCircle className="h-4 w-4" /> Mismatch
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <PaginationBar
              currentPage={safeBenchmarksPage}
              totalPages={totalBenchmarkPages}
              onPageChange={setBenchmarksPage}
              pageSize={BENCHMARKS_PAGE_SIZE}
              totalItems={displayedPredictions.length}
            />
          </div>
        </div>
      )}

      {/* Add Custom Benchmark Sentence Modal */}
      <SentimentBenchmarkModal
        open={benchmarkModalOpen}
        text={newBmText}
        onTextChange={setNewBmText}
        translation={newBmTranslation}
        onTranslationChange={setNewBmTranslation}
        groundTruth={newBmGroundTruth}
        onGroundTruthChange={setNewBmGroundTruth}
        dialect={newBmDialect}
        onDialectChange={setNewBmDialect}
        domain={newBmDomain}
        onDomainChange={setNewBmDomain}
        onSubmit={handleAddCustomBenchmark}
        onClose={() => setBenchmarkModalOpen(false)}
      />
    </div>
  );
}
