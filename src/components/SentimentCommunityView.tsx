import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Plus,
  RefreshCw,
  Save,
  Search,
  Smile,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { toCsvRow } from '../lib/csvExport';
import type {
  SentimentAnalysisModel,
  SentimentDataset,
  SentimentLog,
  SentimentType,
} from '../types/lumad';
import {
  fetchSentimentDatasets,
  logSentimentResult,
  saveSentimentDataset,
  validateApifyApiToken,
} from '../lib/firestoreService';
import {
  abortApifyRun,
  fetchApifyConfigStatus,
  fetchApifyDatasets,
  fetchCachedApifyPosts,
  pollApifyRun,
  startApifyFacebookRun,
  type ApifyDatasetMeta,
  type ApifyRunMeta,
  type FacebookPostItem,
} from '../lib/facebookService';
import { classifyLanguage } from '../lib/mansakaClassifier';
import { classifySentimentText } from '../lib/sentimentEvaluation';
import { PaginationBar } from './PaginationBar';
import { parseKeywordTokens, makePostLogSignature, cloneSentimentDataset } from '../lib/sentimentHelpers';
import { FeedCardSkeleton } from './SkeletonLoaders';

interface SentimentCommunityViewProps {
  apifyEnabled?: boolean;
  sentimentModel?: SentimentAnalysisModel;
  onOpenSettings?: () => void;
  onAuditEvent?: (event: {
    summary: string;
    targetId?: string;
    status?: 'success' | 'failed';
    details?: Record<string, unknown>;
  }) => void;
}

const LOGS_PAGE_SIZE = 25;

export function SentimentCommunityView({
  apifyEnabled = true,
  sentimentModel = 'ensemble',
  onOpenSettings,
  onAuditEvent,
}: SentimentCommunityViewProps) {
  const [activeTab, setActiveTab] = useState<'logs' | 'keywords' | 'feed'>('logs');
  const [logs, setLogs] = useState<SentimentLog[]>([]);
  const [datasets, setDatasets] = useState<SentimentDataset[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Filters for logs
  const [searchQuery, setSearchQuery] = useState('');
  const [sentimentFilter, setSentimentFilter] = useState<string>('all');
  const [languageFilter, setLanguageFilter] = useState<string>('all');
  const [logsPage, setLogsPage] = useState(1);

  // Dataset editing state
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('mansaka_sentiment_v1');
  const [editingDataset, setEditingDataset] = useState<SentimentDataset | null>(null);
  const [newPosKeyword, setNewPosKeyword] = useState('');
  const [newNegKeyword, setNewNegKeyword] = useState('');
  const [newNeuKeyword, setNewNeuKeyword] = useState('');
  const [savingDataset, setSavingDataset] = useState(false);

  // Apify Feed state
  const [facebookPosts, setFacebookPosts] = useState<FacebookPostItem[]>([]);
  const [apifyDatasets, setApifyDatasets] = useState<ApifyDatasetMeta[]>([]);
  const [apifyRuns, setApifyRuns] = useState<ApifyRunMeta[]>([]);
  const [selectedApifyDataset, setSelectedApifyDataset] = useState<string>('all');
  const [loadingFbPosts, setLoadingFbPosts] = useState(false);
  const [runningApify, setRunningApify] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [activeRunStatus, setActiveRunStatus] = useState<string | null>(null);
  const [apifyConfigured, setApifyConfigured] = useState<boolean>(false);
  const [apifyConfigChecked, setApifyConfigChecked] = useState<boolean>(false);
  const [apifyStatusMsg, setApifyStatusMsg] = useState<string | null>(null);
  const [apifyActorId, setApifyActorId] = useState<string>('apify~facebook-search-scraper');
  const [apifyMode, setApifyMode] = useState<'search' | 'page'>('search');
  const [apifySearchTerm, setApifySearchTerm] = useState('Mansaka');
  const [apifyPageUrl, setApifyPageUrl] = useState('');
  const [apifyLimit, setApifyLimit] = useState<number | 'all'>(50);
  const [feedSearchQuery, setFeedSearchQuery] = useState('');
  const [feedCategoryFilter, setFeedCategoryFilter] = useState<'all' | 'Mansaka' | 'Mixed Mansaka' | 'Not Mansaka'>('all');
  const [feedSortBy, setFeedSortBy] = useState<'newest' | 'category' | 'engagement' | 'oldest'>('newest');
  const [visibleFeedCount, setVisibleFeedCount] = useState(50);
  const [analyzingPostId, setAnalyzingPostId] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const successTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);
  const apifyLoadedRef = useRef(false);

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
      if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
      if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
    };
  }, []);

  // Real-time listener for sentiment_logs
  useEffect(() => {
    setLoadingLogs(true);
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
        setLoadingLogs(false);
      },
      () => {
        if (!isMountedRef.current) return;
        setLoadingLogs(false);
      }
    );
    return () => unsub();
  }, []);

  // Fetch datasets
  useEffect(() => {
    fetchSentimentDatasets()
      .then((res) => {
        if (!isMountedRef.current) return;
        setDatasets(res);
        if (res.length > 0) {
          const active = res.find((d) => d.datasetId === selectedDatasetId) ?? res[0];
          setSelectedDatasetId(active.datasetId);
          setEditingDataset(cloneSentimentDataset(active));
        }
      })
      .catch(() => {});
  }, [selectedDatasetId]);

  const activeClassifierDataset = useMemo(
    () => datasets.find((d) => d.isActive) ?? editingDataset ?? datasets[0],
    [datasets, editingDataset]
  );

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (sentimentFilter !== 'all' && log.detectedSentiment !== sentimentFilter) return false;
      if (languageFilter !== 'all' && log.languageClassification !== languageFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (log.text ?? '').toLowerCase().includes(q) || (log.userEmail ?? '').toLowerCase().includes(q);
      }
      return true;
    });
  }, [logs, sentimentFilter, languageFilter, searchQuery]);

  const totalLogPages = Math.max(1, Math.ceil(filteredLogs.length / LOGS_PAGE_SIZE));
  const safeLogsPage = Math.min(logsPage, totalLogPages);
  const paginatedLogs = useMemo(() => {
    const start = (safeLogsPage - 1) * LOGS_PAGE_SIZE;
    return filteredLogs.slice(start, start + LOGS_PAGE_SIZE);
  }, [filteredLogs, safeLogsPage]);

  const handleExportCsv = () => {
    const headers = ['ID', 'Timestamp', 'User', 'Sentiment', 'Confidence', 'Language', 'Model', 'Text'];
    const rows = filteredLogs.map((l) => [
      l.id,
      l.createdAt ?? '',
      l.userEmail ?? '',
      l.detectedSentiment ?? '',
      String(l.confidenceScore ?? ''),
      l.languageClassification ?? '',
      l.modelUsed ?? '',
      `"${(l.text ?? '').replace(/"/g, '""')}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `lumad_sentiment_logs_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSaveDatasetChanges = async () => {
    if (!editingDataset) return;
    setSavingDataset(true);
    try {
      await saveSentimentDataset(editingDataset);
      showTempSuccess('Dataset saved successfully to Firestore!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save dataset.');
    } finally {
      setSavingDataset(false);
    }
  };

  // Apify feed loading
  const loadCachedApifyFeed = async (modeOverride?: 'search' | 'page', datasetOverride?: string) => {
    if (!apifyEnabled) return;
    const mode = modeOverride ?? apifyMode;
    const datasetId = datasetOverride ?? selectedApifyDataset;
    setLoadingFbPosts(true);
    setError(null);
    try {
      const [feedRes, datasetsRes] = await Promise.all([
        fetchCachedApifyPosts(mode, datasetId),
        fetchApifyDatasets().catch(() => ({ configured: true, datasets: [], runs: [] })),
      ]);
      if (!isMountedRef.current) return;
      setApifyConfigured(feedRes.configured);
      setApifyConfigChecked(true);
      setApifyActorId(feedRes.actorId);
      setFacebookPosts(feedRes.posts);
      setApifyDatasets(datasetsRes.datasets);
      setApifyRuns(datasetsRes.runs);
      setVisibleFeedCount(50);
      setApifyStatusMsg(feedRes.message ?? null);
    } catch (err) {
      if (!isMountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load Apify datasets.');
    } finally {
      if (isMountedRef.current) setLoadingFbPosts(false);
    }
  };

  const handleRunApifyScraper = async () => {
    if (!apifyEnabled) return;
    setRunningApify(true);
    setError(null);
    try {
      const tokenCheck = await validateApifyApiToken();
      if (!isMountedRef.current) return;
      if (!tokenCheck.valid) {
        setError(tokenCheck.reason || 'Apify API token validation failed.');
        setRunningApify(false);
        return;
      }
      const startRes = await startApifyFacebookRun(
        apifyMode === 'page'
          ? { pageUrl: apifyPageUrl.trim(), resultsLimit: apifyLimit }
          : { searchTerm: apifySearchTerm.trim() || 'Mansaka', resultsLimit: apifyLimit }
      );
      if (!isMountedRef.current) return;
      setActiveRunId(startRes.runId);
      setActiveRunStatus(startRes.status);

      const pollLoop = async (runId: string) => {
        try {
          const statusRes = await pollApifyRun(runId);
          if (!isMountedRef.current) return;
          setActiveRunStatus(statusRes.status);
          if (statusRes.status === 'READY' || statusRes.status === 'RUNNING') {
            pollTimerRef.current = window.setTimeout(() => void pollLoop(runId), 2500);
            return;
          }
          if (statusRes.status === 'SUCCEEDED') {
            setFacebookPosts(statusRes.posts ?? []);
            showTempSuccess(`Apify run completed with ${statusRes.posts?.length ?? 0} posts.`);
          }
        } catch (pollErr) {
          setError(pollErr instanceof Error ? pollErr.message : 'Failed checking run status.');
        } finally {
          if (isMountedRef.current) {
            setRunningApify(false);
            setActiveRunId(null);
          }
        }
      };
      pollTimerRef.current = window.setTimeout(() => void pollLoop(startRes.runId), 2500);
    } catch (err) {
      if (!isMountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed starting Apify scraper.');
      setRunningApify(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'feed' && !apifyLoadedRef.current) {
      apifyLoadedRef.current = true;
      void loadCachedApifyFeed();
    }
  }, [activeTab]);

  const classifiedFacebookPosts = useMemo(() => {
    return facebookPosts.map((post) => {
      const langCheck = classifyLanguage(post.message, activeClassifierDataset);
      const category: 'Mansaka' | 'Mixed Mansaka' | 'Not Mansaka' = langCheck.isAccepted
        ? langCheck.language === 'Mixed Mansaka'
          ? 'Mixed Mansaka'
          : 'Mansaka'
        : 'Not Mansaka';
      return { post, langCheck, category };
    });
  }, [facebookPosts, activeClassifierDataset]);

  const loggedPostSignatures = useMemo(() => {
    const set = new Set<string>();
    for (const log of logs) {
      const txt = log.text ?? '';
      const author = log.userEmail ?? '';
      if (txt && author) set.add(makePostLogSignature(author, txt));
    }
    return set;
  }, [logs]);

  const handleAnalyzeFacebookPost = async (post: FacebookPostItem) => {
    const sig = makePostLogSignature(post.author, post.message);
    if (loggedPostSignatures.has(sig)) {
      showTempSuccess(`Post by "${post.author}" is already logged.`);
      return;
    }
    setAnalyzingPostId(post.id);
    try {
      const langCheck = classifyLanguage(post.message, activeClassifierDataset);
      if (!langCheck.isAccepted) {
        setError(`Post rejected: No Mansaka words detected.`);
        return;
      }
      const { detected, confidence } = classifySentimentText(post.message, activeClassifierDataset, sentimentModel);
      await logSentimentResult({
        text: post.message,
        inputText: post.message,
        detectedSentiment: detected,
        confidenceScore: confidence,
        languageClassification: langCheck.language,
        modelUsed: `apify-facebook-${sentimentModel}`,
        userEmail: post.author,
      });
      showTempSuccess(`Analyzed post by "${post.author}" as ${detected.toUpperCase()}!`);
      onAuditEvent?.({
        summary: `Analyzed community post by ${post.author} as ${detected.toUpperCase()}`,
        status: 'success',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze post.');
    } finally {
      setAnalyzingPostId(null);
    }
  };

  const filteredFacebookPosts = useMemo(() => {
    const q = feedSearchQuery.trim().toLowerCase();
    return classifiedFacebookPosts.filter(({ post, category }) => {
      if (feedCategoryFilter !== 'all' && category !== feedCategoryFilter) return false;
      if (!q) return true;
      return post.author.toLowerCase().includes(q) || post.message.toLowerCase().includes(q);
    });
  }, [classifiedFacebookPosts, feedCategoryFilter, feedSearchQuery]);

  const visibleFacebookPosts = useMemo(
    () => filteredFacebookPosts.slice(0, visibleFeedCount),
    [filteredFacebookPosts, visibleFeedCount]
  );

  return (
    <div className="space-y-6">
      {/* Sub-navigation tabs */}
      <div className="flex border-b border-cream-border">
        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`px-5 py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'logs' ? 'border-forest-700 text-forest-900' : 'border-transparent text-cream-text2 hover:text-cream-text'
          }`}
        >
          Live Sentiment Logs ({logs.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('keywords')}
          className={`px-5 py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'keywords' ? 'border-forest-700 text-forest-900' : 'border-transparent text-cream-text2 hover:text-cream-text'
          }`}
        >
          Bulk Keywords & Dictionaries
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('feed')}
          className={`px-5 py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'feed' ? 'border-forest-700 text-forest-900' : 'border-transparent text-cream-text2 hover:text-cream-text'
          }`}
        >
          Apify Community Feed
        </button>
      </div>

      {successMessage && (
        <div className="rounded-[14px] bg-semantic-green/10 border border-semantic-green/30 p-4 text-xs font-bold text-semantic-green-dark">
          {successMessage}
        </div>
      )}

      {error && (
        <div className="rounded-[14px] bg-semantic-red/10 border border-semantic-red/30 p-4 text-xs font-bold text-semantic-red-dark">
          {error}
        </div>
      )}

      {activeTab === 'logs' && (
        <div className="brand-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h3 className="font-display text-base font-bold text-cream-text">Real-Time Learner Sentiment Stream</h3>
            <button
              type="button"
              onClick={handleExportCsv}
              className="brand-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold"
            >
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cream-text3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search logs by text or user email..."
                className="brand-input w-full py-2 pl-8 pr-3 text-xs"
              />
            </div>
            <select
              value={sentimentFilter}
              onChange={(e) => setSentimentFilter(e.target.value)}
              className="brand-input px-3 py-2 text-xs font-semibold"
            >
              <option value="all">All Sentiments</option>
              <option value="positive">Positive</option>
              <option value="neutral">Neutral</option>
              <option value="negative">Negative</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-cream-border text-cream-text2 uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Text Sample</th>
                  <th className="py-3 px-4">Sentiment</th>
                  <th className="py-3 px-4">Confidence</th>
                  <th className="py-3 px-4">Language</th>
                  <th className="py-3 px-4">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-border">
                {paginatedLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-cream-text2">
                      No sentiment logs found matching filters.
                    </td>
                  </tr>
                ) : (
                  paginatedLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-cream-tint/40 transition-colors">
                      <td className="py-3 px-4 font-semibold text-cream-text">{log.userEmail}</td>
                      <td className="py-3 px-4 text-cream-text max-w-xs truncate">"{log.text}"</td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            log.detectedSentiment === 'positive'
                              ? 'bg-semantic-green/20 text-semantic-green-dark'
                              : log.detectedSentiment === 'negative'
                              ? 'bg-semantic-red/20 text-semantic-red-dark'
                              : 'bg-gold-500/20 text-gold-900'
                          }`}
                        >
                          {log.detectedSentiment}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">{Math.round((log.confidenceScore ?? 0) * 100)}%</td>
                      <td className="py-3 px-4 text-cream-text2">{log.languageClassification}</td>
                      <td className="py-3 px-4 text-cream-text3">
                        {log.createdAt ? new Date(log.createdAt).toLocaleString() : ''}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            currentPage={safeLogsPage}
            totalPages={totalLogPages}
            onPageChange={setLogsPage}
            pageSize={LOGS_PAGE_SIZE}
            totalItems={filteredLogs.length}
          />
        </div>
      )}

      {activeTab === 'keywords' && editingDataset && (
        <div className="brand-card p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-4">
            <div>
              <h3 className="font-display text-lg font-bold text-cream-text">{editingDataset.name}</h3>
              <p className="text-xs text-cream-text2">{editingDataset.description}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleSaveDatasetChanges()}
              disabled={savingDataset}
              className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-bold"
            >
              <Save className="h-4 w-4" />
              <span>{savingDataset ? 'Saving...' : 'Save to Firestore'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-[16px] border border-semantic-green/30 bg-semantic-green/5 p-4 space-y-3">
              <h4 className="font-display text-sm font-bold text-semantic-green-dark">
                Positive Keywords ({editingDataset.keywordsPositive?.length ?? 0})
              </h4>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newPosKeyword}
                  onChange={(e) => setNewPosKeyword(e.target.value)}
                  placeholder="Add positive keyword..."
                  className="brand-input flex-1 px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newPosKeyword.trim()) return;
                    setEditingDataset({
                      ...editingDataset,
                      keywordsPositive: [...(editingDataset.keywordsPositive || []), newPosKeyword.trim().toLowerCase()],
                    });
                    setNewPosKeyword('');
                  }}
                  className="brand-btn-primary px-3 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
                {(editingDataset.keywordsPositive || []).map((kw, idx) => (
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

            <div className="rounded-[16px] border border-semantic-red/30 bg-semantic-red/5 p-4 space-y-3">
              <h4 className="font-display text-sm font-bold text-semantic-red-dark">
                Negative Keywords ({editingDataset.keywordsNegative?.length ?? 0})
              </h4>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newNegKeyword}
                  onChange={(e) => setNewNegKeyword(e.target.value)}
                  placeholder="Add negative keyword..."
                  className="brand-input flex-1 px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newNegKeyword.trim()) return;
                    setEditingDataset({
                      ...editingDataset,
                      keywordsNegative: [...(editingDataset.keywordsNegative || []), newNegKeyword.trim().toLowerCase()],
                    });
                    setNewNegKeyword('');
                  }}
                  className="brand-btn-primary px-3 py-1.5 text-xs bg-semantic-red text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
                {(editingDataset.keywordsNegative || []).map((kw, idx) => (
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

            <div className="rounded-[16px] border border-gold-500/30 bg-gold-500/5 p-4 space-y-3">
              <h4 className="font-display text-sm font-bold text-gold-800">
                Neutral Keywords ({editingDataset.keywordsNeutral?.length ?? 0})
              </h4>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newNeuKeyword}
                  onChange={(e) => setNewNeuKeyword(e.target.value)}
                  placeholder="Add neutral keyword..."
                  className="brand-input flex-1 px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newNeuKeyword.trim()) return;
                    setEditingDataset({
                      ...editingDataset,
                      keywordsNeutral: [...(editingDataset.keywordsNeutral || []), newNeuKeyword.trim().toLowerCase()],
                    });
                    setNewNeuKeyword('');
                  }}
                  className="brand-btn-primary px-3 py-1.5 text-xs bg-gold-600"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
                {(editingDataset.keywordsNeutral || []).map((kw, idx) => (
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

      {activeTab === 'feed' && (
        <div className="brand-card p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-4">
            <div>
              <h3 className="font-display text-lg font-bold text-cream-text flex items-center gap-2">
                <Globe className="h-5 w-5 text-forest-600" />
                <span>Mansaka Community Feed (Apify Actor)</span>
              </h3>
              <p className="text-xs text-cream-text2">
                Load Apify datasets or run <code className="font-mono">{apifyActorId}</code>, evaluate sentiment, and log to Firestore.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadCachedApifyFeed()}
                disabled={loadingFbPosts || runningApify}
                className="brand-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingFbPosts ? 'animate-spin' : ''}`} />
                <span>Fetch Datasets</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRunApifyScraper()}
                disabled={runningApify}
                className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-bold"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${runningApify ? 'animate-spin' : ''}`} />
                <span>{runningApify ? `Running (${activeRunStatus ?? 'STARTING'})...` : 'Run Scraper'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {visibleFacebookPosts.length === 0 ? (
              loadingFbPosts && !runningApify ? (
                <FeedCardSkeleton count={3} />
              ) : (
                <div className="p-12 text-center text-sm text-cream-text2">
                  {runningApify ? 'Running Apify Facebook scraper...' : 'No scraped posts loaded yet. Click "Run Scraper" to fetch live posts.'}
                </div>
              )
            ) : (
              visibleFacebookPosts.map(({ post, category }, idx) => (
                <div key={`${post.id}_${idx}`} className="rounded-[18px] border border-cream-border bg-cream-surface p-5 space-y-3 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-forest-500/10 font-bold text-forest-700 text-xs">
                        {post.author.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <h4 className="text-xs font-bold text-cream-text">{post.author}</h4>
                        <span className="text-[11px] text-cream-text3">{new Date(post.created_time).toLocaleString()}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`inline-flex items-center rounded-[10px] px-2.5 py-0.5 text-[10px] font-bold ${
                        category === 'Mansaka' ? 'bg-forest-500/15 text-forest-800' : category === 'Mixed Mansaka' ? 'bg-gold-500/15 text-gold-800' : 'bg-semantic-red/10 text-semantic-red-dark'
                      }`}>
                        {category}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleAnalyzeFacebookPost(post)}
                        disabled={analyzingPostId === post.id}
                        className="brand-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
                      >
                        <span>{analyzingPostId === post.id ? 'Analyzing...' : 'Analyze & Log'}</span>
                      </button>
                    </div>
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
