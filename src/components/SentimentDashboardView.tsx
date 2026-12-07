import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart2,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  Database,
  Download,
  ExternalLink,
  FileText,
  Frown,
  Globe,
  KeyRound,
  Layers,
  Meh,
  Plus,
  RefreshCw,
  Save,
  Scale,
  Search,
  Settings,
  ShieldAlert,
  Sliders,
  Smile,
  Sparkles,
  Square,
  Target,
  Trash2,
  Upload,
  X,
  XCircle,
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
import { parseCsvMatrix } from '../lib/csvVocabulary';
import { FeedCardSkeleton, TableRowsSkeleton } from './SkeletonLoaders';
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
import {
  DEFAULT_MANSAKA_BENCHMARKS,
  calculateModelEvaluation,
  classifySentimentText,
  formatAlgorithmName,
  matchesAlgorithm,
  type ModelEvaluationResult,
  type ModelPerClassMetrics,
  type SentimentBenchmarkItem,
} from '../lib/sentimentEvaluation';

function makePostLogSignature(author: string, message: string): string {
  const normalizedMsg = message.trim().replace(/\s+/g, ' ').toLowerCase();
  return `${author.trim().toLowerCase()}::${normalizedMsg}`;
}

function cloneSentimentDataset(dataset: SentimentDataset): SentimentDataset {
  return {
    ...dataset,
    keywordsPositive: [...dataset.keywordsPositive],
    keywordsNegative: [...dataset.keywordsNegative],
    keywordsNeutral: [...dataset.keywordsNeutral],
  };
}

function parseKeywordTokens(
  rawText: string,
  targetCategory?: 'positive' | 'negative' | 'neutral'
): string[] {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(
            parsed
              .map((item) => String(item ?? '').trim().toLowerCase())
              .filter(Boolean)
          )
        );
      }
    } catch {
      // fallback to delimiter splitting
    }
  }

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      let candidateArray: unknown = null;
      if (targetCategory === 'positive') candidateArray = obj.keywordsPositive ?? obj.positive ?? obj.pos;
      else if (targetCategory === 'negative') candidateArray = obj.keywordsNegative ?? obj.negative ?? obj.neg;
      else if (targetCategory === 'neutral') candidateArray = obj.keywordsNeutral ?? obj.neutral ?? obj.neu;

      if (!candidateArray) {
        candidateArray = obj.keywords ?? obj.words ?? obj.tokens ?? obj.items ?? obj.list;
      }
      if (Array.isArray(candidateArray)) {
        return Array.from(
          new Set(
            candidateArray
              .map((x) => String(x ?? '').trim().toLowerCase())
              .filter(Boolean)
          )
        );
      }
    } catch {
      // fallback to delimiter splitting
    }
  }

  // Filter out comment lines starting with '#' BEFORE splitting on commas/tabs
  const nonCommentText = trimmed
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');

  const tokens = nonCommentText
    .split(/[\r\n,;\t]+/)
    .map((t) =>
      t
        .replace(/["']/g, '')
        .trim()
        .replace(/^[\s•\-\*\d+\.\)]+\s*/, '')
        .toLowerCase()
    )
    .filter((t) => t.length > 0 && !t.startsWith('#'));

  const headerLabels = new Set(['keyword', 'keywords', 'word', 'words', 'token', 'tokens', 'term', 'terms', 'phrase', 'phrases']);
  const sanitizedTokens = tokens.length > 1 && headerLabels.has(tokens[0]) ? tokens.slice(1) : tokens;

  return Array.from(new Set(sanitizedTokens));
}

interface ParsedFullDictionary {
  name?: string;
  description?: string;
  positive?: string[];
  negative?: string[];
  neutral?: string[];
}

function parseFullDictionaryFile(rawText: string): ParsedFullDictionary | null {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const toArr = (val: unknown): string[] => {
        if (Array.isArray(val)) {
          return val.map((x) => String(x).trim().toLowerCase()).filter(Boolean);
        }
        if (typeof val === 'string') {
          return parseKeywordTokens(val);
        }
        return [];
      };

      const pos = toArr(obj.keywordsPositive ?? obj.positive ?? obj.pos);
      const neg = toArr(obj.keywordsNegative ?? obj.negative ?? obj.neg);
      const neu = toArr(obj.keywordsNeutral ?? obj.neutral ?? obj.neu);

      if (pos.length > 0 || neg.length > 0 || neu.length > 0) {
        return {
          name: typeof obj.name === 'string' ? obj.name.trim() : undefined,
          description: typeof obj.description === 'string' ? obj.description.trim() : undefined,
          positive: Array.from(new Set(pos)),
          negative: Array.from(new Set(neg)),
          neutral: Array.from(new Set(neu)),
        };
      }
    } catch {
      // not a JSON dictionary
    }
  }

  // Strip '#' comment lines before RFC-4180 CSV matrix parsing so templates re-import cleanly
  const csvBody = trimmed
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trim();
      return t.length > 0 && !t.startsWith('#');
    })
    .join('\n');

  const matrix = parseCsvMatrix(csvBody);
  if (matrix.length > 1) {
    const headerCols = matrix[0].map((p) => p.trim().toLowerCase().replace(/[\s_-]+/g, ''));

    const normalizeSentimentLabel = (raw: string): 'positive' | 'negative' | 'neutral' | null => {
      const s = raw.trim().toLowerCase();
      if (s === 'pos' || s === 'positive' || s === '+') return 'positive';
      if (s === 'neg' || s === 'negative' || s === '-') return 'negative';
      if (s === 'neu' || s === 'neutral' || s === '0') return 'neutral';
      return null;
    };

    // Check for 2-column format: (word, sentiment) or (sentiment, word)
    const catColIdx = headerCols.findIndex(
      (c) => c === 'sentiment' || c === 'category' || c === 'polarity' || c === 'label'
    );
    if (catColIdx >= 0) {
      const pos: string[] = [];
      const neg: string[] = [];
      const neu: string[] = [];
      const explicitWordIdx = headerCols.findIndex(
        (c) => c === 'word' || c === 'keyword' || c === 'term' || c === 'phrase' || c === 'token'
      );
      const kwColIdx = explicitWordIdx >= 0 ? explicitWordIdx : catColIdx === 0 ? 1 : 0;

      for (let i = 1; i < matrix.length; i += 1) {
        const parts = matrix[i];
        if (parts.length >= 2) {
          const kw = (parts[kwColIdx] ?? '').trim().toLowerCase();
          const sent = normalizeSentimentLabel(parts[catColIdx] ?? '');
          if (kw && sent) {
            if (sent === 'positive') pos.push(kw);
            else if (sent === 'negative') neg.push(kw);
            else neu.push(kw);
          }
        }
      }
      if (pos.length > 0 || neg.length > 0 || neu.length > 0) {
        return {
          positive: Array.from(new Set(pos)),
          negative: Array.from(new Set(neg)),
          neutral: Array.from(new Set(neu)),
        };
      }
    }

    // Check for multi-column format with headers (positive, negative, neutral) in any column order
    const posIdx = headerCols.findIndex((c) => c === 'positive' || c === 'pos' || c === 'keywordspositive');
    const negIdx = headerCols.findIndex((c) => c === 'negative' || c === 'neg' || c === 'keywordsnegative');
    const neuIdx = headerCols.findIndex((c) => c === 'neutral' || c === 'neu' || c === 'keywordsneutral');

    if (posIdx >= 0 && (negIdx >= 0 || neuIdx >= 0)) {
      const pos: string[] = [];
      const neg: string[] = [];
      const neu: string[] = [];

      for (let i = 1; i < matrix.length; i += 1) {
        const parts = matrix[i];
        if (posIdx >= 0 && parts[posIdx]?.trim()) pos.push(parts[posIdx].trim().toLowerCase());
        if (negIdx >= 0 && parts[negIdx]?.trim()) neg.push(parts[negIdx].trim().toLowerCase());
        if (neuIdx >= 0 && parts[neuIdx]?.trim()) neu.push(parts[neuIdx].trim().toLowerCase());
      }
      if (pos.length > 0 || neg.length > 0 || neu.length > 0) {
        return {
          positive: Array.from(new Set(pos)),
          negative: Array.from(new Set(neg)),
          neutral: Array.from(new Set(neu)),
        };
      }
    }
  }

  return null;
}

interface SentimentDashboardViewProps {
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

export function SentimentDashboardView({
  apifyEnabled = true,
  sentimentModel = 'ensemble',
  onOpenSettings,
  onAuditEvent,
}: SentimentDashboardViewProps) {
  const [activeTab, setActiveTab] = useState<'logs' | 'metrics' | 'datasets' | 'simulator' | 'community_feed'>('logs');
  const [logs, setLogs] = useState<SentimentLog[]>([]);
  const [datasets, setDatasets] = useState<SentimentDataset[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Filters for logs
  const [searchQuery, setSearchQuery] = useState('');
  const [sentimentFilter, setSentimentFilter] = useState<string>('all');
  const [languageFilter, setLanguageFilter] = useState<string>('all');
  const [algorithmFilter, setAlgorithmFilter] = useState<string>('all');
  const [logSortBy, setLogSortBy] = useState<'newest' | 'oldest' | 'confidence_high' | 'confidence_low'>(
    'newest'
  );

  // Simulator state
  const [simText, setSimText] = useState('');
  const [simLang, setSimLang] = useState<'auto' | 'Mansaka' | 'Mixed Mansaka'>('auto');
  const [simulating, setSimulating] = useState(false);
  const [simResult, setSimResult] = useState<SentimentLog | null>(null);

  // Dataset editing state
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('mansaka_sentiment_v1');
  const [editingDataset, setEditingDataset] = useState<SentimentDataset | null>(null);
  const [newPosKeyword, setNewPosKeyword] = useState('');
  const [newNegKeyword, setNewNegKeyword] = useState('');
  const [newNeuKeyword, setNewNeuKeyword] = useState('');
  const [savingDataset, setSavingDataset] = useState(false);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);

  // Bulk Upload / Paste Modal state
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkModalCategory, setBulkModalCategory] = useState<'positive' | 'negative' | 'neutral'>('positive');
  const [bulkModalText, setBulkModalText] = useState('');
  const [bulkModalMode, setBulkModalMode] = useState<'append' | 'replace'>('append');

  // Apify Community Feed state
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
  const [feedCategoryFilter, setFeedCategoryFilter] = useState<
    'all' | 'Mansaka' | 'Mixed Mansaka' | 'Not Mansaka'
  >('all');
  const [feedSortBy, setFeedSortBy] = useState<'newest' | 'category' | 'engagement' | 'oldest'>(
    'newest'
  );
  const [visibleFeedCount, setVisibleFeedCount] = useState(50);
  const [analyzingPostId, setAnalyzingPostId] = useState<string | null>(null);
  const [validatingToken, setValidatingToken] = useState(false);

  // Model Evaluation & Analytics state
  const [evalModel, setEvalModel] = useState<SentimentAnalysisModel>(sentimentModel);
  const [evalDialectFilter, setEvalDialectFilter] = useState<'all' | 'Mansaka' | 'Mixed Mansaka'>('all');
  const [evalOutcomeFilter, setEvalOutcomeFilter] = useState<'all' | 'correct' | 'incorrect'>('all');
  const [evalSearchQuery, setEvalSearchQuery] = useState('');
  const [customBenchmarkItems, setCustomBenchmarkItems] = useState<SentimentBenchmarkItem[]>(() => {
    try {
      const raw = localStorage.getItem('lumad_sentiment_benchmarks_custom');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [benchmarkModalOpen, setBenchmarkModalOpen] = useState(false);
  const [newBmText, setNewBmText] = useState('');
  const [newBmGroundTruth, setNewBmGroundTruth] = useState<SentimentType>('positive');
  const [newBmDialect, setNewBmDialect] = useState<'Mansaka' | 'Mixed Mansaka'>('Mansaka');
  const [newBmTranslation, setNewBmTranslation] = useState('');
  const [newBmDomain, setNewBmDomain] = useState<'Community' | 'Cultural Heritage' | 'Education' | 'Everyday Life'>('Community');

  const pollTimerRef = useRef<number | null>(null);
  const successTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);
  const apifyLoadedRef = useRef(false);

  useEffect(() => {
    setEvalModel(sentimentModel);
  }, [sentimentModel]);

  const showTempSuccess = (msg: string, durationMs = 4000) => {
    if (successTimerRef.current !== null) {
      window.clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
    }
    setSuccessMessage(msg);
    successTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) setSuccessMessage(null);
      successTimerRef.current = null;
    }, durationMs);
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current);
        successTimerRef.current = null;
      }
    };
  }, []);

  const activeClassifierDataset = useMemo(
    () => datasets.find((d) => d.isActive) ?? editingDataset ?? datasets[0],
    [datasets, editingDataset]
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

  const allModelEvaluations = useMemo(() => {
    if (activeTab !== 'metrics') return [];
    const models: SentimentAnalysisModel[] = ['ensemble', 'naive_bayes', 'svm', 'logistic_regression'];
    return models.map((m) =>
      calculateModelEvaluation(filteredBenchmarkItems, activeClassifierDataset, m)
    );
  }, [activeTab, filteredBenchmarkItems, activeClassifierDataset]);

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
        metric: 'Macro Precision',
        Ensemble: Math.round((ens?.macroPrecision ?? 0) * 100),
        'Naive Bayes': Math.round((nb?.macroPrecision ?? 0) * 100),
        SVM: Math.round((svm?.macroPrecision ?? 0) * 100),
        'Logistic Regression': Math.round((lr?.macroPrecision ?? 0) * 100),
      },
      {
        metric: 'Macro Recall',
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
      {
        metric: 'Weighted F1',
        Ensemble: Math.round((ens?.weightedF1 ?? 0) * 100),
        'Naive Bayes': Math.round((nb?.weightedF1 ?? 0) * 100),
        SVM: Math.round((svm?.weightedF1 ?? 0) * 100),
        'Logistic Regression': Math.round((lr?.weightedF1 ?? 0) * 100),
      },
    ];
  }, [allModelEvaluations]);

  const displayedPredictions = useMemo(() => {
    if (activeTab !== 'metrics') return [];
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
  }, [activeTab, activeModelEval.predictions, evalOutcomeFilter, evalSearchQuery]);

  const classifiedFacebookPosts = useMemo(() => {
    if (activeTab !== 'community_feed') return [];
    return facebookPosts.map((post) => {
      const langCheck = classifyLanguage(post.message, activeClassifierDataset);
      const category: 'Mansaka' | 'Mixed Mansaka' | 'Not Mansaka' = langCheck.isAccepted
        ? langCheck.language === 'Mixed Mansaka'
          ? 'Mixed Mansaka'
          : 'Mansaka'
        : 'Not Mansaka';
      return { post, langCheck, category };
    });
  }, [activeTab, facebookPosts, activeClassifierDataset]);

  const feedCategoryCounts = useMemo(() => {
    let mansaka = 0;
    let mixedMansaka = 0;
    let notMansaka = 0;
    for (const item of classifiedFacebookPosts) {
      if (item.category === 'Mansaka') mansaka += 1;
      else if (item.category === 'Mixed Mansaka') mixedMansaka += 1;
      else notMansaka += 1;
    }
    return {
      all: classifiedFacebookPosts.length,
      mansaka,
      mixedMansaka,
      notMansaka,
    };
  }, [classifiedFacebookPosts]);

  const filteredFacebookPosts = useMemo(() => {
    const q = feedSearchQuery.trim().toLowerCase();
    const filtered = classifiedFacebookPosts.filter(({ post, category }) => {
      if (feedCategoryFilter !== 'all' && category !== feedCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        post.author.toLowerCase().includes(q) ||
        post.message.toLowerCase().includes(q) ||
        category.toLowerCase().includes(q) ||
        (post.permalink_url && post.permalink_url.toLowerCase().includes(q))
      );
    });

    const categoryRank: Record<'Mansaka' | 'Mixed Mansaka' | 'Not Mansaka', number> = {
      Mansaka: 0,
      'Mixed Mansaka': 1,
      'Not Mansaka': 2,
    };

    const getEngagement = (p: FacebookPostItem) =>
      (p.likesCount ?? 0) + (p.commentsCount ?? 0) + (p.sharesCount ?? 0);

    return [...filtered].sort((a, b) => {
      if (feedSortBy === 'category') {
        const rankDiff = categoryRank[a.category] - categoryRank[b.category];
        if (rankDiff !== 0) return rankDiff;
        return new Date(b.post.created_time).getTime() - new Date(a.post.created_time).getTime();
      }
      if (feedSortBy === 'engagement') {
        const engDiff = getEngagement(b.post) - getEngagement(a.post);
        if (engDiff !== 0) return engDiff;
        return new Date(b.post.created_time).getTime() - new Date(a.post.created_time).getTime();
      }
      if (feedSortBy === 'oldest') {
        return new Date(a.post.created_time).getTime() - new Date(b.post.created_time).getTime();
      }
      return new Date(b.post.created_time).getTime() - new Date(a.post.created_time).getTime();
    });
  }, [classifiedFacebookPosts, feedCategoryFilter, feedSearchQuery, feedSortBy]);

  const visibleFacebookPosts = useMemo(
    () => filteredFacebookPosts.slice(0, visibleFeedCount),
    [filteredFacebookPosts, visibleFeedCount]
  );

  const datasetSourceOptions = useMemo(() => {
    const runsByDataset = new Map<string, ApifyRunMeta>();
    for (const r of apifyRuns) {
      if (r.defaultDatasetId && !runsByDataset.has(r.defaultDatasetId)) {
        runsByDataset.set(r.defaultDatasetId, r);
      }
    }

    const options: Array<{ id: string; label: string; itemCount: number }> = [];
    const seen = new Set<string>();

    for (const r of apifyRuns) {
      if (!r.defaultDatasetId || seen.has(r.defaultDatasetId)) continue;
      seen.add(r.defaultDatasetId);
      const count = r.itemCount ?? 0;
      const dateStr = r.startedAt
        ? new Date(r.startedAt).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        : '';
      const shortAct = r.actId ? r.actId.split('/').pop()?.split('~').pop() || r.actId : 'Run';
      options.push({
        id: r.defaultDatasetId,
        label: `Run${dateStr ? ` ${dateStr}` : ''} · ${shortAct} · ${r.status} (${count} items)`,
        itemCount: count,
      });
    }

    for (const ds of apifyDatasets) {
      if (!ds.id || seen.has(ds.id)) continue;
      seen.add(ds.id);
      const dateStr = ds.createdAt
        ? new Date(ds.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })
        : '';
      options.push({
        id: ds.id,
        label: `${ds.name || ds.id}${dateStr ? ` (${dateStr})` : ''} (${ds.itemCount} items)`,
        itemCount: ds.itemCount,
      });
    }

    return options;
  }, [apifyDatasets, apifyRuns]);

  const loadCachedApifyFeed = async (
    modeOverride?: 'search' | 'page',
    datasetOverride?: string
  ) => {
    if (!apifyEnabled) {
      setFacebookPosts([]);
      setApifyDatasets([]);
      setApifyRuns([]);
      setApifyStatusMsg(null);
      return;
    }
    const mode = modeOverride ?? apifyMode;
    const datasetId = datasetOverride ?? selectedApifyDataset;
    setLoadingFbPosts(true);
    setError(null);
    try {
      const [feedRes, datasetsRes] = await Promise.all([
        fetchCachedApifyPosts(mode, datasetId),
        fetchApifyDatasets().catch(() => ({
          configured: true,
          datasets: [] as ApifyDatasetMeta[],
          runs: [] as ApifyRunMeta[],
        })),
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
      if (isMountedRef.current) {
        setLoadingFbPosts(false);
      }
    }
  };

  const handleAbortApifyRun = async () => {
    if (!activeRunId) return;
    const runToAbort = activeRunId;
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    try {
      await abortApifyRun(runToAbort);
      if (!isMountedRef.current) return;
      setApifyStatusMsg('Apify actor run aborted.');
    } catch (err) {
      if (!isMountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to abort Apify run.');
    } finally {
      if (isMountedRef.current) {
        setRunningApify(false);
        setActiveRunId(null);
        setActiveRunStatus(null);
      }
    }
  };

  const is403Error = useMemo(
    () => Boolean(error && /\b403\b|forbidden|administrator privileges/i.test(error)),
    [error]
  );

  const handleValidateAndRetryApify = async () => {
    setValidatingToken(true);
    setError(null);
    try {
      const check = await validateApifyApiToken();
      if (!isMountedRef.current) return;
      setApifyConfigured(check.configured);
      if (!check.valid) {
        const baseMsg =
          check.reason || 'Apify API token validation failed. Please refresh your token in System Settings.';
        setError(
          check.statusCode === 403 && !/\b403\b/.test(baseMsg)
            ? `${baseMsg} (HTTP 403)`
            : baseMsg
        );
        return;
      }
      await loadCachedApifyFeed(apifyMode, selectedApifyDataset);
      if (isMountedRef.current) {
        showTempSuccess(
          `Apify token validated${check.username ? ` (@${check.username})` : ''} and dataset feed refreshed.`,
          4000
        );
      }
    } finally {
      if (isMountedRef.current) {
        setValidatingToken(false);
      }
    }
  };

  const handleRunApifyScraper = async () => {
    if (!apifyEnabled) {
      setError('Apify scraper integration is currently disabled in System Settings.');
      return;
    }
    if (apifyMode === 'page' && !apifyPageUrl.trim()) {
      setError('Please enter a public Facebook Page URL to scrape.');
      return;
    }
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    setRunningApify(true);
    setError(null);
    setApifyStatusMsg(null);

    try {
      const tokenCheck = await validateApifyApiToken();
      if (!isMountedRef.current) return;
      if (!tokenCheck.valid) {
        setApifyConfigured(tokenCheck.configured);
        const baseMsg =
          tokenCheck.reason ||
          'Apify API token validation failed. Please refresh your token in System Settings.';
        setError(
          tokenCheck.statusCode === 403 && !/\b403\b/.test(baseMsg)
            ? `${baseMsg} (HTTP 403)`
            : baseMsg
        );
        setRunningApify(false);
        return;
      }

      const startRes = await startApifyFacebookRun(
        apifyMode === 'page'
          ? { pageUrl: apifyPageUrl.trim(), resultsLimit: apifyLimit }
          : { searchTerm: apifySearchTerm.trim() || 'Mansaka', resultsLimit: apifyLimit }
      );
      if (!isMountedRef.current) return;
      setApifyConfigured(true);
      setApifyActorId(startRes.actorId);
      setActiveRunId(startRes.runId);
      setActiveRunStatus(startRes.status);

      let consecutivePollFailures = 0;

      const pollLoop = async (runId: string) => {
        pollTimerRef.current = null;
        try {
          const statusRes = await pollApifyRun(runId);
          if (!isMountedRef.current) return;
          consecutivePollFailures = 0;
          setActiveRunStatus(statusRes.status);

          if (statusRes.status === 'READY' || statusRes.status === 'RUNNING') {
            pollTimerRef.current = window.setTimeout(() => {
              void pollLoop(runId);
            }, 2500);
            return;
          }

          if (statusRes.status === 'SUCCEEDED') {
            const posts = statusRes.posts ?? [];
            setFacebookPosts(posts);
            setVisibleFeedCount(50);
            if (statusRes.datasetId) {
              setSelectedApifyDataset(statusRes.datasetId);
            }
            const dsRes = await fetchApifyDatasets().catch(() => null);
            if (isMountedRef.current && dsRes) {
              setApifyDatasets(dsRes.datasets);
              setApifyRuns(dsRes.runs);
            }
            showTempSuccess(
              `Apify actor completed with ${posts.length} post${posts.length === 1 ? '' : 's'}.`,
              5000
            );
          } else if (statusRes.status === 'ABORTED') {
            setApifyStatusMsg('Apify actor run was aborted.');
          } else {
            setError(
              `Apify actor run ended with status "${statusRes.status}"${statusRes.statusMessage ? `: ${statusRes.statusMessage}` : '.'}`
            );
          }
        } catch (pollErr) {
          if (!isMountedRef.current) return;
          consecutivePollFailures += 1;
          if (consecutivePollFailures < 3) {
            pollTimerRef.current = window.setTimeout(() => {
              void pollLoop(runId);
            }, 2500 * consecutivePollFailures);
            return;
          }
          setError(pollErr instanceof Error ? pollErr.message : 'Failed while checking Apify run status.');
        } finally {
          if (isMountedRef.current && pollTimerRef.current === null) {
            setRunningApify(false);
            setActiveRunId(null);
            setActiveRunStatus(null);
          }
        }
      };

      pollTimerRef.current = window.setTimeout(() => {
        void pollLoop(startRes.runId);
      }, 2500);
    } catch (err) {
      if (!isMountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to start Apify Facebook scraper.');
      setRunningApify(false);
      setActiveRunId(null);
      setActiveRunStatus(null);
    }
  };

  useEffect(() => {
    if (!apifyEnabled) {
      apifyLoadedRef.current = false;
      setFacebookPosts([]);
      setApifyDatasets([]);
      setApifyRuns([]);
      setApifyStatusMsg(null);
      setApifyConfigured(false);
      setApifyConfigChecked(false);
      return;
    }

    if (activeTab === 'community_feed' && !apifyLoadedRef.current) {
      apifyLoadedRef.current = true;
      fetchApifyConfigStatus()
        .then((cfg) => {
          if (!isMountedRef.current) return;
          setApifyConfigured(cfg.configured);
          setApifyConfigChecked(true);
        })
        .catch(() => {
          // Handled by loadCachedApifyFeed error banner if backend is unreachable
        });
      void loadCachedApifyFeed(apifyMode, selectedApifyDataset);
    }
  }, [apifyEnabled, activeTab]);

  const loggedPostSignatures = useMemo(() => {
    const set = new Set<string>();
    for (const log of logs) {
      const txt = log.text ?? log.inputText ?? '';
      const author = log.userEmail ?? '';
      if (txt && author) {
        set.add(makePostLogSignature(author, txt));
      }
    }
    return set;
  }, [logs]);

  const handleAnalyzeFacebookPost = async (post: FacebookPostItem) => {
    const sig = makePostLogSignature(post.author, post.message);
    if (loggedPostSignatures.has(sig)) {
      showTempSuccess(`Post by "${post.author}" is already logged in Firestore.`, 3000);
      return;
    }

    setAnalyzingPostId(post.id);
    setError(null);
    try {
      const dataset = activeClassifierDataset;

      // Enforce language classification: only Mansaka and Mixed Mansaka are classified.
      // Other languages without Mansaka are rejected!
      const langCheck = classifyLanguage(post.message, dataset);
      if (!langCheck.isAccepted) {
        onAuditEvent?.({
          summary: `Rejected community post by ${post.author} (no Mansaka words detected)`,
          targetId: post.id,
          status: 'failed',
          details: { author: post.author, reason: 'Non-Mansaka text rejected' },
        });
        setError(
          `Post by "${post.author}" rejected: No Mansaka words detected. The system only classifies Mansaka and Mixed Mansaka. Other languages without Mansaka are rejected.`
        );
        return;
      }

      const { detected, confidence } = classifySentimentText(
        post.message,
        dataset,
        sentimentModel
      );

      await logSentimentResult({
        text: post.message,
        inputText: post.message,
        detectedSentiment: detected,
        confidenceScore: confidence,
        languageClassification: langCheck.language,
        modelUsed: `apify-facebook-${sentimentModel}`,
        userEmail: post.author,
      });

      onAuditEvent?.({
        summary: `Analyzed community post by ${post.author} as ${detected.toUpperCase()} (${langCheck.language})`,
        targetId: post.id,
        status: 'success',
        details: { sentiment: detected, confidence, language: langCheck.language, model: sentimentModel },
      });

      showTempSuccess(
        `Analyzed post by "${post.author}" as ${detected.toUpperCase()} (${langCheck.language}) and logged to Firestore!`,
        4000
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to analyze post.';
      onAuditEvent?.({
        summary: `Failed to analyze community post by ${post.author}: ${msg}`,
        targetId: post.id,
        status: 'failed',
      });
      setError(msg);
    } finally {
      setAnalyzingPostId(null);
    }
  };

  // Real-time listener for sentiment_logs (ordered newest-first, bounded for Spark quota safety)
  useEffect(() => {
    setLoadingLogs(true);
    let active = true;
    let fallbackUnsub: (() => void) | null = null;

    const handleSnapshot = (snapshot: { forEach: (cb: (doc: { id: string; data: () => Record<string, unknown> }) => void) => void }) => {
      if (!active) return;
      const list: SentimentLog[] = [];
      snapshot.forEach((d) => {
        const data = d.data();
        const txt = String(data.text ?? data.inputText ?? data.input_text ?? '');
        list.push({
          id: d.id,
          logId: d.id,
          text: txt,
          inputText: txt,
          detectedSentiment: (data.detectedSentiment ?? data.detected_sentiment ?? 'neutral') as SentimentType,
          confidenceScore: Number(data.confidenceScore ?? data.confidence_score ?? 0.85),
          languageClassification: String(data.languageClassification ?? data.language_classification ?? 'Mansaka'),
          modelUsed: String(data.modelUsed ?? data.model_used ?? 'ensemble'),
          userEmail: String(data.userEmail ?? data.user_email ?? 'anonymous'),
          timestamp: data.timestamp as SentimentLog['timestamp'],
          createdAt: String(data.createdAt ?? data.created_at ?? new Date().toISOString()),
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
    };

    const orderedQuery = query(
      collection(db, 'sentiment_logs'),
      orderBy('createdAt', 'desc'),
      limit(250)
    );
    const primaryUnsub = onSnapshot(
      orderedQuery,
      handleSnapshot,
      () => {
        if (!active) return;
        const fallbackQuery = query(collection(db, 'sentiment_logs'), limit(250));
        fallbackUnsub = onSnapshot(
          fallbackQuery,
          handleSnapshot,
          (fallbackErr) => {
            console.error('Error listening to sentiment_logs:', fallbackErr);
            setError('Failed to load real-time sentiment logs.');
            setLoadingLogs(false);
          }
        );
      }
    );

    return () => {
      active = false;
      primaryUnsub();
      if (fallbackUnsub) fallbackUnsub();
    };
  }, []);

  // Fetch sentiment datasets
  useEffect(() => {
    let mounted = true;
    fetchSentimentDatasets()
      .then((res) => {
        if (!mounted) return;
        setDatasets(res);
        if (res.length > 0) {
          const active = res.find((d) => d.datasetId === selectedDatasetId) ?? res[0];
          setSelectedDatasetId(active.datasetId);
          setEditingDataset(cloneSentimentDataset(active));
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Failed to load sentiment datasets.');
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Update editing dataset when selector changes
  useEffect(() => {
    const found = datasets.find((d) => d.datasetId === selectedDatasetId);
    if (found) {
      setEditingDataset(cloneSentimentDataset(found));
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
  const neutralPct = totalAnalyzed > 0 ? Math.round((sentimentCounts.neutral / totalAnalyzed) * 100) : 0;

  const availableLanguages = useMemo(() => {
    const langs = new Set<string>(['Mansaka', 'Mixed Mansaka']);
    for (const log of logs) {
      if (log.languageClassification && log.languageClassification.trim()) {
        langs.add(log.languageClassification.trim());
      }
    }
    return Array.from(langs);
  }, [logs]);

  const availableAlgorithms = useMemo(() => {
    const counts: Record<string, number> = {
      all: logs.length,
      ensemble: 0,
      naive_bayes: 0,
      svm: 0,
      logistic_regression: 0,
    };

    for (const log of logs) {
      const formatted = formatAlgorithmName(log.modelUsed).toLowerCase();
      if (formatted.includes('ensemble')) {
        counts.ensemble = (counts.ensemble || 0) + 1;
      } else if (formatted.includes('naive bayes') || formatted.includes('bayes')) {
        counts.naive_bayes = (counts.naive_bayes || 0) + 1;
      } else if (formatted.includes('svm')) {
        counts.svm = (counts.svm || 0) + 1;
      } else if (formatted.includes('logistic')) {
        counts.logistic_regression = (counts.logistic_regression || 0) + 1;
      } else {
        const rawKey = (log.modelUsed || 'other').toLowerCase();
        counts[rawKey] = (counts[rawKey] || 0) + 1;
      }
    }

    const standard = [
      { id: 'all', label: 'All Algorithms', count: counts.all },
      { id: 'ensemble', label: 'Ensemble Model', count: counts.ensemble },
      { id: 'naive_bayes', label: 'Naive Bayes', count: counts.naive_bayes },
      { id: 'svm', label: 'SVM Classifier', count: counts.svm },
      { id: 'logistic_regression', label: 'Logistic Regression', count: counts.logistic_regression },
    ];

    const standardIds = new Set(standard.map((s) => s.id));
    const extras: { id: string; label: string; count: number }[] = [];
    for (const [key, cnt] of Object.entries(counts)) {
      if (!standardIds.has(key) && cnt > 0) {
        extras.push({ id: key, label: formatAlgorithmName(key), count: cnt });
      }
    }

    return [...standard, ...extras];
  }, [logs]);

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

  // Filtered and sorted logs
  const filteredLogs = useMemo(() => {
    const list = logs.filter((log) => {
      if (sentimentFilter !== 'all' && log.detectedSentiment !== sentimentFilter) return false;
      if (languageFilter !== 'all' && log.languageClassification !== languageFilter) return false;
      if (!matchesAlgorithm(log.modelUsed, algorithmFilter)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const textMatch = (log.text ?? log.inputText ?? '').toLowerCase().includes(q);
        const emailMatch = (log.userEmail ?? '').toLowerCase().includes(q);
        if (!textMatch && !emailMatch) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const timeA = new Date(a.createdAt ?? 0).getTime();
      const timeB = new Date(b.createdAt ?? 0).getTime();
      if (logSortBy === 'oldest') return timeA - timeB;
      if (logSortBy === 'confidence_high') return (b.confidenceScore ?? 0) - (a.confidenceScore ?? 0);
      if (logSortBy === 'confidence_low') return (a.confidenceScore ?? 0) - (b.confidenceScore ?? 0);
      return timeB - timeA; // newest
    });
  }, [logs, sentimentFilter, languageFilter, algorithmFilter, searchQuery, logSortBy]);

  // Run sentiment simulator against active dataset (or current editor preview)
  const handleRunSimulator = async () => {
    if (!simText.trim()) return;
    setSimulating(true);
    setError(null);
    try {
      const txt = simText.trim();
      const dataset = editingDataset ?? activeClassifierDataset;

      // Enforce language classification: only Mansaka and Mixed Mansaka are classified.
      // Other languages without Mansaka are rejected!
      const langCheck = classifyLanguage(txt, dataset);
      if (!langCheck.isAccepted) {
        onAuditEvent?.({
          summary: 'Sentiment simulator rejected non-Mansaka input',
          status: 'failed',
          details: { model: sentimentModel },
        });
        setError(
          'Input text rejected: No Mansaka words detected. The system only classifies Mansaka and Mixed Mansaka. Other languages without Mansaka are rejected.'
        );
        setSimResult({
          text: txt,
          inputText: txt,
          detectedSentiment: 'neutral',
          confidenceScore: 0,
          languageClassification: 'Rejected (No Mansaka)',
          modelUsed: sentimentModel,
          createdAt: new Date().toISOString(),
        });
        return;
      }

      // Prevent manual override from downgrading Mixed Mansaka to pure Mansaka when non-Mansaka words were detected
      const finalLanguage =
        simLang === 'auto'
          ? langCheck.language
          : simLang === 'Mansaka' && langCheck.externalWordsFound.length > 0
          ? 'Mixed Mansaka'
          : simLang;

      const { detected, confidence } = classifySentimentText(txt, dataset, sentimentModel);

      const newLog = {
        text: txt,
        inputText: txt,
        detectedSentiment: detected,
        confidenceScore: confidence,
        languageClassification: finalLanguage,
        modelUsed: sentimentModel,
      };

      await logSentimentResult(newLog);
      setSimResult({
        ...newLog,
        createdAt: new Date().toISOString(),
      });
      onAuditEvent?.({
        summary: `Simulated sentiment (${detected.toUpperCase()}, ${finalLanguage}) via ${sentimentModel}`,
        status: 'success',
        details: { sentiment: detected, confidence, language: finalLanguage, model: sentimentModel },
      });
      showTempSuccess(
        `Sentiment analyzed as ${detected.toUpperCase()} (${finalLanguage}) and logged to Firestore!`,
        4000
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Simulation failed.';
      onAuditEvent?.({
        summary: `Sentiment simulation failed: ${msg}`,
        status: 'failed',
      });
      setError(msg);
    } finally {
      setSimulating(false);
    }
  };

  const hasUnsavedDictChanges = useMemo(() => {
    if (!editingDataset) return false;
    const saved = datasets.find((d) => d.datasetId === editingDataset.datasetId);
    if (!saved) return false;
    return JSON.stringify(saved) !== JSON.stringify(editingDataset);
  }, [datasets, editingDataset]);

  const handleSaveDatasetChanges = async () => {
    if (!editingDataset) return;
    setSavingDataset(true);
    setError(null);
    try {
      await saveSentimentDataset(editingDataset);
      setDatasets((prev) =>
        prev.map((d) => (d.datasetId === editingDataset.datasetId ? editingDataset : d))
      );
      onAuditEvent?.({
        summary: `Updated sentiment dictionary "${editingDataset.name}"`,
        targetId: editingDataset.datasetId,
        status: 'success',
        details: {
          positiveCount: editingDataset.keywordsPositive.length,
          negativeCount: editingDataset.keywordsNegative.length,
          neutralCount: editingDataset.keywordsNeutral.length,
        },
      });
      showTempSuccess('Sentiment dataset & keyword dictionary saved to Firestore successfully!', 4000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save dataset.';
      onAuditEvent?.({
        summary: `Failed to save sentiment dictionary "${editingDataset.name}": ${msg}`,
        targetId: editingDataset.datasetId,
        status: 'failed',
      });
      setError(msg);
    } finally {
      setSavingDataset(false);
    }
  };

  const addSingleKeyword = (category: 'positive' | 'negative' | 'neutral', rawValue: string) => {
    if (!editingDataset) return;
    const kw = rawValue.trim().toLowerCase();
    if (!kw) return;

    const targetKey =
      category === 'positive'
        ? 'keywordsPositive'
        : category === 'negative'
        ? 'keywordsNegative'
        : 'keywordsNeutral';

    const currentTarget = (editingDataset[targetKey] || []).map((k) => k.toLowerCase());
    if (currentTarget.includes(kw)) {
      setError(`Keyword "${kw}" is already in the ${category} list.`);
      return;
    }

    const pos = (editingDataset.keywordsPositive || []).filter((k) => k.toLowerCase() !== kw);
    const neg = (editingDataset.keywordsNegative || []).filter((k) => k.toLowerCase() !== kw);
    const neu = (editingDataset.keywordsNeutral || []).filter((k) => k.toLowerCase() !== kw);

    const movedFromOther =
      pos.length !== (editingDataset.keywordsPositive || []).length ||
      neg.length !== (editingDataset.keywordsNegative || []).length ||
      neu.length !== (editingDataset.keywordsNeutral || []).length;

    const updated: SentimentDataset = {
      ...editingDataset,
      keywordsPositive: category === 'positive' ? [...pos, kw] : pos,
      keywordsNegative: category === 'negative' ? [...neg, kw] : neg,
      keywordsNeutral: category === 'neutral' ? [...neu, kw] : neu,
    };

    setEditingDataset(updated);
    setError(null);
    if (movedFromOther) {
      showTempSuccess(`Moved "${kw}" to ${category} keywords (removed duplicate from other list).`, 3500);
    }
    if (category === 'positive') setNewPosKeyword('');
    else if (category === 'negative') setNewNegKeyword('');
    else setNewNeuKeyword('');
  };

  const handleCategoryFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    category: 'positive' | 'negative' | 'neutral'
  ) => {
    const file = e.target.files?.[0];
    if (!file || !editingDataset) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = String(event.target?.result ?? '');
        const newTokens = parseKeywordTokens(text, category);
        if (newTokens.length === 0) {
          setError(`No valid keywords found in "${file.name}". File should be CSV, TXT, or JSON.`);
          return;
        }

        const categoryKey =
          category === 'positive'
            ? 'keywordsPositive'
            : category === 'negative'
            ? 'keywordsNegative'
            : 'keywordsNeutral';

        const currentList = editingDataset[categoryKey] || [];
        const existingSet = new Set(currentList.map((k) => k.toLowerCase()));
        const uniqueToAdd = newTokens.filter((k) => !existingSet.has(k));
        const duplicateCount = newTokens.length - uniqueToAdd.length;
        const incomingSet = new Set(newTokens);

        const updated: SentimentDataset = {
          ...editingDataset,
          keywordsPositive:
            category === 'positive'
              ? [...currentList, ...uniqueToAdd]
              : (editingDataset.keywordsPositive || []).filter((k) => !incomingSet.has(k.toLowerCase())),
          keywordsNegative:
            category === 'negative'
              ? [...currentList, ...uniqueToAdd]
              : (editingDataset.keywordsNegative || []).filter((k) => !incomingSet.has(k.toLowerCase())),
          keywordsNeutral:
            category === 'neutral'
              ? [...currentList, ...uniqueToAdd]
              : (editingDataset.keywordsNeutral || []).filter((k) => !incomingSet.has(k.toLowerCase())),
        };

        setEditingDataset(updated);

        setError(null);
        showTempSuccess(
          `Imported ${uniqueToAdd.length} ${category} keywords from "${file.name}" (${duplicateCount} duplicates skipped). Click "Save to Firestore" to persist.`,
          6000
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to parse keyword file.');
      } finally {
        e.target.value = '';
      }
    };
    reader.onerror = () => {
      setError(`Failed to read file "${file.name}".`);
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  const handleFullDictionaryImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingDataset) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = String(event.target?.result ?? '');
        const parsed = parseFullDictionaryFile(text);
        if (!parsed) {
          setError(
            `Unable to parse "${file.name}". Please provide a JSON dataset with keywordsPositive/Negative/Neutral or a CSV with columns (word, sentiment).`
          );
          return;
        }

        // Resolve cross-category collisions cleanly (keep existing assignment unless reassigned by import)
        const incomingPos = new Set((parsed.positive ?? []).map((w) => w.toLowerCase()));
        const incomingNeg = new Set((parsed.negative ?? []).map((w) => w.toLowerCase()));
        const incomingNeu = new Set((parsed.neutral ?? []).map((w) => w.toLowerCase()));

        const claimed = new Set<string>();
        const mergeList = (existing: string[] = [], incoming: string[] = [], excludeSets: Set<string>[]) => {
          const filteredExisting = existing
            .map((w) => w.toLowerCase())
            .filter((w) => !excludeSets.some((s) => s.has(w)));
          const set = new Set(filteredExisting);
          const added: string[] = [];
          for (const item of incoming) {
            const lower = item.toLowerCase();
            if (!set.has(lower) && !claimed.has(lower)) {
              set.add(lower);
              claimed.add(lower);
              added.push(lower);
            }
          }
          return { combined: [...filteredExisting, ...added], addedCount: added.length };
        };

        const posRes = mergeList(editingDataset.keywordsPositive, parsed.positive ?? [], [incomingNeg, incomingNeu]);
        const negRes = mergeList(editingDataset.keywordsNegative, parsed.negative ?? [], [incomingPos, incomingNeu]);
        const neuRes = mergeList(editingDataset.keywordsNeutral, parsed.neutral ?? [], [incomingPos, incomingNeg]);

        setEditingDataset({
          ...editingDataset,
          name: parsed.name || editingDataset.name,
          description: parsed.description || editingDataset.description,
          keywordsPositive: posRes.combined,
          keywordsNegative: negRes.combined,
          keywordsNeutral: neuRes.combined,
        });

        setError(null);
        showTempSuccess(
          `Imported dictionary from "${file.name}": +${posRes.addedCount} positive, +${negRes.addedCount} negative, +${neuRes.addedCount} neutral. Click "Save to Firestore" to persist.`,
          6000
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to parse dictionary file.');
      } finally {
        e.target.value = '';
      }
    };
    reader.onerror = () => {
      setError(`Failed to read dictionary file "${file.name}".`);
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  const handleExportDictionary = () => {
    if (!editingDataset) return;
    try {
      const blob = new Blob([JSON.stringify(editingDataset, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const downloadAnchor = document.createElement('a');
      downloadAnchor.href = url;
      downloadAnchor.download = `${editingDataset.datasetId || 'sentiment-dataset'}-dictionary.json`;
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      URL.revokeObjectURL(url);
      showTempSuccess(`Exported ${editingDataset.name} dictionary as JSON.`, 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export dictionary.');
    }
  };

  const downloadFile = (content: string, filename: string, mimeType: string) => {
    try {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const downloadAnchor = document.createElement('a');
      downloadAnchor.href = url;
      downloadAnchor.download = filename;
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      URL.revokeObjectURL(url);
      showTempSuccess(`Downloaded template: ${filename}`, 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download template.');
    }
  };

  const handleDownloadCsvTemplate = (format: 'two_column' | 'three_column' = 'two_column') => {
    if (format === 'two_column') {
      const content = [
        '# Mansaka Sentiment Dictionary Template (2-Column Format)',
        '# Supported sentiments: positive, negative, neutral',
        '# Format: word,sentiment',
        'word,sentiment',
        'maayad,positive',
        'maragom,positive',
        'masadya,positive',
        'madayaw,positive',
        'malipayon,positive',
        'salamat,positive',
        'marat,negative',
        'masamok,negative',
        'kapoy,negative',
        'gugulba,negative',
        'mabudlay,negative',
        'kasakit,negative',
        'allaw,neutral',
        'baray,neutral',
        'lomon,neutral',
        'banwa,neutral',
        'tubig,neutral',
        'kanami,neutral',
      ].join('\n');
      downloadFile(content, 'mansaka-dictionary-template-2column.csv', 'text/csv;charset=utf-8');
    } else {
      const content = [
        '# Mansaka Sentiment Dictionary Template (3-Column Format)',
        '# Columns: positive,negative,neutral',
        'positive,negative,neutral',
        'maayad,marat,allaw',
        'maragom,masamok,baray',
        'masadya,kapoy,lomon',
        'madayaw,gugulba,banwa',
        'malipayon,mabudlay,tubig',
        'salamat,kasakit,kanami',
      ].join('\n');
      downloadFile(content, 'mansaka-dictionary-template-3column.csv', 'text/csv;charset=utf-8');
    }
    setTemplateMenuOpen(false);
  };

  const handleDownloadJsonTemplate = () => {
    const template = {
      $schema: 'https://lumad-lingua.web.app/schemas/sentiment-dictionary.json',
      datasetId: 'custom_mansaka_sentiment_v1',
      name: 'Custom Mansaka Sentiment Dictionary',
      description: 'Training dictionary and lexicons for Mansaka and Mixed Mansaka sentiment analysis.',
      language: 'Mansaka / Mixed Mansaka',
      version: '1.0.0',
      keywordsPositive: [
        'maayad',
        'maragom',
        'masadya',
        'madayaw',
        'malipayon',
        'salamat',
        'madyaw',
      ],
      keywordsNegative: [
        'marat',
        'masamok',
        'kapoy',
        'gugulba',
        'mabudlay',
        'kasakit',
        'samok',
      ],
      keywordsNeutral: [
        'allaw',
        'baray',
        'lomon',
        'banwa',
        'tubig',
        'kanami',
        'kanmo',
        'kanatu',
      ],
    };
    downloadFile(
      JSON.stringify(template, null, 2),
      'mansaka-dictionary-template.json',
      'application/json;charset=utf-8'
    );
    setTemplateMenuOpen(false);
  };

  const handleDownloadCategoryTemplate = (category: 'positive' | 'negative' | 'neutral') => {
    const sampleWords =
      category === 'positive'
        ? ['maayad', 'maragom', 'masadya', 'madayaw', 'malipayon', 'salamat', 'madyaw']
        : category === 'negative'
        ? ['marat', 'masamok', 'kapoy', 'gugulba', 'mabudlay', 'kasakit', 'samok']
        : ['allaw', 'baray', 'lomon', 'banwa', 'tubig', 'kanami', 'kanmo', 'kanatu'];

    const content = [
      `# Mansaka ${category.toUpperCase()} Keywords Template`,
      '# Add one keyword per line or comma-separated',
      'keyword',
      ...sampleWords,
    ].join('\n');

    downloadFile(
      content,
      `mansaka-${category}-keywords-template.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const handleApplyBulkKeywords = () => {
    if (!editingDataset) return;
    const tokens = parseKeywordTokens(bulkModalText, bulkModalCategory);
    if (tokens.length === 0) {
      setError('Please enter at least one valid keyword.');
      return;
    }

    const categoryKey =
      bulkModalCategory === 'positive'
        ? 'keywordsPositive'
        : bulkModalCategory === 'negative'
        ? 'keywordsNegative'
        : 'keywordsNeutral';

    let updatedList: string[];
    let addedCount = 0;

    if (bulkModalMode === 'replace') {
      updatedList = tokens;
      addedCount = tokens.length;
    } else {
      const currentList = editingDataset[categoryKey] || [];
      const set = new Set(currentList.map((k) => k.toLowerCase()));
      const unique = tokens.filter((k) => !set.has(k));
      updatedList = [...currentList, ...unique];
      addedCount = unique.length;
    }

    const addedSet = new Set(updatedList.map((k) => k.toLowerCase()));

    setEditingDataset({
      ...editingDataset,
      keywordsPositive:
        bulkModalCategory === 'positive'
          ? updatedList
          : (editingDataset.keywordsPositive || []).filter((k) => !addedSet.has(k.toLowerCase())),
      keywordsNegative:
        bulkModalCategory === 'negative'
          ? updatedList
          : (editingDataset.keywordsNegative || []).filter((k) => !addedSet.has(k.toLowerCase())),
      keywordsNeutral:
        bulkModalCategory === 'neutral'
          ? updatedList
          : (editingDataset.keywordsNeutral || []).filter((k) => !addedSet.has(k.toLowerCase())),
    });

    setBulkModalOpen(false);
    setBulkModalText('');
    setError(null);
    showTempSuccess(
      `${bulkModalMode === 'replace' ? 'Replaced' : 'Added'} ${addedCount} ${bulkModalCategory} keywords. Click "Save to Firestore" to persist.`,
      5000
    );
  };

  const handleAddCustomBenchmark = () => {
    const text = newBmText.trim();
    if (!text) return;
    const newItem: SentimentBenchmarkItem = {
      id: `custom_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      text,
      groundTruth: newBmGroundTruth,
      dialect: newBmDialect,
      translation: newBmTranslation.trim() || 'Custom test sentence',
      domain: newBmDomain,
      isCustom: true,
    };
    const updated = [newItem, ...customBenchmarkItems];
    setCustomBenchmarkItems(updated);
    try {
      localStorage.setItem('lumad_sentiment_benchmarks_custom', JSON.stringify(updated));
    } catch {
      // ignore
    }
    setNewBmText('');
    setNewBmTranslation('');
    setBenchmarkModalOpen(false);
    showTempSuccess('Custom benchmark test sentence added to evaluation suite');
  };

  const handleDeleteCustomBenchmark = (id: string) => {
    const updated = customBenchmarkItems.filter((item) => item.id !== id);
    setCustomBenchmarkItems(updated);
    try {
      localStorage.setItem('lumad_sentiment_benchmarks_custom', JSON.stringify(updated));
    } catch {
      // ignore
    }
    showTempSuccess('Custom benchmark sentence removed');
  };

  const handleExportEvaluationReport = () => {
    const lines: string[] = [
      'ID,Dialect,Domain,Ground Truth,Predicted,Confidence,Status,Text,Translation',
    ];
    for (const pred of activeModelEval.predictions) {
      lines.push(
        toCsvRow([
          pred.item.id,
          pred.item.dialect,
          pred.item.domain,
          pred.item.groundTruth,
          pred.predicted,
          `${(pred.confidence * 100).toFixed(1)}%`,
          pred.isCorrect ? 'Correct' : 'Misclassified',
          pred.item.text,
          pred.item.translation,
        ])
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mansaka_sentiment_evaluation_${evalModel}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showTempSuccess('Model evaluation report exported to CSV');
  };

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-5">
        <div>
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
            onClick={() => setActiveTab('metrics')}
            className={`flex items-center gap-1.5 rounded-[12px] px-4 py-2 text-xs font-bold transition-colors ${
              activeTab === 'metrics'
                ? 'bg-cream-surface text-cream-text shadow-xs'
                : 'text-cream-text2 hover:text-cream-text'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5 text-forest-700" />
            <span>Model Evaluation &amp; Metrics</span>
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
            {apifyEnabled ? `Community Feed (${facebookPosts.length})` : 'Community Feed (Off)'}
          </button>
        </div>
      </div>

      {error && (
        <div className="space-y-3" role="alert">
          <div className="flex items-start justify-between gap-3 rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 p-4 text-sm text-semantic-red-dark">
            <div className="flex items-start gap-3">
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="rounded-[8px] p-1 text-semantic-red-dark/70 hover:bg-semantic-red/15 hover:text-semantic-red-dark"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {is403Error && (
            <div className="rounded-[18px] border border-gold-400/70 bg-gold-50 p-5 text-cream-text shadow-xs space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-gold-500/20 text-gold-800">
                    <ShieldAlert className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold text-cream-text">
                      HTTP 403 Troubleshooting Guide — Refreshing Your Apify Access
                    </h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-cream-text2">
                      A <code className="rounded bg-cream-surface px-1.5 py-0.5 font-mono font-bold">403 Forbidden</code> error usually means your saved Apify API token has expired or lacks dataset/actor permissions, or your administrator session needs to be refreshed.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-[14px] border border-gold-400/50 bg-cream-surface p-4 space-y-2.5">
                <p className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-forest-700">
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>How to Refresh Your Apify Token in Settings</span>
                </p>
                <ol className="list-decimal pl-5 space-y-1.5 text-xs leading-relaxed text-cream-text2">
                  <li>
                    Sign in to your{' '}
                    <a
                      href="https://console.apify.com/account/integrations"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-forest-700 underline hover:text-forest-800"
                    >
                      <span>Apify Console (Settings → API &amp; Integrations)</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>{' '}
                    and copy or generate a new Personal API Token (<code className="font-mono">apify_api_...</code>).
                  </li>
                  <li>
                    Click <strong>Open System Settings</strong> below (or choose <strong>System Settings</strong> in the navigation sidebar).
                  </li>
                  <li>
                    Under <strong>Apify Community Scraper</strong>, ensure the integration toggle is enabled, remove any expired saved keys, paste the new token into <strong>Add Apify Token</strong>, and click <strong>Add</strong>.
                  </li>
                  <li>
                    If multiple keys are configured, click <strong>Make Primary</strong> on the new token, then return to this dashboard and click <strong>Validate Token &amp; Retry</strong>.
                  </li>
                </ol>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-bold"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    <span>Open System Settings</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleValidateAndRetryApify()}
                  disabled={validatingToken || loadingFbPosts || runningApify}
                  className="brand-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs font-bold disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${validatingToken || loadingFbPosts ? 'animate-spin' : ''}`} />
                  <span>{validatingToken ? 'Validating Token...' : 'Validate Token & Retry'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {successMessage && (
        <div className="flex items-start gap-3 rounded-[16px] border border-forest-500/30 bg-forest-500/10 p-4 text-sm text-forest-900" role="alert">
          <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5 text-forest-600" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Summary Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="brand-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-cream-text2">Total Analyzed</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-forest-500/10 text-forest-700">
              <Activity className="h-5 w-5" />
            </div>
          </div>
          {loadingLogs ? (
            <div className="mt-3 h-9 w-20 animate-pulse rounded-lg bg-cream-tint" />
          ) : (
            <p className="mt-3 font-display text-3xl font-extrabold text-cream-text">
              {totalAnalyzed}
            </p>
          )}
          <p className="mt-1 text-xs text-cream-text2">Logged in sentiment_logs collection</p>
        </div>

        <div className="brand-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-cream-text2">Avg Confidence</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-gold-500/10 text-gold-700">
              <BarChart2 className="h-5 w-5" />
            </div>
          </div>
          {loadingLogs ? (
            <div className="mt-3 h-9 w-20 animate-pulse rounded-lg bg-cream-tint" />
          ) : (
            <p className="mt-3 font-display text-3xl font-extrabold text-cream-text">
              {avgConfidence}%
            </p>
          )}
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-cream-border/50">
            <div
              className={`h-full rounded-full ${loadingLogs ? 'w-1/2 animate-pulse bg-cream-tint' : 'bg-gold-500'}`}
              style={loadingLogs ? undefined : { width: `${avgConfidence}%` }}
            />
          </div>
        </div>

        <div className="brand-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-cream-text2">Positive Sentiment</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-semantic-green/10 text-semantic-green">
              <Smile className="h-5 w-5" />
            </div>
          </div>
          {loadingLogs ? (
            <div className="mt-3 h-9 w-20 animate-pulse rounded-lg bg-cream-tint" />
          ) : (
            <p className="mt-3 font-display text-3xl font-extrabold text-semantic-green">
              {positivePct}%
            </p>
          )}
          <p className="mt-1 text-xs text-cream-text2">{sentimentCounts.positive} positive texts</p>
        </div>

        <div className="brand-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-cream-text2">Negative Sentiment</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-semantic-red/10 text-semantic-red-dark">
              <Frown className="h-5 w-5" />
            </div>
          </div>
          {loadingLogs ? (
            <div className="mt-3 h-9 w-20 animate-pulse rounded-lg bg-cream-tint" />
          ) : (
            <p className="mt-3 font-display text-3xl font-extrabold text-semantic-red-dark">
              {negativePct}%
            </p>
          )}
          <p className="mt-1 text-xs text-cream-text2">{sentimentCounts.negative} negative texts</p>
        </div>

        <div className="brand-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-cream-text2">Neutral Sentiment</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-gold-500/10 text-gold-700">
              <Meh className="h-5 w-5" />
            </div>
          </div>
          {loadingLogs ? (
            <div className="mt-3 h-9 w-20 animate-pulse rounded-lg bg-cream-tint" />
          ) : (
            <p className="mt-3 font-display text-3xl font-extrabold text-gold-700">
              {neutralPct}%
            </p>
          )}
          <p className="mt-1 text-xs text-cream-text2">{sentimentCounts.neutral} neutral texts</p>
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
          {loadingLogs ? (
            <div className="h-full w-full animate-pulse rounded-[14px] bg-cream-tint/60" />
          ) : trendData.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-cream-text2">
              No timestamped logs available for trend visualization.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 270 }}>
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
            <div className="flex flex-wrap items-center gap-3 min-w-0 w-full sm:w-auto sm:flex-1 sm:min-w-[260px]">
              <div className="relative w-full sm:flex-1 sm:max-w-sm sm:min-w-[220px]">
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
                {availableLanguages.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>

              <select
                value={algorithmFilter}
                onChange={(e) => setAlgorithmFilter(e.target.value)}
                className="brand-input px-3.5 py-2 text-sm font-medium"
                aria-label="Filter by algorithm"
              >
                {availableAlgorithms.map((algo) => (
                  <option key={algo.id} value={algo.id}>
                    {algo.label} ({algo.count})
                  </option>
                ))}
              </select>

              <select
                value={logSortBy}
                onChange={(e) =>
                  setLogSortBy(
                    e.target.value as 'newest' | 'oldest' | 'confidence_high' | 'confidence_low'
                  )
                }
                className="brand-input px-3.5 py-2 text-sm font-medium"
                aria-label="Sort live logs"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="confidence_high">Highest Confidence</option>
                <option value="confidence_low">Lowest Confidence</option>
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
                  <th className="px-4 py-3">Algorithm</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-border">
                {loadingLogs && filteredLogs.length === 0 ? (
                  <TableRowsSkeleton rows={5} cols={7} />
                ) : filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-sm text-cream-text2">
                      <div className="space-y-2">
                        <p>No sentiment analysis logs found matching your filters.</p>
                        {(sentimentFilter !== 'all' ||
                          languageFilter !== 'all' ||
                          algorithmFilter !== 'all' ||
                          searchQuery.trim()) && (
                          <button
                            type="button"
                            onClick={() => {
                              setSentimentFilter('all');
                              setLanguageFilter('all');
                              setAlgorithmFilter('all');
                              setSearchQuery('');
                            }}
                            className="brand-btn-secondary px-3 py-1.5 text-xs font-bold"
                          >
                            Reset All Filters
                          </button>
                        )}
                      </div>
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
                        <td className="px-4 py-3.5 text-xs font-semibold">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              log.languageClassification === 'Mansaka'
                                ? 'bg-forest-500/15 text-forest-800'
                                : log.languageClassification === 'Mixed Mansaka'
                                ? 'bg-gold-500/15 text-gold-800'
                                : 'bg-cream-tint text-cream-text2'
                            }`}
                          >
                            {log.languageClassification}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-xs font-mono font-semibold text-forest-700">
                          {formatAlgorithmName(log.modelUsed)}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-cream-text2 truncate max-w-[120px]" title={log.userEmail}>
                          {log.userEmail}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs text-cream-text3 whitespace-nowrap">
                          {log.createdAt ? new Date(log.createdAt).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'Just now'}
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

      {/* Tab: Model Evaluation & Metrics */}
      {activeTab === 'metrics' && (
        <div className="space-y-6">
          {/* Header Controls & Architecture Switcher */}
          <div className="brand-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-cream-text flex items-center gap-2">
                  <BarChart3 className="h-5 w-5 text-forest-700" />
                  <span>NLP Model Evaluation &amp; Metrics</span>
                </h3>
                <p className="text-xs text-cream-text2">
                  Multi-class evaluation across Mansaka dialect registers. Assesses Precision, Recall, F1-Score, and Confusion Matrix against gold-standard annotations.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Dialect Filter */}
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-cream-text2">Dialect Register:</span>
                  <select
                    value={evalDialectFilter}
                    onChange={(e) => setEvalDialectFilter(e.target.value as 'all' | 'Mansaka' | 'Mixed Mansaka')}
                    aria-label="Filter benchmark dialect register"
                    className="brand-input px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="all">All Registers ({allEvaluationItems.length})</option>
                    <option value="Mansaka">Pure Mansaka ({allEvaluationItems.filter((i) => i.dialect === 'Mansaka').length})</option>
                    <option value="Mixed Mansaka">Mixed Mansaka ({allEvaluationItems.filter((i) => i.dialect === 'Mixed Mansaka').length})</option>
                  </select>
                </div>

                {/* Add Test Case Button */}
                <button
                  type="button"
                  onClick={() => setBenchmarkModalOpen(true)}
                  className="brand-btn-primary flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Test Case</span>
                </button>

                {/* Export Report */}
                <button
                  type="button"
                  onClick={handleExportEvaluationReport}
                  className="brand-btn-secondary flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
                  title="Export evaluation results to CSV"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Report</span>
                </button>
              </div>
            </div>

            {/* Model Architecture Selector Tabs */}
            <div className="space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-cream-text3">
                Select Active Evaluation Model Architecture
              </span>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    id: 'ensemble' as const,
                    name: 'Ensemble Hybrid',
                    badge: 'Production Default',
                    formula: 'Rule Lexicon + Confidence Margin',
                  },
                  {
                    id: 'naive_bayes' as const,
                    name: 'Multinomial Naive Bayes',
                    badge: 'Probabilistic',
                    formula: 'P(c|w) ∝ P(c) ∏ P(w|c)',
                  },
                  {
                    id: 'svm' as const,
                    name: 'Support Vector Machine',
                    badge: 'Linear Margin',
                    formula: 'Max Margin Hyperplane w·x + b',
                  },
                  {
                    id: 'logistic_regression' as const,
                    name: 'Logistic Regression',
                    badge: 'Softmax Linear',
                    formula: 'P(y=c|x) = softmax(w·x + b)',
                  },
                ].map((m) => {
                  const mEval = allModelEvaluations.find((e) => e.model === m.id);
                  const isSelected = evalModel === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setEvalModel(m.id)}
                      className={`relative flex flex-col items-start rounded-[14px] border p-3.5 text-left transition-all ${
                        isSelected
                          ? 'border-forest-600 bg-forest-50/70 shadow-xs ring-2 ring-forest-600/20'
                          : 'border-cream-border bg-cream-surface hover:border-forest-300 hover:bg-cream-tint/30'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="font-display text-xs font-bold text-cream-text">{m.name}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isSelected ? 'bg-forest-600 text-white dark:bg-gold-500 dark:text-forest-900' : 'bg-cream-tint text-cream-text2'
                          }`}
                        >
                          {m.badge}
                        </span>
                      </div>
                      <span className="mt-1 font-mono text-[10px] text-cream-text3">{m.formula}</span>
                      <div className="mt-2.5 flex w-full items-center justify-between border-t border-cream-border/60 pt-2 text-xs">
                        <span className="text-[11px] text-cream-text2">Acc:</span>
                        <span className="font-mono font-bold text-forest-800">
                          {mEval ? `${(mEval.accuracy * 100).toFixed(1)}%` : '—'}
                        </span>
                        <span className="text-[11px] text-cream-text2">Macro F1:</span>
                        <span className="font-mono font-bold text-gold-800">
                          {mEval ? `${(mEval.macroF1 * 100).toFixed(1)}%` : '—'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* High-Level Metric Cards (6-Column Grid) */}
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
            {/* Overall Accuracy */}
            <div className="brand-card p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-cream-text3">Accuracy</span>
                <Target className="h-4 w-4 text-forest-600" />
              </div>
              <div className="font-mono text-2xl font-black text-forest-800">
                {(activeModelEval.accuracy * 100).toFixed(1)}%
              </div>
              <p className="text-[11px] text-cream-text2">
                {activeModelEval.correctCount} / {activeModelEval.totalSamples} correct
              </p>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-cream-border">
                <div
                  className="h-full rounded-full bg-forest-600 transition-all duration-500"
                  style={{ width: `${Math.min(100, activeModelEval.accuracy * 100)}%` }}
                />
              </div>
            </div>

            {/* Macro Precision */}
            <div className="brand-card p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-cream-text3">Macro Precision</span>
                <CheckCircle2 className="h-4 w-4 text-blue-600" />
              </div>
              <div className="font-mono text-2xl font-black text-blue-800">
                {(activeModelEval.macroPrecision * 100).toFixed(1)}%
              </div>
              <p className="text-[11px] text-cream-text2">
                Mean across 3 classes
              </p>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-cream-border">
                <div
                  className="h-full rounded-full bg-blue-600 transition-all duration-500"
                  style={{ width: `${Math.min(100, activeModelEval.macroPrecision * 100)}%` }}
                />
              </div>
            </div>

            {/* Macro Recall */}
            <div className="brand-card p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-cream-text3">Macro Recall</span>
                <Scale className="h-4 w-4 text-amber-600" />
              </div>
              <div className="font-mono text-2xl font-black text-amber-800">
                {(activeModelEval.macroRecall * 100).toFixed(1)}%
              </div>
              <p className="text-[11px] text-cream-text2">
                Mean class sensitivity
              </p>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-cream-border">
                <div
                  className="h-full rounded-full bg-amber-600 transition-all duration-500"
                  style={{ width: `${Math.min(100, activeModelEval.macroRecall * 100)}%` }}
                />
              </div>
            </div>

            {/* Macro F1-Score */}
            <div className="brand-card p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-cream-text3">Macro F1</span>
                <Sparkles className="h-4 w-4 text-purple-600" />
              </div>
              <div className="font-mono text-2xl font-black text-purple-800">
                {(activeModelEval.macroF1 * 100).toFixed(1)}%
              </div>
              <p className="text-[11px] text-cream-text2">
                Harmonic mean (P &amp; R)
              </p>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-cream-border">
                <div
                  className="h-full rounded-full bg-purple-600 transition-all duration-500"
                  style={{ width: `${Math.min(100, activeModelEval.macroF1 * 100)}%` }}
                />
              </div>
            </div>

            {/* Weighted F1-Score */}
            <div className="brand-card p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-cream-text3">Weighted F1</span>
                <Layers className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="font-mono text-2xl font-black text-emerald-800">
                {(activeModelEval.weightedF1 * 100).toFixed(1)}%
              </div>
              <p className="text-[11px] text-cream-text2">
                Support-weighted balance
              </p>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-cream-border">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all duration-500"
                  style={{ width: `${Math.min(100, activeModelEval.weightedF1 * 100)}%` }}
                />
              </div>
            </div>

            {/* Mean Confidence */}
            <div className="brand-card p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-cream-text3">Mean Confidence</span>
                <Activity className="h-4 w-4 text-gold-600" />
              </div>
              <div className="font-mono text-2xl font-black text-gold-800">
                {(activeModelEval.avgConfidence * 100).toFixed(1)}%
              </div>
              <p className="text-[11px] text-cream-text2">
                Average model certainty
              </p>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-cream-border">
                <div
                  className="h-full rounded-full bg-gold-600 transition-all duration-500"
                  style={{ width: `${Math.min(100, activeModelEval.avgConfidence * 100)}%` }}
                />
              </div>
            </div>
          </div>

          {/* Section: Multi-Model Performance Comparison & Architectural Profiles */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Chart: Bar Comparison */}
            <div className="brand-card space-y-4 p-5 lg:col-span-7">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-display text-sm font-bold text-cream-text flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-forest-700" />
                    <span>Multi-Model Benchmark Comparison</span>
                  </h4>
                  <p className="text-xs text-cream-text2">
                    Direct comparison of 4 classification algorithms evaluated on identical test samples.
                  </p>
                </div>
              </div>

              <div className="h-[270px] w-full pt-2">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 480, height: 270 }}>
                  <BarChart data={comparisonChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e8e2d5" vertical={false} />
                    <XAxis
                      dataKey="metric"
                      stroke="#8c8273"
                      fontSize={11}
                      tickLine={false}
                    />
                    <YAxis
                      stroke="#8c8273"
                      fontSize={11}
                      domain={[0, 100]}
                      tickFormatter={(val) => `${val}%`}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(val) => [`${val}%`, '']}
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        border: '1px solid #d4ccb8',
                        borderRadius: '12px',
                        fontSize: '12px',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                    <Bar dataKey="Ensemble" fill="#234c38" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Naive Bayes" fill="#d97706" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="SVM" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Logistic Regression" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Model Profile & Architecture Details */}
            <div className="brand-card space-y-3 p-5 lg:col-span-5">
              <h4 className="font-display text-sm font-bold text-cream-text flex items-center gap-2">
                <Sliders className="h-4 w-4 text-forest-700" />
                <span>Inductive Bias &amp; Low-Resource Resilience</span>
              </h4>
              <p className="text-xs text-cream-text2">
                Evaluation characteristics across the four supported algorithm paradigms.
              </p>

              <div className="space-y-2.5 text-xs">
                <div className="rounded-[12px] border border-cream-border bg-cream-surface p-2.5">
                  <div className="flex items-center justify-between font-bold text-forest-800">
                    <span>Ensemble Hybrid (Lexicon + Margin)</span>
                    <span className="font-mono text-[11px] text-forest-700">Production</span>
                  </div>
                  <p className="mt-1 text-[11px] text-cream-text2">
                    Combines lexical root matching with margin distance. Zero-shot resilience for rare indigenous morphology without requiring extensive supervised fine-tuning.
                  </p>
                </div>

                <div className="rounded-[12px] border border-cream-border bg-cream-surface p-2.5">
                  <div className="flex items-center justify-between font-bold text-amber-800">
                    <span>Multinomial Naive Bayes</span>
                    <span className="font-mono text-[11px] text-amber-700">Probabilistic</span>
                  </div>
                  <p className="mt-1 text-[11px] text-cream-text2">
                    Calculates posterior probability with additive Laplace smoothing. Extremely fast inference, with strong discriminative power on clear emotion keywords.
                  </p>
                </div>

                <div className="rounded-[12px] border border-cream-border bg-cream-surface p-2.5">
                  <div className="flex items-center justify-between font-bold text-blue-800">
                    <span>Support Vector Machine (Linear SVM)</span>
                    <span className="font-mono text-[11px] text-blue-700">Max Margin</span>
                  </div>
                  <p className="mt-1 text-[11px] text-cream-text2">
                    Separates sentiment clusters using maximum margin hyperplanes in high-dimensional n-gram space. Resilient to token sparsity in dialect boundaries.
                  </p>
                </div>

                <div className="rounded-[12px] border border-cream-border bg-cream-surface p-2.5">
                  <div className="flex items-center justify-between font-bold text-purple-800">
                    <span>Logistic Regression (Multinomial)</span>
                    <span className="font-mono text-[11px] text-purple-700">Softmax Linear</span>
                  </div>
                  <p className="mt-1 text-[11px] text-cream-text2">
                    Computes calibrated softmax class probabilities over weighted lexical features, intensifiers, and negation modifiers in Mixed Mansaka sentences.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Section: Per-Class Table & 3x3 Heatmap Confusion Matrix */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Per-Class Metrics Table */}
            <div className="brand-card space-y-4 p-5 lg:col-span-6">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-display text-sm font-bold text-cream-text">
                    Per-Class Classification Metrics
                  </h4>
                  <p className="text-xs text-cream-text2">
                    Model: <strong className="text-forest-800">{activeModelEval.modelLabel}</strong>
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-cream-border bg-cream-tint/60 text-[11px] font-bold uppercase tracking-wider text-cream-text2">
                    <tr>
                      <th className="px-3 py-2.5">Class</th>
                      <th className="px-2.5 py-2.5 text-center">Support</th>
                      <th className="px-2.5 py-2.5 text-center" title="True Positives">TP</th>
                      <th className="px-2.5 py-2.5 text-center" title="False Positives">FP</th>
                      <th className="px-2.5 py-2.5 text-center" title="False Negatives">FN</th>
                      <th className="px-2.5 py-2.5 text-right">Precision</th>
                      <th className="px-2.5 py-2.5 text-right">Recall</th>
                      <th className="px-3 py-2.5 text-right">F1-Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-border">
                    {/* Positive Class */}
                    <tr className="hover:bg-cream-tint/30">
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1.5 font-bold text-semantic-green">
                          <Smile className="h-4 w-4" />
                          <span>Positive</span>
                        </span>
                      </td>
                      <td className="px-2.5 py-3 text-center font-mono font-semibold text-cream-text">
                        {activeModelEval.perClass.positive.support}
                      </td>
                      <td className="px-2.5 py-3 text-center font-mono text-semantic-green font-bold">
                        {activeModelEval.perClass.positive.tp}
                      </td>
                      <td className="px-2.5 py-3 text-center font-mono text-cream-text3">
                        {activeModelEval.perClass.positive.fp}
                      </td>
                      <td className="px-2.5 py-3 text-center font-mono text-cream-text3">
                        {activeModelEval.perClass.positive.fn}
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono font-bold text-cream-text">
                        {(activeModelEval.perClass.positive.precision * 100).toFixed(1)}%
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono font-bold text-cream-text">
                        {(activeModelEval.perClass.positive.recall * 100).toFixed(1)}%
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-forest-700">
                        {(activeModelEval.perClass.positive.f1 * 100).toFixed(1)}%
                      </td>
                    </tr>

                    {/* Negative Class */}
                    <tr className="hover:bg-cream-tint/30">
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1.5 font-bold text-semantic-red-dark">
                          <Frown className="h-4 w-4" />
                          <span>Negative</span>
                        </span>
                      </td>
                      <td className="px-2.5 py-3 text-center font-mono font-semibold text-cream-text">
                        {activeModelEval.perClass.negative.support}
                      </td>
                      <td className="px-2.5 py-3 text-center font-mono text-semantic-red-dark font-bold">
                        {activeModelEval.perClass.negative.tp}
                      </td>
                      <td className="px-2.5 py-3 text-center font-mono text-cream-text3">
                        {activeModelEval.perClass.negative.fp}
                      </td>
                      <td className="px-2.5 py-3 text-center font-mono text-cream-text3">
                        {activeModelEval.perClass.negative.fn}
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono font-bold text-cream-text">
                        {(activeModelEval.perClass.negative.precision * 100).toFixed(1)}%
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono font-bold text-cream-text">
                        {(activeModelEval.perClass.negative.recall * 100).toFixed(1)}%
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-forest-700">
                        {(activeModelEval.perClass.negative.f1 * 100).toFixed(1)}%
                      </td>
                    </tr>

                    {/* Neutral Class */}
                    <tr className="hover:bg-cream-tint/30">
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1.5 font-bold text-gold-700">
                          <Meh className="h-4 w-4" />
                          <span>Neutral</span>
                        </span>
                      </td>
                      <td className="px-2.5 py-3 text-center font-mono font-semibold text-cream-text">
                        {activeModelEval.perClass.neutral.support}
                      </td>
                      <td className="px-2.5 py-3 text-center font-mono text-gold-700 font-bold">
                        {activeModelEval.perClass.neutral.tp}
                      </td>
                      <td className="px-2.5 py-3 text-center font-mono text-cream-text3">
                        {activeModelEval.perClass.neutral.fp}
                      </td>
                      <td className="px-2.5 py-3 text-center font-mono text-cream-text3">
                        {activeModelEval.perClass.neutral.fn}
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono font-bold text-cream-text">
                        {(activeModelEval.perClass.neutral.precision * 100).toFixed(1)}%
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono font-bold text-cream-text">
                        {(activeModelEval.perClass.neutral.recall * 100).toFixed(1)}%
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-forest-700">
                        {(activeModelEval.perClass.neutral.f1 * 100).toFixed(1)}%
                      </td>
                    </tr>
                  </tbody>

                  {/* Summary Footer */}
                  <tfoot className="border-t-2 border-cream-border bg-cream-tint/40 font-semibold text-cream-text">
                    <tr>
                      <td className="px-3 py-2.5 font-bold">Macro Average</td>
                      <td className="px-2.5 py-2.5 text-center font-mono">{activeModelEval.totalSamples}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono font-bold text-forest-700">
                        {activeModelEval.correctCount}
                      </td>
                      <td className="px-2.5 py-2.5 text-center font-mono">
                        {activeModelEval.totalSamples - activeModelEval.correctCount}
                      </td>
                      <td className="px-2.5 py-2.5 text-center font-mono">
                        {activeModelEval.totalSamples - activeModelEval.correctCount}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono font-bold">
                        {(activeModelEval.macroPrecision * 100).toFixed(1)}%
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono font-bold">
                        {(activeModelEval.macroRecall * 100).toFixed(1)}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-forest-800">
                        {(activeModelEval.macroF1 * 100).toFixed(1)}%
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* 3x3 Heatmap Confusion Matrix */}
            <div className="brand-card space-y-4 p-5 lg:col-span-6">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-display text-sm font-bold text-cream-text">
                    Confusion Matrix (3×3 Heatmap)
                  </h4>
                  <p className="text-xs text-cream-text2">
                    Rows: <strong>Ground Truth (Actual)</strong> &nbsp;|&nbsp; Columns: <strong>Predicted</strong>
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-center text-xs">
                  <thead>
                    <tr className="text-[11px] font-bold uppercase tracking-wider text-cream-text2">
                      <th className="p-2 text-left text-cream-text3">Actual \ Pred</th>
                      <th className="p-2 text-semantic-green">Pred Positive</th>
                      <th className="p-2 text-semantic-red-dark">Pred Negative</th>
                      <th className="p-2 text-gold-700">Pred Neutral</th>
                      <th className="p-2 text-cream-text font-bold">Class Recall</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-border">
                    {/* Actual Positive Row */}
                    <tr>
                      <td className="p-2 text-left font-bold text-semantic-green flex items-center gap-1.5 pt-3">
                        <Smile className="h-3.5 w-3.5" />
                        <span>Actual Pos</span>
                      </td>
                      {/* Pos -> Pos (TP) */}
                      <td className="p-2">
                        <div className="rounded-[10px] border border-emerald-500/30 bg-emerald-500/15 p-2 font-mono font-bold text-emerald-800">
                          <div className="text-base">{activeModelEval.confusionMatrix.positive.positive}</div>
                          <div className="text-[10px] text-emerald-700 font-medium">
                            {activeModelEval.perClass.positive.support > 0
                              ? `${((activeModelEval.confusionMatrix.positive.positive / activeModelEval.perClass.positive.support) * 100).toFixed(0)}%`
                              : '0%'}
                          </div>
                        </div>
                      </td>
                      {/* Pos -> Neg (FN) */}
                      <td className="p-2">
                        <div
                          className={`rounded-[10px] border p-2 font-mono font-bold ${
                            activeModelEval.confusionMatrix.positive.negative > 0
                              ? 'border-semantic-red/30 bg-semantic-red/15 text-semantic-red-dark'
                              : 'border-cream-border/60 bg-cream-surface text-cream-text3'
                          }`}
                        >
                          <div className="text-base">{activeModelEval.confusionMatrix.positive.negative}</div>
                          <div className="text-[10px] font-medium">err</div>
                        </div>
                      </td>
                      {/* Pos -> Neu (FN) */}
                      <td className="p-2">
                        <div
                          className={`rounded-[10px] border p-2 font-mono font-bold ${
                            activeModelEval.confusionMatrix.positive.neutral > 0
                              ? 'border-gold-500/30 bg-gold-500/15 text-gold-800'
                              : 'border-cream-border/60 bg-cream-surface text-cream-text3'
                          }`}
                        >
                          <div className="text-base">{activeModelEval.confusionMatrix.positive.neutral}</div>
                          <div className="text-[10px] font-medium">err</div>
                        </div>
                      </td>
                      {/* Pos Recall */}
                      <td className="p-2 font-mono font-bold text-forest-800">
                        {(activeModelEval.perClass.positive.recall * 100).toFixed(1)}%
                      </td>
                    </tr>

                    {/* Actual Negative Row */}
                    <tr>
                      <td className="p-2 text-left font-bold text-semantic-red-dark flex items-center gap-1.5 pt-3">
                        <Frown className="h-3.5 w-3.5" />
                        <span>Actual Neg</span>
                      </td>
                      {/* Neg -> Pos (FP) */}
                      <td className="p-2">
                        <div
                          className={`rounded-[10px] border p-2 font-mono font-bold ${
                            activeModelEval.confusionMatrix.negative.positive > 0
                              ? 'border-semantic-red/30 bg-semantic-red/15 text-semantic-red-dark'
                              : 'border-cream-border/60 bg-cream-surface text-cream-text3'
                          }`}
                        >
                          <div className="text-base">{activeModelEval.confusionMatrix.negative.positive}</div>
                          <div className="text-[10px] font-medium">err</div>
                        </div>
                      </td>
                      {/* Neg -> Neg (TP) */}
                      <td className="p-2">
                        <div className="rounded-[10px] border border-emerald-500/30 bg-emerald-500/15 p-2 font-mono font-bold text-emerald-800">
                          <div className="text-base">{activeModelEval.confusionMatrix.negative.negative}</div>
                          <div className="text-[10px] text-emerald-700 font-medium">
                            {activeModelEval.perClass.negative.support > 0
                              ? `${((activeModelEval.confusionMatrix.negative.negative / activeModelEval.perClass.negative.support) * 100).toFixed(0)}%`
                              : '0%'}
                          </div>
                        </div>
                      </td>
                      {/* Neg -> Neu (FN) */}
                      <td className="p-2">
                        <div
                          className={`rounded-[10px] border p-2 font-mono font-bold ${
                            activeModelEval.confusionMatrix.negative.neutral > 0
                              ? 'border-gold-500/30 bg-gold-500/15 text-gold-800'
                              : 'border-cream-border/60 bg-cream-surface text-cream-text3'
                          }`}
                        >
                          <div className="text-base">{activeModelEval.confusionMatrix.negative.neutral}</div>
                          <div className="text-[10px] font-medium">err</div>
                        </div>
                      </td>
                      {/* Neg Recall */}
                      <td className="p-2 font-mono font-bold text-forest-800">
                        {(activeModelEval.perClass.negative.recall * 100).toFixed(1)}%
                      </td>
                    </tr>

                    {/* Actual Neutral Row */}
                    <tr>
                      <td className="p-2 text-left font-bold text-gold-700 flex items-center gap-1.5 pt-3">
                        <Meh className="h-3.5 w-3.5" />
                        <span>Actual Neu</span>
                      </td>
                      {/* Neu -> Pos (FP) */}
                      <td className="p-2">
                        <div
                          className={`rounded-[10px] border p-2 font-mono font-bold ${
                            activeModelEval.confusionMatrix.neutral.positive > 0
                              ? 'border-gold-500/30 bg-gold-500/15 text-gold-800'
                              : 'border-cream-border/60 bg-cream-surface text-cream-text3'
                          }`}
                        >
                          <div className="text-base">{activeModelEval.confusionMatrix.neutral.positive}</div>
                          <div className="text-[10px] font-medium">err</div>
                        </div>
                      </td>
                      {/* Neu -> Neg (FP) */}
                      <td className="p-2">
                        <div
                          className={`rounded-[10px] border p-2 font-mono font-bold ${
                            activeModelEval.confusionMatrix.neutral.negative > 0
                              ? 'border-gold-500/30 bg-gold-500/15 text-gold-800'
                              : 'border-cream-border/60 bg-cream-surface text-cream-text3'
                          }`}
                        >
                          <div className="text-base">{activeModelEval.confusionMatrix.neutral.negative}</div>
                          <div className="text-[10px] font-medium">err</div>
                        </div>
                      </td>
                      {/* Neu -> Neu (TP) */}
                      <td className="p-2">
                        <div className="rounded-[10px] border border-emerald-500/30 bg-emerald-500/15 p-2 font-mono font-bold text-emerald-800">
                          <div className="text-base">{activeModelEval.confusionMatrix.neutral.neutral}</div>
                          <div className="text-[10px] text-emerald-700 font-medium">
                            {activeModelEval.perClass.neutral.support > 0
                              ? `${((activeModelEval.confusionMatrix.neutral.neutral / activeModelEval.perClass.neutral.support) * 100).toFixed(0)}%`
                              : '0%'}
                          </div>
                        </div>
                      </td>
                      {/* Neu Recall */}
                      <td className="p-2 font-mono font-bold text-forest-800">
                        {(activeModelEval.perClass.neutral.recall * 100).toFixed(1)}%
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Section: Test Sentence Inspector & Gold Standard Benchmark Corpus */}
          <div className="brand-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-4">
              <div>
                <h4 className="font-display text-sm font-bold text-cream-text flex items-center gap-2">
                  <Database className="h-4 w-4 text-forest-700" />
                  <span>Benchmark Evaluation Corpus ({displayedPredictions.length} cases)</span>
                </h4>
                <p className="text-xs text-cream-text2">
                  Ground truth annotations compiled from cultural oral histories and community educational archives.
                </p>
              </div>

              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2.5">
                {/* Search */}
                <div className="relative min-w-[200px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cream-text3" />
                  <input
                    type="text"
                    value={evalSearchQuery}
                    onChange={(e) => setEvalSearchQuery(e.target.value)}
                    placeholder="Search sentence or gloss..."
                    className="brand-input w-full pl-8 pr-3 py-1.5 text-xs"
                  />
                </div>

                {/* Outcome Filter Buttons */}
                <div className="inline-flex items-center gap-1 rounded-[12px] border border-cream-border bg-cream-tint p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setEvalOutcomeFilter('all')}
                    className={`rounded-[10px] px-3 py-1 transition-colors ${
                      evalOutcomeFilter === 'all'
                        ? 'bg-cream-surface text-cream-text shadow-xs'
                        : 'text-cream-text2 hover:text-cream-text'
                    }`}
                  >
                    All ({activeModelEval.totalSamples})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEvalOutcomeFilter('correct')}
                    className={`rounded-[10px] px-3 py-1 transition-colors ${
                      evalOutcomeFilter === 'correct'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-cream-text2 hover:text-emerald-700'
                    }`}
                  >
                    Correct ({activeModelEval.correctCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEvalOutcomeFilter('incorrect')}
                    className={`rounded-[10px] px-3 py-1 transition-colors ${
                      evalOutcomeFilter === 'incorrect'
                        ? 'bg-semantic-red text-white shadow-xs'
                        : 'text-cream-text2 hover:text-semantic-red-dark'
                    }`}
                  >
                    Misclassified ({activeModelEval.totalSamples - activeModelEval.correctCount})
                  </button>
                </div>
              </div>
            </div>

            {/* Benchmark Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-cream-border bg-cream-tint/60 text-[11px] font-bold uppercase tracking-wider text-cream-text2">
                  <tr>
                    <th className="px-3.5 py-3">Sentence &amp; English Translation</th>
                    <th className="px-3 py-3">Dialect</th>
                    <th className="px-3 py-3">Domain</th>
                    <th className="px-3 py-3">Ground Truth</th>
                    <th className="px-3 py-3">Prediction</th>
                    <th className="px-3 py-3 text-right">Confidence</th>
                    <th className="px-3 py-3 text-center">Status</th>
                    <th className="px-2 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-border">
                  {displayedPredictions.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-xs text-cream-text3">
                        No benchmark sentences match the current filter or query.
                      </td>
                    </tr>
                  ) : (
                    displayedPredictions.map((pred) => (
                      <tr key={pred.item.id} className="hover:bg-cream-tint/25">
                        <td className="px-3.5 py-3 max-w-md">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-cream-text">{pred.item.text}</p>
                            {pred.item.needsLinguisticReview && (
                              <span
                                title={pred.item.reviewNote ?? 'Flagged for Mansaka speaker review'}
                                className="rounded-full border border-terracotta/40 bg-terracotta/10 px-2 py-0.5 text-[10px] font-bold text-terracotta"
                              >
                                Needs Native Review
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] italic text-cream-text3">{pred.item.translation}</p>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              pred.item.dialect === 'Mansaka'
                                ? 'bg-forest-500/15 text-forest-800'
                                : 'bg-gold-500/15 text-gold-800'
                            }`}
                          >
                            {pred.item.dialect}
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span className="rounded-[8px] bg-cream-tint px-2 py-0.5 text-[10px] font-medium text-cream-text2">
                            {pred.item.domain}
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              pred.item.groundTruth === 'positive'
                                ? 'bg-semantic-green/15 text-semantic-green'
                                : pred.item.groundTruth === 'negative'
                                ? 'bg-semantic-red/15 text-semantic-red-dark'
                                : 'bg-gold-500/15 text-gold-700'
                            }`}
                          >
                            {pred.item.groundTruth === 'positive' && <Smile className="h-3 w-3" />}
                            {pred.item.groundTruth === 'negative' && <Frown className="h-3 w-3" />}
                            {pred.item.groundTruth === 'neutral' && <Meh className="h-3 w-3" />}
                            <span className="capitalize">{pred.item.groundTruth}</span>
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              pred.predicted === 'positive'
                                ? 'bg-semantic-green/15 text-semantic-green'
                                : pred.predicted === 'negative'
                                ? 'bg-semantic-red/15 text-semantic-red-dark'
                                : 'bg-gold-500/15 text-gold-700'
                            }`}
                          >
                            {pred.predicted === 'positive' && <Smile className="h-3 w-3" />}
                            {pred.predicted === 'negative' && <Frown className="h-3 w-3" />}
                            {pred.predicted === 'neutral' && <Meh className="h-3 w-3" />}
                            <span className="capitalize">{pred.predicted}</span>
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-cream-text">
                          {(pred.confidence * 100).toFixed(0)}%
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          {pred.isCorrect ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              <Check className="h-3 w-3" />
                              <span>Correct</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-semantic-red/15 px-2.5 py-0.5 text-[10px] font-bold text-semantic-red-dark">
                              <XCircle className="h-3 w-3" />
                              <span>Misclassified</span>
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-3 text-right whitespace-nowrap">
                          {pred.item.isCustom ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomBenchmark(pred.item.id)}
                              aria-label="Delete custom test case"
                              className="rounded p-1 text-cream-text3 hover:bg-semantic-red/10 hover:text-semantic-red-dark"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <span className="text-[10px] text-cream-text3 font-mono">core</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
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
              Enter feedback to evaluate sentiment. The system strictly classifies <strong>Mansaka</strong> and <strong>Mixed Mansaka</strong>; other languages without Mansaka are rejected.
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

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold text-cream-text mb-1">Language Classification</label>
                <select
                  value={simLang}
                  onChange={(e) => setSimLang(e.target.value as 'auto' | 'Mansaka' | 'Mixed Mansaka')}
                  className="brand-input w-full p-2.5 text-sm"
                >
                  <option value="auto">Auto-Detect (Mansaka / Mixed)</option>
                  <option value="Mansaka">Mansaka</option>
                  <option value="Mixed Mansaka">Mixed Mansaka</option>
                </select>
                <p className="mt-1 text-[11px] text-cream-text3">
                  Only Mansaka and Mixed Mansaka accepted.
                </p>
              </div>

              <div className="flex items-center pt-2">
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

          <div className="brand-card space-y-4 p-6 bg-forest-900/5 dark:bg-forest-900/35 flex flex-col justify-between">
            <div>
              <h3 className="font-display text-lg font-bold text-cream-text mb-2">Analysis Result</h3>
              {simResult ? (
                <div className="space-y-4 mt-4">
                  {simResult.languageClassification.includes('Rejected') ? (
                    <div className="rounded-[16px] border border-semantic-red/40 bg-semantic-red/5 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-cream-text2">Classification Status</span>
                        <span className="px-3 py-1 rounded-full text-xs font-bold uppercase bg-semantic-red/20 text-semantic-red-dark">
                          REJECTED
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-cream-text2">Language</span>
                        <span className="text-xs font-bold text-semantic-red-dark">Non-Mansaka</span>
                      </div>
                      <div className="rounded-[12px] bg-white/70 p-3 text-xs leading-relaxed text-semantic-red-dark">
                        This text contains no Mansaka vocabulary or grammatical markers. The system only classifies <strong>Mansaka</strong> and <strong>Mixed Mansaka</strong>; other languages without Mansaka are rejected and not logged to Firestore.
                      </div>
                    </div>
                  ) : (
                    <>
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
                          <span className="inline-flex items-center rounded-full bg-forest-500/15 px-2.5 py-0.5 text-xs font-bold text-forest-800">
                            {simResult.languageClassification}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-forest-800 font-medium text-center">
                        Successfully saved to <code className="font-mono bg-forest-500/10 px-1 py-0.5 rounded">sentiment_logs</code>. Check the Live Logs tab!
                      </p>
                    </>
                  )}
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

            <div className="flex flex-wrap items-center gap-2.5">
              {hasUnsavedDictChanges && (
                <span className="rounded-full border border-terracotta/40 bg-terracotta/10 px-2.5 py-1 text-[11px] font-bold text-terracotta">
                  Unsaved changes
                </span>
              )}
              <select
                value={selectedDatasetId}
                onChange={(e) => setSelectedDatasetId(e.target.value)}
                disabled={hasUnsavedDictChanges}
                title={hasUnsavedDictChanges ? 'Save changes to Firestore before switching dictionaries' : undefined}
                className="brand-input px-3.5 py-2 text-sm font-medium disabled:opacity-60"
              >
                {datasets.map((d) => (
                  <option key={d.datasetId} value={d.datasetId}>
                    {d.name} ({d.datasetId})
                  </option>
                ))}
              </select>

              {/* Download Template Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setTemplateMenuOpen(!templateMenuOpen)}
                  className="brand-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
                  title="Download dictionary template for uploading"
                >
                  <Download className="h-3.5 w-3.5 text-forest-700" />
                  <span>Download Template</span>
                  <ChevronDown className={`h-3 w-3 text-cream-text2 transition-transform ${templateMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {templateMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setTemplateMenuOpen(false)}
                    />
                    <div className="absolute right-0 top-full mt-1.5 w-72 rounded-[14px] border border-cream-border bg-cream-surface p-2 shadow-2xl z-40 space-y-1">
                      <div className="px-2.5 py-1.5 border-b border-cream-border/60">
                        <p className="text-[11px] font-bold text-cream-text">Dictionary Upload Templates</p>
                        <p className="text-[10px] text-cream-text2">Download pre-formatted templates for Mansaka lexicons</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadCsvTemplate('two_column')}
                        className="w-full flex items-start gap-2.5 rounded-[10px] p-2 text-left text-xs font-medium text-cream-text hover:bg-forest-50 hover:text-forest-900 transition-colors"
                      >
                        <FileText className="h-4 w-4 text-forest-600 mt-0.5 shrink-0" />
                        <div>
                          <div className="font-semibold text-xs text-forest-900">CSV Template (2-Column)</div>
                          <div className="text-[10px] text-cream-text2">word, sentiment (positive/negative/neutral)</div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadCsvTemplate('three_column')}
                        className="w-full flex items-start gap-2.5 rounded-[10px] p-2 text-left text-xs font-medium text-cream-text hover:bg-forest-50 hover:text-forest-900 transition-colors"
                      >
                        <FileText className="h-4 w-4 text-gold-600 mt-0.5 shrink-0" />
                        <div>
                          <div className="font-semibold text-xs text-forest-900">CSV Template (3-Column)</div>
                          <div className="text-[10px] text-cream-text2">positive, negative, neutral side-by-side</div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadJsonTemplate}
                        className="w-full flex items-start gap-2.5 rounded-[10px] p-2 text-left text-xs font-medium text-cream-text hover:bg-forest-50 hover:text-forest-900 transition-colors"
                      >
                        <Database className="h-4 w-4 text-forest-700 mt-0.5 shrink-0" />
                        <div>
                          <div className="font-semibold text-xs text-forest-900">JSON Dictionary (Full Schema)</div>
                          <div className="text-[10px] text-cream-text2">Structured object with metadata and lists</div>
                        </div>
                      </button>
                    </div>
                  </>
                )}
              </div>

              <label
                className="brand-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
                title="Import dictionary from JSON file or 2-column CSV (word, sentiment)"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import Dict</span>
                <input
                  type="file"
                  accept=".json,.csv,.txt"
                  onChange={handleFullDictionaryImport}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={handleExportDictionary}
                disabled={!editingDataset}
                className="brand-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
                title="Export current dictionary to JSON"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export JSON</span>
              </button>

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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-display text-sm font-bold text-semantic-green flex items-center gap-1.5">
                      <Smile className="h-4 w-4" />
                      <span>Positive Keywords ({editingDataset.keywordsPositive?.length ?? 0})</span>
                    </h4>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDownloadCategoryTemplate('positive')}
                        className="inline-flex items-center gap-1 rounded-[10px] border border-semantic-green/40 bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-semantic-green hover:bg-white transition-colors"
                        title="Download positive keywords template CSV"
                      >
                        <Download className="h-3 w-3" />
                        <span>Template</span>
                      </button>
                      <label
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[10px] border border-semantic-green/40 bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-semantic-green hover:bg-white transition-colors"
                        title="Upload positive keywords from CSV, TXT, or JSON file"
                      >
                        <Upload className="h-3 w-3" />
                        <span>Upload</span>
                        <input
                          type="file"
                          accept=".csv,.txt,.json"
                          onChange={(e) => handleCategoryFileUpload(e, 'positive')}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setBulkModalCategory('positive');
                          setBulkModalMode('append');
                          setBulkModalText('');
                          setBulkModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-[10px] border border-forest-500/30 bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-forest-800 hover:bg-white transition-colors"
                        title="Paste bulk positive keywords"
                      >
                        <FileText className="h-3 w-3" />
                        <span>Paste</span>
                      </button>
                    </div>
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
                          addSingleKeyword('positive', newPosKeyword);
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => addSingleKeyword('positive', newPosKeyword)}
                      className="brand-btn-primary px-3 py-1.5 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto p-1">
                    {(editingDataset.keywordsPositive || []).map((kw, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1 rounded-full bg-semantic-green/20 px-2.5 py-1 text-xs font-medium text-forest-900">
                        {kw}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDataset({
                              ...editingDataset,
                              keywordsPositive: (editingDataset.keywordsPositive || []).filter((_, i) => i !== idx),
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-display text-sm font-bold text-semantic-red-dark flex items-center gap-1.5">
                      <AlertCircle className="h-4 w-4" />
                      <span>Negative Keywords ({editingDataset.keywordsNegative?.length ?? 0})</span>
                    </h4>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDownloadCategoryTemplate('negative')}
                        className="inline-flex items-center gap-1 rounded-[10px] border border-semantic-red/40 bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-semantic-red-dark hover:bg-white transition-colors"
                        title="Download negative keywords template CSV"
                      >
                        <Download className="h-3 w-3" />
                        <span>Template</span>
                      </button>
                      <label
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[10px] border border-semantic-red/40 bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-semantic-red-dark hover:bg-white transition-colors"
                        title="Upload negative keywords from CSV, TXT, or JSON file"
                      >
                        <Upload className="h-3 w-3" />
                        <span>Upload</span>
                        <input
                          type="file"
                          accept=".csv,.txt,.json"
                          onChange={(e) => handleCategoryFileUpload(e, 'negative')}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setBulkModalCategory('negative');
                          setBulkModalMode('append');
                          setBulkModalText('');
                          setBulkModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-[10px] border border-semantic-red/30 bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-semantic-red-dark hover:bg-white transition-colors"
                        title="Paste bulk negative keywords"
                      >
                        <FileText className="h-3 w-3" />
                        <span>Paste</span>
                      </button>
                    </div>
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
                          addSingleKeyword('negative', newNegKeyword);
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => addSingleKeyword('negative', newNegKeyword)}
                      className="brand-btn-primary px-3 py-1.5 text-xs bg-semantic-red text-white hover:bg-semantic-red-dark"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto p-1">
                    {(editingDataset.keywordsNegative || []).map((kw, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1 rounded-full bg-semantic-red/20 px-2.5 py-1 text-xs font-medium text-semantic-red-dark">
                        {kw}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDataset({
                              ...editingDataset,
                              keywordsNegative: (editingDataset.keywordsNegative || []).filter((_, i) => i !== idx),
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-display text-sm font-bold text-gold-700 flex items-center gap-1.5">
                      <BarChart2 className="h-4 w-4" />
                      <span>Neutral Keywords ({editingDataset.keywordsNeutral?.length ?? 0})</span>
                    </h4>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDownloadCategoryTemplate('neutral')}
                        className="inline-flex items-center gap-1 rounded-[10px] border border-gold-500/40 bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-gold-700 hover:bg-white transition-colors"
                        title="Download neutral keywords template CSV"
                      >
                        <Download className="h-3 w-3" />
                        <span>Template</span>
                      </button>
                      <label
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[10px] border border-gold-500/40 bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-gold-700 hover:bg-white transition-colors"
                        title="Upload neutral keywords from CSV, TXT, or JSON file"
                      >
                        <Upload className="h-3 w-3" />
                        <span>Upload</span>
                        <input
                          type="file"
                          accept=".csv,.txt,.json"
                          onChange={(e) => handleCategoryFileUpload(e, 'neutral')}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setBulkModalCategory('neutral');
                          setBulkModalMode('append');
                          setBulkModalText('');
                          setBulkModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-[10px] border border-gold-500/30 bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-gold-800 hover:bg-white transition-colors"
                        title="Paste bulk neutral keywords"
                      >
                        <FileText className="h-3 w-3" />
                        <span>Paste</span>
                      </button>
                    </div>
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
                          addSingleKeyword('neutral', newNeuKeyword);
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => addSingleKeyword('neutral', newNeuKeyword)}
                      className="brand-btn-primary px-3 py-1.5 text-xs bg-gold-600 hover:bg-gold-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto p-1">
                    {(editingDataset.keywordsNeutral || []).map((kw, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1 rounded-full bg-gold-500/20 px-2.5 py-1 text-xs font-medium text-gold-900">
                        {kw}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDataset({
                              ...editingDataset,
                              keywordsNeutral: (editingDataset.keywordsNeutral || []).filter((_, i) => i !== idx),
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

      {/* Tab 4: Community Feed (Apify Facebook Scraper) */}
      {activeTab === 'community_feed' && (
        <div className="brand-card space-y-6 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cream-border pb-4">
            <div>
              <h3 className="font-display text-lg font-bold text-cream-text flex items-center gap-2">
                <Globe className="h-5 w-5 text-forest-600" />
                <span>Mansaka Community Feed (Apify Actor)</span>
              </h3>
              <p className="text-xs text-cream-text2">
                Load full Apify datasets or run <code className="font-mono">{apifyActorId}</code>, evaluate sentiment polarity, and log results to Firestore.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {apifyEnabled ? (
                <>
                  <button
                    type="button"
                    onClick={() => void loadCachedApifyFeed()}
                    disabled={loadingFbPosts || runningApify}
                    className="brand-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingFbPosts ? 'animate-spin' : ''}`} />
                    <span>{loadingFbPosts ? 'Loading Datasets...' : 'Fetch Datasets'}</span>
                  </button>
                  {runningApify && activeRunId && (
                    <button
                      type="button"
                      onClick={() => void handleAbortApifyRun()}
                      className="inline-flex items-center gap-1.5 rounded-[12px] border border-semantic-red/40 bg-semantic-red-tint px-3.5 py-2 text-xs font-bold text-semantic-red-dark transition hover:bg-semantic-red/15"
                    >
                      <Square className="h-3.5 w-3.5" />
                      <span>Abort Run ({activeRunStatus ?? 'RUNNING'})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleRunApifyScraper()}
                    disabled={runningApify || !apifyConfigured}
                    className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-bold disabled:opacity-50"
                  >
                    <Sparkles className={`h-3.5 w-3.5 text-gold-400 ${runningApify ? 'animate-pulse' : ''}`} />
                    <span>
                      {runningApify
                        ? `Running (${activeRunStatus ?? 'STARTING'})...`
                        : 'Run Apify Scraper'}
                    </span>
                  </button>
                </>
              ) : (
                onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="brand-btn-primary px-4 py-2 text-xs font-bold"
                  >
                    Enable in System Settings
                  </button>
                )
              )}
            </div>
          </div>

          {!apifyEnabled ? (
            <div className="rounded-[16px] border border-cream-border bg-cream-tint/50 p-6 text-center space-y-3">
              <p className="font-display text-base font-bold text-cream-text">
                Apify Scraper Integration is Disabled
              </p>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-cream-text2">
                Live Facebook community scraping has been turned off in System Settings. Re-enable the Apify scraper toggle to fetch and analyze community posts.
              </p>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="brand-btn-secondary px-4 py-2 text-xs font-bold"
                >
                  Open System Settings
                </button>
              )}
            </div>
          ) : (
            <>
              {apifyConfigChecked && !apifyConfigured && !error && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-gold-400/60 bg-gold-50 p-4 text-xs text-gold-900">
                  <div className="space-y-1">
                    <p className="font-bold text-sm">Apify Token Required</p>
                    <p className="leading-relaxed">
                      Configure <code className="font-mono font-bold">APIFY_TOKEN</code> in <strong>System Settings</strong> (or server environment secrets) to run live Facebook scraping.
                    </p>
                  </div>
                  {onOpenSettings && (
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="brand-btn-primary shrink-0 px-3.5 py-2 text-xs font-bold"
                    >
                      Configure in Settings
                    </button>
                  )}
                </div>
              )}

              {apifyConfigured && apifyStatusMsg && facebookPosts.length === 0 && (
                <div className="rounded-[16px] border border-cream-border bg-cream-tint/50 p-4 text-xs text-cream-text2">
                  {apifyStatusMsg}
                </div>
              )}

          {/* Scraper Mode, Dataset Source & Parameters */}
          <div className="grid grid-cols-1 gap-3 rounded-[16px] border border-cream-border bg-cream-tint/40 p-4 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label htmlFor="apify-dataset-source" className="block text-[11px] font-extrabold uppercase tracking-wider text-cream-text2">
                Dataset Source
              </label>
              <select
                id="apify-dataset-source"
                value={selectedApifyDataset}
                onChange={(e) => {
                  const nextDataset = e.target.value;
                  setSelectedApifyDataset(nextDataset);
                  void loadCachedApifyFeed(apifyMode, nextDataset);
                }}
                disabled={loadingFbPosts || runningApify}
                className="brand-input mt-1 w-full px-3 py-2 text-xs font-semibold"
              >
                <option value="all">
                  All Runs &amp; Datasets ({apifyDatasets.reduce((sum, d) => sum + d.itemCount, 0)} raw items)
                </option>
                <option value="last">Latest Actor Run</option>
                {datasetSourceOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="apify-mode" className="block text-[11px] font-extrabold uppercase tracking-wider text-cream-text2">
                Scraper Mode
              </label>
              <select
                id="apify-mode"
                value={apifyMode}
                onChange={(e) => {
                  const next = e.target.value as 'search' | 'page';
                  setApifyMode(next);
                  void loadCachedApifyFeed(next, selectedApifyDataset);
                }}
                className="brand-input mt-1 w-full px-3 py-2 text-xs font-semibold"
              >
                <option value="search">Keyword Search</option>
                <option value="page">Public Page URL</option>
              </select>
            </div>

            <div className="sm:col-span-4">
              {apifyMode === 'search' ? (
                <>
                  <label htmlFor="apify-search" className="block text-[11px] font-extrabold uppercase tracking-wider text-cream-text2">
                    Facebook Search Keyword
                  </label>
                  <input
                    id="apify-search"
                    type="text"
                    value={apifySearchTerm}
                    onChange={(e) => setApifySearchTerm(e.target.value)}
                    placeholder="e.g., Mansaka"
                    className="brand-input mt-1 w-full px-3 py-2 text-xs"
                  />
                </>
              ) : (
                <>
                  <label htmlFor="apify-page-url" className="block text-[11px] font-extrabold uppercase tracking-wider text-cream-text2">
                    Public Facebook Page / Group URL
                  </label>
                  <input
                    id="apify-page-url"
                    type="url"
                    value={apifyPageUrl}
                    onChange={(e) => setApifyPageUrl(e.target.value)}
                    placeholder="https://www.facebook.com/your-community-page"
                    className="brand-input mt-1 w-full px-3 py-2 text-xs"
                  />
                </>
              )}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="apify-limit" className="block text-[11px] font-extrabold uppercase tracking-wider text-cream-text2">
                Scrape Limit
              </label>
              <select
                id="apify-limit"
                value={apifyLimit}
                onChange={(e) => {
                  const val = e.target.value;
                  setApifyLimit(val === 'all' ? 'all' : Number(val));
                }}
                className="brand-input mt-1 w-full px-3 py-2 text-xs font-semibold"
              >
                <option value={10}>10 posts</option>
                <option value={25}>25 posts</option>
                <option value={50}>50 posts</option>
                <option value={100}>100 posts</option>
                <option value={250}>250 posts</option>
                <option value={500}>500 posts</option>
                <option value="all">All (Max Available)</option>
              </select>
            </div>
          </div>

          {facebookPosts.length > 0 && (
            <div className="space-y-3">
              {/* Language Category Tabs */}
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    {
                      key: 'all' as const,
                      label: 'All Posts',
                      count: feedCategoryCounts.all,
                      activeCls: 'border-forest-600 bg-forest-600 text-white dark:border-gold-400 dark:bg-gold-500 dark:text-forest-900',
                      idleCls: 'border-cream-border bg-cream-surface text-cream-text hover:bg-cream-tint',
                    },
                    {
                      key: 'Mansaka' as const,
                      label: 'Mansaka',
                      count: feedCategoryCounts.mansaka,
                      activeCls: 'border-forest-600 bg-forest-600 text-white dark:border-gold-400 dark:bg-gold-500 dark:text-forest-900',
                      idleCls: 'border-forest-500/30 bg-forest-500/10 text-forest-800 hover:bg-forest-500/15',
                    },
                    {
                      key: 'Mixed Mansaka' as const,
                      label: 'Mixed Mansaka',
                      count: feedCategoryCounts.mixedMansaka,
                      activeCls: 'border-gold-600 bg-gold-600 text-white dark:border-gold-400 dark:bg-gold-500 dark:text-forest-900',
                      idleCls: 'border-gold-500/35 bg-gold-500/10 text-gold-900 hover:bg-gold-500/15',
                    },
                    {
                      key: 'Not Mansaka' as const,
                      label: 'Not Mansaka',
                      count: feedCategoryCounts.notMansaka,
                      activeCls: 'border-semantic-red bg-semantic-red text-white',
                      idleCls: 'border-semantic-red/30 bg-semantic-red/5 text-semantic-red-dark hover:bg-semantic-red/10',
                    },
                  ] as const
                ).map((tab) => {
                  const isActive = feedCategoryFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => {
                        setFeedCategoryFilter(tab.key);
                        setVisibleFeedCount(50);
                      }}
                      className={`inline-flex items-center gap-2 rounded-[12px] border px-3 py-1.5 text-xs font-bold transition-colors ${
                        isActive ? tab.activeCls : tab.idleCls
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`rounded-[8px] px-1.5 py-0.5 font-mono text-[11px] font-extrabold ${
                          isActive
                            ? tab.key === 'Not Mansaka'
                              ? 'bg-white/20 text-white'
                              : 'bg-white/20 text-white dark:bg-forest-900/15 dark:text-forest-900'
                            : 'bg-black/5 text-current'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0 w-full sm:w-auto sm:flex-1 sm:min-w-[260px]">
                  <div className="relative w-full sm:flex-1 sm:min-w-[200px] sm:max-w-md">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cream-text3" />
                    <input
                      type="text"
                      value={feedSearchQuery}
                      onChange={(e) => {
                        setFeedSearchQuery(e.target.value);
                        setVisibleFeedCount(50);
                      }}
                      placeholder="Filter loaded posts by author or text..."
                      className="brand-input w-full py-2 pl-8 pr-3 text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="apify-feed-sort"
                      className="text-[11px] font-extrabold uppercase tracking-wider text-cream-text2 whitespace-nowrap"
                    >
                      Sort By
                    </label>
                    <select
                      id="apify-feed-sort"
                      value={feedSortBy}
                      onChange={(e) => {
                        setFeedSortBy(
                          e.target.value as 'newest' | 'category' | 'engagement' | 'oldest'
                        );
                        setVisibleFeedCount(50);
                      }}
                      className="brand-input py-2 px-3 text-xs font-semibold"
                    >
                      <option value="newest">Newest First</option>
                      <option value="category">Category (Mansaka → Mixed → Not Mansaka)</option>
                      <option value="engagement">Most Engagement</option>
                      <option value="oldest">Oldest First</option>
                    </select>
                  </div>
                </div>
                <p className="text-xs font-semibold text-cream-text2">
                  Showing {visibleFacebookPosts.length} of {filteredFacebookPosts.length} post
                  {filteredFacebookPosts.length === 1 ? '' : 's'}
                  {(feedSearchQuery.trim() || feedCategoryFilter !== 'all') &&
                  filteredFacebookPosts.length !== facebookPosts.length
                    ? ` (${facebookPosts.length} total loaded)`
                    : ''}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4">
            {visibleFacebookPosts.length === 0 ? (
              loadingFbPosts && !runningApify ? (
                <FeedCardSkeleton count={3} />
              ) : (
                <div className="p-12 text-center text-sm text-cream-text2">
                  {runningApify
                    ? `Running Apify Facebook scraper (${activeRunStatus ?? 'STARTING'})... Large scrapes may take 1–3 minutes.`
                    : facebookPosts.length > 0
                      ? 'No posts match your selected category or filter query.'
                      : 'No scraped posts loaded yet. Click "Run Apify Scraper" to fetch live public posts.'}
                </div>
              )
            ) : (
              <>
                {visibleFacebookPosts.map(({ post, langCheck, category }, idx) => (
                  <div key={`${post.id}_${post.datasetId ?? 'ds'}_${idx}`} className="rounded-[18px] border border-cream-border bg-cream-surface p-5 space-y-3 shadow-xs hover:border-forest-500/40 transition-colors">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-forest-500/10 font-bold text-forest-700 text-xs">
                          {post.author.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-cream-text">{post.author}</h4>
                          <span className="text-[11px] text-cream-text3">
                            {new Date(post.created_time).toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {post.permalink_url && (
                          <a
                            href={post.permalink_url}
                            target="_blank"
                            rel="noreferrer"
                            className="brand-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>View Post</span>
                          </a>
                        )}
                        {(() => {
                          const isAlreadyLogged = loggedPostSignatures.has(
                            makePostLogSignature(post.author, post.message)
                          );
                          return (
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center rounded-[10px] px-2.5 py-0.5 text-[10px] font-bold ${
                                  category === 'Mansaka'
                                    ? 'bg-forest-500/15 text-forest-800'
                                    : category === 'Mixed Mansaka'
                                    ? 'bg-gold-500/15 text-gold-800'
                                    : 'bg-semantic-red/10 text-semantic-red-dark'
                                }`}
                                title={
                                  langCheck.isAccepted
                                    ? `Accepted as ${category}${
                                        langCheck.mansakaWordsFound.length > 0
                                          ? ` (Mansaka terms: ${langCheck.mansakaWordsFound.slice(0, 5).join(', ')})`
                                          : ''
                                      }`
                                    : 'Contains no Mansaka words (Not Mansaka)'
                                }
                              >
                                {category}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleAnalyzeFacebookPost(post)}
                                disabled={analyzingPostId === post.id || isAlreadyLogged}
                                className={
                                  isAlreadyLogged
                                    ? 'inline-flex items-center gap-1.5 rounded-[12px] border border-forest-500/30 bg-forest-500/10 px-3.5 py-1.5 text-xs font-bold text-forest-700 cursor-default'
                                    : !langCheck.isAccepted
                                    ? 'inline-flex items-center gap-1.5 rounded-[12px] border border-semantic-red/30 bg-semantic-red/5 px-3 py-1.5 text-xs font-bold text-semantic-red-dark hover:bg-semantic-red/10'
                                    : 'brand-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs disabled:opacity-50'
                                }
                              >
                                {isAlreadyLogged ? (
                                  <>
                                    <CheckCircle2 className="h-3.5 w-3.5 text-forest-600" />
                                    <span>Logged to Firestore</span>
                                  </>
                                ) : !langCheck.isAccepted ? (
                                  <>
                                    <AlertCircle className="h-3.5 w-3.5 text-semantic-red" />
                                    <span>
                                      {analyzingPostId === post.id ? 'Checking...' : 'Not Mansaka (Reject)'}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <Sparkles className="h-3.5 w-3.5 text-gold-400" />
                                    <span>
                                      {analyzingPostId === post.id ? 'Analyzing...' : 'Analyze & Log Sentiment'}
                                    </span>
                                  </>
                                )}
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    <p className="text-sm text-cream-text leading-relaxed bg-cream-tint/40 p-3.5 rounded-[12px]">
                      "{post.message}"
                    </p>

                    {(post.likesCount !== undefined ||
                      post.commentsCount !== undefined ||
                      post.sharesCount !== undefined) && (
                      <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-cream-text2">
                        {post.likesCount !== undefined && <span>{post.likesCount} likes</span>}
                        {post.commentsCount !== undefined && <span>{post.commentsCount} comments</span>}
                        {post.sharesCount !== undefined && <span>{post.sharesCount} shares</span>}
                      </div>
                    )}
                  </div>
                ))}

                {visibleFeedCount < filteredFacebookPosts.length && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      onClick={() => setVisibleFeedCount((prev) => prev + 50)}
                      className="brand-btn-secondary px-5 py-2 text-xs font-bold"
                    >
                      Show 50 More ({filteredFacebookPosts.length - visibleFeedCount} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
            </>
          )}
        </div>
      )}

      {/* Bulk Keyword Upload & Paste Modal */}
      {bulkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-forest-950/60 p-4 backdrop-blur-xs">
          <div className="brand-card w-full max-w-xl space-y-4 p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-cream-border pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-cream-text flex items-center gap-2">
                  <FileText className="h-4 w-4 text-forest-700" />
                  <span>Bulk Keyword Import / Paste</span>
                </h3>
                <p className="text-xs text-cream-text2">
                  Add multiple keywords via text pasting or file upload into the active dictionary.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBulkModalOpen(false);
                  setBulkModalText('');
                }}
                className="rounded-full p-1 text-cream-text2 hover:bg-cream-tint hover:text-cream-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Target Category Selector */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-cream-text">Target Polarity Category</label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setBulkModalCategory('positive')}
                  className={`flex items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition-all ${
                    bulkModalCategory === 'positive'
                      ? 'border-semantic-green bg-semantic-green/15 text-semantic-green'
                      : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
                  }`}
                >
                  <Smile className="h-3.5 w-3.5" />
                  <span>Positive</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBulkModalCategory('negative')}
                  className={`flex items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition-all ${
                    bulkModalCategory === 'negative'
                      ? 'border-semantic-red bg-semantic-red/15 text-semantic-red-dark'
                      : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
                  }`}
                >
                  <AlertCircle className="h-3.5 w-3.5" />
                  <span>Negative</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBulkModalCategory('neutral')}
                  className={`flex items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition-all ${
                    bulkModalCategory === 'neutral'
                      ? 'border-gold-500 bg-gold-500/15 text-gold-700'
                      : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
                  }`}
                >
                  <BarChart2 className="h-3.5 w-3.5" />
                  <span>Neutral</span>
                </button>
              </div>
            </div>

            {/* Mode: Append vs Replace */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-cream-text">Import Mode</label>
              <div className="flex gap-4 text-xs font-medium text-cream-text">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="bulkMode"
                    value="append"
                    checked={bulkModalMode === 'append'}
                    onChange={() => setBulkModalMode('append')}
                    className="text-forest-600 focus:ring-forest-500"
                  />
                  <span>Append to existing (skip duplicates)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="bulkMode"
                    value="replace"
                    checked={bulkModalMode === 'replace'}
                    onChange={() => setBulkModalMode('replace')}
                    className="text-semantic-red focus:ring-semantic-red"
                  />
                  <span className="text-semantic-red-dark font-semibold">Replace category entirely</span>
                </label>
              </div>
            </div>

            {/* Paste Textarea & File Loader */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-cream-text">
                  Paste Keywords or JSON Array
                </label>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleDownloadCategoryTemplate(bulkModalCategory)}
                    className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-gold-700 hover:text-gold-900 hover:underline"
                    title={`Download ${bulkModalCategory} template CSV`}
                  >
                    <Download className="h-3 w-3" />
                    <span>Download Template</span>
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-forest-700 hover:underline">
                    <Upload className="h-3 w-3" />
                    <span>Load file</span>
                    <input
                      type="file"
                      accept=".csv,.txt,.json"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onload = (ev) => {
                            setBulkModalText(String(ev.target?.result ?? ''));
                          };
                          reader.readAsText(file);
                        }
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                  <span className="text-[11px] font-bold text-cream-text2">
                    Tokens detected: {parseKeywordTokens(bulkModalText, bulkModalCategory).length}
                  </span>
                </div>
              </div>
              <textarea
                value={bulkModalText}
                onChange={(e) => setBulkModalText(e.target.value)}
                rows={6}
                placeholder="Example: comma-separated or newline-separated&#10;mabuhay, salamat, maayo, madayaw, pangarap&#10;&#10;Or lines:&#10;malipayon&#10;masadya&#10;&#10;Or JSON array:&#10;[&quot;keyword1&quot;, &quot;keyword2&quot;]"
                className="brand-input w-full p-2.5 font-mono text-xs leading-relaxed"
              />
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-2.5 border-t border-cream-border pt-3">
              <button
                type="button"
                onClick={() => {
                  setBulkModalOpen(false);
                  setBulkModalText('');
                }}
                className="brand-btn-secondary px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyBulkKeywords}
                disabled={parseKeywordTokens(bulkModalText, bulkModalCategory).length === 0}
                className="brand-btn-primary px-4 py-2 text-xs disabled:opacity-50"
              >
                Apply to {bulkModalCategory.toUpperCase()} ({parseKeywordTokens(bulkModalText, bulkModalCategory).length} words)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Custom Benchmark Sentence Modal */}
      {benchmarkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-forest-950/60 p-4 backdrop-blur-xs">
          <div className="brand-card w-full max-w-lg space-y-4 p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-cream-border pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-cream-text flex items-center gap-2">
                  <Database className="h-4 w-4 text-forest-700" />
                  <span>Add Benchmark Test Sentence</span>
                </h3>
                <p className="text-xs text-cream-text2">
                  Add an annotated ground-truth sentence to evaluate against classifier algorithms.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBenchmarkModalOpen(false);
                  setNewBmText('');
                  setNewBmTranslation('');
                }}
                className="rounded-full p-1 text-cream-text2 hover:bg-cream-tint hover:text-cream-text"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              {/* Sentence Input */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-cream-text">
                  Mansaka or Mixed Mansaka Sentence <span className="text-semantic-red">*</span>
                </label>
                <textarea
                  value={newBmText}
                  onChange={(e) => setNewBmText(e.target.value)}
                  rows={2}
                  placeholder="e.g. Madayaw an akong naagihan koman sa eskwelahan"
                  className="brand-input w-full p-2.5 text-xs"
                />
              </div>

              {/* Translation */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-cream-text">
                  English Gloss / Translation
                </label>
                <input
                  type="text"
                  value={newBmTranslation}
                  onChange={(e) => setNewBmTranslation(e.target.value)}
                  placeholder="e.g. I had a wonderful experience at school today"
                  className="brand-input w-full px-3 py-2 text-xs"
                />
              </div>

              {/* Ground Truth Polarity */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-cream-text">
                  Ground Truth Polarity Label
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewBmGroundTruth('positive')}
                    className={`flex items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition-all ${
                      newBmGroundTruth === 'positive'
                        ? 'border-semantic-green bg-semantic-green/15 text-semantic-green'
                        : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
                    }`}
                  >
                    <Smile className="h-3.5 w-3.5" />
                    <span>Positive</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewBmGroundTruth('negative')}
                    className={`flex items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition-all ${
                      newBmGroundTruth === 'negative'
                        ? 'border-semantic-red bg-semantic-red/15 text-semantic-red-dark'
                        : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
                    }`}
                  >
                    <Frown className="h-3.5 w-3.5" />
                    <span>Negative</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewBmGroundTruth('neutral')}
                    className={`flex items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition-all ${
                      newBmGroundTruth === 'neutral'
                        ? 'border-gold-500 bg-gold-500/15 text-gold-700'
                        : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
                    }`}
                  >
                    <Meh className="h-3.5 w-3.5" />
                    <span>Neutral</span>
                  </button>
                </div>
              </div>

              {/* Dialect and Domain */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-cream-text">Dialect Register</label>
                  <select
                    value={newBmDialect}
                    onChange={(e) => setNewBmDialect(e.target.value as 'Mansaka' | 'Mixed Mansaka')}
                    className="brand-input w-full px-3 py-2 text-xs font-medium"
                  >
                    <option value="Mansaka">Pure Mansaka</option>
                    <option value="Mixed Mansaka">Mixed Mansaka</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold text-cream-text">Domain</label>
                  <select
                    value={newBmDomain}
                    onChange={(e) =>
                      setNewBmDomain(
                        e.target.value as 'Community' | 'Cultural Heritage' | 'Education' | 'Everyday Life'
                      )
                    }
                    className="brand-input w-full px-3 py-2 text-xs font-medium"
                  >
                    <option value="Community">Community</option>
                    <option value="Cultural Heritage">Cultural Heritage</option>
                    <option value="Education">Education</option>
                    <option value="Everyday Life">Everyday Life</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-2.5 border-t border-cream-border pt-3">
              <button
                type="button"
                onClick={() => {
                  setBenchmarkModalOpen(false);
                  setNewBmText('');
                  setNewBmTranslation('');
                }}
                className="brand-btn-secondary px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddCustomBenchmark}
                disabled={!newBmText.trim()}
                className="brand-btn-primary px-4 py-2 text-xs disabled:opacity-50"
              >
                Add to Benchmark Suite
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
