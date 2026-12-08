import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { AlertTriangle, Download, RotateCcw, Upload, X } from 'lucide-react';
import type { LumadDatabase } from '../types/lumad';
import { useFocusTrap } from '../lib/useFocusTrap';

interface DataPortabilityModalProps {
  open: boolean;
  db: LumadDatabase;
  isEmptyDatabase: boolean;
  onClose: () => void;
  onImport: (data: LumadDatabase) => Promise<void>;
  onResetSeed: () => Promise<void>;
  onNotify?: (message: string) => void;
}

interface PendingImportPreview {
  fileName: string;
  data: LumadDatabase;
  counts: Array<{ label: string; current: number; incoming: number }>;
}

const EXPECTED_ARRAY_KEYS: Array<{ key: keyof LumadDatabase; label: string }> = [
  { key: 'users', label: 'Users' },
  { key: 'classrooms', label: 'Classrooms' },
  { key: 'learning_units', label: 'Learning Units' },
  { key: 'lessons', label: 'Lessons' },
  { key: 'learning_activities', label: 'Activities' },
  { key: 'vocabulary', label: 'Vocabulary Words' },
  { key: 'user_progress', label: 'Progress Records' },
];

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
  const [pendingImport, setPendingImport] = useState<PendingImportPreview | null>(null);

  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setPendingImport(null);
    }
  }, [open]);

  useFocusTrap({
    open,
    containerRef: modalRef,
    onEscape: () => {
      if (!busy) onClose();
    },
  });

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

  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSuccessMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid JSON backup: expected a Lumad Lingua database object.');
      }
      const rawRecord = parsed as Record<string, unknown>;
      const hasAnyKnownCollection = EXPECTED_ARRAY_KEYS.some(({ key }) =>
        Array.isArray(rawRecord[key])
      );
      if (!hasAnyKnownCollection) {
        throw new Error(
          'Unrecognized backup file: none of the Lumad Lingua collections were found.'
        );
      }

      const normalizedIncoming: LumadDatabase = {
        users: Array.isArray(rawRecord.users) ? (rawRecord.users as LumadDatabase['users']) : [],
        learning_units: Array.isArray(rawRecord.learning_units)
          ? (rawRecord.learning_units as LumadDatabase['learning_units'])
          : [],
        lessons: Array.isArray(rawRecord.lessons)
          ? (rawRecord.lessons as LumadDatabase['lessons'])
          : [],
        learning_activities: Array.isArray(rawRecord.learning_activities)
          ? (rawRecord.learning_activities as LumadDatabase['learning_activities'])
          : [],
        vocabulary: Array.isArray(rawRecord.vocabulary)
          ? (rawRecord.vocabulary as LumadDatabase['vocabulary'])
          : [],
        user_progress: Array.isArray(rawRecord.user_progress)
          ? (rawRecord.user_progress as LumadDatabase['user_progress'])
          : [],
        classrooms: Array.isArray(rawRecord.classrooms)
          ? (rawRecord.classrooms as LumadDatabase['classrooms'])
          : [],
      };

      const counts = EXPECTED_ARRAY_KEYS.map(({ key, label }) => ({
        label,
        current: db[key].length,
        incoming: normalizedIncoming[key].length,
      }));

      setPendingImport({
        fileName: file.name,
        data: normalizedIncoming,
        counts,
      });
    } catch (err) {
      setPendingImport(null);
      setError(err instanceof Error ? err.message : 'Failed to parse JSON backup file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await onImport(pendingImport.data);
      setPendingImport(null);
      setSuccessMsg('Dataset imported and saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import JSON dataset.');
    } finally {
      setBusy(false);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="data-portability-title"
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="brand-modal w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 outline-none"
      >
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
            disabled={busy}
            onClick={onClose}
            className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-50"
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
              disabled={busy}
              onClick={handleExport}
              className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download JSON</span>
            </button>
          </div>

          <div className="rounded-[20px] border border-cream-border bg-cream-bg/50 p-4 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-cream-text">Import JSON Snapshot</h3>
                <p className="mt-0.5 text-xs text-cream-text2">
                  Preview record counts from a JSON backup before replacing live Firestore collections.
                </p>
              </div>
              <label className="brand-btn-secondary inline-flex cursor-pointer items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm">
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>{busy ? 'Importing...' : pendingImport ? 'Change File' : 'Choose File'}</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={handleFileSelect}
                  disabled={busy}
                  className="sr-only"
                />
              </label>
            </div>

            {pendingImport && (
              <div className="rounded-[16px] border border-gold-400/70 bg-gold-50 p-4 space-y-3">
                <div className="flex items-start gap-2.5 text-xs text-gold-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-terracotta" aria-hidden="true" />
                  <div>
                    <p className="font-bold">
                      Dry-Run Preview: <span className="font-mono">{pendingImport.fileName}</span>
                    </p>
                    <p className="mt-0.5 leading-relaxed">
                      Confirming will overwrite matching records and remove any items absent from this snapshot. Export a JSON backup first if you need a rollback point.
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-[12px] border border-cream-border bg-cream-surface">
                  <table className="w-full min-w-[320px] text-left text-xs">
                    <thead className="border-b border-cream-border bg-cream-tint/50 text-[11px] font-bold uppercase tracking-wider text-cream-text2">
                      <tr>
                        <th className="px-3 py-2">Collection</th>
                        <th className="px-3 py-2 text-right">Current</th>
                        <th className="px-3 py-2 text-right">Incoming</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-border/60">
                      {pendingImport.counts.map((row) => (
                        <tr key={row.label}>
                          <td className="px-3 py-1.5 font-semibold text-cream-text">{row.label}</td>
                          <td className="px-3 py-1.5 text-right font-mono text-cream-text2 tabular-nums">
                            {row.current}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-bold text-forest-700 tabular-nums">
                            {row.incoming}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPendingImport(null)}
                    className="brand-btn-secondary px-3.5 py-1.5 text-xs disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConfirmImport()}
                    className="brand-btn-danger px-3.5 py-1.5 text-xs disabled:opacity-50"
                  >
                    {busy ? 'Replacing Dataset...' : 'Confirm & Replace Dataset'}
                  </button>
                </div>
              </div>
            )}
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
            disabled={busy}
            onClick={onClose}
            className="brand-btn-secondary whitespace-nowrap px-5 py-2 text-sm disabled:opacity-50"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
