import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Download,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import type { LearningActivity, LearningUnit, Lesson } from '../types/lumad';
import type { BulkUnitsImportResult } from '../lib/firestoreService';
import { buildUnitsCsv } from '../lib/curriculumCsvExport';
import { ConfirmDialog } from './ConfirmDialog';
import { PaginationBar } from './PaginationBar';
import { SlideOverDrawer } from './SlideOverDrawer';
import { UnitsCsvImportModal } from './UnitsCsvImportModal';

const UNITS_PAGE_SIZE = 12;

interface UnitsViewProps {
  units: LearningUnit[];
  lessons: Lesson[];
  activities: LearningActivity[];
  readOnly?: boolean;
  onCreate: (unit: LearningUnit) => Promise<void>;
  onUpdate: (unitId: string, patch: Partial<LearningUnit>) => Promise<void>;
  onBatchUpdate?: (
    updates: Array<{ id: string; patch: Partial<LearningUnit> }>
  ) => Promise<void>;
  onDelete: (unitId: string) => Promise<void>;
  onOpenUnitLessons: (unitId: string) => void;
  onDeleteAll?: () => Promise<number>;
  onImportUnits?: (
    units: LearningUnit[],
    mode: 'skipExisting' | 'overwriteExisting'
  ) => Promise<BulkUnitsImportResult>;
  onNotify?: (message: string) => void;
}

export function UnitsView({
  units,
  lessons,
  activities,
  readOnly = false,
  onCreate,
  onUpdate,
  onBatchUpdate,
  onDelete,
  onOpenUnitLessons,
  onDeleteAll,
  onImportUnits,
  onNotify,
}: UnitsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [importUnitsModalOpen, setImportUnitsModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<LearningUnit | null>(null);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState<string>('');
  const [deletingUnit, setDeletingUnit] = useState<LearningUnit | null>(null);
  const [saving, setSaving] = useState(false);
  const [togglingUnitId, setTogglingUnitId] = useState<string | null>(null);
  const [reorderingUnitId, setReorderingUnitId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [formState, setFormState] = useState<LearningUnit>({
    unitId: '',
    unitNumber: 1,
    title: '',
    description: '',
    category: '',
    isUnlocked: true,
  });

  const isFormDirty = drawerOpen && JSON.stringify(formState) !== initialFormSnapshot;

  const sortedUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...units]
      .sort((a, b) => a.unitNumber - b.unitNumber)
      .filter((u) => {
        if (statusFilter === 'unlocked' && !u.isUnlocked) return false;
        if (statusFilter === 'locked' && u.isUnlocked) return false;
        if (!q) return true;
        return (
          u.title.toLowerCase().includes(q) ||
          u.description.toLowerCase().includes(q) ||
          u.category.toLowerCase().includes(q) ||
          u.unitId.toLowerCase().includes(q)
        );
      });
  }, [units, search, statusFilter]);

  const unitCountsById = useMemo(() => {
    const actByLesson = new Map<string, number>();
    for (const act of activities) {
      actByLesson.set(act.lessonId, (actByLesson.get(act.lessonId) ?? 0) + 1);
    }
    const counts = new Map<string, { lessons: number; activities: number }>();
    for (const lesson of lessons) {
      const entry = counts.get(lesson.unitId) ?? { lessons: 0, activities: 0 };
      entry.lessons += 1;
      entry.activities += actByLesson.get(lesson.lessonId) ?? 0;
      counts.set(lesson.unitId, entry);
    }
    return counts;
  }, [lessons, activities]);

  const totalPages = Math.max(1, Math.ceil(sortedUnits.length / UNITS_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const startIndex = (safePage - 1) * UNITS_PAGE_SIZE;
  const paginatedUnits = useMemo(
    () => sortedUnits.slice(startIndex, startIndex + UNITS_PAGE_SIZE),
    [sortedUnits, startIndex]
  );

  const handleExportCsv = () => {
    const csv = buildUnitsCsv(sortedUnits, unitCountsById);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mansaka_units_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${sortedUnits.length} learning unit(s) to CSV.`);
  };

  const openCreate = () => {
    const nextNum =
      units.length > 0 ? Math.max(...units.map((u) => u.unitNumber)) + 1 : 1;
    const initial: LearningUnit = {
      unitId: `unit_${String(nextNum).padStart(2, '0')}`,
      unitNumber: nextNum,
      title: '',
      description: '',
      category: 'Foundations',
      isUnlocked: true,
    };
    setEditingUnit(null);
    setFormError(null);
    setFormState(initial);
    setInitialFormSnapshot(JSON.stringify(initial));
    setDrawerOpen(true);
  };

  const openEdit = (unit: LearningUnit) => {
    const initial = { ...unit };
    setEditingUnit(unit);
    setFormError(null);
    setFormState(initial);
    setInitialFormSnapshot(JSON.stringify(initial));
    setDrawerOpen(true);
  };

  const handleToggleLock = async (unit: LearningUnit) => {
    setActionError(null);
    setTogglingUnitId(unit.unitId);
    try {
      await onUpdate(unit.unitId, { isUnlocked: !unit.isUnlocked });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to update unit lock status.';
      setActionError(msg);
      onNotify?.(msg);
    } finally {
      setTogglingUnitId(null);
    }
  };

  const canReorder = !readOnly && !search.trim() && statusFilter === 'all';

  const handleMoveUnit = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sortedUnits.length) return;
    const current = sortedUnits[index];
    const neighbor = sortedUnits[targetIdx];
    const currentNum = current.unitNumber;
    const neighborNum =
      neighbor.unitNumber === currentNum
        ? direction > 0
          ? currentNum + 1
          : Math.max(1, currentNum - 1)
        : neighbor.unitNumber;
    const swappedCurrent = neighborNum;
    const swappedNeighbor = neighborNum === currentNum ? index + 1 : currentNum;

    setActionError(null);
    setReorderingUnitId(current.unitId);
    try {
      if (onBatchUpdate) {
        await onBatchUpdate([
          { id: current.unitId, patch: { unitNumber: swappedCurrent } },
          { id: neighbor.unitId, patch: { unitNumber: swappedNeighbor } },
        ]);
      } else {
        await onUpdate(current.unitId, { unitNumber: swappedCurrent });
        await onUpdate(neighbor.unitId, { unitNumber: swappedNeighbor });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reorder learning units.';
      setActionError(msg);
      onNotify?.(msg);
    } finally {
      setReorderingUnitId(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!formState.unitId.trim() || !formState.title.trim()) {
      setFormError('Unit ID and title are required.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload: LearningUnit = {
        ...formState,
        unitId: formState.unitId.trim(),
        unitNumber: Math.max(1, Number(formState.unitNumber) || 1),
        title: formState.title.trim(),
        description: formState.description.trim(),
        category: formState.category.trim() || 'General',
      };
      if (editingUnit) {
        await onUpdate(editingUnit.unitId, payload);
      } else {
        await onCreate(payload);
      }
      setDrawerOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save learning unit.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingUnit) return;
    setSaving(true);
    setDeleteError(null);
    try {
      await onDelete(deletingUnit.unitId);
      setDeletingUnit(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete learning unit.');
    } finally {
      setSaving(false);
    }
  };

  const linkedLessonsForDelete = deletingUnit
    ? unitCountsById.get(deletingUnit.unitId)?.lessons ?? 0
    : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 min-w-0 w-full sm:w-auto sm:flex-1 sm:min-w-[260px]">
          <div className="relative w-full sm:flex-1 sm:max-w-sm sm:min-w-[220px]">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cream-text3"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search units by title or category..."
              className="brand-input w-full py-2 pl-10 pr-3 text-sm"
              aria-label="Search learning units"
            />
          </div>

          <div className="inline-flex items-center gap-1 rounded-[16px] border border-cream-border bg-cream-tint p-1">
            {(['all', 'unlocked', 'locked'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => {
                  setStatusFilter(status);
                  setCurrentPage(1);
                }}
                className={`whitespace-nowrap rounded-[12px] px-3 py-1 text-xs font-bold capitalize transition-colors ${
                  statusFilter === status
                    ? 'bg-cream-surface text-cream-text shadow-xs'
                    : 'text-cream-text2 hover:text-cream-text'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {sortedUnits.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm"
              aria-label="Export learning units to CSV"
            >
              <Download className="h-4 w-4 text-forest-700 dark:text-gold-400" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          )}
          {!readOnly && (
            <>
              {onDeleteAll && units.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteAllOpen(true);
                  }}
                  className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm text-semantic-red-dark hover:bg-semantic-red/10"
                  title="Delete all learning units"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Delete All Units ({units.length})</span>
                </button>
              )}
              {onImportUnits && (
                <button
                  type="button"
                  onClick={() => setImportUnitsModalOpen(true)}
                  className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm text-forest-500"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Import Units CSV</span>
                </button>
              )}
              <button
                type="button"
                onClick={openCreate}
                className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm"
              >
                <Plus className="h-4 w-4 text-gold-400" aria-hidden="true" />
                <span>New Unit</span>
              </button>
            </>
          )}
        </div>
      </div>

      {actionError && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 px-4 py-3 text-sm font-medium text-semantic-red-dark"
          role="alert"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-xs font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {!readOnly && units.length > 1 && !canReorder && (
        <p className="text-xs font-medium text-cream-text2">
          Clear search and set status filter to <span className="font-bold">All</span> to reorder units.
        </p>
      )}

      {sortedUnits.length === 0 ? (
        <div className="brand-card px-6 py-12 text-center">
          <p className="text-sm text-cream-text2">
            {units.length === 0
              ? 'No curriculum units have been created yet.'
              : 'No units match the selected filter.'}
          </p>
          {units.length === 0 && !readOnly && (
            <button
              type="button"
              onClick={openCreate}
              className="brand-btn-primary mt-4 px-4 py-2 text-sm"
            >
              Create First Unit
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="brand-card overflow-hidden">
            <div className="divide-y divide-cream-border/70">
              {paginatedUnits.map((unit, idx) => {
                const globalIdx = startIndex + idx;
                const counts = unitCountsById.get(unit.unitId) ?? { lessons: 0, activities: 0 };
                const unitLessons = { length: counts.lessons };
                const unitActivities = { length: counts.activities };

                return (
                  <div
                    key={unit.unitId}
                    className="flex flex-col justify-between gap-4 p-5 transition-colors hover:bg-gold-50 md:flex-row md:items-center"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-cream-text2">
                        <span className="font-mono font-semibold text-cream-text tabular-nums">
                          Unit {unit.unitNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold">{unit.category}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`inline-flex items-center gap-1 font-bold ${
                            unit.isUnlocked ? 'text-semantic-green-dark' : 'text-terracotta'
                          }`}
                        >
                          {unit.isUnlocked ? (
                            <>
                              <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Unlocked</span>
                            </>
                          ) : (
                            <>
                              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Locked</span>
                            </>
                          )}
                        </span>
                      </div>

                      <h3 className="font-display text-lg font-semibold text-cream-text">{unit.title}</h3>
                      <p className="max-w-2xl text-sm text-cream-text2">{unit.description}</p>

                      <div className="pt-1 text-xs font-mono text-cream-text2 tabular-nums">
                        {unitLessons.length} lessons · {unitActivities.length} activities
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => void handleToggleLock(unit)}
                          disabled={togglingUnitId === unit.unitId}
                          className="brand-btn-secondary whitespace-nowrap px-3 py-1.5 text-xs disabled:opacity-50"
                        >
                          {togglingUnitId === unit.unitId
                            ? 'Updating...'
                            : unit.isUnlocked
                              ? 'Lock Unit'
                              : 'Unlock Unit'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenUnitLessons(unit.unitId)}
                        className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs text-forest-500"
                      >
                        <span>View Lessons</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      {!readOnly && (
                        <>
                          {canReorder && (
                            <div className="inline-flex items-center gap-0.5 rounded-[12px] border border-cream-border bg-cream-tint/40 p-0.5">
                              <button
                                type="button"
                                onClick={() => void handleMoveUnit(globalIdx, -1)}
                                disabled={globalIdx === 0 || reorderingUnitId !== null}
                                className="rounded-[9px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-30"
                                aria-label={`Move ${unit.title} earlier`}
                                title="Move unit up"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleMoveUnit(globalIdx, 1)}
                                disabled={globalIdx === sortedUnits.length - 1 || reorderingUnitId !== null}
                                className="rounded-[9px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-30"
                                aria-label={`Move ${unit.title} later`}
                                title="Move unit down"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => openEdit(unit)}
                            className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
                            aria-label={`Edit ${unit.title}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingUnit(unit)}
                            className="rounded-[12px] p-2 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark"
                            aria-label={`Delete ${unit.title}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <PaginationBar
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={sortedUnits.length}
            pageSize={UNITS_PAGE_SIZE}
            itemLabel="units"
            onPageChange={setCurrentPage}
          />
        </div>
      )}

      <SlideOverDrawer
        open={drawerOpen}
        title={editingUnit ? `Edit Unit ${editingUnit.unitNumber}` : 'Create Learning Unit'}
        subtitle={
          editingUnit ? `ID: ${editingUnit.unitId}` : 'New Curriculum Unit'
        }
        copyId={editingUnit?.unitId}
        hasUnsavedChanges={isFormDirty}
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="unit-id" className="block text-xs font-bold text-cream-text">
                Document ID (unitId)
              </label>
              <input
                id="unit-id"
                type="text"
                value={formState.unitId}
                disabled={Boolean(editingUnit)}
                onChange={(e) => setFormState((prev) => ({ ...prev, unitId: e.target.value }))}
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm disabled:bg-cream-tint/60 disabled:text-cream-text2"
                required
              />
            </div>

            <div>
              <label htmlFor="unit-number" className="block text-xs font-bold text-cream-text">
                Unit Number (unitNumber)
              </label>
              <input
                id="unit-number"
                type="number"
                min={1}
                value={formState.unitNumber}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, unitNumber: Number(e.target.value) }))
                }
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm tabular-nums"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="unit-title" className="block text-xs font-bold text-cream-text">
              Title
            </label>
            <input
              id="unit-title"
              type="text"
              value={formState.title}
              onChange={(e) => setFormState((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="e.g., Pagbati aw Pagkilala"
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label htmlFor="unit-category" className="block text-xs font-bold text-cream-text">
              Category
            </label>
            <input
              id="unit-category"
              type="text"
              value={formState.category}
              onChange={(e) => setFormState((prev) => ({ ...prev, category: e.target.value }))}
              placeholder="e.g., Foundations, Family & Community, Nature"
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label htmlFor="unit-desc" className="block text-xs font-bold text-cream-text">
              Description
            </label>
            <textarea
              id="unit-desc"
              rows={3}
              value={formState.description}
              onChange={(e) => setFormState((prev) => ({ ...prev, description: e.target.value }))}
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
            />
          </div>

          <label className="flex items-center gap-2.5 pt-1 text-sm font-medium text-cream-text cursor-pointer">
            <input
              type="checkbox"
              checked={formState.isUnlocked}
              onChange={(e) =>
                setFormState((prev) => ({ ...prev, isUnlocked: e.target.checked }))
              }
              className="h-4 w-4 rounded border-cream-border text-forest-500 focus:ring-forest-500"
            />
            <span>Unit is unlocked for learners (isUnlocked)</span>
          </label>

          {formError && (
            <p
              className="rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 px-3.5 py-2.5 text-sm font-medium text-semantic-red-dark"
              role="alert"
            >
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-cream-border/70 pt-4">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="brand-btn-secondary px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="brand-btn-primary px-4 py-2 text-sm disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingUnit ? 'Update Unit' : 'Create Unit'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(deletingUnit)}
        title="Delete Learning Unit"
        description={
          deletingUnit
            ? `Delete "${deletingUnit.title}" (${deletingUnit.unitId})? This will also cascade delete ${linkedLessonsForDelete} linked lesson(s) and their exercises.`
            : ''
        }
        confirmLabel="Delete Unit"
        isLoading={saving}
        error={deleteError}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setDeleteError(null);
          setDeletingUnit(null);
        }}
      />

      <ConfirmDialog
        open={deleteAllOpen}
        title="Delete All Learning Units"
        description={`Permanently delete all ${units.length} learning unit(s)? This will also cascade delete all associated lessons and exercises.`}
        confirmLabel="Delete All Units"
        isLoading={saving}
        error={deleteError}
        onConfirm={async () => {
          if (!onDeleteAll) return;
          setSaving(true);
          setDeleteError(null);
          try {
            await onDeleteAll();
            setDeleteAllOpen(false);
          } catch (err) {
            setDeleteError(err instanceof Error ? err.message : 'Unable to delete all learning units.');
          } finally {
            setSaving(false);
          }
        }}
        onCancel={() => {
          setDeleteError(null);
          setDeleteAllOpen(false);
        }}
      />

      {onImportUnits && (
        <UnitsCsvImportModal
          open={importUnitsModalOpen}
          onClose={() => setImportUnitsModalOpen(false)}
          onImport={onImportUnits}
        />
      )}
    </div>
  );
}

