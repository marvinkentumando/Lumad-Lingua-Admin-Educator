import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import type { LearningUnit } from '../types/lumad';
import type { BulkUnitsImportResult } from '../lib/firestoreService';
import { parseCsvMatrix } from '../lib/csvVocabulary';
import { useFocusTrap } from '../lib/useFocusTrap';

export const UNITS_CSV_TEMPLATE = `unitId,unitNumber,title,category,description,isUnlocked
unit_01,1,Foundations and Greetings,Foundations,Basic greetings and introductions,true
unit_02,2,Family and Community,Family,Family members and daily interactions,true`;

type UnitColumnKey = 'unitId' | 'unitNumber' | 'title' | 'category' | 'description' | 'isUnlocked';

const UNIT_HEADER_ALIASES: Record<string, UnitColumnKey> = {
  unitid: 'unitId',
  id: 'unitId',
  unitnumber: 'unitNumber',
  number: 'unitNumber',
  order: 'unitNumber',
  title: 'title',
  name: 'title',
  category: 'category',
  topic: 'category',
  description: 'description',
  desc: 'description',
  isunlocked: 'isUnlocked',
  unlocked: 'isUnlocked',
};

interface ParsedUnitRow {
  rowNumber: number;
  unitId: string;
  unitNumber: number;
  title: string;
  category: string;
  description: string;
  isUnlocked: boolean;
  error?: string;
}

export function UnitsCsvImportModal({
  open,
  onClose,
  onImport,
}: {
  open: boolean;
  onClose: () => void;
  onImport: (
    units: LearningUnit[],
    mode: 'skipExisting' | 'overwriteExisting'
  ) => Promise<BulkUnitsImportResult>;
}) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [csvText, setCsvText] = useState<string | null>(null);
  const [mode, setMode] = useState<'skipExisting' | 'overwriteExisting'>('skipExisting');
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkUnitsImportResult | null>(null);

  const parsedRows = useMemo(() => {
    if (!csvText) return [];
    const matrix = parseCsvMatrix(csvText);
    if (matrix.length <= 1) return [];

    const mappedHeaders = matrix[0].map(
      (h) => UNIT_HEADER_ALIASES[h.trim().toLowerCase().replace(/[\s_-]+/g, '')] ?? null
    );
    const useHeaderMap = mappedHeaders.includes('unitId') || mappedHeaders.includes('title');

    const seenIds = new Set<string>();
    const rows: ParsedUnitRow[] = [];

    for (let i = 1; i < matrix.length; i += 1) {
      const cols = matrix[i];
      let unitId = '';
      let numStr = '';
      let title = '';
      let category = '';
      let description = '';
      let unlockStr = '';

      if (useHeaderMap) {
        for (let c = 0; c < mappedHeaders.length; c += 1) {
          const field = mappedHeaders[c];
          const val = (cols[c] ?? '').trim();
          if (!field || !val) continue;
          if (field === 'unitId' && !unitId) unitId = val;
          else if (field === 'unitNumber' && !numStr) numStr = val;
          else if (field === 'title' && !title) title = val;
          else if (field === 'category' && !category) category = val;
          else if (field === 'description' && !description) description = val;
          else if (field === 'isUnlocked' && !unlockStr) unlockStr = val;
        }
      } else {
        unitId = (cols[0] ?? '').trim();
        numStr = (cols[1] ?? '').trim();
        title = (cols[2] ?? '').trim();
        category = (cols[3] ?? '').trim();
        description = (cols[4] ?? '').trim();
        unlockStr = (cols[5] ?? '').trim();
      }

      const errors: string[] = [];
      if (!unitId) {
        errors.push('Missing unitId');
      } else {
        if (seenIds.has(unitId)) {
          errors.push(`Duplicate unitId "${unitId}" in CSV`);
        }
        seenIds.add(unitId);
      }
      if (!title) {
        errors.push('Missing title');
      }

      let unitNumber = 1;
      if (numStr !== '') {
        const parsedNum = Number(numStr);
        if (!Number.isInteger(parsedNum) || parsedNum < 1) {
          errors.push(`Invalid unitNumber "${numStr}"`);
        } else {
          unitNumber = parsedNum;
        }
      }

      const unlockNorm = unlockStr.toLowerCase();
      let isUnlocked = true;
      if (unlockNorm === 'false' || unlockNorm === '0' || unlockNorm === 'no') {
        isUnlocked = false;
      } else if (
        unlockNorm !== '' &&
        unlockNorm !== 'true' &&
        unlockNorm !== '1' &&
        unlockNorm !== 'yes'
      ) {
        errors.push(`Invalid isUnlocked "${unlockStr}"`);
      }

      rows.push({
        rowNumber: i + 1,
        unitId,
        unitNumber,
        title,
        category: category || 'Foundations',
        description,
        isUnlocked,
        error: errors.length > 0 ? errors.join('; ') : undefined,
      });
    }

    return rows;
  }, [csvText]);

  const validRows = useMemo(() => parsedRows.filter((r) => !r.error), [parsedRows]);
  const invalidCount = useMemo(() => parsedRows.filter((r) => r.error).length, [parsedRows]);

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
        setError('The selected file is empty.');
        setFileName(null);
        setCsvText(null);
        return;
      }
      setFileName(file.name);
      setCsvText(content);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read file.');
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
    const blob = new Blob([UNITS_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'lumad-units-template.csv';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleSubmitImport = async () => {
    if (validRows.length === 0) return;
    setImporting(true);
    setError(null);
    setResult(null);
    try {
      const unitsToSend: LearningUnit[] = validRows.map((r) => ({
        unitId: r.unitId,
        unitNumber: r.unitNumber,
        title: r.title,
        category: r.category,
        description: r.description,
        isUnlocked: r.isUnlocked,
      }));
      const summary = await onImport(unitsToSend, mode);
      setResult(summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import learning units.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-units-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !importing) {
          handleClose();
        }
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="brand-modal flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden outline-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-cream-border px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-forest-500/10 text-forest-700">
              <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="import-units-modal-title" className="font-display text-lg font-bold text-cream-text">
                Import Learning Units (CSV)
              </h2>
              <p className="text-xs text-cream-text2">
                Upload a CSV file to bulk create or update learning units.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={importing}
            className="rounded-[10px] p-2 text-cream-text2 hover:bg-cream-tint hover:text-cream-text disabled:opacity-50"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="flex items-start gap-3 rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 p-4 text-sm text-semantic-red-dark" role="alert">
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {result ? (
            <div className="space-y-4 rounded-[20px] border border-forest-500/30 bg-forest-500/10 p-6 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-forest-500 text-gold-50 dark:bg-gold-500 dark:text-forest-900">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h3 className="font-display text-xl font-bold text-forest-900">Import Successful!</h3>
              <p className="text-sm text-forest-800">
                Created <strong className="font-bold">{result.created}</strong> new unit(s), updated <strong className="font-bold">{result.updated}</strong> existing unit(s), and skipped <strong className="font-bold">{result.skipped}</strong> row(s).
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="brand-btn-primary px-6 py-2.5 text-sm"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Template & Upload area */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-[16px] border border-cream-border bg-cream-tint/50 p-4">
                <div>
                  <h4 className="text-sm font-bold text-cream-text">Need a CSV template?</h4>
                  <p className="text-xs text-cream-text2">Download the sample CSV file pre-formatted with required columns.</p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="brand-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold"
                >
                  <Download className="h-4 w-4 text-gold-800 dark:text-gold-400" aria-hidden="true" />
                  <span>Download Template</span>
                </button>
              </div>

              {/* Drag and drop input */}
              <label
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={`flex flex-col items-center justify-center rounded-[20px] border-2 border-dashed p-8 text-center cursor-pointer transition-colors ${
                  dragging ? 'border-forest-500 bg-forest-500/10' : 'border-cream-border hover:border-forest-500/50 bg-cream-surface'
                }`}
              >
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="sr-only"
                />
                <div className="flex h-12 w-12 items-center justify-center rounded-[16px] border border-cream-border bg-cream-tint text-forest-700 mb-3">
                  <Upload className="h-6 w-6" />
                </div>
                <span className="font-display text-sm font-bold text-cream-text">
                  {fileName ? fileName : 'Click to upload CSV or drag and drop'}
                </span>
                <span className="mt-1 text-xs text-cream-text2">
                  Supports .csv files with columns: unitId, unitNumber, title, category, description, isUnlocked
                </span>
              </label>

              {/* Import options */}
              {csvText && (
                <div className="space-y-4">
                  <div className="rounded-[16px] border border-cream-border bg-cream-tint/40 p-4">
                    <label className="block text-xs font-bold text-cream-text mb-2">Import Mode</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className={`flex items-start gap-3 rounded-[12px] border p-3 cursor-pointer transition-colors ${mode === 'skipExisting' ? 'border-forest-500 bg-forest-500/10 text-forest-900' : 'border-cream-border bg-cream-surface text-cream-text2'}`}>
                        <input
                          type="radio"
                          name="importMode"
                          checked={mode === 'skipExisting'}
                          onChange={() => setMode('skipExisting')}
                          className="mt-0.5 text-forest-500"
                        />
                        <div>
                          <span className="block text-xs font-bold text-cream-text">Skip Existing IDs</span>
                          <span className="block text-[11px] text-cream-text2">Keep existing database records if unitId matches.</span>
                        </div>
                      </label>
                      <label className={`flex items-start gap-3 rounded-[12px] border p-3 cursor-pointer transition-colors ${mode === 'overwriteExisting' ? 'border-forest-500 bg-forest-500/10 text-forest-900' : 'border-cream-border bg-cream-surface text-cream-text2'}`}>
                        <input
                          type="radio"
                          name="importMode"
                          checked={mode === 'overwriteExisting'}
                          onChange={() => setMode('overwriteExisting')}
                          className="mt-0.5 text-forest-500"
                        />
                        <div>
                          <span className="block text-xs font-bold text-cream-text">Overwrite Existing IDs</span>
                          <span className="block text-[11px] text-cream-text2">Update existing records with incoming CSV data.</span>
                        </div>
                      </label>
                    </div>
                  </div>

                  {/* Summary */}
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-medium text-cream-text2">
                    <span>
                      Ready to import: <strong className="font-bold text-forest-700">{validRows.length}</strong> valid unit(s)
                      {invalidCount > 0 && <span className="text-semantic-red-dark ml-1">({invalidCount} invalid row{invalidCount === 1 ? '' : 's'} skipped)</span>}
                    </span>
                    <button
                      type="button"
                      onClick={() => { setFileName(null); setCsvText(null); }}
                      className="text-forest-600 hover:underline font-bold"
                    >
                      Clear File
                    </button>
                  </div>

                  {invalidCount > 0 && (
                    <div className="max-h-36 overflow-y-auto rounded-[12px] border border-semantic-red/25 bg-semantic-red/5 p-3 text-xs text-semantic-red-dark space-y-1">
                      {parsedRows
                        .filter((r) => r.error)
                        .slice(0, 15)
                        .map((r) => (
                          <div key={`err_${r.rowNumber}`}>
                            <span className="font-bold">Row {r.rowNumber}:</span> {r.error}
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {!result && (
          <div className="flex items-center justify-end gap-3 border-t border-cream-border px-6 py-4 bg-cream-tint/30">
            <button
              type="button"
              onClick={handleClose}
              disabled={importing}
              className="brand-btn-secondary px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmitImport}
              disabled={importing || validRows.length === 0}
              className="brand-btn-primary px-5 py-2 text-sm disabled:opacity-50"
            >
              {importing ? 'Importing Units...' : `Import ${validRows.length > 0 ? validRows.length : ''} Units`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
