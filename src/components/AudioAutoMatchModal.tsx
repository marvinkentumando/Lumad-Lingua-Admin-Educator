import { useRef } from 'react';
import { Link2, Sparkles, X } from 'lucide-react';
import type { AutoMatchCandidate } from '../lib/audioBatchMatch';
import { useFocusTrap } from '../lib/useFocusTrap';

interface AudioAutoMatchModalProps {
  open: boolean;
  candidates: AutoMatchCandidate[];
  makePrimary: boolean;
  applying: boolean;
  onMakePrimaryChange: (next: boolean) => void;
  onToggleAll: () => void;
  onToggleCandidate: (index: number, selected: boolean) => void;
  onApply: () => void;
  onClose: () => void;
}

export function AudioAutoMatchModal({
  open,
  candidates,
  makePrimary,
  applying,
  onMakePrimaryChange,
  onToggleAll,
  onToggleCandidate,
  onApply,
  onClose,
}: AudioAutoMatchModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);

  useFocusTrap({
    open,
    containerRef: modalRef,
    onEscape: () => {
      if (!applying) onClose();
    },
  });

  if (!open) return null;

  const selectedCount = candidates.filter((c) => c.selected).length;
  const allSelected = candidates.length > 0 && selectedCount === candidates.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="audio-automatch-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !applying) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="brand-modal flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden bg-cream-surface outline-none"
      >
        <div className="flex items-start justify-between gap-4 border-b border-cream-border/70 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border border-gold-400/50 bg-gold-50 text-gold-800 dark:bg-gold-500/20 dark:text-gold-400">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="audio-automatch-title"
                className="font-display text-lg font-bold text-cream-text"
              >
                Batch Auto-Match Unlinked Audio
              </h2>
              <p className="text-xs text-cream-text2">
                Matches unlinked active recordings against Mansaka dictionary entries by filename or folder.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={applying}
            className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-40"
            aria-label="Close auto-match dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {candidates.length === 0 ? (
            <div className="rounded-[18px] border border-cream-border bg-cream-tint/40 p-8 text-center space-y-2">
              <p className="text-sm font-bold text-cream-text">
                No automatic matches found right now.
              </p>
              <p className="text-xs text-cream-text2">
                All unlinked active recordings either lack matching Mansaka dictionary headwords or are already linked.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-cream-border bg-cream-tint/40 px-4 py-3 text-xs">
                <div className="font-bold text-cream-text tabular-nums">
                  Found {candidates.length} potential match
                  {candidates.length === 1 ? '' : 'es'} ({selectedCount} selected)
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 font-semibold text-cream-text2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={makePrimary}
                      onChange={(e) => onMakePrimaryChange(e.target.checked)}
                    />
                    <span>Override existing Primary audio</span>
                  </label>
                  <button
                    type="button"
                    onClick={onToggleAll}
                    className="font-bold text-forest-600 dark:text-gold-400 hover:underline"
                  >
                    {allSelected ? 'Deselect All' : 'Select All'}
                  </button>
                </div>
              </div>

              <div className="divide-y divide-cream-border/60 rounded-[18px] border border-cream-border bg-cream-surface overflow-hidden">
                {candidates.map((item, idx) => (
                  <label
                    key={item.recording.assetPath}
                    className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-gold-50/60"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={(e) => onToggleCandidate(idx, e.target.checked)}
                        className="mt-1"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-cream-text break-all">
                          {item.recording.fileName}
                        </div>
                        <div className="font-mono text-[11px] text-cream-text2 truncate">
                          {item.recording.assetPath}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="font-display text-sm font-bold text-forest-700 dark:text-gold-400">
                          {item.vocabulary.mansakaWord}
                        </div>
                        <div className="text-[11px] text-cream-text2">
                          {item.vocabulary.englishTranslation}
                        </div>
                      </div>
                      <span className="rounded-[8px] border border-cream-border bg-cream-tint/60 px-2 py-0.5 font-mono text-[10px] font-bold text-cream-text2">
                        {item.matchType === 'exact_filename'
                          ? 'Exact'
                          : item.matchType === 'folder_token'
                            ? 'Folder'
                            : 'Prefix'}
                      </span>
                    </div>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-cream-border/70 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={applying}
            className="brand-btn-secondary px-4 py-2 text-xs"
          >
            Cancel
          </button>
          {candidates.length > 0 && (
            <button
              type="button"
              onClick={onApply}
              disabled={applying || selectedCount === 0}
              className="brand-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs text-forest-900 disabled:opacity-50"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{applying ? 'Linking...' : `Link ${selectedCount} Selected`}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
