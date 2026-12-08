import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import {
  ACTIVITIES_CSV_TEMPLATE,
  parseActivitiesCsv,
  type ParsedActivityCsvResult,
} from '../lib/csvActivities';
import type { BulkActivitiesImportResult } from '../lib/firestoreService';
import type { LearningActivity, Lesson } from '../types/lumad';
import { useFocusTrap } from '../lib/useFocusTrap';

interface ActivitiesCsvImportModalProps {
  open: boolean;
  existingActivities: LearningActivity[];
  lessons: Lesson[];
  onClose: () => void;
  onImport: (
    activities: LearningActivity[],
    mode: 'skipExisting' | 'overwriteExisting'
  ) => Promise<BulkActivitiesImportResult>;
}

export function ActivitiesCsvImportModal({
  open,
  existingActivities,
  lessons,
  onClose,
  onImport,
}: ActivitiesCsvImportModalProps) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [csvText, setCsvText] = useState<string | null>(null);
  const [mode, setMode] = useState<'skipExisting' | 'overwriteExisting'>('skipExisting');
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkActivitiesImportResult | null>(null);

  const existingIds = useMemo(
    () => new Set(existingActivities.map((a) => a.activityId)),
    [existingActivities]
  );

  const parsed: ParsedActivityCsvResult | null = useMemo(() => {
    if (!csvText) return null;
    return parseActivitiesCsv(csvText, existingIds, lessons);
  }, [csvText, existingIds, lessons]);

  const actionableEntries = useMemo(() => {
    if (!parsed) return [];
    if (mode === 'skipExisting') {
      return parsed.validRows.filter((r) => !r.isExistingId).map((r) => r.entry);
    }
    return parsed.validRows.map((r) => r.entry);
  }, [parsed, mode]);

  const existingMatchCount = useMemo(() => {
    if (!parsed) return 0;
    return parsed.validRows.filter((r) => r.isExistingId).length;
  }, [parsed]);

  if (!open) return null;

  const modalRef = useRef<HTMLDivElement>(null);

  const resetState = () => {
    setFileName(null);
    setCsvText(null);
    setError(null);
    setResult(null);
  };

  const handleClose = () => {
    if (importing) return;
    resetState();
    onClose();
  };

  useFocusTrap({
    open,
    containerRef: modalRef,
    onEscape: handleClose,
  });

  const loadFile = async (file: File) => {
    setError(null);
    setResult(null);
    try {
      const content = await file.text();
      if (!content.trim()) {
        setError('The selected CSV file is empty.');
        setFileName(null);
        setCsvText(null);
        return;
      }
      setFileName(file.name);
      setCsvText(content);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read CSV file.');
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await loadFile(file);
  };

  const handleDrop = async (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await loadFile(file);
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([ACTIVITIES_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'mansaka-activities-template.csv';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleSubmitImport = async () => {
    if (!parsed || parsed.validRows.length === 0) return;
    setImporting(true);
    setError(null);
    setResult(null);
    try {
      const entriesToSend = parsed.validRows.map((r) => r.entry);
      const summary = await onImport(entriesToSend, mode);
      setResult(summary);
      setCsvText(null);
      setFileName(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk CSV import failed.');
    } finally {
      setImporting(false);
    }
  };

  const previewRows = parsed ? parsed.rows.slice(0, 50) : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="activities-csv-import-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !importing) {
          handleClose();
        }
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="brand-modal flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden outline-none"
      >
        <div className="flex items-start justify-between gap-4 border-b border-cream-border/70 px-6 py-5">
          <div>
            <h2
              id="activities-csv-import-title"
              className="font-display text-xl font-semibold text-cream-text"
            >
              Import Learning Activities from CSV
            </h2>
            <p className="mt-1 text-sm text-cream-text2">
              Bulk upload multiple choice, listening, arrangement, matching, and pronunciation drills.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={importing}
            className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-40"
            aria-label="Close CSV import modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-cream-border bg-cream-tint/45 p-4">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                Supported CSV Columns
              </div>
              <p className="mt-1 text-xs leading-relaxed text-cream-text">
                Required: <span className="font-mono font-bold text-forest-500">lessonId</span> (or lesson title),{' '}
                <span className="font-mono font-bold text-forest-500">questionText</span> (or question/prompt).<br />
                Optional: <span className="font-mono">activityId, type, options (separated by | or ;), correctOptionIndex, correctArrangement, targetMansaka, audioAssetPath, xpReward</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-3.5 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download Template</span>
            </button>
          </div>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[20px] border-2 border-dashed px-6 py-7 text-center transition-colors ${
              dragging
                ? 'border-forest-500 bg-forest-50/70'
                : 'border-cream-border bg-cream-bg/50 hover:border-forest-300 hover:bg-gold-50/50'
            }`}
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-gold-300 bg-gold-100 text-gold-800">
              {fileName ? (
                <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Upload className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            {fileName ? (
              <div>
                <div className="font-display text-base font-semibold text-cream-text">
                  {fileName}
                </div>
                <div className="mt-0.5 text-xs text-cream-text2">
                  Click or drop another <span className="font-mono">.csv</span> file to replace
                </div>
              </div>
            ) : (
              <div>
                <div className="font-display text-base font-semibold text-cream-text">
                  Choose a CSV file or drag it here
                </div>
                <div className="mt-0.5 text-xs text-cream-text2">
                  UTF-8 encoded <span className="font-mono">.csv</span> with a header row
                </div>
              </div>
            )}
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
              disabled={importing}
              className="sr-only"
            />
          </label>

          {parsed && parsed.missingRequiredColumns.length > 0 && (
            <div
              className="flex items-start gap-2.5 rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 px-4 py-3 text-sm text-semantic-red-dark"
              role="alert"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <div className="font-bold">Missing required CSV column(s)</div>
                <div className="mt-0.5 text-xs">
                  Found headers:{' '}
                  <span className="font-mono">
                    {parsed.headers.length > 0 ? parsed.headers.join(', ') : '(none)'}
                  </span>
                  . Please include{' '}
                  <span className="font-mono font-semibold">
                    {parsed.missingRequiredColumns.join(' and ')}
                  </span>
                  .
                </div>
              </div>
            </div>
          )}

          {parsed && parsed.missingRequiredColumns.length === 0 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-cream-border bg-cream-surface p-4">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div>
                    <span className="text-cream-text2">Parsed rows:</span>{' '}
                    <span className="font-mono font-bold text-cream-text tabular-nums">
                      {parsed.rows.length}
                    </span>
                  </div>
                  <div>
                    <span className="text-cream-text2">Valid:</span>{' '}
                    <span className="font-mono font-bold text-semantic-green-dark tabular-nums">
                      {parsed.validRows.length}
                    </span>
                  </div>
                  {parsed.invalidCount > 0 && (
                    <div>
                      <span className="text-cream-text2">Invalid (ignored):</span>{' '}
                      <span className="font-mono font-bold text-semantic-red-dark tabular-nums">
                        {parsed.invalidCount}
                      </span>
                    </div>
                  )}
                  {existingMatchCount > 0 && (
                    <div>
                      <span className="text-cream-text2">Existing IDs:</span>{' '}
                      <span className="font-mono font-bold text-gold-800 tabular-nums">
                        {existingMatchCount}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <label
                    htmlFor="activity-conflict-mode"
                    className="text-xs font-bold text-cream-text2"
                  >
                    If ID exists:
                  </label>
                  <select
                    id="activity-conflict-mode"
                    value={mode}
                    onChange={(e) =>
                      setMode(e.target.value as 'skipExisting' | 'overwriteExisting')
                    }
                    className="brand-input px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="skipExisting">Skip existing</option>
                    <option value="overwriteExisting">Update matching</option>
                  </select>
                </div>
              </div>

              {parsed.rows.length === 0 ? (
                <p className="rounded-[16px] border border-cream-border bg-cream-tint/40 px-4 py-6 text-center text-sm text-cream-text2">
                  The CSV contains headers but no activity rows.
                </p>
              ) : (
                <div className="brand-card overflow-hidden">
                  <div className="flex items-center justify-between border-b border-cream-border bg-cream-tint/60 px-4 py-2.5 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                    <span>Import Preview</span>
                    {parsed.rows.length > 50 && (
                      <span className="font-mono font-medium normal-case tracking-normal">
                        Showing first 50 of {parsed.rows.length} rows
                      </span>
                    )}
                  </div>
                  <div className="max-h-64 overflow-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 bg-cream-surface">
                        <tr className="border-b border-cream-border text-[11px] font-extrabold uppercase tracking-[0.6px] text-cream-text2">
                          <th className="px-3 py-2">Row</th>
                          <th className="px-3 py-2">ID</th>
                          <th className="px-3 py-2">Lesson</th>
                          <th className="px-3 py-2">Type</th>
                          <th className="px-3 py-2">Question / Prompt</th>
                          <th className="px-3 py-2">Details</th>
                          <th className="px-3 py-2 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-cream-border/60">
                        {previewRows.map((row) => {
                          const hasErrors = row.errors.length > 0;
                          const willSkip = !hasErrors && row.isExistingId && mode === 'skipExisting';
                          const willUpdate =
                            !hasErrors && row.isExistingId && mode === 'overwriteExisting';

                          return (
                            <tr
                              key={`${row.rowNumber}_${row.entry.activityId}`}
                              className={hasErrors ? 'bg-semantic-red/5' : 'hover:bg-gold-50/70'}
                            >
                              <td className="px-3 py-2 font-mono text-cream-text2 tabular-nums">
                                #{row.rowNumber}
                              </td>
                              <td className="px-3 py-2 font-mono text-cream-text2">
                                {row.entry.activityId}
                              </td>
                              <td className="px-3 py-2 font-medium text-cream-text">
                                {row.resolvedLessonTitle ? (
                                  <div>
                                    <span className="font-semibold">{row.resolvedLessonTitle}</span>
                                    <span className="block font-mono text-[10px] text-cream-text2">
                                      {row.entry.lessonId}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="font-mono">{row.entry.lessonId}</span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-cream-text2 font-semibold">
                                {row.entry.type}
                              </td>
                              <td className="px-3 py-2 font-medium text-cream-text max-w-xs truncate">
                                {row.entry.questionText || '—'}
                              </td>
                              <td className="px-3 py-2 text-cream-text2 max-w-xs truncate text-[11px]">
                                {row.entry.type === 'wordArrangement'
                                  ? row.entry.correctArrangement.join(' → ')
                                  : row.entry.targetMansaka
                                    ? row.entry.targetMansaka
                                    : row.entry.options.join(', ')}
                              </td>
                              <td className="px-3 py-2 text-right font-bold whitespace-nowrap">
                                {hasErrors ? (
                                  <span className="text-semantic-red-dark">
                                    {row.errors.join('; ')}
                                  </span>
                                ) : willSkip ? (
                                  <span className="text-cream-text2">Skip (exists)</span>
                                ) : willUpdate ? (
                                  <span className="text-gold-800">Update</span>
                                ) : (
                                  <span className="text-semantic-green-dark">New</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <p
              className="rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 px-4 py-3 text-sm font-medium text-semantic-red-dark"
              role="alert"
            >
              {error}
            </p>
          )}

          {result && (
            <div className="flex items-start gap-2.5 rounded-[16px] border border-semantic-green/35 bg-forest-50 px-4 py-3 text-sm font-semibold text-semantic-green-dark">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                Imported {result.created} new activit{result.created === 1 ? 'y' : 'ies'}
                {result.updated > 0 ? `, updated ${result.updated}` : ''}
                {result.skipped > 0 ? `, skipped ${result.skipped} existing` : ''}.
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-cream-border/70 bg-cream-bg/40 px-6 py-4">
          <div className="text-xs text-cream-text2">
            {parsed && parsed.missingRequiredColumns.length === 0
              ? `${actionableEntries.length} activit${actionableEntries.length === 1 ? 'y' : 'ies'} queued for upload`
              : 'Select a valid CSV file to preview and upload'}
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleClose}
              disabled={importing}
              className="brand-btn-secondary px-4 py-2 text-sm disabled:opacity-50"
            >
              {result ? 'Done' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={handleSubmitImport}
              disabled={importing || actionableEntries.length === 0}
              className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50"
            >
              <Upload className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>
                {importing
                  ? 'Importing...'
                  : `Import ${actionableEntries.length > 0 ? actionableEntries.length : ''} ${
                      actionableEntries.length === 1 ? 'Activity' : 'Activities'
                    }`.trim()}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
