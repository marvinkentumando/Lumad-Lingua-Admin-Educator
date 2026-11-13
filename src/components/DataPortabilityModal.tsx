import { useState, type ChangeEvent } from 'react';
import { Download, RotateCcw, Upload, X } from 'lucide-react';
import type { LumadDatabase } from '../types/lumad';

interface DataPortabilityModalProps {
  open: boolean;
  db: LumadDatabase;
  onClose: () => void;
  onImport: (data: LumadDatabase) => Promise<void>;
  onResetSeed: () => Promise<void>;
}

export function DataPortabilityModal({
  open,
  db,
  onClose,
  onImport,
  onResetSeed,
}: DataPortabilityModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!open) return null;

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
      setSuccessMsg('Restored default Mansaka sample dataset.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset dataset.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="data-portability-title"
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 id="data-portability-title" className="text-lg font-semibold text-slate-900">
              Data Backup &amp; Portability
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Export all 7 collections as JSON, restore from a backup file, or reset to the default Mansaka sample set.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="flex items-center justify-between gap-4 rounded-md border border-slate-200 p-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Export JSON Snapshot</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Includes {db.users.length} users, {db.learning_units.length} units, {db.lessons.length} lessons,{' '}
                {db.learning_activities.length} activities, {db.vocabulary.length} words, and{' '}
                {db.achievements.length} badges.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download JSON</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-md border border-slate-200 p-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Import JSON Snapshot</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Replaces all 7 collections from a previously exported Lumad Lingua JSON file.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50">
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

          <div className="flex items-center justify-between gap-4 rounded-md border border-slate-200 p-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Restore Sample Dataset</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Resets all collections to the initial Mansaka curriculum and learner telemetry records.
              </p>
            </div>
            <button
              type="button"
              onClick={handleReset}
              disabled={busy}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Reset Data</span>
            </button>
          </div>

          {error && (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              {error}
            </p>
          )}
          {successMsg && (
            <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              {successMsg}
            </p>
          )}
        </div>

        <div className="mt-6 flex justify-end border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="whitespace-nowrap rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
