import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { useFocusTrap } from '../lib/useFocusTrap';
import { ConfirmDialog } from './ConfirmDialog';

interface SlideOverDrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  copyId?: string;
  hasUnsavedChanges?: boolean;
  maxWidthClass?: string;
  zIndexClass?: string;
  trapFocus?: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function SlideOverDrawer({
  open,
  title,
  subtitle,
  copyId,
  hasUnsavedChanges = false,
  maxWidthClass = 'max-w-xl',
  zIndexClass = 'z-40',
  trapFocus = true,
  onClose,
  children,
}: SlideOverDrawerProps) {
  const [copied, setCopied] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    setCopied(false);
    if (!open) {
      setConfirmDiscardOpen(false);
    }
  }, [copyId, open]);

  const requestClose = () => {
    if (hasUnsavedChanges) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  };

  useFocusTrap({
    open: open && trapFocus && !confirmDiscardOpen,
    containerRef: panelRef,
    onEscape: requestClose,
  });

  if (!open) return null;

  const handleCopyId = async () => {
    if (!copyId) return;
    try {
      await navigator.clipboard.writeText(copyId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <>
      <div
        className={`fixed inset-0 ${zIndexClass} flex justify-end bg-forest-900/45`}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            requestClose();
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div
          ref={panelRef}
          tabIndex={-1}
          className={`flex h-full w-full ${maxWidthClass} flex-col border-l border-cream-border bg-cream-surface shadow-xl outline-none`}
        >
          <div className="flex items-start justify-between gap-4 border-b border-cream-border bg-cream-tint/50 px-6 py-5">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="font-display text-xl font-semibold text-cream-text truncate">{title}</h2>
              {(subtitle || copyId) && (
                <div className="mt-1 flex items-center gap-2">
                  {subtitle && (
                    <p className="font-mono text-xs text-cream-text2 truncate">{subtitle}</p>
                  )}
                  {copyId && (
                    <button
                      type="button"
                      onClick={handleCopyId}
                      className="inline-flex shrink-0 items-center gap-1 rounded-[12px] border border-cream-border bg-cream-surface px-2.5 py-0.5 font-mono text-[11px] font-medium text-cream-text2 transition-colors hover:bg-gold-100 hover:text-cream-text"
                      title={`Copy ID: ${copyId}`}
                    >
                      {copied ? (
                        <>
                          <Check className="h-3 w-3 text-semantic-green-dark" aria-hidden="true" />
                          <span className="text-semantic-green-dark">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          <span>Copy ID</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={requestClose}
              className="rounded-[12px] p-2 text-cream-text2 transition-colors hover:bg-gold-100 hover:text-cream-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500"
              aria-label="Close panel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDiscardOpen}
        title="Discard unsaved changes?"
        description="You have unsaved edits in this form. Closing now will discard your changes."
        confirmLabel="Discard Changes"
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          onClose();
        }}
        onCancel={() => setConfirmDiscardOpen(false)}
      />
    </>
  );
}
