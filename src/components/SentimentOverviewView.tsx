import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Frown,
  Pencil,
  Plus,
  Search,
  Sliders,
  Smile,
  Sparkles,
  Target,
  Trash2,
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
import {
  CUSTOM_BENCHMARK_STORAGE_KEY,
  isCustomBenchmarkId,
  mergeCustomBenchmarks,
  parseCustomBenchmarks,
  removeCustomBenchmark,
  sanitizeCustomBenchmarkList,
  upsertCustomBenchmark,
} from '../lib/customBenchmarks';
import { classifyLanguage } from '../lib/mansakaClassifier';
import {
  fetchSentimentDatasets,
  logSentimentResult,
  saveSentimentDataset,
} from '../lib/firestoreService';
import { ConfirmDialog } from './ConfirmDialog';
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

interface SentimentTooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
}

function SentimentChartTooltip({
  active,
  payload,
  label,
  suffix = '',
}: {
  active?: boolean;
  payload?: SentimentTooltipPayloadItem[];
  label?: string;
  suffix?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-[12px] border border-cream-border bg-cream-surface px-3.5 py-2.5 text-xs shadow-md">
      {label && <div className="font-display font-bold text-cream-text">{label}</div>}
      <div className="mt-1.5 space-y-1">
        {payload.map((entry, idx) => (
          <div key={`${entry.name ?? idx}`} className="flex items-center justify-between gap-4">
            <span className="font-semibold text-cream-text2">{entry.name}:</span>
            <span className="font-mono font-bold text-cream-text tabular-nums">
              {entry.value}
              {suffix}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SentimentOverviewView({
  sentimentModel = 'ensemble',
  logs: initialLogs,
  datasets: initialDatasets,
  onNavigate,
  onAuditEvent,
}: SentimentOverviewViewProps) {
  const isDark = useIsDarkMode();
  const chartPalette = useMemo(
    () => ({
      grid: isDark ? '#2B422E' : '#E0CFA8',
      axis: isDark ? '#A7C3AA' : '#536A56',
      positive: isDark ? '#4ADE80' : '#227B3B',
      neutral: isDark ? '#FFD03A' : '#B88500',
      negative: isDark ? '#F87171' : '#C42B2B',
      naiveBayes: isDark ? '#FBBF24' : '#d97706',
      svm: isDark ? '#60A5FA' : '#2563eb',
      logistic: isDark ? '#C084FC' : '#7c3aed',
    }),
    [isDark]
  );

  const [activeTab, setActiveTab] = useState<'simulator' | 'benchmarks'>('simulator');
  const [logs, setLogs] = useState<SentimentLog[]>(initialLogs ?? []);
  const [datasets, setDatasets] = useState<SentimentDataset[]>(initialDatasets ?? []);
  const [loading, setLoading] = useState(true);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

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
  const [editingBenchmarkId, setEditingBenchmarkId] = useState<string | null>(null);
  const [deletingBenchmark, setDeletingBenchmark] = useState<SentimentBenchmarkItem | null>(null);

  // New / edited benchmark item form state
  const [newBmText, setNewBmText] = useState('');
  const [newBmGroundTruth, setNewBmGroundTruth] = useState<SentimentType>('positive');
  const [newBmDialect, setNewBmDialect] = useState<'Mansaka' | 'Mixed Mansaka'>('Mansaka');
  const [newBmTranslation, setNewBmTranslation] = useState('');
  const [newBmDomain, setNewBmDomain] = useState<'Community' | 'Cultural Heritage' | 'Education' | 'Everyday Life'>('Community');

  const [customBenchmarkItems, setCustomBenchmarkItems] = useState<SentimentBenchmarkItem[]>(() => {
    try {
      return parseCustomBenchmarks(localStorage.getItem(CUSTOM_BENCHMARK_STORAGE_KEY));
    } catch {
      return [];
    }
  });

  const isMountedRef = useRef(true);
  const successTimerRef = useRef<number | null>(null);
  const migratedDatasetIdsRef = useRef<Set<string>>(new Set());
  const pendingCloudSyncRef = useRef(false);

  const showTempSuccess = (msg: string, durationMs = 4000) => {
    if (successTimerRef.current !== null) {
      window.clearTimeout(successTimerRef.current);
    }
    setSuccessMessage(msg);
    successTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) setSuccessMessage(null);
    }, durationMs);
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current);
      }
    };
  }, []);

  // Sync real-time sentiment logs from Firestore when logs prop is not externally provided
  useEffect(() => {
    if (initialLogs) {
      setLogs(initialLogs);
      setLoading(false);
      return;
    }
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
        if (isMountedRef.current) {
          setStorageWarning('Unable to stream live sentiment logs right now. Check connection or permissions.');
          setLoading(false);
        }
      }
    );
    return () => unsub();
  }, [initialLogs]);

  // Fetch sentiment datasets from Firestore when datasets prop is not externally provided
  useEffect(() => {
    if (initialDatasets) {
      setDatasets(initialDatasets);
      return;
    }
    fetchSentimentDatasets()
      .then((res) => {
        if (!isMountedRef.current) return;
        setDatasets(res);
      })
      .catch((err) => {
        if (!isMountedRef.current) return;
        setStorageWarning(
          err instanceof Error
            ? `Failed to load classifier datasets: ${err.message}`
            : 'Failed to load classifier datasets. Using default fallback lexicon.'
        );
      });
  }, [initialDatasets]);

  const activeClassifierDataset = useMemo(
    () => datasets.find((d) => d.isActive) ?? datasets[0],
    [datasets]
  );

  // Sync custom benchmarks across devices from activeClassifierDataset (with local migration fallback)
  useEffect(() => {
    if (!activeClassifierDataset) return;

    if (Array.isArray(activeClassifierDataset.customBenchmarks)) {
      const remoteItems = sanitizeCustomBenchmarkList(activeClassifierDataset.customBenchmarks);
      const nextItems = pendingCloudSyncRef.current
        ? mergeCustomBenchmarks(remoteItems, customBenchmarkItems)
        : remoteItems;
      setCustomBenchmarkItems(nextItems);
      try {
        localStorage.setItem(CUSTOM_BENCHMARK_STORAGE_KEY, JSON.stringify(nextItems));
      } catch {
        // Ignore storage quota errors
      }
      return;
    }

    if (
      !initialDatasets &&
      customBenchmarkItems.length > 0 &&
      !migratedDatasetIdsRef.current.has(activeClassifierDataset.datasetId)
    ) {
      migratedDatasetIdsRef.current.add(activeClassifierDataset.datasetId);
      const migrated = sanitizeCustomBenchmarkList(customBenchmarkItems);
      void saveSentimentDataset({
        ...activeClassifierDataset,
        customBenchmarks: migrated,
      })
        .then(() => {
          if (!isMountedRef.current) return;
          pendingCloudSyncRef.current = false;
          setDatasets((prev) =>
            prev.map((d) =>
              d.datasetId === activeClassifierDataset.datasetId
                ? { ...d, customBenchmarks: migrated }
                : d
            )
          );
        })
        .catch(() => {
          if (isMountedRef.current) {
            pendingCloudSyncRef.current = true;
          }
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeClassifierDataset, initialDatasets]);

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
    if (totalAnalyzed === 0) return null;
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

  const positivePct = totalAnalyzed > 0 ? Math.round((sentimentCounts.positive / totalAnalyzed) * 100) : null;
  const negativePct = totalAnalyzed > 0 ? Math.round((sentimentCounts.negative / totalAnalyzed) * 100) : null;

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

  const persistCustomBenchmarks = (
    updated: SentimentBenchmarkItem[],
    auditInfo?: { summary: string; targetId?: string }
  ) => {
    const sanitized = sanitizeCustomBenchmarkList(updated);
    setCustomBenchmarkItems(sanitized);

    let localSaved = true;
    try {
      localStorage.setItem(CUSTOM_BENCHMARK_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      localSaved = false;
    }

    if (activeClassifierDataset && !initialDatasets) {
      const targetDatasetId = activeClassifierDataset.datasetId;
      setDatasets((prev) =>
        prev.map((d) =>
          d.datasetId === targetDatasetId ? { ...d, customBenchmarks: sanitized } : d
        )
      );
      void saveSentimentDataset({
        ...activeClassifierDataset,
        customBenchmarks: sanitized,
      })
        .then(() => {
          if (!isMountedRef.current) return;
          pendingCloudSyncRef.current = false;
          setStorageWarning(
            localSaved
              ? null
              : 'Synced to cloud, but browser storage quota prevented local caching.'
          );
        })
        .catch(() => {
          if (!isMountedRef.current) return;
          pendingCloudSyncRef.current = true;
          setStorageWarning(
            localSaved
              ? 'Saved in this browser — cloud benchmark sync failed. Changes will retry on next update.'
              : 'Saved in session only — both cloud sync and local browser storage failed.'
          );
        });
    } else if (!localSaved) {
      setStorageWarning('Saved in session only — browser storage quota prevented local persistence.');
    } else {
      setStorageWarning(null);
    }

    if (auditInfo) {
      onAuditEvent?.({
        summary: auditInfo.summary,
        targetId: auditInfo.targetId,
        status: 'success',
        details: { totalCustomBenchmarks: sanitized.length },
      });
    }
  };

  const openCreateBenchmarkModal = () => {
    setEditingBenchmarkId(null);
    setNewBmText('');
    setNewBmTranslation('');
    setNewBmGroundTruth('positive');
    setNewBmDialect('Mansaka');
    setNewBmDomain('Community');
    setBenchmarkModalOpen(true);
  };

  const openEditBenchmarkModal = (item: SentimentBenchmarkItem) => {
    setEditingBenchmarkId(item.id);
    setNewBmText(item.text);
    setNewBmTranslation(item.translation);
    setNewBmGroundTruth(item.groundTruth);
    setNewBmDialect(item.dialect);
    setNewBmDomain(item.domain);
    setBenchmarkModalOpen(true);
  };

  const handleSaveCustomBenchmark = () => {
    if (!newBmText.trim()) return;
    const isEditing = Boolean(editingBenchmarkId);
    const updated = upsertCustomBenchmark(customBenchmarkItems, {
      id: editingBenchmarkId ?? undefined,
      text: newBmText,
      translation: newBmTranslation,
      groundTruth: newBmGroundTruth,
      dialect: newBmDialect,
      domain: newBmDomain,
    });
    const targetItem = isEditing
      ? updated.find((item) => item.id === editingBenchmarkId)
      : updated[0];
    persistCustomBenchmarks(updated, {
      summary: isEditing
        ? `Updated custom sentiment benchmark "${newBmText.trim().slice(0, 60)}"`
        : `Added custom sentiment benchmark "${newBmText.trim().slice(0, 60)}"`,
      targetId: targetItem?.id,
    });
    setBenchmarkModalOpen(false);
    setEditingBenchmarkId(null);
    setNewBmText('');
    setNewBmTranslation('');
    showTempSuccess(
      isEditing
        ? 'Updated custom benchmark sentence!'
        : 'Added new custom sentence to benchmark suite!'
    );
  };

  const handleDeleteCustomBenchmark = () => {
    if (!deletingBenchmark) return;
    const removed = deletingBenchmark;
    const updated = removeCustomBenchmark(customBenchmarkItems, removed.id);
    persistCustomBenchmarks(updated, {
      summary: `Deleted custom sentiment benchmark "${removed.text.slice(0, 60)}"`,
      targetId: removed.id,
    });
    setDeletingBenchmark(null);
    showTempSuccess('Removed custom sentence from benchmark suite.');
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
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Sub-navigation tabs */}
      <div
        role="tablist"
        aria-label="Sentiment analytics views"
        className="flex max-w-full overflow-x-auto border-b border-cream-border"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'simulator'}
          onClick={() => setActiveTab('simulator')}
          className={`shrink-0 whitespace-nowrap px-5 py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'simulator'
              ? 'border-forest-700 text-forest-900 dark:border-gold-400 dark:text-gold-300'
              : 'border-transparent text-cream-text2 hover:text-cream-text'
          }`}
        >
          Overview &amp; Simulator
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'benchmarks'}
          onClick={() => setActiveTab('benchmarks')}
          className={`shrink-0 whitespace-nowrap px-5 py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'benchmarks'
              ? 'border-forest-700 text-forest-900 dark:border-gold-400 dark:text-gold-300'
              : 'border-transparent text-cream-text2 hover:text-cream-text'
          }`}
        >
          Model Evaluation &amp; Benchmarks ({allEvaluationItems.length})
        </button>
      </div>

      {successMessage && (
        <div
          role="status"
          className="rounded-[14px] bg-semantic-green/10 border border-semantic-green/30 p-4 text-xs font-bold text-semantic-green-dark"
        >
          {successMessage}
        </div>
      )}

      {storageWarning && (
        <div
          role="status"
          className="rounded-[14px] bg-gold-500/15 border border-gold-500/40 p-4 text-xs font-bold text-gold-900"
        >
          {storageWarning}
        </div>
      )}

      {activeTab === 'simulator' && (
        <div className="space-y-6">
          {/* Controls: Date Range Presets & Confidence Slider */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-cream-border bg-cream-tint/40 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-bold text-cream-text flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-forest-600" aria-hidden="true" />
                <span>Date Range:</span>
              </span>
              <div
                role="group"
                aria-label="Telemetry date range"
                className="inline-flex rounded-[10px] border border-cream-border bg-cream-surface p-0.5"
              >
                {(['all', '30d', '7d'] as const).map((range) => (
                  <button
                    key={range}
                    type="button"
                    aria-pressed={dateRangeFilter === range}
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

            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="sentiment-min-confidence"
                className="text-xs font-bold text-cream-text flex items-center gap-1.5"
              >
                <Sliders className="h-4 w-4 text-gold-800 dark:text-gold-400" aria-hidden="true" />
                <span>Min Confidence:</span>
                <span className="font-mono text-forest-800 tabular-nums">{minConfidenceFilter}%</span>
              </label>
              <input
                id="sentiment-min-confidence"
                type="range"
                min="0"
                max="90"
                step="10"
                value={minConfidenceFilter}
                onChange={(e) => setMinConfidenceFilter(Number(e.target.value))}
                aria-label="Minimum confidence percentage threshold"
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
                <Activity className="h-4 w-4 text-forest-600" aria-hidden="true" />
              </div>
              <p className="font-display text-2xl font-bold text-cream-text tabular-nums">{totalAnalyzed}</p>
              <p className="text-[11px] text-cream-text2">Filtered telemetry stream</p>
            </div>

            <div className="brand-card p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">Positive Polarity</span>
                <Smile className="h-4 w-4 text-semantic-green-dark" aria-hidden="true" />
              </div>
              <p className="font-display text-2xl font-bold text-semantic-green-dark tabular-nums">
                {positivePct === null ? '—' : `${positivePct}%`}
              </p>
              <p className="text-[11px] text-cream-text2">
                {totalAnalyzed === 0 ? 'No entries yet' : `${sentimentCounts.positive} positive entries`}
              </p>
            </div>

            <div className="brand-card p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">Negative Polarity</span>
                <Frown className="h-4 w-4 text-semantic-red-dark" aria-hidden="true" />
              </div>
              <p className="font-display text-2xl font-bold text-semantic-red-dark tabular-nums">
                {negativePct === null ? '—' : `${negativePct}%`}
              </p>
              <p className="text-[11px] text-cream-text2">
                {totalAnalyzed === 0 ? 'No entries yet' : `${sentimentCounts.negative} negative entries`}
              </p>
            </div>

            <div className="brand-card p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">Avg Confidence</span>
                <Target className="h-4 w-4 text-gold-800 dark:text-gold-400" aria-hidden="true" />
              </div>
              <p className="font-display text-2xl font-bold text-cream-text tabular-nums">
                {avgConfidence === null ? '—' : `${avgConfidence}%`}
              </p>
              <p className="text-[11px] text-cream-text2">
                {totalAnalyzed === 0 ? 'Awaiting telemetry' : 'Classification certainty'}
              </p>
            </div>
          </div>

          {/* Trend Chart & Simulator Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 brand-card p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-cream-text">Sentiment Trend Over Time</h3>
                <span className="text-xs text-cream-text2">Active Model: {formatAlgorithmName(sentimentModel)}</span>
              </div>
              <div
                className="h-72 w-full"
                role="img"
                aria-label={`Line chart showing positive, neutral, and negative sentiment trend across ${trendData.length} dates`}
              >
                {trendData.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs text-cream-text2">
                    {loading ? 'Loading timeline data...' : 'No timeline log data matches current filters.'}
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <LineChart data={trendData}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} />
                      <XAxis dataKey="date" stroke={chartPalette.axis} fontSize={11} />
                      <YAxis stroke={chartPalette.axis} fontSize={11} allowDecimals={false} />
                      <Tooltip content={<SentimentChartTooltip />} />
                      <Legend wrapperStyle={{ fontSize: '12px', color: chartPalette.axis }} />
                      <Line type="monotone" dataKey="positive" stroke={chartPalette.positive} strokeWidth={2} name="Positive" />
                      <Line type="monotone" dataKey="neutral" stroke={chartPalette.neutral} strokeWidth={2} name="Neutral" />
                      <Line type="monotone" dataKey="negative" stroke={chartPalette.negative} strokeWidth={2} name="Negative" />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Real-time Simulator */}
            <div className="lg:col-span-4 brand-card p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-cream-text flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-gold-800 dark:text-gold-400" aria-hidden="true" />
                <span>Sentiment Simulator</span>
              </h3>
              <p className="text-xs text-cream-text2">
                Test Mansaka or Mixed Mansaka sentences against active dictionary weights.
              </p>

              <div className="space-y-3">
                <div>
                  <label htmlFor="sentiment-sim-lang" className="block text-[11px] font-bold text-cream-text2 mb-1">
                    Language Gate
                  </label>
                  <select
                    id="sentiment-sim-lang"
                    value={simLang}
                    onChange={(e) => setSimLang(e.target.value as 'auto' | 'Mansaka' | 'Mixed Mansaka')}
                    className="brand-input w-full px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="auto">Auto-detect Mansaka</option>
                    <option value="Mansaka">Force Pure Mansaka</option>
                    <option value="Mixed Mansaka">Force Mixed Mansaka</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="sentiment-sim-text" className="block text-[11px] font-bold text-cream-text2 mb-1">
                    Sample Sentence
                  </label>
                  <textarea
                    id="sentiment-sim-text"
                    value={simText}
                    onChange={(e) => setSimText(e.target.value)}
                    placeholder="Type Mansaka sentence (e.g., 'Mayad na adlaw, malipayon ako koman')..."
                    rows={4}
                    className="brand-input w-full p-3 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleRunSimulator()}
                  disabled={simulating || !simText.trim()}
                  className="brand-btn-primary w-full py-2.5 text-xs font-bold flex items-center justify-center gap-2"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>{simulating ? 'Analyzing...' : 'Classify Sentiment'}</span>
                </button>
              </div>

              {simResult && (
                <div className="rounded-[14px] border border-cream-border bg-cream-tint/50 p-4 space-y-2 animate-fadeIn">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-cream-text">Result</span>
                    <span
                      className={`text-xs font-extrabold uppercase tracking-wide ${
                        simResult.detectedSentiment === 'positive'
                          ? 'text-semantic-green-dark'
                          : simResult.detectedSentiment === 'negative'
                          ? 'text-semantic-red-dark'
                          : 'text-gold-800 dark:text-gold-400'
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
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={evalModel}
                  onChange={(e) => {
                    setEvalModel(e.target.value as SentimentAnalysisModel);
                    setBenchmarksPage(1);
                  }}
                  aria-label="Select evaluation model"
                  className="brand-input px-3 py-2 text-xs font-semibold"
                >
                  <option value="ensemble">Ensemble Model</option>
                  <option value="naive_bayes">Naive Bayes</option>
                  <option value="svm">Support Vector Machine (SVM)</option>
                  <option value="logistic_regression">Logistic Regression</option>
                </select>
                <button
                  type="button"
                  onClick={openCreateBenchmarkModal}
                  className="brand-btn-primary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add Benchmark Sentence</span>
                </button>
              </div>
            </div>

            {/* Metric KPI cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
                <div
                  className="h-64 w-full"
                  role="img"
                  aria-label="Bar chart comparing Accuracy, Precision, Recall, and Macro F1 across Ensemble, Naive Bayes, SVM, and Logistic Regression models"
                >
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <BarChart data={comparisonChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} />
                      <XAxis dataKey="metric" stroke={chartPalette.axis} fontSize={11} />
                      <YAxis stroke={chartPalette.axis} fontSize={11} unit="%" domain={[0, 100]} />
                      <Tooltip content={<SentimentChartTooltip suffix="%" />} />
                      <Legend wrapperStyle={{ fontSize: '12px', color: chartPalette.axis }} />
                      <Bar dataKey="Ensemble" fill={chartPalette.positive} />
                      <Bar dataKey="Naive Bayes" fill={chartPalette.naiveBayes} />
                      <Bar dataKey="SVM" fill={chartPalette.svm} />
                      <Bar dataKey="Logistic Regression" fill={chartPalette.logistic} />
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
                  <table className="w-full min-w-[360px] text-center text-xs">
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
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cream-text3" aria-hidden="true" />
                  <input
                    type="search"
                    value={evalSearchQuery}
                    onChange={(e) => {
                      setEvalSearchQuery(e.target.value);
                      setBenchmarksPage(1);
                    }}
                    placeholder="Search benchmark text..."
                    aria-label="Search benchmark sentences"
                    className="brand-input py-1.5 pl-8 pr-3 text-xs"
                  />
                </div>
                <select
                  value={evalDialectFilter}
                  onChange={(e) => {
                    setEvalDialectFilter(e.target.value as 'all' | 'Mansaka' | 'Mixed Mansaka');
                    setBenchmarksPage(1);
                  }}
                  aria-label="Filter benchmarks by dialect"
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
                  aria-label="Filter benchmarks by prediction outcome"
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
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-border">
                  {paginatedPredictions.map((pred) => {
                    const isCustom = isCustomBenchmarkId(pred.item.id);
                    return (
                      <tr key={pred.item.id} className="hover:bg-cream-tint/40">
                        <td className="py-3 px-4 max-w-sm">
                          <p className="font-semibold text-cream-text">"{pred.item.text}"</p>
                          <p className="text-[11px] text-cream-text3">
                            {pred.item.translation}
                            {isCustom && (
                              <>
                                {' · '}
                                <span className="font-bold text-forest-700 dark:text-gold-400">
                                  Custom
                                </span>
                              </>
                            )}
                          </p>
                        </td>
                        <td className="py-3 px-4 uppercase font-bold text-cream-text">{pred.item.groundTruth}</td>
                        <td className="py-3 px-4 uppercase font-bold">{pred.predicted}</td>
                        <td className="py-3 px-4 text-cream-text2">{pred.item.dialect}</td>
                        <td className="py-3 px-4">
                          {pred.isCorrect ? (
                            <span className="inline-flex items-center gap-1 text-semantic-green-dark font-bold">
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Correct
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-semantic-red-dark font-bold">
                              <XCircle className="h-4 w-4" aria-hidden="true" /> Mismatch
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {isCustom ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditBenchmarkModal(pred.item)}
                                className="rounded-[10px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
                                aria-label={`Edit custom benchmark sentence "${pred.item.text}"`}
                                title="Edit custom benchmark"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingBenchmark(pred.item)}
                                className="rounded-[10px] p-1.5 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark"
                                aria-label={`Delete custom benchmark sentence "${pred.item.text}"`}
                                title="Delete custom benchmark"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-cream-text3">Built-in</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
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

      {/* Add / Edit Custom Benchmark Sentence Modal */}
      <SentimentBenchmarkModal
        open={benchmarkModalOpen}
        mode={editingBenchmarkId ? 'edit' : 'create'}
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
        onSubmit={handleSaveCustomBenchmark}
        onClose={() => {
          setBenchmarkModalOpen(false);
          setEditingBenchmarkId(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingBenchmark)}
        title="Delete Custom Benchmark Sentence"
        description={
          deletingBenchmark
            ? `Remove "${deletingBenchmark.text}" from your custom benchmark corpus? Classifier accuracy and confusion matrix metrics will recalculate immediately.`
            : ''
        }
        confirmLabel="Delete Sentence"
        onConfirm={handleDeleteCustomBenchmark}
        onCancel={() => setDeletingBenchmark(null)}
      />
    </div>
  );
}
