import { useEffect, useState, type FormEvent } from 'react';
import {
  AudioWaveform,
  BrainCircuit,
  Check,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  clearApifyToken,
  fetchApifyConfigStatus,
  saveApifyToken,
  type ApifyConfigStatus,
} from '../lib/facebookService';
import type {
  AppSettings,
  PronunciationAlgorithm,
  SentimentAnalysisModel,
} from '../types/lumad';

interface SettingsViewProps {
  settings: AppSettings;
  onSave: (
    next: Pick<AppSettings, 'pronunciationAlgorithm' | 'sentimentAnalysisModel' | 'apifyEnabled'>
  ) => Promise<void>;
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
    value: 'dtw_only',
    label: 'MFCC + DTW Only (dtw_only)',
    detail:
      'Evaluates learner speech solely against reference MFCC templates using Dynamic Time Warping distance.',
  },
  {
    value: 'hmm_only',
    label: 'MFCC + HMM Only (hmm_only)',
    detail:
      'Evaluates learner speech using Hidden Markov Model likelihoods over extracted MFCC feature sequences.',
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
    value: 'bilstm',
    label: 'BiLSTM (bilstm)',
    detail:
      'Bidirectional LSTM sequence model that captures word order and broader sentence context.',
  },
];

export function SettingsView({ settings, onSave }: SettingsViewProps) {
  const [pronunciationAlgorithm, setPronunciationAlgorithm] = useState<PronunciationAlgorithm>(
    settings.pronunciationAlgorithm
  );
  const [sentimentAnalysisModel, setSentimentAnalysisModel] = useState<SentimentAnalysisModel>(
    settings.sentimentAnalysisModel
  );
  const [apifyEnabled, setApifyEnabled] = useState<boolean>(settings.apifyEnabled);
  const [apifyTokenInput, setApifyTokenInput] = useState('');
  const [showApifyToken, setShowApifyToken] = useState(false);
  const [apifyStatus, setApifyStatus] = useState<ApifyConfigStatus | null>(null);
  const [clearingToken, setClearingToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setPronunciationAlgorithm(settings.pronunciationAlgorithm);
    setSentimentAnalysisModel(settings.sentimentAnalysisModel);
    setApifyEnabled(settings.apifyEnabled);
  }, [settings.pronunciationAlgorithm, settings.sentimentAnalysisModel, settings.apifyEnabled]);

  useEffect(() => {
    let cancelled = false;
    fetchApifyConfigStatus()
      .then((status) => {
        if (!cancelled) setApifyStatus(status);
      })
      .catch(() => {
        // Non-blocking if backend is restarting
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const hasPendingToken = apifyTokenInput.trim().length > 0;
  const isDirty =
    pronunciationAlgorithm !== settings.pronunciationAlgorithm ||
    sentimentAnalysisModel !== settings.sentimentAnalysisModel ||
    apifyEnabled !== settings.apifyEnabled ||
    hasPendingToken;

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
    setShowApifyToken(false);
    setSaveError(null);
    setSavedNotice(false);
  };

  const handleClearSavedToken = async () => {
    setClearingToken(true);
    setSaveError(null);
    setSavedNotice(false);
    try {
      const nextStatus = await clearApifyToken();
      setApifyStatus(nextStatus);
      setApifyTokenInput('');
      setSavedNotice(true);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to clear saved APIFY_TOKEN.');
    } finally {
      setClearingToken(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSavedNotice(false);
    try {
      if (hasPendingToken) {
        const nextStatus = await saveApifyToken(apifyTokenInput.trim());
        setApifyStatus(nextStatus);
        setApifyTokenInput('');
        setShowApifyToken(false);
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
    <form onSubmit={handleSubmit} className="max-w-3xl space-y-6">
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
                        ? 'border-forest-600 bg-forest-600'
                        : 'border-cream-border bg-cream-tint'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-cream-surface shadow-xs transition-transform ${
                        apifyEnabled ? 'translate-x-6' : 'translate-x-1'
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
                        : 'border-gold-400/50 bg-gold-100 text-gold-900'
                    }`}
                  >
                    {apifyStatus?.configured
                      ? apifyStatus.source === 'settings'
                        ? `Token Saved (${apifyStatus.maskedToken ?? '••••'})`
                        : `Env Secret Active (${apifyStatus.maskedToken ?? '••••'})`
                      : 'APIFY_TOKEN Not Configured'}
                  </span>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="apify-token-input"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-cream-text"
                    >
                      <KeyRound className="h-3.5 w-3.5 text-forest-600" aria-hidden="true" />
                      <span>APIFY_TOKEN (Write-Only Server Secret)</span>
                    </label>
                    {apifyStatus?.source === 'settings' && (
                      <button
                        type="button"
                        onClick={() => void handleClearSavedToken()}
                        disabled={clearingToken || saving}
                        className="inline-flex items-center gap-1 text-xs font-bold text-semantic-red-dark hover:underline disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        <span>{clearingToken ? 'Clearing...' : 'Clear Saved Token'}</span>
                      </button>
                    )}
                  </div>

                  <div className="relative mt-1.5">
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
                      placeholder={
                        apifyStatus?.configured
                          ? 'Enter a new APIFY_TOKEN to replace the active token...'
                          : 'apify_api_xxxxxxxxxxxxxxxxxxxxxxxxxxxx'
                      }
                      className="brand-input w-full py-2.5 pl-3.5 pr-11 font-mono text-sm"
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

                  <p className="mt-2 text-xs leading-relaxed text-cream-text2">
                    Saved tokens are stored exclusively on the backend server proxy and are never written to Firestore or sent back to browser clients.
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
  );
}
