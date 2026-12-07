import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart2,
  CheckCircle2,
  Download,
  Frown,
  Meh,
  RefreshCw,
  Scale,
  Smile,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  SentimentAnalysisModel,
  SentimentDataset,
  SentimentLog,
  SentimentType,
} from '../types/lumad';
import { classifySentimentText, formatAlgorithmName, DEFAULT_MANSAKA_BENCHMARKS, calculateModelEvaluation, type SentimentBenchmarkItem } from '../lib/sentimentEvaluation';
import { classifyLanguage } from '../lib/mansakaClassifier';
import { logSentimentResult } from '../lib/firestoreService';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';

interface SentimentOverviewViewProps {
  sentimentModel?: SentimentAnalysisModel;
  logs: SentimentLog[];
  datasets: SentimentDataset[];
  onAuditEvent?: (event: {
    summary: string;
    targetId?: string;
    status?: 'success' | 'failed';
    details?: Record<string, unknown>;
  }) => void;
}

export function SentimentOverviewView({
  sentimentModel = 'ensemble',
  logs,
  datasets,
  onAuditEvent,
}: SentimentOverviewViewProps) {
  const [activeTab, setActiveTab] = useState<'simulator' | 'benchmarks'>('simulator');
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Simulator state
  const [simText, setSimText] = useState('');
  const [simLang, setSimLang] = useState<'auto' | 'Mansaka' | 'Mixed Mansaka'>('auto');
  const [simulating, setSimulating] = useState(false);
  const [simResult, setSimResult] = useState<SentimentLog | null>(null);

  // Benchmarks state
  const [evalModel, setEvalModel] = useState<SentimentAnalysisModel>(sentimentModel);
  const [evalDialectFilter, setEvalDialectFilter] = useState<'all' | 'Mansaka' | 'Mixed Mansaka'>('all');
  const [evalSearchQuery, setEvalSearchQuery] = useState('');
  const [customBenchmarkItems, setCustomBenchmarkItems] = useState<SentimentBenchmarkItem[]>(() => {
    try {
      const raw = localStorage.getItem('lumad_sentiment_benchmarks_custom');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const activeClassifierDataset = useMemo(
    () => datasets.find((d) => d.isActive) ?? datasets[0],
    [datasets]
  );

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

  const totalAnalyzed = logs.length;
  const avgConfidence = useMemo(() => {
    if (totalAnalyzed === 0) return 0;
    const sum = logs.reduce((acc, curr) => acc + (curr.confidenceScore ?? 0), 0);
    return Math.round((sum / totalAnalyzed) * 100);
  }, [logs, totalAnalyzed]);

  const sentimentCounts = useMemo(() => {
    const counts = { positive: 0, negative: 0, neutral: 0 };
    for (const log of logs) {
      if (log.detectedSentiment === 'positive') counts.positive++;
      else if (log.detectedSentiment === 'negative') counts.negative++;
      else counts.neutral++;
    }
    return counts;
  }, [logs]);

  const positivePct = totalAnalyzed > 0 ? Math.round((sentimentCounts.positive / totalAnalyzed) * 100) : 0;
  const negativePct = totalAnalyzed > 0 ? Math.round((sentimentCounts.negative / totalAnalyzed) * 100) : 0;
  const neutralPct = totalAnalyzed > 0 ? Math.round((sentimentCounts.neutral / totalAnalyzed) * 100) : 0;

  const trendData = useMemo(() => {
    const map = new Map<string, { date: string; positive: number; negative: number; neutral: number }>();
    const sorted = [...logs].sort((a, b) => {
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
  }, [logs]);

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

  return (
    <div className="space-y-6">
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
          Overview & Simulator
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
          Model Evaluation & Benchmarks
        </button>
      </div>

      {successMessage && (
        <div className="rounded-[14px] bg-semantic-green/10 border border-semantic-green/30 p-4 text-xs font-bold text-semantic-green-dark">
          {successMessage}
        </div>
      )}

      {activeTab === 'simulator' && (
        <div className="space-y-6">
          {/* Summary KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="brand-card p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">Total Analyzed</span>
                <Activity className="h-4 w-4 text-forest-600" />
              </div>
              <p className="font-display text-2xl font-bold text-cream-text tabular-nums">{totalAnalyzed}</p>
              <p className="text-[11px] text-cream-text2">Real-time telemetry logs</p>
            </div>

            <div className="brand-card p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">Positive Polarity</span>
                <Smile className="h-4 w-4 text-semantic-green" />
              </div>
              <p className="font-display text-2xl font-bold text-semantic-green-dark tabular-nums">{positivePct}%</p>
              <p className="text-[11px] text-cream-text2">{sentimentCounts.positive} positive logs</p>
            </div>

            <div className="brand-card p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">Negative Polarity</span>
                <Frown className="h-4 w-4 text-semantic-red" />
              </div>
              <p className="font-display text-2xl font-bold text-semantic-red-dark tabular-nums">{negativePct}%</p>
              <p className="text-[11px] text-cream-text2">{sentimentCounts.negative} negative logs</p>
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
              <h3 className="font-display text-base font-bold text-cream-text">Sentiment Trend Over Time</h3>
              <div className="h-72 w-full">
                {trendData.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs text-cream-text2">
                    No timeline log data available yet.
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
                  placeholder="Type Mansaka sentence (e.g., 'Mayad na adlaw, malipayon ako')..."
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
        <div className="brand-card p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-4">
            <div>
              <h3 className="font-display text-lg font-bold text-cream-text">Model Evaluation & Benchmark Corpus</h3>
              <p className="text-xs text-cream-text2">
                Evaluate accuracy, precision, recall, and F1 scores against the curated Mansaka benchmark test set.
              </p>
            </div>
          </div>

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
        </div>
      )}
    </div>
  );
}
