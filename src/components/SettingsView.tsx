import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ArrowUpCircle,
  AudioWaveform,
  BellRing,
  BrainCircuit,
  Check,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Mail,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  fetchEmailTransportStatus,
  type EmailTransportStatus,
} from '../lib/authService';
import {
  clearApifyToken,
  fetchApifyConfigStatus,
  promoteApifyToken,
  removeApifyToken,
  saveApifyToken,
  type ApifyConfigStatus,
} from '../lib/facebookService';
import type {
  AppSettings,
  NavSection,
  PronunciationAlgorithm,
  SentimentAnalysisModel,
} from '../types/lumad';

interface SettingsViewProps {
  settings: AppSettings;
  onSave: (
    next: Pick<AppSettings, 'pronunciationAlgorithm' | 'sentimentAnalysisModel' | 'apifyEnabled'>
  ) => Promise<void>;
  onNavigate?: (section: NavSection) => void;
  onAuditTokenEvent?: (evt: {
    summary: string;
    targetId?: string;
    details?: Record<string, unknown>;
  }) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const PRONUNCIATION_OPTIONS: {
  value: PronunciationAlgorithm;
  label: string;
  detail: string;
}[] = [
  {
    value: 'dtw_hmm',
    label: 'MFCC + DTW and MFCC + HMM Combined (dtw_hmm)',
    detail:
      'Combines Dynamic Time Warping acoustic alignment with Hidden Markov Model phoneme state scoring for balanced Mansaka pronunciation grading.',
  },
  {
    value: 'dtw',
    label: 'Dynamic Time Warping (dtw)',
    detail: 'Direct DTW template matching on audio features.',
  },
  {
    value: 'hmm',
    label: 'Hidden Markov Model (hmm)',
    detail: 'HMM probabilistic state decoding for speech scoring.',
  },
  {
    value: 'pitch',
    label: 'Pitch Contour Analysis (pitch)',
    detail: 'Fundamental frequency (F0) and pitch contour matching.',
  },
];

const SENTIMENT_OPTIONS: {
  value: SentimentAnalysisModel;
  label: string;
  detail: string;
}[] = [
  {
    value: 'ensemble',
    label: 'Ensemble (ensemble)',
    detail:
      'Aggregates predictions across multiple classifiers for higher stability on learner feedback and reflection text.',
  },
  {
    value: 'naive_bayes',
    label: 'Naive Bayes (naive_bayes)',
    detail:
      'Fast probabilistic classifier suited for lightweight, low-latency sentiment scoring.',
  },
  {
    value: 'svm',
    label: 'SVM (svm)',
    detail:
      'Support Vector Machine classifier tuned for high-margin polarity separation on short text inputs.',
  },
  {
    value: 'logistic_regression',
    label: 'Logistic Regression (logistic_regression)',
    detail:
      'Multinomial logistic regression classifier using contextual features, negation windows, and softmax probabilities.',
  },
];

export function SettingsView({ settings, onSave, onNavigate, onAuditTokenEvent, onDirtyChange }: SettingsViewProps) {
  const [pronunciationAlgorithm, setPronunciationAlgorithm] = useState<PronunciationAlgorithm>(
    settings.pronunciationAlgorithm
  );
  const [sentimentAnalysisModel, setSentimentAnalysisModel] = useState<SentimentAnalysisModel>(
    settings.sentimentAnalysisModel
  );
  const [apifyEnabled, setApifyEnabled] = useState<boolean>(settings.apifyEnabled);
  const [apifyTokenInput, setApifyTokenInput] = useState('');
  const [apifyTokenLabelInput, setApifyTokenLabelInput] = useState('');
  const [showApifyToken, setShowApifyToken] = useState(false);
  const [apifyStatus, setApifyStatus] = useState<ApifyConfigStatus | null>(null);
  const [loadingApifyStatus, setLoadingApifyStatus] = useState(true);
  const [apifyStatusError, setApifyStatusError] = useState<string | null>(null);
  const [emailStatus, setEmailStatus] = useState<EmailTransportStatus | null>(null);
  const [loadingEmailStatus, setLoadingEmailStatus] = useState(true);
  const [emailStatusError, setEmailStatusError] = useState<string | null>(null);
  const [clearingToken, setClearingToken] = useState(false);
  const [managingTokenId, setManagingTokenId] = useState<string | null>(null);
  const [addingToken, setAddingToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [tokenNotice, setTokenNotice] = useState<string | null>(null);

  useEffect(() => {
    setPronunciationAlgorithm(settings.pronunciationAlgorithm);
    setSentimentAnalysisModel(settings.sentimentAnalysisModel);
    setApifyEnabled(settings.apifyEnabled);
  }, [settings.pronunciationAlgorithm, settings.sentimentAnalysisModel, settings.apifyEnabled]);

  useEffect(() => {
    let cancelled = false;
    setLoadingApifyStatus(true);
    setApifyStatusError(null);
    fetchApifyConfigStatus()
      .then((status) => {
        if (!cancelled) {
          setApifyStatus(status);
          setApifyStatusError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setApifyStatusError(
            err instanceof Error ? err.message : 'Unable to check server Apify token status.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingApifyStatus(false);
        }
      });

    setLoadingEmailStatus(true);
    setEmailStatusError(null);
    fetchEmailTransportStatus()
      .then((status) => {
        if (!cancelled) {
          setEmailStatus(status);
          setEmailStatusError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setEmailStatusError(
            err instanceof Error ? err.message : 'Unable to check server email configuration.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingEmailStatus(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleRefreshEmailStatus = () => {
    setLoadingEmailStatus(true);
    setEmailStatusError(null);
    fetchEmailTransportStatus()
      .then((status) => {
        setEmailStatus(status);
        setEmailStatusError(null);
      })
      .catch((err) => {
        setEmailStatusError(
          err instanceof Error ? err.message : 'Unable to check server email configuration.'
        );
      })
      .finally(() => {
        setLoadingEmailStatus(false);
      });
  };

  const hasPendingToken = apifyTokenInput.trim().length > 0;
  const isDirty =
    pronunciationAlgorithm !== settings.pronunciationAlgorithm ||
    sentimentAnalysisModel !== settings.sentimentAnalysisModel ||
    apifyEnabled !== settings.apifyEnabled ||
    hasPendingToken;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const selectedPronunciation =
    PRONUNCIATION_OPTIONS.find((opt) => opt.value === pronunciationAlgorithm) ??
    PRONUNCIATION_OPTIONS[0];
  const selectedSentiment =
    SENTIMENT_OPTIONS.find((opt) => opt.value === sentimentAnalysisModel) ?? SENTIMENT_OPTIONS[0];

  const handleReset = () => {
    setPronunciationAlgorithm(settings.pronunciationAlgorithm);
    setSentimentAnalysisModel(settings.sentimentAnalysisModel);
    setApifyEnabled(settings.apifyEnabled);
    setApifyTokenInput('');
    setApifyTokenLabelInput('');
    setShowApifyToken(false);
    setSaveError(null);
    setSavedNotice(false);
    setTokenNotice(null);
  };

  const handleAddTokenNow = async () => {
    const tokenVal = apifyTokenInput.trim();
    if (!tokenVal) return;
    const tokenLabel = apifyTokenLabelInput.trim() || undefined;
    setAddingToken(true);
    setSaveError(null);
    setTokenNotice(null);
    try {
      const nextStatus = await saveApifyToken(tokenVal, tokenLabel);
      setApifyStatus(nextStatus);
      setApifyTokenInput('');
      setApifyTokenLabelInput('');
      setShowApifyToken(false);
      setTokenNotice('Apify token saved on server.');
      onAuditTokenEvent?.({
        summary: `Added server Apify token${tokenLabel ? ` (${tokenLabel})` : ''}.`,
        details: { action: 'add_token', tokenCount: nextStatus.tokenCount, label: tokenLabel },
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to add APIFY_TOKEN.');
    } finally {
      setAddingToken(false);
    }
  };

  const handleRemoveToken = async (tokenId: string) => {
    setManagingTokenId(tokenId);
    setSaveError(null);
    setTokenNotice(null);
    try {
      const nextStatus = await removeApifyToken(tokenId);
      setApifyStatus(nextStatus);
      setTokenNotice('Apify token removed from server.');
      onAuditTokenEvent?.({
        summary: `Removed server Apify token ${tokenId}.`,
        targetId: tokenId,
        details: { action: 'remove_token', tokenCount: nextStatus.tokenCount },
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to remove APIFY_TOKEN.');
    } finally {
      setManagingTokenId(null);
    }
  };

  const handlePromoteToken = async (tokenId: string) => {
    setManagingTokenId(tokenId);
    setSaveError(null);
    setTokenNotice(null);
    try {
      const nextStatus = await promoteApifyToken(tokenId);
      setApifyStatus(nextStatus);
      setTokenNotice('Primary Apify token updated.');
      onAuditTokenEvent?.({
        summary: `Promoted server Apify token ${tokenId} to Primary.`,
        targetId: tokenId,
        details: { action: 'promote_token', tokenCount: nextStatus.tokenCount },
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to prioritize APIFY_TOKEN.');
    } finally {
      setManagingTokenId(null);
    }
  };

  const handleClearSavedToken = async () => {
    setClearingToken(true);
    setSaveError(null);
    setTokenNotice(null);
    try {
      const nextStatus = await clearApifyToken();
      setApifyStatus(nextStatus);
      setApifyTokenInput('');
      setApifyTokenLabelInput('');
      setTokenNotice('Saved Apify tokens cleared from server.');
      onAuditTokenEvent?.({
        summary: 'Cleared all saved server Apify tokens.',
        details: { action: 'clear_tokens', tokenCount: nextStatus.tokenCount },
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to clear saved APIFY_TOKEN entries.');
    } finally {
      setClearingToken(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSavedNotice(false);
    setTokenNotice(null);
    try {
      if (hasPendingToken) {
        const tokenLabel = apifyTokenLabelInput.trim() || undefined;
        const nextStatus = await saveApifyToken(apifyTokenInput.trim(), tokenLabel);
        setApifyStatus(nextStatus);
        setApifyTokenInput('');
        setApifyTokenLabelInput('');
        setShowApifyToken(false);
        onAuditTokenEvent?.({
          summary: `Added server Apify token${tokenLabel ? ` (${tokenLabel})` : ''}.`,
          details: { action: 'add_token', tokenCount: nextStatus.tokenCount, label: tokenLabel },
        });
      }
      await onSave({
        pronunciationAlgorithm,
        sentimentAnalysisModel,
        apifyEnabled,
      });
      setSavedNotice(true);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save system settings.');
    } finally {
      setSaving(false);
    }
  };

  const formattedUpdatedAt = settings.updatedAt
    ? new Date(settings.updatedAt).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : null;

  return (
    <div className="max-w-3xl space-y-6">
      <form onSubmit={handleSubmit} className="space-y-6">
      <div className="brand-card overflow-hidden">
        <div className="border-b border-cream-border bg-cream-tint/45 px-6 py-4">
          <h2 className="font-display text-lg font-semibold text-cream-text">
            AI, Speech &amp; Integration Configuration
          </h2>
          <p className="mt-0.5 text-xs text-cream-text2">
            Configure the Mansaka pronunciation scoring pipeline, sentiment classifier, and Apify community feed integration.
          </p>
        </div>

        <div className="divide-y divide-cream-border/70">
          <div className="px-6 py-5">
            <div className="flex items-start gap-3.5">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-forest-100 bg-forest-50 text-forest-500">
                <AudioWaveform className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="pronunciation-algorithm"
                  className="block font-display text-base font-semibold text-cream-text"
                >
                  Pronunciation Algorithm
                </label>
                <p className="mt-0.5 text-xs text-cream-text2">
                  Selects how spoken Mansaka audio is aligned and scored against reference recordings.
                </p>

                <select
                  id="pronunciation-algorithm"
                  value={pronunciationAlgorithm}
                  onChange={(e) => {
                    setPronunciationAlgorithm(e.target.value as PronunciationAlgorithm);
                    setSavedNotice(false);
                  }}
                  className="brand-input mt-3 w-full px-3.5 py-2.5 text-sm font-medium"
                >
                  {PRONUNCIATION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <p className="mt-2.5 text-xs leading-relaxed text-cream-text2">
                  {selectedPronunciation.detail}
                </p>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('pronunciation_evaluation')}
                    className="mt-2.5 inline-flex items-center gap-1 text-xs font-bold text-forest-500 hover:text-forest-400"
                  >
                    <span>Evaluate Pronunciation Models</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="px-6 py-5">
            <div className="flex items-start gap-3.5">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-gold-300 bg-gold-100 text-gold-800">
                <BrainCircuit className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="sentiment-analysis-model"
                  className="block font-display text-base font-semibold text-cream-text"
                >
                  Sentiment Analysis Model
                </label>
                <p className="mt-0.5 text-xs text-cream-text2">
                  Selects the NLP model used to classify learner feedback and sentiment responses.
                </p>

                <select
                  id="sentiment-analysis-model"
                  value={sentimentAnalysisModel}
                  onChange={(e) => {
                    setSentimentAnalysisModel(e.target.value as SentimentAnalysisModel);
                    setSavedNotice(false);
                  }}
                  className="brand-input mt-3 w-full px-3.5 py-2.5 text-sm font-medium"
                >
                  {SENTIMENT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <p className="mt-2.5 text-xs leading-relaxed text-cream-text2">
                  {selectedSentiment.detail}
                </p>
              </div>
            </div>
          </div>

          {/* Apify Scraper Integration */}
          <div className="px-6 py-5">
            <div className="flex items-start gap-3.5">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-forest-200 bg-forest-50 text-forest-700">
                <Globe className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="font-display text-base font-semibold text-cream-text">
                      Apify Community Scraper Integration
                    </h3>
                    <p className="mt-0.5 text-xs text-cream-text2">
                      Enable or disable live Facebook community scraping in the Sentiment Dashboard and manage the server-side <code className="font-mono">APIFY_TOKEN</code>.
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={apifyEnabled}
                    aria-label="Enable Apify scraper integration"
                    onClick={() => {
                      setApifyEnabled((prev) => !prev);
                      setSavedNotice(false);
                    }}
                    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500 ${
                      apifyEnabled
                        ? 'border-forest-600 bg-forest-600 dark:border-gold-400 dark:bg-gold-500'
                        : 'border-cream-border bg-cream-tint'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full shadow-xs transition-transform ${
                        apifyEnabled
                          ? 'translate-x-6 bg-white dark:bg-forest-900'
                          : 'translate-x-1 bg-white dark:bg-cream-text2'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-cream-border bg-cream-tint/45 px-3.5 py-2.5 text-xs">
                  <span className="font-semibold text-cream-text">
                    Sentiment Dashboard Scraper:{' '}
                    <span className={apifyEnabled ? 'text-semantic-green-dark font-bold' : 'text-cream-text2 font-bold'}>
                      {apifyEnabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                      apifyStatus?.configured
                        ? 'border-semantic-green/35 bg-semantic-green/10 text-semantic-green-dark'
                        : apifyStatusError
                          ? 'border-semantic-red/35 bg-semantic-red/10 text-semantic-red-dark'
                          : 'border-gold-400/50 bg-gold-100 text-gold-900'
                    }`}
                  >
                    {loadingApifyStatus
                      ? 'Checking Apify Status...'
                      : apifyStatusError
                        ? 'Status Check Failed'
                        : apifyStatus?.configured
                          ? apifyStatus.tokenCount > 1
                            ? `${apifyStatus.tokenCount} Tokens Active (Failover Enabled)`
                            : apifyStatus.source === 'settings'
                              ? `1 Token Saved (${apifyStatus.maskedToken ?? '••••'})`
                              : `Env Secret Active (${apifyStatus.maskedToken ?? '••••'})`
                          : 'APIFY_TOKEN Not Configured'}
                  </span>
                </div>

                {apifyStatusError && (
                  <p className="text-xs font-medium text-semantic-red-dark">
                    {apifyStatusError}
                  </p>
                )}

                {apifyStatus && apifyStatus.tokens.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-cream-text">
                        Active Server Apify Tokens ({apifyStatus.tokens.length})
                      </span>
                      {apifyStatus.tokens.some((t) => t.source === 'settings') && (
                        <button
                          type="button"
                          onClick={() => void handleClearSavedToken()}
                          disabled={clearingToken || saving}
                          className="inline-flex items-center gap-1 text-xs font-bold text-semantic-red-dark hover:underline disabled:opacity-50"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>{clearingToken ? 'Clearing...' : 'Clear Saved Tokens'}</span>
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-cream-border/70 rounded-[14px] border border-cream-border bg-cream-surface">
                      {apifyStatus.tokens.map((tok, index) => (
                        <div
                          key={tok.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                                index === 0
                                  ? 'bg-forest-600/15 text-forest-700'
                                  : 'bg-cream-tint text-cream-text2'
                              }`}
                            >
                              {index === 0 ? 'Primary' : `Failover #${index}`}
                            </span>
                            <span className="font-bold text-cream-text">{tok.label}</span>
                            <code className="rounded bg-cream-tint px-1.5 py-0.5 font-mono text-[11px] text-cream-text2">
                              {tok.maskedToken}
                            </code>
                            <span className="text-[11px] text-cream-text3">
                              ({tok.source === 'settings' ? 'Saved in Settings' : 'Server Env'})
                            </span>
                          </div>

                          {tok.source === 'settings' && (
                            <div className="flex items-center gap-2">
                              {index > 0 && (
                                <button
                                  type="button"
                                  onClick={() => void handlePromoteToken(tok.id)}
                                  disabled={managingTokenId === tok.id || saving}
                                  className="inline-flex items-center gap-1 rounded-[8px] border border-cream-border px-2 py-1 text-[11px] font-bold text-forest-700 hover:bg-forest-50 disabled:opacity-50"
                                >
                                  <ArrowUpCircle className="h-3 w-3" aria-hidden="true" />
                                  <span>Make Primary</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleRemoveToken(tok.id)}
                                disabled={managingTokenId === tok.id || saving}
                                className="inline-flex items-center gap-1 rounded-[8px] border border-semantic-red/25 px-2 py-1 text-[11px] font-bold text-semantic-red-dark hover:bg-semantic-red/10 disabled:opacity-50"
                              >
                                <Trash2 className="h-3 w-3" aria-hidden="true" />
                                <span>Remove</span>
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="apify-token-input"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-cream-text"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-forest-600" aria-hidden="true" />
                    <span>Add Apify Token (Write-Only Server Secret)</span>
                  </label>

                  <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-4">
                      <label htmlFor="apify-token-label" className="sr-only">
                        Apify token label (optional)
                      </label>
                      <input
                        id="apify-token-label"
                        type="text"
                        value={apifyTokenLabelInput}
                        onChange={(e) => {
                          setApifyTokenLabelInput(e.target.value);
                          setSavedNotice(false);
                        }}
                        aria-label="Apify token label (optional)"
                        placeholder="Label (e.g., Backup Account)"
                        className="brand-input w-full px-3 py-2.5 text-xs font-medium"
                      />
                    </div>
                    <div className="relative sm:col-span-6">
                      <input
                        id="apify-token-input"
                        type={showApifyToken ? 'text' : 'password'}
                        value={apifyTokenInput}
                        onChange={(e) => {
                          setApifyTokenInput(e.target.value);
                          setSavedNotice(false);
                        }}
                        autoComplete="new-password"
                        spellCheck={false}
                        placeholder="apify_api_xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                        className="brand-input w-full py-2.5 pl-3.5 pr-11 font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApifyToken((prev) => !prev)}
                        aria-label={showApifyToken ? 'Hide APIFY_TOKEN' : 'Show APIFY_TOKEN'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-[8px] p-1.5 text-cream-text2 hover:bg-cream-tint hover:text-cream-text"
                      >
                        {showApifyToken ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={() => void handleAddTokenNow()}
                        disabled={!hasPendingToken || addingToken || saving}
                        className="brand-btn-secondary inline-flex w-full items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-bold disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{addingToken ? 'Adding...' : 'Add'}</span>
                      </button>
                    </div>
                  </div>

                  {tokenNotice && (
                    <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-semantic-green-dark">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{tokenNotice}</span>
                    </p>
                  )}

                  {apifyStatus?.ephemeralRuntime &&
                    apifyStatus.tokens.some((t) => t.source === 'settings') && (
                      <div className="mt-2 rounded-[12px] border border-gold-500/45 bg-gold-50 px-3 py-2 text-xs font-medium text-forest-900">
                        Running on a serverless runtime: tokens added in Settings are stored in temporary instance storage (<code className="font-mono">/tmp</code>) and may reset after cold starts. Set <code className="font-mono">APIFY_TOKEN</code> in your deployment environment variables for permanent persistence.
                      </div>
                    )}

                  <p className="mt-2 text-xs leading-relaxed text-cream-text2">
                    Clicking <strong>Add</strong> saves tokens immediately to the backend vault (never written to Firestore or exposed back to browsers), whereas toggles and model choices apply when you click <strong>Save Settings</strong> below. For permanent persistence across cloud redeploys, add <code className="font-mono">APIFY_TOKEN</code> in your deployment Environment Variables.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-cream-border bg-cream-tint/50 px-6 py-4">
          <div className="text-xs text-cream-text2">
            {isDirty ? (
              <span className="font-bold text-terracotta">You have unsaved configuration changes.</span>
            ) : savedNotice ? (
              <span className="inline-flex items-center gap-1.5 font-bold text-semantic-green-dark">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Settings saved</span>
              </span>
            ) : settings.existsInFirestore && formattedUpdatedAt ? (
              <span>
                Last updated {formattedUpdatedAt}
                {settings.updatedBy ? ` by ${settings.updatedBy}` : ''}
              </span>
            ) : (
              <span>Using default settings (not yet saved).</span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {isDirty && (
              <button
                type="button"
                onClick={handleReset}
                disabled={saving}
                className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-sm disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Discard</span>
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save Settings'}</span>
            </button>
          </div>
        </div>
      </div>

      {saveError && (
        <div
          className="rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 px-4 py-3 text-sm font-medium text-semantic-red-dark"
          role="alert"
        >
          {saveError}
        </div>
      )}
      </form>

      <div className="brand-card overflow-hidden">
        <div className="border-b border-cream-border bg-cream-tint/45 px-6 py-4">
          <h2 className="font-display text-lg font-semibold text-cream-text">
            Transactional Email &amp; Scheduled Notifications
          </h2>
          <p className="mt-0.5 text-xs text-cream-text2">
            Server-side email delivery for onboarding credentials, verification, and scheduled security checks.
          </p>
        </div>

        <div className="divide-y divide-cream-border/70">
          <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border border-forest-200 bg-forest-50 text-forest-700">
                <Mail className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="text-xs">
                <p className="font-bold text-cream-text">
                  Email Delivery Provider:{' '}
                  <span className="font-mono">
                    {loadingEmailStatus
                      ? 'Checking...'
                      : emailStatusError
                        ? 'Unavailable'
                        : emailStatus?.configured
                          ? emailStatus.provider.toUpperCase()
                          : 'Firebase Default Fallback'}
                  </span>
                </p>
                <p className="mt-0.5 text-cream-text2">
                  {loadingEmailStatus
                    ? 'Checking server email delivery configuration...'
                    : emailStatusError
                      ? `${emailStatusError} Check that your session is verified and the backend server is reachable.`
                      : emailStatus?.configured
                        ? `Active sender: ${emailStatus.from ?? 'Configured'}. Branded HTML templates enabled for admin-created temporary passwords${emailStatus.serviceAccountConfigured ? ' and custom reset/verification links.' : '.'}`
                        : 'Configure your email delivery provider in deployment settings to send branded temporary credential emails.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {emailStatusError && (
                <button
                  type="button"
                  onClick={handleRefreshEmailStatus}
                  className="brand-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  loadingEmailStatus
                    ? 'border-cream-border bg-cream-tint text-cream-text2'
                    : emailStatusError
                      ? 'border-semantic-red/30 bg-semantic-red/10 text-semantic-red-dark'
                      : emailStatus?.configured
                        ? 'border-semantic-green/35 bg-semantic-green/10 text-semantic-green-dark'
                        : 'border-gold-400/50 bg-gold-100 text-gold-900'
                }`}
              >
                {loadingEmailStatus
                  ? 'Checking...'
                  : emailStatusError
                    ? 'Check Failed'
                    : emailStatus?.configured
                      ? 'Configured'
                      : 'Setup Needed'}
              </span>
            </div>
          </div>

          <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border border-gold-300 bg-gold-100 text-gold-800">
                <BellRing className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="text-xs">
                <p className="font-bold text-cream-text">Scheduled Notification Job</p>
                <p className="mt-0.5 text-cream-text2">
                  Checks system configuration and expired temporary credentials automatically on schedule.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
