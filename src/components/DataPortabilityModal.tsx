import { useEffect, useState, type ChangeEvent } from 'react';
import { Download, RotateCcw, Upload, X } from 'lucide-react';
import type { LumadDatabase } from '../types/lumad';

interface DataPortabilityModalProps {
  open: boolean;
  db: LumadDatabase;
  isEmptyDatabase: boolean;
  onClose: () => void;
  onImport: (data: LumadDatabase) => Promise<void>;
  onResetSeed: () => Promise<void>;
  onNotify?: (message: string) => void;
}

export function DataPortabilityModal({
  open,
  db,
  isEmptyDatabase,
  onClose,
  onImport,
  onResetSeed,
  onNotify,
}: DataPortabilityModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const showSampleReset = isEmptyDatabase;

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `lumad-lingua-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setSuccessMsg('JSON backup downloaded.');
    setError(null);
    onNotify?.('Full Lumad Lingua JSON backup downloaded.');
  };

  const handleFileImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as LumadDatabase;
      await onImport(parsed);
      setSuccessMsg('Dataset imported and saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse or import JSON file.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleReset = async () => {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await onResetSeed();
      setSuccessMsg('Mansaka sample dataset initialized.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize sample dataset.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="data-portability-title"
    >
      <div className="brand-modal w-full max-w-lg p-6">
        <div className="flex items-start justify-between gap-4 border-b border-cream-border/70 pb-4">
          <div>
            <h2 id="data-portability-title" className="font-display text-xl font-semibold text-cream-text">
              Data Backup &amp; Portability
            </h2>
            <p className="mt-1 text-sm text-cream-text2">
              Export your Lumad Lingua dataset as JSON or restore from a backup file.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="flex items-center justify-between gap-4 rounded-[20px] border border-cream-border bg-cream-bg/50 p-4">
            <div>
              <h3 className="font-display text-base font-semibold text-cream-text">Export JSON Snapshot</h3>
              <p className="mt-0.5 text-xs text-cream-text2">
                Includes {db.users.length} users, {db.classrooms.length} classrooms,{' '}
                {db.learning_units.length} units, {db.lessons.length} lessons,{' '}
                {db.learning_activities.length} activities, and {db.vocabulary.length} words.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExport}
              className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download JSON</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-[20px] border border-cream-border bg-cream-bg/50 p-4">
            <div>
              <h3 className="font-display text-base font-semibold text-cream-text">Import JSON Snapshot</h3>
              <p className="mt-0.5 text-xs text-cream-text2">
                Replaces all Lumad Lingua data from a previously exported JSON backup file.
              </p>
            </div>
            <label className="brand-btn-secondary inline-flex cursor-pointer items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm">
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>{busy ? 'Importing...' : 'Choose File'}</span>
              <input
                type="file"
                accept="application/json,.json"
                onChange={handleFileImport}
                disabled={busy}
                className="sr-only"
              />
            </label>
          </div>

          {showSampleReset && (
            <div className="flex items-center justify-between gap-4 rounded-[20px] border border-cream-border bg-cream-bg/50 p-4">
              <div>
                <h3 className="font-display text-base font-semibold text-cream-text">Initialize Sample Dataset</h3>
                <p className="mt-0.5 text-xs text-cream-text2">
                  Populates your empty workspace with the starter Mansaka curriculum and sample records.
                </p>
              </div>
              <button
                type="button"
                onClick={handleReset}
                disabled={busy}
                className="brand-btn-gold inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Seed Sample Data</span>
              </button>
            </div>
          )}

          {error && (
            <p
              className="rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 px-3.5 py-2.5 text-sm font-medium text-semantic-red-dark"
              role="alert"
            >
              {error}
            </p>
          )}
          {successMsg && (
            <p className="rounded-[16px] border border-semantic-green/35 bg-forest-50 px-3.5 py-2.5 text-sm font-semibold text-semantic-green-dark">
              {successMsg}
            </p>
          )}
        </div>

        <div className="mt-6 flex justify-end border-t border-cream-border/70 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="brand-btn-secondary whitespace-nowrap px-5 py-2 text-sm"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}


