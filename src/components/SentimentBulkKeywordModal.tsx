import { useRef } from 'react';
import {
  AlertCircle,
  BarChart2,
  Download,
  FileText,
  Smile,
  Upload,
  X,
} from 'lucide-react';
import { useFocusTrap } from '../lib/useFocusTrap';

interface SentimentBulkKeywordModalProps {
  open: boolean;
  category: 'positive' | 'negative' | 'neutral';
  onCategoryChange: (category: 'positive' | 'negative' | 'neutral') => void;
  mode: 'append' | 'replace';
  onModeChange: (mode: 'append' | 'replace') => void;
  text: string;
  onTextChange: (text: string) => void;
  detectedCount: number;
  onDownloadTemplate: (category: 'positive' | 'negative' | 'neutral') => void;
  onApply: () => void;
  onClose: () => void;
}

export function SentimentBulkKeywordModal({
  open,
  category,
  onCategoryChange,
  mode,
  onModeChange,
  text,
  onTextChange,
  detectedCount,
  onDownloadTemplate,
  onApply,
  onClose,
}: SentimentBulkKeywordModalProps) {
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
      aria-labelledby="bulk-keyword-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="brand-modal w-full max-w-xl max-h-[90vh] overflow-y-auto space-y-4 p-6 shadow-2xl outline-none"
      >
        <div className="flex items-center justify-between border-b border-cream-border pb-3">
          <div>
            <h3
              id="bulk-keyword-modal-title"
              className="font-display text-base font-bold text-cream-text flex items-center gap-2"
            >
              <FileText className="h-4 w-4 text-forest-700" aria-hidden="true" />
              <span>Bulk Keyword Import / Paste</span>
            </h3>
            <p className="text-xs text-cream-text2">
              Add multiple keywords via text pasting or file upload into the active dictionary.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bulk keyword modal"
            className="rounded-full p-1 text-cream-text2 hover:bg-cream-tint hover:text-cream-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Target Category Selector */}
        <div className="space-y-1.5" role="group" aria-labelledby="bulk-target-category-label">
          <span
            id="bulk-target-category-label"
            className="block text-xs font-bold text-cream-text"
          >
            Target Polarity Category
          </span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              aria-pressed={category === 'positive'}
              onClick={() => onCategoryChange('positive')}
              className={`flex items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition-all ${
                category === 'positive'
                  ? 'border-semantic-green bg-semantic-green/15 text-semantic-green-dark'
                  : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
              }`}
            >
              <Smile className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Positive</span>
            </button>
            <button
              type="button"
              aria-pressed={category === 'negative'}
              onClick={() => onCategoryChange('negative')}
              className={`flex items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition-all ${
                category === 'negative'
                  ? 'border-semantic-red bg-semantic-red/15 text-semantic-red-dark'
                  : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
              }`}
            >
              <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Negative</span>
            </button>
            <button
              type="button"
              aria-pressed={category === 'neutral'}
              onClick={() => onCategoryChange('neutral')}
              className={`flex items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition-all ${
                category === 'neutral'
                  ? 'border-gold-500 bg-gold-500/15 text-gold-800'
                  : 'border-cream-border bg-cream-surface text-cream-text2 hover:text-cream-text'
              }`}
            >
              <BarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Neutral</span>
            </button>
          </div>
        </div>

        {/* Mode: Append vs Replace */}
        <fieldset className="space-y-1.5">
          <legend className="block text-xs font-bold text-cream-text">Import Mode</legend>
          <div className="flex flex-wrap gap-4 text-xs font-medium text-cream-text">
            <label htmlFor="bulk-mode-append" className="flex items-center gap-2 cursor-pointer">
              <input
                id="bulk-mode-append"
                type="radio"
                name="bulkMode"
                value="append"
                checked={mode === 'append'}
                onChange={() => onModeChange('append')}
                className="text-forest-600 focus:ring-forest-500"
              />
              <span>Append to existing (skip duplicates)</span>
            </label>
            <label htmlFor="bulk-mode-replace" className="flex items-center gap-2 cursor-pointer">
              <input
                id="bulk-mode-replace"
                type="radio"
                name="bulkMode"
                value="replace"
                checked={mode === 'replace'}
                onChange={() => onModeChange('replace')}
                className="text-semantic-red focus:ring-semantic-red"
              />
              <span className="text-semantic-red-dark font-semibold">Replace category entirely</span>
            </label>
          </div>
        </fieldset>

        {/* Paste Textarea & File Loader */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="bulk-keyword-textarea"
              className="block text-xs font-bold text-cream-text"
            >
              Paste Keywords or JSON Array
            </label>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onDownloadTemplate(category)}
                className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-gold-800 hover:text-gold-900 hover:underline"
                title={`Download ${category} template CSV`}
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                <span>Download Template</span>
              </button>
              <label
                htmlFor="bulk-keyword-file"
                className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-forest-700 hover:underline"
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                <span>Load file</span>
                <input
                  id="bulk-keyword-file"
                  type="file"
                  accept=".csv,.txt,.json"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = (ev) => {
                        onTextChange(String(ev.target?.result ?? ''));
                      };
                      reader.readAsText(file);
                    }
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
              </label>
              <span className="text-[11px] font-bold text-cream-text2 tabular-nums">
                Tokens detected: {detectedCount}
              </span>
            </div>
          </div>
          <textarea
            id="bulk-keyword-textarea"
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            rows={6}
            placeholder="Example: comma-separated or newline-separated&#10;mabuhay, salamat, maayo, madayaw, pangarap&#10;&#10;Or lines:&#10;malipayon&#10;masadya&#10;&#10;Or JSON array:&#10;[&quot;keyword1&quot;, &quot;keyword2&quot;]"
            className="brand-input w-full p-2.5 font-mono text-xs leading-relaxed"
          />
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
            onClick={onApply}
            disabled={detectedCount === 0}
            className="brand-btn-primary px-4 py-2 text-xs disabled:opacity-50"
          >
            Apply to {category.toUpperCase()} ({detectedCount} words)
          </button>
        </div>
      </div>
    </div>
  );
}
