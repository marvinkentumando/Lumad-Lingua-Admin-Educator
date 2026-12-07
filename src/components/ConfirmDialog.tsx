import { useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useFocusTrap } from '../lib/useFocusTrap';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  isLoading?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  isLoading = false,
  error = null,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap({
    open,
    containerRef: dialogRef,
    onEscape: () => {
      if (!isLoading) onCancel();
    },
  });

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLoading) {
          onCancel();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div ref={dialogRef} tabIndex={-1} className="brand-modal w-full max-w-md p-6 outline-none">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-semantic-red/30 bg-semantic-red/10 text-semantic-red-dark">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 id="confirm-dialog-title" className="font-display text-lg font-semibold text-cream-text">
                {title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-cream-text2">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isLoading}
            className="rounded-[12px] p-1.5 text-cream-text2 transition-colors hover:bg-gold-100 hover:text-cream-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <p
            className="mt-4 rounded-[14px] border border-semantic-red/30 bg-semantic-red/10 px-3.5 py-2.5 text-xs font-medium text-semantic-red-dark"
            role="alert"
          >
            {error}
          </p>
        )}

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-cream-border/70 pt-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={isLoading}
            className="brand-btn-secondary whitespace-nowrap shrink-0 px-4 py-2 text-sm disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isLoading}
            className="brand-btn-danger whitespace-nowrap shrink-0 px-4 py-2 text-sm disabled:opacity-50"
          >
            {isLoading ? 'Removing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

