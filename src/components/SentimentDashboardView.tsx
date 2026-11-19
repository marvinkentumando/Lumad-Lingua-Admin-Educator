import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart2,
  CheckCircle2,
  Database,
  Filter,
  Globe,
  Plus,
  RefreshCw,
  Save,
  Search,
   Smile,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { SentimentDataset, SentimentLog, SentimentType } from '../types/lumad';
import {
  fetchSentimentDatasets,
  logSentimentResult,
  saveSentimentDataset,
} from '../lib/firestoreService';
import { fetchMansakaFacebookPosts, type FacebookPostItem } from '../lib/facebookService';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';

export function SentimentDashboardView() {
  const [activeTab, setActiveTab] = useState<'logs' | 'datasets' | 'simulator' | 'community_feed'>('logs');
  const [logs, setLogs] = useState<SentimentLog[]>([]);
  const [datasets, setDatasets] = useState<SentimentDataset[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [loadingDatasets, setLoadingDatasets] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Filters for logs
  const [searchQuery, setSearchQuery] = useState('');
  const [sentimentFilter, setSentimentFilter] = useState<string>('all');
  const [languageFilter, setLanguageFilter] = useState<string>('all');

  // Simulator state
  const [simText, setSimText] = useState('');
  const [simLang, setSimLang] = useState('Mansaka');
  const [simulating, setSimulating] = useState(false);
  const [simResult, setSimResult] = useState<SentimentLog | null>(null);

  // Dataset editing state
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('mansaka_sentiment_v1');
  const [editingDataset, setEditingDataset] = useState<SentimentDataset | null>(null);
  const [newPosKeyword, setNewPosKeyword] = useState('');
  const [newNegKeyword, setNewNegKeyword] = useState('');
  const [newNeuKeyword, setNewNeuKeyword] = useState('');
  const [savingDataset, setSavingDataset] = useState(false);

  // Facebook Community Feed state
  const [facebookPosts, setFacebookPosts] = useState<FacebookPostItem[]>([]);
  const [loadingFbPosts, setLoadingFbPosts] = useState(false);
  const [analyzingPostId, setAnalyzingPostId] = useState<string | null>(null);

  const loadFacebookPosts = async () => {
    setLoadingFbPosts(true);
    setError(null);
    try {
      const posts = await fetchMansakaFacebookPosts();
      setFacebookPosts(posts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch Facebook posts.');
    } finally {
      setLoadingFbPosts(false);
    }
  };

  useEffect(() => {
    loadFacebookPosts();
  }, []);

  const handleAnalyzeFacebookPost = async (post: FacebookPostItem) => {
    setAnalyzingPostId(post.id);
    setError(null);
    try {
      const textLower = post.message.toLowerCase();
      const dataset = editingDataset ?? datasets[0];

      let posMatches = 0;
      let negMatches = 0;
      let neuMatches = 0;

      dataset?.keywordsPositive?.forEach((k) => {
        if (textLower.includes(k.toLowerCase())) posMatches++;
      });
      dataset?.keywordsNegative?.forEach((k) => {
        if (textLower.includes(k.toLowerCase())) negMatches++;
      });
      dataset?.keywordsNeutral?.forEach((k) => {
        if (textLower.includes(k.toLowerCase())) neuMatches++;
      });

      let detected: SentimentType = 'neutral';
      let confidence = 0.8;

      if (posMatches > negMatches && posMatches >= neuMatches) {
        detected = 'positive';
        confidence = Math.min(0.98, 0.75 + posMatches * 0.08);
      } else if (negMatches > posMatches && negMatches >= neuMatches) {
        detected = 'negative';
        confidence = Math.min(0.98, 0.75 + negMatches * 0.08);
      } else {
        detected = 'neutral';
        confidence = Math.min(0.95, 0.7 + (posMatches + negMatches + neuMatches) * 0.04);
      }

      await logSentimentResult({
        text: post.message,
        inputText: post.message,
        detectedSentiment: detected,
        confidenceScore: Number(confidence.toFixed(2)),
        languageClassification: 'Mansaka / Facebook',
        modelUsed: 'facebook-graph-api-ensemble',
        userEmail: post.author,
      });

      setSuccessMessage(`Analyzed post by "${post.author}" as ${detected.toUpperCase()} and logged to Firestore!`);
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze post.');
    } finally {
      setAnalyzingPostId(null);
    }
  };

  // Real-time listener for sentiment_logs
  useEffect(() => {
    setLoadingLogs(true);
    const colRef = collection(db, 'sentiment_logs');
    const unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const list: SentimentLog[] = [];
        snapshot.forEach((d) => {
          const data = d.data();
          const txt = data.text ?? data.inputText ?? data.input_text ?? '';
          list.push({
            id: d.id,
            logId: d.id,
            text: txt,
            inputText: txt,
            detectedSentiment: data.detectedSentiment ?? data.detected_sentiment ?? 'neutral',
            confidenceScore: Number(data.confidenceScore ?? data.confidence_score ?? 0.85),
            languageClassification: data.languageClassification ?? data.language_classification ?? 'Mansaka',
            modelUsed: data.modelUsed ?? data.model_used ?? 'ensemble',
            userEmail: data.userEmail ?? data.user_email ?? 'anonymous',
            timestamp: data.timestamp,
            createdAt: data.createdAt ?? data.created_at ?? new Date().toISOString(),
          });
        });
        setLogs(
          list.sort((a, b) => {
            const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return timeB - timeA;
          })
        );
        setLoadingLogs(false);
      },
      (err) => {
        console.error('Error listening to sentiment_logs:', err);
        setError('Failed to load real-time sentiment logs.');
        setLoadingLogs(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // Fetch sentiment datasets
  useEffect(() => {
    let mounted = true;
    setLoadingDatasets(true);
    fetchSentimentDatasets()
      .then((res) => {
        if (!mounted) return;
        setDatasets(res);
        if (res.length > 0) {
          const active = res.find((d) => d.datasetId === selectedDatasetId) ?? res[0];
          setSelectedDatasetId(active.datasetId);
          setEditingDataset(JSON.parse(JSON.stringify(active)));
        }
        setLoadingDatasets(false);
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Failed to load sentiment datasets.');
        setLoadingDatasets(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Update editing dataset when selector changes
  useEffect(() => {
    const found = datasets.find((d) => d.datasetId === selectedDatasetId);
    if (found) {
      setEditingDataset(JSON.parse(JSON.stringify(found)));
    }
  }, [selectedDatasetId, datasets]);

  // Metrics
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
  const neutralPct = totalAnalyzed > 0 ? 100 - positivePct - negativePct : 0;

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

  // Filtered logs
  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (sentimentFilter !== 'all' && log.detectedSentiment !== sentimentFilter) return false;
      if (languageFilter !== 'all' && log.languageClassification !== languageFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const textMatch = (log.text ?? log.inputText ?? '').toLowerCase().includes(q);
        const emailMatch = (log.userEmail ?? '').toLowerCase().includes(q);
        if (!textMatch && !emailMatch) return false;
      }
      return true;
    });
  }, [logs, sentimentFilter, languageFilter, searchQuery]);

  // Run sentiment simulator against editingDataset
  const handleRunSimulator = async () => {
    if (!simText.trim()) return;
    setSimulating(true);
    setError(null);
    try {
      const textLower = simText.trim().toLowerCase();
      const dataset = editingDataset ?? datasets[0];

      let posMatches = 0;
      let negMatches = 0;
      let neuMatches = 0;

      dataset?.keywordsPositive?.forEach((k) => {
        if (textLower.includes(k.toLowerCase())) posMatches++;
      });
      dataset?.keywordsNegative?.forEach((k) => {
        if (textLower.includes(k.toLowerCase())) negMatches++;
      });
      dataset?.keywordsNeutral?.forEach((k) => {
        if (textLower.includes(k.toLowerCase())) neuMatches++;
      });

      let detected: SentimentType = 'neutral';
      let confidence = 0.75;

      if (posMatches > negMatches && posMatches >= neuMatches) {
        detected = 'positive';
        confidence = Math.min(0.98, 0.7 + posMatches * 0.08);
      } else if (negMatches > posMatches && negMatches >= neuMatches) {
        detected = 'negative';
        confidence = Math.min(0.98, 0.7 + negMatches * 0.08);
      } else {
        detected = 'neutral';
        confidence = Math.min(0.95, 0.65 + (posMatches + negMatches + neuMatches) * 0.04);
      }

      const txt = simText.trim();
      const newLog = {
        text: txt,
        inputText: txt,
        detectedSentiment: detected,
        confidenceScore: Number(confidence.toFixed(2)),
        languageClassification: simLang,
        modelUsed: 'ensemble-live-eval',
      };

      await logSentimentResult(newLog);
      setSimResult({
        ...newLog,
        createdAt: new Date().toISOString(),
      });
      setSuccessMessage('Sentiment analyzed and logged to Firestore successfully!');
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setSimulating(false);
    }
  };

  const handleSaveDatasetChanges = async () => {
    if (!editingDataset) return;
    setSavingDataset(true);
    setError(null);
    try {
      await saveSentimentDataset(editingDataset);
      setDatasets((prev) =>
        prev.map((d) => (d.datasetId === editingDataset.datasetId ? editingDataset : d))
      );
      setSuccessMessage('Sentiment dataset & keyword dictionary saved to Firestore successfully!');
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save dataset.');
    } finally {
      setSavingDataset(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-5">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-forest-500/30 bg-forest-500/10 px-3 py-1 text-xs font-bold text-forest-700 mb-2">
            <Sparkles className="h-3.5 w-3.5 text-gold-600" />
            <span>NLP Sentiment &amp; Remote Dictionary Engine</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-cream-text">Admin Sentiment Dashboard</h1>
          <p className="text-sm text-cream-text2">
            Real-time analytics of learner sentiment, confidence scores, and live-configurable classification dictionaries.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-[16px] border border-cream-border bg-cream-tint p-1">
          <button
            type="button"
            onClick={() => setActiveTab('logs')}
            className={`rounded-[12px] px-4 py-2 text-xs font-bold transition-colors ${
              activeTab === 'logs'
                ? 'bg-cream-surface text-cream-text shadow-xs'
                : 'text-cream-text2 hover:text-cream-text'
            }`}
          >
            Live Logs ({logs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('simulator')}
            className={`rounded-[12px] px-4 py-2 text-xs font-bold transition-colors ${
              activeTab === 'simulator'
                ? 'bg-cream-surface text-cream-text shadow-xs'
                : 'text-cream-text2 hover:text-cream-text'
            }`}
          >
            Live Tester
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('datasets')}
            className={`rounded-[12px] px-4 py-2 text-xs font-bold transition-colors ${
              activeTab === 'datasets'
                ? 'bg-cream-surface text-cream-text shadow-xs'
                : 'text-cream-text2 hover:text-cream-text'
            }`}
          >
            Remote Dictionaries ({datasets.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('community_feed')}
            className={`rounded-[12px] px-4 py-2 text-xs font-bold transition-colors ${
              activeTab === 'community_feed'
                ? 'bg-cream-surface text-cream-text shadow-xs'
                : 'text-cream-text2 hover:text-cream-text'
            }`}
          >
            Community Feed ({facebookPosts.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 p-4 text-sm text-semantic-red-dark" role="alert">
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="flex items-start gap-3 rounded-[16px] border border-forest-500/30 bg-forest-500/10 p-4 text-sm text-forest-900" role="alert">
          <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5 text-forest-600" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Summary Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="brand-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-cream-text2">Total Analyzed</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-forest-500/10 text-forest-700">
              <Activity className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-3 font-display text-3xl font-extrabold text-cream-text">
            {loadingLogs ? '...' : totalAnalyzed}
          </p>
          <p className="mt-1 text-xs text-cream-text2">Logged in sentiment_logs collection</p>
        </div>

        <div className="brand-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-cream-text2">Avg Confidence</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-gold-500/10 text-gold-700">
              <BarChart2 className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-3 font-display text-3xl font-extrabold text-cream-text">
            {loadingLogs ? '...' : `${avgConfidence}%`}
          </p>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-cream-border/50">
            <div className="h-full bg-gold-500 rounded-full" style={{ width: `${avgConfidence}%` }} />
          </div>
        </div>

        <div className="brand-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-cream-text2">Positive Sentiment</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-semantic-green/10 text-semantic-green">
              <Smile className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-3 font-display text-3xl font-extrabold text-semantic-green">
            {loadingLogs ? '...' : `${positivePct}%`}
          </p>
          <p className="mt-1 text-xs text-cream-text2">{sentimentCounts.positive} positive texts</p>
        </div>

        <div className="brand-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-cream-text2">Negative / Neutral</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-semantic-red/10 text-semantic-red-dark">
              <AlertCircle className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-2xl font-bold text-semantic-red-dark">{negativePct}%</span>
            <span className="text-xs text-cream-text2">Neg</span>
            <span className="font-display text-2xl font-bold text-cream-text ml-2">{neutralPct}%</span>
            <span className="text-xs text-cream-text2">Neu</span>
          </div>
          <p className="mt-1 text-xs text-cream-text2">{sentimentCounts.negative} neg / {sentimentCounts.neutral} neu</p>
        </div>
      </div>

      {/* Sentiment Trends Over Time Chart */}
      <div className="brand-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-cream-text flex items-center gap-2">
              <BarChart2 className="h-5 w-5 text-forest-700" />
              <span>Community Sentiment Trends Over Time</span>
            </h3>
            <p className="text-xs text-cream-text2">
              Chronological tracking of positive, negative, and neutral sentiment polarity from sentiment logs.
            </p>
          </div>
          <span className="text-xs font-bold font-mono text-cream-text2 bg-cream-tint px-2.5 py-1 rounded-[10px]">
            {trendData.length} timeline points
          </span>
        </div>

        <div className="h-72 w-full pt-2">
          {trendData.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-cream-text2">
              No timestamped logs available for trend visualization.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData} margin={{ top: 10, right: 20, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E0CFA8" opacity={0.4} />
                <XAxis dataKey="date" stroke="#3D5A42" tick={{ fontSize: 11 }} />
                <YAxis stroke="#3D5A42" tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FAF7F0',
                    borderColor: '#E0CFA8',
                    borderRadius: '12px',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#1B3B2B',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', fontWeight: 'bold' }} />
                <Line
                  type="monotone"
                  dataKey="positive"
                  name="Positive"
                  stroke="#2E7D32"
                  strokeWidth={3}
                  dot={{ r: 4, fill: '#2E7D32' }}
                  activeDot={{ r: 6 }}
                />
                <Line
                  type="monotone"
                  dataKey="neutral"
                  name="Neutral"
                  stroke="#D4A373"
                  strokeWidth={3}
                  dot={{ r: 4, fill: '#D4A373' }}
                  activeDot={{ r: 6 }}
                />
                <Line
                  type="monotone"
                  dataKey="negative"
                  name="Negative"
                  stroke="#C62828"
                  strokeWidth={3}
                  dot={{ r: 4, fill: '#C62828' }}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Tab 1: Live Logs */}
      {activeTab === 'logs' && (
        <div className="brand-card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[280px]">
              <div className="relative flex-1 max-w-sm min-w-[220px]">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cream-text3" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search sentiment text or sender..."
                  className="brand-input w-full py-2 pl-10 pr-3 text-sm"
                />
              </div>

              <select
                value={sentimentFilter}
                onChange={(e) => setSentimentFilter(e.target.value)}
                className="brand-input px-3.5 py-2 text-sm font-medium"
              >
                <option value="all">All Sentiments ({logs.length})</option>
                <option value="positive">Positive</option>
                <option value="negative">Negative</option>
                <option value="neutral">Neutral</option>
              </select>

              <select
                value={languageFilter}
                onChange={(e) => setLanguageFilter(e.target.value)}
                className="brand-input px-3.5 py-2 text-sm font-medium"
              >
                <option value="all">All Languages</option>
                <option value="Mansaka">Mansaka</option>
                <option value="English">English</option>
                <option value="Cebuano">Cebuano</option>
              </select>
            </div>

            <div className="text-xs font-bold text-cream-text2">
              Showing {filteredLogs.length} of {logs.length} logs
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                  <th className="px-4 py-3">Input Text</th>
                  <th className="px-4 py-3">Detected Sentiment</th>
                  <th className="px-4 py-3 text-right">Confidence</th>
                  <th className="px-4 py-3">Language</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-border">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-sm text-cream-text2">
                      {loadingLogs ? 'Loading sentiment logs from Firestore...' : 'No sentiment analysis logs found matching your filters.'}
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log, index) => {
                    const sent = log.detectedSentiment;
                    const badgeClass =
                      sent === 'positive'
                        ? 'bg-semantic-green/10 text-semantic-green border-semantic-green/30'
                        : sent === 'negative'
                          ? 'bg-semantic-red/10 text-semantic-red-dark border-semantic-red/30'
                          : 'bg-gold-500/10 text-gold-700 border-gold-500/30';
                    return (
                      <tr key={log.id ?? index} className="hover:bg-cream-tint/40 transition-colors">
                        <td className="max-w-xs px-4 py-3.5 font-medium text-cream-text truncate" title={log.text ?? log.inputText}>
                          "{log.text ?? log.inputText}"
                        </td>
                        <td className="px-4 py-3.5">
                          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold capitalize ${badgeClass}`}>
                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                            {sent}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs font-bold text-cream-text">
                          {Math.round((log.confidenceScore ?? 0) * 100)}%
                        </td>
                        <td className="px-4 py-3.5 text-xs font-semibold text-cream-text2">
                          {log.languageClassification}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-cream-text2 truncate max-w-[120px]" title={log.userEmail}>
                          {log.userEmail}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs text-cream-text3">
                          {log.createdAt ? new Date(log.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'Just now'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Live Simulator / Tester */}
      {activeTab === 'simulator' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="brand-card space-y-4 p-6">
            <h3 className="font-display text-lg font-bold text-cream-text flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-gold-600" />
              <span>Test Sentiment Analyzer</span>
            </h3>
            <p className="text-xs text-cream-text2">
              Enter any sentence in Mansaka, Cebuano, or English to evaluate sentiment against the active remote dictionary rules and log it to Firestore instantly.
            </p>

            <div>
              <label className="block text-xs font-bold text-cream-text mb-1">Input Text / Learner Feedback</label>
              <textarea
                rows={4}
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                placeholder="e.g., Maayad na allaw! Nalipay ako gid niining leksyon."
                className="brand-input w-full p-3 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-cream-text mb-1">Language Classification</label>
                <select
                  value={simLang}
                  onChange={(e) => setSimLang(e.target.value)}
                  className="brand-input w-full p-2.5 text-sm"
                >
                  <option value="Mansaka">Mansaka</option>
                  <option value="English">English</option>
                  <option value="Cebuano">Cebuano</option>
                  <option value="Tagalog">Tagalog</option>
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleRunSimulator}
                  disabled={simulating || !simText.trim()}
                  className="brand-btn-primary w-full py-2.5 text-sm disabled:opacity-50"
                >
                  {simulating ? 'Analyzing...' : 'Analyze & Log'}
                </button>
              </div>
            </div>
          </div>

          <div className="brand-card space-y-4 p-6 bg-forest-900/5 flex flex-col justify-between">
            <div>
              <h3 className="font-display text-lg font-bold text-cream-text mb-2">Analysis Result</h3>
              {simResult ? (
                <div className="space-y-4 mt-4">
                  <div className="rounded-[16px] border border-cream-border bg-cream-surface p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-cream-text2">Detected Sentiment</span>
                      <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase ${
                        simResult.detectedSentiment === 'positive' ? 'bg-semantic-green/20 text-semantic-green' :
                        simResult.detectedSentiment === 'negative' ? 'bg-semantic-red/20 text-semantic-red-dark' :
                        'bg-gold-500/20 text-gold-700'
                      }`}>
                        {simResult.detectedSentiment}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-cream-text2">Confidence Score</span>
                      <span className="font-mono font-bold text-sm text-cream-text">
                        {Math.round(simResult.confidenceScore * 100)}%
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-cream-text2">Language</span>
                      <span className="text-xs font-bold text-forest-700">{simResult.languageClassification}</span>
                    </div>
                  </div>
                  <p className="text-xs text-forest-800 font-medium text-center">
                    Successfully saved to <code className="font-mono bg-forest-500/10 px-1 py-0.5 rounded">sentiment_logs</code>. Check the Live Logs tab!
                  </p>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center h-48 text-center text-cream-text3">
                  <Activity className="h-10 w-10 mb-2 opacity-40" />
                  <p className="text-sm">Run a simulation test to see real-time classification results.</p>
                </div>
              )}
            </div>

            <div className="rounded-[14px] border border-cream-border bg-cream-tint/50 p-3 text-xs text-cream-text2">
              <strong>Active Dictionary:</strong> {editingDataset?.name ?? 'Mansaka Sentiment v1'} ({editingDataset?.keywordsPositive?.length ?? 0} positive rules)
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Remote Dataset & Keyword Management */}
      {activeTab === 'datasets' && (
        <div className="brand-card space-y-6 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-4">
            <div>
              <h3 className="font-display text-lg font-bold text-cream-text">Remote Training Dictionaries &amp; Keywords</h3>
              <p className="text-xs text-cream-text2">
                Update classification rules and keyword dictionaries live in Firestore without requiring an app update.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <select
                value={selectedDatasetId}
                onChange={(e) => setSelectedDatasetId(e.target.value)}
                className="brand-input px-3.5 py-2 text-sm font-medium"
              >
                {datasets.map((d) => (
                  <option key={d.datasetId} value={d.datasetId}>
                    {d.name} ({d.datasetId})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleSaveDatasetChanges}
                disabled={savingDataset || !editingDataset}
                className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>{savingDataset ? 'Saving...' : 'Save to Firestore'}</span>
              </button>
            </div>
          </div>

          {editingDataset && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-cream-text mb-1">Dataset Name</label>
                  <input
                    type="text"
                    value={editingDataset.name}
                    onChange={(e) => setEditingDataset({ ...editingDataset, name: e.target.value })}
                    className="brand-input w-full p-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-cream-text mb-1">Description</label>
                  <input
                    type="text"
                    value={editingDataset.description}
                    onChange={(e) => setEditingDataset({ ...editingDataset, description: e.target.value })}
                    className="brand-input w-full p-2.5 text-sm"
                  />
                </div>
              </div>

              {/* Keyword Lists */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Positive Keywords */}
                <div className="rounded-[16px] border border-semantic-green/30 bg-semantic-green/5 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-display text-sm font-bold text-semantic-green flex items-center gap-1.5">
                      <Smile className="h-4 w-4" />
                      <span>Positive Keywords ({editingDataset.keywordsPositive.length})</span>
                    </h4>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newPosKeyword}
                      onChange={(e) => setNewPosKeyword(e.target.value)}
                      placeholder="Add keyword..."
                      className="brand-input flex-1 px-3 py-1.5 text-xs"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newPosKeyword.trim()) {
                          e.preventDefault();
                          setEditingDataset({
                            ...editingDataset,
                            keywordsPositive: [...editingDataset.keywordsPositive, newPosKeyword.trim().toLowerCase()],
                          });
                          setNewPosKeyword('');
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newPosKeyword.trim()) return;
                        setEditingDataset({
                          ...editingDataset,
                          keywordsPositive: [...editingDataset.keywordsPositive, newPosKeyword.trim().toLowerCase()],
                        });
                        setNewPosKeyword('');
                      }}
                      className="brand-btn-primary px-3 py-1.5 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto p-1">
                    {editingDataset.keywordsPositive.map((kw, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1 rounded-full bg-semantic-green/20 px-2.5 py-1 text-xs font-medium text-forest-900">
                        {kw}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDataset({
                              ...editingDataset,
                              keywordsPositive: editingDataset.keywordsPositive.filter((_, i) => i !== idx),
                            });
                          }}
                          className="hover:text-semantic-red-dark"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Negative Keywords */}
                <div className="rounded-[16px] border border-semantic-red/30 bg-semantic-red/5 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-display text-sm font-bold text-semantic-red-dark flex items-center gap-1.5">
                      <AlertCircle className="h-4 w-4" />
                      <span>Negative Keywords ({editingDataset.keywordsNegative.length})</span>
                    </h4>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newNegKeyword}
                      onChange={(e) => setNewNegKeyword(e.target.value)}
                      placeholder="Add keyword..."
                      className="brand-input flex-1 px-3 py-1.5 text-xs"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newNegKeyword.trim()) {
                          e.preventDefault();
                          setEditingDataset({
                            ...editingDataset,
                            keywordsNegative: [...editingDataset.keywordsNegative, newNegKeyword.trim().toLowerCase()],
                          });
                          setNewNegKeyword('');
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newNegKeyword.trim()) return;
                        setEditingDataset({
                          ...editingDataset,
                          keywordsNegative: [...editingDataset.keywordsNegative, newNegKeyword.trim().toLowerCase()],
                        });
                        setNewNegKeyword('');
                      }}
                      className="brand-btn-primary px-3 py-1.5 text-xs bg-semantic-red text-cream-surface hover:bg-semantic-red-dark"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto p-1">
                    {editingDataset.keywordsNegative.map((kw, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1 rounded-full bg-semantic-red/20 px-2.5 py-1 text-xs font-medium text-semantic-red-dark">
                        {kw}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDataset({
                              ...editingDataset,
                              keywordsNegative: editingDataset.keywordsNegative.filter((_, i) => i !== idx),
                            });
                          }}
                          className="hover:text-forest-900"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Neutral Keywords */}
                <div className="rounded-[16px] border border-gold-500/30 bg-gold-500/5 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-display text-sm font-bold text-gold-700 flex items-center gap-1.5">
                      <BarChart2 className="h-4 w-4" />
                      <span>Neutral Keywords ({editingDataset.keywordsNeutral.length})</span>
                    </h4>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newNeuKeyword}
                      onChange={(e) => setNewNeuKeyword(e.target.value)}
                      placeholder="Add keyword..."
                      className="brand-input flex-1 px-3 py-1.5 text-xs"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newNeuKeyword.trim()) {
                          e.preventDefault();
                          setEditingDataset({
                            ...editingDataset,
                            keywordsNeutral: [...editingDataset.keywordsNeutral, newNeuKeyword.trim().toLowerCase()],
                          });
                          setNewNeuKeyword('');
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newNeuKeyword.trim()) return;
                        setEditingDataset({
                          ...editingDataset,
                          keywordsNeutral: [...editingDataset.keywordsNeutral, newNeuKeyword.trim().toLowerCase()],
                        });
                        setNewNeuKeyword('');
                      }}
                      className="brand-btn-primary px-3 py-1.5 text-xs bg-gold-600 hover:bg-gold-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto p-1">
                    {editingDataset.keywordsNeutral.map((kw, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1 rounded-full bg-gold-500/20 px-2.5 py-1 text-xs font-medium text-gold-900">
                        {kw}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDataset({
                              ...editingDataset,
                              keywordsNeutral: editingDataset.keywordsNeutral.filter((_, i) => i !== idx),
                            });
                          }}
                          className="hover:text-semantic-red-dark"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Community Feed (Facebook Graph API / Mansaka Posts) */}
      {activeTab === 'community_feed' && (
        <div className="brand-card space-y-6 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-4">
            <div>
              <h3 className="font-display text-lg font-bold text-cream-text flex items-center gap-2">
                <Globe className="h-5 w-5 text-forest-600" />
                <span>Mansaka Community Feed (Facebook Graph API)</span>
              </h3>
              <p className="text-xs text-cream-text2">
                Fetch public posts tagged with Mansaka, evaluate sentiment polarity, and log results in real-time.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => loadFacebookPosts()}
                disabled={loadingFbPosts}
                className="brand-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs font-bold"
              >
                <RefreshCw className={`h-4 w-4 ${loadingFbPosts ? 'animate-spin' : ''}`} />
                <span>{loadingFbPosts ? 'Fetching Posts...' : 'Refresh Feed'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {facebookPosts.length === 0 ? (
              <div className="p-12 text-center text-sm text-cream-text2">
                {loadingFbPosts ? 'Connecting to Facebook Graph API...' : 'No public posts found.'}
              </div>
            ) : (
              facebookPosts.map((post) => (
                <div key={post.id} className="rounded-[18px] border border-cream-border bg-cream-surface p-5 space-y-3 shadow-xs hover:border-forest-500/40 transition-colors">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-forest-500/10 font-bold text-forest-700 text-xs">
                        {post.author.charAt(0)}
                      </div>
                      <div>
                        <h4 className="text-xs font-bold text-cream-text">{post.author}</h4>
                        <span className="text-[11px] text-cream-text3">
                          {new Date(post.created_time).toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleAnalyzeFacebookPost(post)}
                      disabled={analyzingPostId === post.id}
                      className="brand-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-gold-400" />
                      <span>{analyzingPostId === post.id ? 'Analyzing...' : 'Analyze & Log Sentiment'}</span>
                    </button>
                  </div>

                  <p className="text-sm text-cream-text leading-relaxed bg-cream-tint/40 p-3.5 rounded-[12px]">
                    "{post.message}"
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
