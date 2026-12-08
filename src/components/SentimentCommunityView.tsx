import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CheckSquare,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Globe,
  Plus,
  RefreshCw,
  Save,
  Search,
  Smile,
  Sparkles,
  Square,
  Trash2,
  Upload,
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
import { SentimentBulkKeywordModal } from './SentimentBulkKeywordModal';
import {
  parseKeywordTokens,
  makePostLogSignature,
  cloneSentimentDataset,
  parseFullDictionaryFile,
} from '../lib/sentimentHelpers';
import { toCsvRow } from '../lib/csvExport';
import { FeedCardSkeleton } from './SkeletonLoaders';

interface SentimentCommunityViewProps {
  apifyEnabled?: boolean;
  sentimentModel?: SentimentAnalysisModel;
  onNavigate?: (section: NavSection) => void;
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
  onNavigate,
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
  const [highlightKeywordsEnabled, setHighlightKeywordsEnabled] = useState(true);
  const [logsPage, setLogsPage] = useState(1);

  // Dataset editing state
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('mansaka_sentiment_v1');
  const [editingDataset, setEditingDataset] = useState<SentimentDataset | null>(null);
  const [newPosKeyword, setNewPosKeyword] = useState('');
  const [newNegKeyword, setNewNegKeyword] = useState('');
  const [newNeuKeyword, setNewNeuKeyword] = useState('');
  const [savingDataset, setSavingDataset] = useState(false);

  // Bulk Modal state
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkModalCategory, setBulkModalCategory] = useState<'positive' | 'negative' | 'neutral'>('positive');
  const [bulkModalText, setBulkModalText] = useState('');
  const [bulkModalMode, setBulkModalMode] = useState<'append' | 'replace'>('append');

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
  const [apifyActorId, setApifyActorId] = useState<string>('apify~facebook-search-scraper');
  const [apifyMode, setApifyMode] = useState<'search' | 'page'>('search');
  const [apifySearchTerm, setApifySearchTerm] = useState('Mansaka');
  const [apifyPageUrl, setApifyPageUrl] = useState('');
  const [apifyLimit, setApifyLimit] = useState<number | 'all'>(50);
  const [feedSearchQuery, setFeedSearchQuery] = useState('');
  const [feedCategoryFilter, setFeedCategoryFilter] = useState<'all' | 'Mansaka' | 'Mixed Mansaka' | 'Not Mansaka'>('all');
  const [visibleFeedCount, setVisibleFeedCount] = useState(50);
  const [analyzingPostId, setAnalyzingPostId] = useState<string | null>(null);
  const [selectedFeedPostIds, setSelectedFeedPostIds] = useState<Set<string>>(new Set());
  const [batchAnalyzing, setBatchAnalyzing] = useState(false);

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
      .catch((err) => {
        if (!isMountedRef.current) return;
        setError(
          err instanceof Error
            ? `Failed to load classifier datasets: ${err.message}`
            : 'Failed to load classifier datasets.'
        );
      });
  }, [selectedDatasetId]);

  const activeClassifierDataset = useMemo(
    () => datasets.find((d) => d.isActive) ?? editingDataset ?? datasets[0],
    [datasets, editingDataset]
  );

  // Keyword highlighting map
  const keywordMap = useMemo(() => {
    const map = new Map<string, 'positive' | 'negative' | 'neutral'>();
    if (!activeClassifierDataset) return map;
    for (const kw of activeClassifierDataset.keywordsPositive || []) {
      if (kw) map.set(kw.toLowerCase(), 'positive');
    }
    for (const kw of activeClassifierDataset.keywordsNegative || []) {
      if (kw) map.set(kw.toLowerCase(), 'negative');
    }
    for (const kw of activeClassifierDataset.keywordsNeutral || []) {
      if (kw) map.set(kw.toLowerCase(), 'neutral');
    }
    return map;
  }, [activeClassifierDataset]);

  const renderHighlightedText = (text: string) => {
    if (!highlightKeywordsEnabled || keywordMap.size === 0) {
      return `"${text}"`;
    }
    const tokens = text.split(/(\s+|[.,!?;:()]+)/);
    return (
      <span>
        "
        {tokens.map((token, i) => {
          const clean = token.toLowerCase().trim();
          const category = keywordMap.get(clean);
          if (category === 'positive') {
            return (
              <mark
                key={i}
                className="bg-semantic-green/25 text-semantic-green-dark px-1 py-0.5 rounded font-semibold"
                title={`Positive token: ${token}`}
              >
                {token}
              </mark>
            );
          }
          if (category === 'negative') {
            return (
              <mark
                key={i}
                className="bg-semantic-red/25 text-semantic-red-dark px-1 py-0.5 rounded font-semibold"
                title={`Negative token: ${token}`}
              >
                {token}
              </mark>
            );
          }
          if (category === 'neutral') {
            return (
              <mark
                key={i}
                className="bg-gold-500/25 text-gold-900 px-1 py-0.5 rounded font-semibold"
                title={`Neutral token: ${token}`}
              >
                {token}
              </mark>
            );
          }
          return <span key={i}>{token}</span>;
        })}
        "
      </span>
    );
  };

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
    const lines = [
      'ID,Timestamp,User,Sentiment,Confidence,Language,Model,Text',
      ...filteredLogs.map((l) =>
        toCsvRow([
          l.id,
          l.createdAt ?? '',
          l.userEmail ?? '',
          l.detectedSentiment ?? '',
          String(l.confidenceScore ?? ''),
          l.languageClassification ?? '',
          l.modelUsed ?? '',
          l.text ?? '',
        ])
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `lumad_sentiment_logs_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSaveDatasetChanges = async () => {
    if (!editingDataset) return;
    setSavingDataset(true);
    try {
      await saveSentimentDataset(editingDataset);
      showTempSuccess('Dataset saved successfully to Firestore!');
      onAuditEvent?.({
        summary: `Updated sentiment keyword dataset: ${editingDataset.name}`,
        status: 'success',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save dataset.');
    } finally {
      setSavingDataset(false);
    }
  };

  const handleDownloadCategoryTemplate = (cat: 'positive' | 'negative' | 'neutral') => {
    const sampleWords =
      cat === 'positive'
        ? ['madayaw', 'malipayon', 'mabansag', 'marayaw', 'maabtik']
        : cat === 'negative'
        ? ['masamok', 'marat', 'mapait', 'masulub-on', 'mabudlay']
        : ['adlaw', 'panimalay', 'suba', 'lungsod', 'eskwelahan'];
    const csv = `keyword\n${sampleWords.join('\n')}\n`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mansaka_${cat}_keywords_template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportDictionary = () => {
    if (!editingDataset) return;
    const json = JSON.stringify(editingDataset, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${editingDataset.datasetId}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFullDictionaryImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingDataset) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const raw = String(ev.target?.result ?? '');
      const parsed = parseFullDictionaryFile(raw);
      if (parsed) {
        setEditingDataset({
          ...editingDataset,
          name: parsed.name || editingDataset.name,
          description: parsed.description || editingDataset.description,
          keywordsPositive: parsed.positive?.length ? parsed.positive : editingDataset.keywordsPositive,
          keywordsNegative: parsed.negative?.length ? parsed.negative : editingDataset.keywordsNegative,
          keywordsNeutral: parsed.neutral?.length ? parsed.neutral : editingDataset.keywordsNeutral,
        });
        showTempSuccess('Imported dictionary schema successfully!');
      } else {
        setError('Could not parse dictionary file. Use valid JSON or 2-column CSV.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleApplyBulkKeywords = () => {
    if (!editingDataset) return;
    const parsed = parseKeywordTokens(bulkModalText, bulkModalCategory);
    if (parsed.length === 0) return;
    const key =
      bulkModalCategory === 'positive'
        ? 'keywordsPositive'
        : bulkModalCategory === 'negative'
        ? 'keywordsNegative'
        : 'keywordsNeutral';
    const existing = editingDataset[key] || [];
    const nextList = bulkModalMode === 'replace' ? parsed : Array.from(new Set([...existing, ...parsed]));
    setEditingDataset({ ...editingDataset, [key]: nextList });
    setBulkModalOpen(false);
    setBulkModalText('');
    showTempSuccess(`Updated ${bulkModalCategory} keywords (${parsed.length} tokens).`);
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
      setApifyActorId(feedRes.actorId);
      setFacebookPosts(feedRes.posts);
      setApifyDatasets(datasetsRes.datasets);
      setApifyRuns(datasetsRes.runs);
      setVisibleFeedCount(50);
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

  const toggleSelectPost = (postId: string) => {
    const next = new Set(selectedFeedPostIds);
    if (next.has(postId)) next.delete(postId);
    else next.add(postId);
    setSelectedFeedPostIds(next);
  };

  const handleSelectAllMansaka = () => {
    const next = new Set<string>();
    for (const { post, category } of filteredFacebookPosts) {
      if (category !== 'Not Mansaka' && !loggedPostSignatures.has(makePostLogSignature(post.author, post.message))) {
        next.add(post.id);
      }
    }
    setSelectedFeedPostIds(next);
  };

  const handleBatchAnalyzeSelected = async () => {
    if (selectedFeedPostIds.size === 0) return;
    setBatchAnalyzing(true);
    let successCount = 0;
    try {
      const toAnalyze = filteredFacebookPosts.filter(({ post }) => selectedFeedPostIds.has(post.id));
      for (const { post, langCheck } of toAnalyze) {
        if (!langCheck.isAccepted) continue;
        const sig = makePostLogSignature(post.author, post.message);
        if (loggedPostSignatures.has(sig)) continue;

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
        successCount++;
      }
      setSelectedFeedPostIds(new Set());
      showTempSuccess(`Batch analyzed and logged ${successCount} community posts!`);
      onAuditEvent?.({
        summary: `Batch analyzed and logged ${successCount} community posts`,
        status: 'success',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error during batch analysis.');
    } finally {
      setBatchAnalyzing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Cross-Navigation Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-4">
        <div>
          <h2 className="font-display text-xl font-bold text-cream-text">Sentiment Data, Logs &amp; Feed</h2>
          <p className="text-xs text-cream-text2">
            Inspect real-time telemetry logs with keyword highlights, curate dictionaries, and run batch analysis on community posts.
          </p>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('sentiment_dashboard')}
            className="brand-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Sentiment Analytics</span>
          </button>
        )}
      </div>

      {/* Sub-navigation tabs */}
      <div
        role="tablist"
        aria-label="Sentiment logs, dictionaries, and feed views"
        className="flex max-w-full overflow-x-auto border-b border-cream-border"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'logs'}
          onClick={() => setActiveTab('logs')}
          className={`shrink-0 whitespace-nowrap px-5 py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'logs'
              ? 'border-forest-700 text-forest-900 dark:border-gold-400 dark:text-gold-300'
              : 'border-transparent text-cream-text2 hover:text-cream-text'
          }`}
        >
          Live Sentiment Logs ({logs.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'keywords'}
          onClick={() => setActiveTab('keywords')}
          className={`shrink-0 whitespace-nowrap px-5 py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'keywords'
              ? 'border-forest-700 text-forest-900 dark:border-gold-400 dark:text-gold-300'
              : 'border-transparent text-cream-text2 hover:text-cream-text'
          }`}
        >
          Bulk Keywords &amp; Dictionaries
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'feed'}
          onClick={() => setActiveTab('feed')}
          className={`shrink-0 whitespace-nowrap px-5 py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'feed'
              ? 'border-forest-700 text-forest-900 dark:border-gold-400 dark:text-gold-300'
              : 'border-transparent text-cream-text2 hover:text-cream-text'
          }`}
        >
          Apify Community Feed ({facebookPosts.length})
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
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setHighlightKeywordsEnabled(!highlightKeywordsEnabled)}
                className={`inline-flex items-center gap-1.5 rounded-[12px] border px-3 py-1.5 text-xs font-bold transition-colors ${
                  highlightKeywordsEnabled
                    ? 'border-forest-600 bg-forest-600/10 text-forest-800'
                    : 'border-cream-border bg-cream-surface text-cream-text2'
                }`}
                title="Toggle highlighted matched dictionary tokens"
              >
                {highlightKeywordsEnabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                <span>{highlightKeywordsEnabled ? 'Highlights On' : 'Highlights Off'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="brand-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold"
              >
                <Download className="h-4 w-4" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cream-text3" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setLogsPage(1);
                }}
                placeholder="Search logs by text or user email..."
                aria-label="Search sentiment logs by text or user email"
                className="brand-input w-full py-2 pl-8 pr-3 text-xs"
              />
            </div>
            <select
              value={sentimentFilter}
              onChange={(e) => {
                setSentimentFilter(e.target.value);
                setLogsPage(1);
              }}
              aria-label="Filter logs by sentiment"
              className="brand-input px-3 py-2 text-xs font-semibold"
            >
              <option value="all">All Sentiments</option>
              <option value="positive">Positive</option>
              <option value="neutral">Neutral</option>
              <option value="negative">Negative</option>
            </select>
            <select
              value={languageFilter}
              onChange={(e) => {
                setLanguageFilter(e.target.value);
                setLogsPage(1);
              }}
              aria-label="Filter logs by language classification"
              className="brand-input px-3 py-2 text-xs font-semibold"
            >
              <option value="all">All Languages</option>
              <option value="Mansaka">Pure Mansaka</option>
              <option value="Mixed Mansaka">Mixed Mansaka</option>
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
                      {loadingLogs ? 'Loading sentiment logs...' : 'No sentiment logs found matching filters.'}
                    </td>
                  </tr>
                ) : (
                  paginatedLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-cream-tint/40 transition-colors">
                      <td className="py-3 px-4 font-semibold text-cream-text">{log.userEmail}</td>
                      <td className="py-3 px-4 text-cream-text max-w-sm">
                        {renderHighlightedText(log.text || '')}
                      </td>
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
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="import-dict-file"
                className="brand-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-semibold"
                title="Import dictionary JSON or 2-column CSV"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import Dict</span>
                <input
                  id="import-dict-file"
                  type="file"
                  accept=".json,.csv,.txt"
                  onChange={handleFullDictionaryImport}
                  className="sr-only"
                />
              </label>
              <button
                type="button"
                onClick={handleExportDictionary}
                className="brand-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export JSON</span>
              </button>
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
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Positive */}
            <div className="rounded-[16px] border border-semantic-green/30 bg-semantic-green/5 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-display text-sm font-bold text-semantic-green-dark">
                  Positive ({editingDataset.keywordsPositive?.length ?? 0})
                </h4>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleDownloadCategoryTemplate('positive')}
                    className="p-1 hover:text-forest-900"
                    title="Download template"
                    aria-label="Download positive keywords template CSV"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkModalCategory('positive');
                      setBulkModalMode('append');
                      setBulkModalText('');
                      setBulkModalOpen(true);
                    }}
                    className="p-1 hover:text-forest-900"
                    title="Bulk paste"
                    aria-label="Bulk paste positive keywords"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newPosKeyword}
                  onChange={(e) => setNewPosKeyword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newPosKeyword.trim()) {
                      e.preventDefault();
                      setEditingDataset({
                        ...editingDataset,
                        keywordsPositive: [...(editingDataset.keywordsPositive || []), newPosKeyword.trim().toLowerCase()],
                      });
                      setNewPosKeyword('');
                    }
                  }}
                  placeholder="Add positive keyword..."
                  aria-label="Add positive keyword"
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
                  aria-label="Add positive keyword"
                  className="brand-btn-primary px-3 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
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
                      aria-label={`Remove positive keyword ${kw}`}
                      className="hover:text-semantic-red-dark"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            {/* Negative */}
            <div className="rounded-[16px] border border-semantic-red/30 bg-semantic-red/5 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-display text-sm font-bold text-semantic-red-dark">
                  Negative ({editingDataset.keywordsNegative?.length ?? 0})
                </h4>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleDownloadCategoryTemplate('negative')}
                    className="p-1 hover:text-semantic-red-dark"
                    title="Download template"
                    aria-label="Download negative keywords template CSV"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkModalCategory('negative');
                      setBulkModalMode('append');
                      setBulkModalText('');
                      setBulkModalOpen(true);
                    }}
                    className="p-1 hover:text-semantic-red-dark"
                    title="Bulk paste"
                    aria-label="Bulk paste negative keywords"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newNegKeyword}
                  onChange={(e) => setNewNegKeyword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newNegKeyword.trim()) {
                      e.preventDefault();
                      setEditingDataset({
                        ...editingDataset,
                        keywordsNegative: [...(editingDataset.keywordsNegative || []), newNegKeyword.trim().toLowerCase()],
                      });
                      setNewNegKeyword('');
                    }
                  }}
                  placeholder="Add negative keyword..."
                  aria-label="Add negative keyword"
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
                  aria-label="Add negative keyword"
                  className="brand-btn-danger px-3 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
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
                      aria-label={`Remove negative keyword ${kw}`}
                      className="hover:text-forest-900"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            {/* Neutral */}
            <div className="rounded-[16px] border border-gold-500/30 bg-gold-500/5 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-display text-sm font-bold text-gold-800">
                  Neutral ({editingDataset.keywordsNeutral?.length ?? 0})
                </h4>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleDownloadCategoryTemplate('neutral')}
                    className="p-1 hover:text-gold-900"
                    title="Download template"
                    aria-label="Download neutral keywords template CSV"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkModalCategory('neutral');
                      setBulkModalMode('append');
                      setBulkModalText('');
                      setBulkModalOpen(true);
                    }}
                    className="p-1 hover:text-gold-900"
                    title="Bulk paste"
                    aria-label="Bulk paste neutral keywords"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newNeuKeyword}
                  onChange={(e) => setNewNeuKeyword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newNeuKeyword.trim()) {
                      e.preventDefault();
                      setEditingDataset({
                        ...editingDataset,
                        keywordsNeutral: [...(editingDataset.keywordsNeutral || []), newNeuKeyword.trim().toLowerCase()],
                      });
                      setNewNeuKeyword('');
                    }
                  }}
                  placeholder="Add neutral keyword..."
                  aria-label="Add neutral keyword"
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
                  aria-label="Add neutral keyword"
                  className="brand-btn-gold px-3 py-1.5 text-xs text-forest-900"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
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
                      aria-label={`Remove neutral keyword ${kw}`}
                      className="hover:text-semantic-red-dark"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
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
            <div className="flex flex-wrap items-center gap-2">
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
                disabled={runningApify || !apifyEnabled}
                className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-bold disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${runningApify ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{runningApify ? `Running (${activeRunStatus ?? 'STARTING'})...` : 'Run Scraper'}</span>
              </button>
              {runningApify && activeRunId && (
                <button
                  type="button"
                  onClick={() => {
                    void abortApifyRun(activeRunId);
                    setRunningApify(false);
                    setActiveRunId(null);
                  }}
                  className="brand-btn-danger inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold"
                >
                  Abort
                </button>
              )}
            </div>
          </div>

          {/* Scraper & Feed Filter Controls */}
          <div className="grid grid-cols-1 gap-3 rounded-[14px] border border-cream-border bg-cream-tint/40 p-4 md:grid-cols-12">
            <div className="md:col-span-3">
              <label htmlFor="apify-mode-select" className="block text-[11px] font-bold text-cream-text2 mb-1">
                Scraper Mode
              </label>
              <select
                id="apify-mode-select"
                value={apifyMode}
                onChange={(e) => setApifyMode(e.target.value as 'search' | 'page')}
                className="brand-input w-full px-3 py-1.5 text-xs font-semibold"
              >
                <option value="search">Facebook Search</option>
                <option value="page">Facebook Page URL</option>
              </select>
            </div>
            <div className="md:col-span-5">
              <label htmlFor="apify-query-input" className="block text-[11px] font-bold text-cream-text2 mb-1">
                {apifyMode === 'search' ? 'Search Query' : 'Facebook Page URL'}
              </label>
              {apifyMode === 'search' ? (
                <input
                  id="apify-query-input"
                  type="text"
                  value={apifySearchTerm}
                  onChange={(e) => setApifySearchTerm(e.target.value)}
                  placeholder="Mansaka"
                  className="brand-input w-full px-3 py-1.5 text-xs"
                />
              ) : (
                <input
                  id="apify-query-input"
                  type="url"
                  value={apifyPageUrl}
                  onChange={(e) => setApifyPageUrl(e.target.value)}
                  placeholder="https://www.facebook.com/..."
                  className="brand-input w-full px-3 py-1.5 text-xs"
                />
              )}
            </div>
            <div className="md:col-span-2">
              <label htmlFor="apify-limit-select" className="block text-[11px] font-bold text-cream-text2 mb-1">
                Max Posts
              </label>
              <select
                id="apify-limit-select"
                value={String(apifyLimit)}
                onChange={(e) => setApifyLimit(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                className="brand-input w-full px-3 py-1.5 text-xs font-semibold"
              >
                <option value="25">25</option>
                <option value="50">50</option>
                <option value="100">100</option>
                <option value="all">All</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="apify-dataset-select" className="block text-[11px] font-bold text-cream-text2 mb-1">
                Cached Dataset
              </label>
              <select
                id="apify-dataset-select"
                value={selectedApifyDataset}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedApifyDataset(val);
                  void loadCachedApifyFeed(apifyMode, val);
                }}
                className="brand-input w-full px-3 py-1.5 text-xs font-semibold"
              >
                <option value="all">Latest Run</option>
                {apifyDatasets.map((ds) => (
                  <option key={ds.id} value={ds.id}>
                    {ds.name || ds.id} ({ds.itemCount})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cream-text3" aria-hidden="true" />
              <input
                type="search"
                value={feedSearchQuery}
                onChange={(e) => {
                  setFeedSearchQuery(e.target.value);
                  setVisibleFeedCount(50);
                }}
                placeholder="Filter fetched posts by author or message..."
                aria-label="Filter community feed posts"
                className="brand-input w-full py-2 pl-8 pr-3 text-xs"
              />
            </div>
            <select
              value={feedCategoryFilter}
              onChange={(e) => {
                setFeedCategoryFilter(e.target.value as 'all' | 'Mansaka' | 'Mixed Mansaka' | 'Not Mansaka');
                setVisibleFeedCount(50);
              }}
              aria-label="Filter community posts by detected language"
              className="brand-input px-3 py-2 text-xs font-semibold"
            >
              <option value="all">All Categories ({classifiedFacebookPosts.length})</option>
              <option value="Mansaka">Pure Mansaka</option>
              <option value="Mixed Mansaka">Mixed Mansaka</option>
              <option value="Not Mansaka">Not Mansaka</option>
            </select>
          </div>

          {/* Batch Analysis Actions Bar */}
          {facebookPosts.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-cream-tint/60 p-3 rounded-[14px] border border-cream-border">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleSelectAllMansaka}
                  className="brand-btn-secondary px-3 py-1.5 text-xs font-bold flex items-center gap-1.5"
                >
                  <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Select All Eligible Mansaka</span>
                </button>
                <span className="text-xs font-bold text-cream-text2 tabular-nums">
                  {selectedFeedPostIds.size} post{selectedFeedPostIds.size === 1 ? '' : 's'} selected
                </span>
              </div>
              <button
                type="button"
                onClick={handleBatchAnalyzeSelected}
                disabled={selectedFeedPostIds.size === 0 || batchAnalyzing}
                className="brand-btn-primary px-4 py-1.5 text-xs font-bold flex items-center gap-2 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{batchAnalyzing ? 'Analyzing Batch...' : `Batch Analyze (${selectedFeedPostIds.size})`}</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4">
            {visibleFacebookPosts.length === 0 ? (
              loadingFbPosts && !runningApify ? (
                <FeedCardSkeleton count={3} />
              ) : (
                <div className="p-12 text-center text-sm text-cream-text2">
                  {runningApify ? 'Running Apify Facebook scraper...' : 'No scraped posts match your filters yet. Click "Run Scraper" or "Fetch Datasets".'}
                </div>
              )
            ) : (
              visibleFacebookPosts.map(({ post, category }, idx) => {
                const isSelected = selectedFeedPostIds.has(post.id);
                const isAlreadyLogged = loggedPostSignatures.has(makePostLogSignature(post.author, post.message));

                return (
                  <div
                    key={`${post.id}_${idx}`}
                    className={`rounded-[18px] border bg-cream-surface p-5 space-y-3 shadow-xs transition-colors ${
                      isSelected ? 'border-forest-600 bg-forest-50/20' : 'border-cream-border'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        {!isAlreadyLogged && category !== 'Not Mansaka' && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectPost(post.id)}
                            className="h-4 w-4 rounded text-forest-600 focus:ring-forest-500"
                            aria-label={`Select post by ${post.author}`}
                          />
                        )}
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
                        {isAlreadyLogged ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-semantic-green-dark">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Logged
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleAnalyzeFacebookPost(post)}
                            disabled={analyzingPostId === post.id}
                            className="brand-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
                          >
                            <span>{analyzingPostId === post.id ? 'Analyzing...' : 'Analyze & Log'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-sm text-cream-text leading-relaxed bg-cream-tint/40 p-3.5 rounded-[12px]">
                      {renderHighlightedText(post.message)}
                    </p>
                  </div>
                );
              })
            )}
          </div>

          {filteredFacebookPosts.length > visibleFeedCount && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-cream-border bg-cream-tint/40 px-4 py-3 text-xs">
              <span className="font-semibold text-cream-text2 tabular-nums">
                Showing {visibleFacebookPosts.length} of {filteredFacebookPosts.length} posts
              </span>
              <button
                type="button"
                onClick={() => setVisibleFeedCount((prev) => prev + 50)}
                className="brand-btn-secondary px-4 py-1.5 text-xs font-bold"
              >
                Load 50 More Posts
              </button>
            </div>
          )}
        </div>
      )}

      {/* Bulk Keyword Paste / Load Modal */}
      <SentimentBulkKeywordModal
        open={bulkModalOpen}
        category={bulkModalCategory}
        onCategoryChange={setBulkModalCategory}
        mode={bulkModalMode}
        onModeChange={setBulkModalMode}
        text={bulkModalText}
        onTextChange={setBulkModalText}
        detectedCount={parseKeywordTokens(bulkModalText, bulkModalCategory).length}
        onDownloadTemplate={handleDownloadCategoryTemplate}
        onApply={handleApplyBulkKeywords}
        onClose={() => {
          setBulkModalOpen(false);
          setBulkModalText('');
        }}
      />
    </div>
  );
}
