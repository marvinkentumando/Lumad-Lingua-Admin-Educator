import { useRef } from 'react';
import { Database, Frown, Meh, Smile, X } from 'lucide-react';
import type { SentimentType } from '../types/lumad';
import { useFocusTrap } from '../lib/useFocusTrap';

interface SentimentBenchmarkModalProps {
  open: boolean;
  mode?: 'create' | 'edit';
  text: string;
  onTextChange: (text: string) => void;
  translation: string;
  onTranslationChange: (translation: string) => void;
  groundTruth: SentimentType;
  onGroundTruthChange: (polarity: SentimentType) => void;
  dialect: 'Mansaka' | 'Mixed Mansaka';
  onDialectChange: (dialect: 'Mansaka' | 'Mixed Mansaka') => void;
  domain: 'Community' | 'Cultural Heritage' | 'Education' | 'Everyday Life';
  onDomainChange: (
    domain: 'Community' | 'Cultural Heritage' | 'Education' | 'Everyday Life'
  ) => void;
  onSubmit: () => void;
  onClose: () => void;
}

export function SentimentBenchmarkModal({
  open,
  mode = 'create',
  text,
  onTextChange,
  translation,
  onTranslationChange,
  groundTruth,
  onGroundTruthChange,
  dialect,
  onDialectChange,
  domain,
  onDomainChange,
  onSubmit,
  onClose,
}: SentimentBenchmarkModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);

  useFocusTrap({
    open,
    containerRef: modalRef,
    onEscape: onClose,
  });

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="benchmark-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="brand-modal w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-4 p-6 shadow-2xl outline-none"
      >
        <div className="flex items-center justify-between border-b border-cream-border pb-3">
          <div>
            <h3
              id="benchmark-modal-title"
              className="font-display text-base font-bold text-cream-text flex items-center gap-2"
            >
              <Database className="h-4 w-4 text-forest-700" aria-hidden="true" />
              <span>
                {mode === 'edit' ? 'Edit Custom Benchmark Sentence' : 'Add Benchmark Test Sentence'}
              </span>
            </h3>
            <p className="text-xs text-cream-text2">
              {mode === 'edit'
                ? 'Update this custom ground-truth sentence and recompute classifier metrics.'
                : 'Add an annotated ground-truth sentence to evaluate against classifier algorithms.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-cream-text2 hover:bg-cream-tint hover:text-cream-text"
            aria-label="Close benchmark sentence modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5">
          {/* Sentence Input */}
          <div className="space-y-1">
            <label
              htmlFor="benchmark-sentence-input"
              className="block text-xs font-bold text-cream-text"
            >
              Mansaka or Mixed Mansaka Sentence{' '}
              <span className="text-semantic-red-dark" aria-hidden="true">*</span>
            </label>
            <textarea
              id="benchmark-sentence-input"
              required
              value={text}
              onChange={(e) => onTextChange(e.target.value)}
              rows={2}
              placeholder="e.g. Madayaw an akong naagihan koman sa eskwelahan"
              className="brand-input w-full p-2.5 text-xs"
            />
          </div>

          {/* Translation */}
          <div className="space-y-1">
            <label
              htmlFor="benchmark-translation-input"
              className="block text-xs font-bold text-cream-text"
            >
              English Gloss / Translation
            </label>
            <input
              id="benchmark-translation-input"
              type="text"
              value={translation}
              onChange={(e) => onTranslationChange(e.target.value)}
              placeholder="e.g. I had a wonderful experience at school today"
              className="brand-input w-full px-3 py-2 text-xs"
            />
          </div>

          {/* Ground Truth Polarity */}
          <div className="space-y-1" role="group" aria-labelledby="benchmark-polarity-label">
            <span
              id="benchmark-polarity-label"
              className="block text-xs font-bold text-cream-text"
            >
              Ground Truth Polarity Label
            </span>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                aria-pressed={groundTruth === 'positive'}
                onClick={() => onGroundTruthChange('positive')}
                className={`flex items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition-all ${
                  groundTruth === 'positive'
                    ? 'border-semantic-green bg-semantic-green/15 text-semantic-green-dark'
                    : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
                }`}
              >
                <Smile className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Positive</span>
              </button>
              <button
                type="button"
                aria-pressed={groundTruth === 'negative'}
                onClick={() => onGroundTruthChange('negative')}
                className={`flex items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition-all ${
                  groundTruth === 'negative'
                    ? 'border-semantic-red bg-semantic-red/15 text-semantic-red-dark'
                    : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
                }`}
              >
                <Frown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Negative</span>
              </button>
              <button
                type="button"
                aria-pressed={groundTruth === 'neutral'}
                onClick={() => onGroundTruthChange('neutral')}
                className={`flex items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition-all ${
                  groundTruth === 'neutral'
                    ? 'border-gold-500 bg-gold-500/15 text-gold-800'
                    : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
                }`}
              >
                <Meh className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Neutral</span>
              </button>
            </div>
          </div>

          {/* Dialect and Domain */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="benchmark-dialect-select"
                className="block text-xs font-bold text-cream-text"
              >
                Dialect Register
              </label>
              <select
                id="benchmark-dialect-select"
                value={dialect}
                onChange={(e) => onDialectChange(e.target.value as 'Mansaka' | 'Mixed Mansaka')}
                className="brand-input w-full px-3 py-2 text-xs font-medium"
              >
                <option value="Mansaka">Pure Mansaka</option>
                <option value="Mixed Mansaka">Mixed Mansaka</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="benchmark-domain-select"
                className="block text-xs font-bold text-cream-text"
              >
                Domain
              </label>
              <select
                id="benchmark-domain-select"
                value={domain}
                onChange={(e) =>
                  onDomainChange(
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
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-cream-border pt-3">
          <button
            type="button"
            onClick={onClose}
            className="brand-btn-secondary px-4 py-2 text-xs"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={!text.trim()}
            className="brand-btn-primary px-4 py-2 text-xs disabled:opacity-50"
          >
            {mode === 'edit' ? 'Save Changes' : 'Add to Benchmark Suite'}
          </button>
        </div>
      </div>
    </div>
  );
}
