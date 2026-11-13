import { useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, Lock, Pencil, Plus, Search, Trash2, Unlock } from 'lucide-react';
import type { LearningActivity, LearningUnit, Lesson } from '../types/lumad';
import { ConfirmDialog } from './ConfirmDialog';
import { SlideOverDrawer } from './SlideOverDrawer';

interface UnitsViewProps {
  units: LearningUnit[];
  lessons: Lesson[];
  activities: LearningActivity[];
  onCreate: (unit: LearningUnit) => Promise<void>;
  onUpdate: (unitId: string, patch: Partial<LearningUnit>) => Promise<void>;
  onDelete: (unitId: string) => Promise<void>;
  onOpenUnitLessons: (unitId: string) => void;
}

export function UnitsView({
  units,
  lessons,
  activities,
  onCreate,
  onUpdate,
  onDelete,
  onOpenUnitLessons,
}: UnitsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<LearningUnit | null>(null);
  const [deletingUnit, setDeletingUnit] = useState<LearningUnit | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [formState, setFormState] = useState<LearningUnit>({
    unitId: '',
    unitNumber: 1,
    title: '',
    description: '',
    category: '',
    isUnlocked: true,
  });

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

  const openCreate = () => {
    const nextNum =
      units.length > 0 ? Math.max(...units.map((u) => u.unitNumber)) + 1 : 1;
    setEditingUnit(null);
    setFormError(null);
    setFormState({
      unitId: `unit_${String(nextNum).padStart(2, '0')}`,
      unitNumber: nextNum,
      title: '',
      description: '',
      category: 'Foundations',
      isUnlocked: true,
    });
    setDrawerOpen(true);
  };

  const openEdit = (unit: LearningUnit) => {
    setEditingUnit(unit);
    setFormError(null);
    setFormState({ ...unit });
    setDrawerOpen(true);
  };

  const handleToggleLock = async (unit: LearningUnit) => {
    try {
      await onUpdate(unit.unitId, { isUnlocked: !unit.isUnlocked });
    } catch {
      // Error surfaced via parent alert banner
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
    try {
      await onDelete(deletingUnit.unitId);
      setDeletingUnit(null);
    } catch {
      // Error surfaced via parent alert banner
    } finally {
      setSaving(false);
    }
  };

  const linkedLessonsForDelete = deletingUnit
    ? lessons.filter((l) => l.unitId === deletingUnit.unitId).length
    : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm min-w-[220px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search units by title, category, ID..."
              className="w-full rounded-md border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              aria-label="Search learning units"
            />
          </div>

          <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-1">
            {(['all', 'unlocked', 'locked'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`whitespace-nowrap rounded px-3 py-1 text-xs font-medium capitalize transition-colors ${
                  statusFilter === status
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New Unit</span>
        </button>
      </div>

      {sortedUnits.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-sm text-slate-500">
            {units.length === 0
              ? 'No curriculum units have been created yet.'
              : 'No units match the selected filter.'}
          </p>
          {units.length === 0 && (
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              Create First Unit
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="divide-y divide-slate-200">
            {sortedUnits.map((unit) => {
              const unitLessons = lessons.filter((l) => l.unitId === unit.unitId);
              const lessonIds = new Set(unitLessons.map((l) => l.lessonId));
              const unitActivities = activities.filter((a) => lessonIds.has(a.lessonId));

              return (
                <div
                  key={unit.unitId}
                  className="flex flex-col justify-between gap-4 p-5 transition-colors hover:bg-slate-50/70 md:flex-row md:items-center"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-800 tabular-nums">
                        Unit {unit.unitNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{unit.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-slate-400">{unit.unitId}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          unit.isUnlocked ? 'text-emerald-700' : 'text-amber-700'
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

                    <h3 className="text-base font-semibold text-slate-900">{unit.title}</h3>
                    <p className="max-w-2xl text-sm text-slate-600">{unit.description}</p>

                    <div className="pt-1 text-xs font-mono text-slate-500 tabular-nums">
                      {unitLessons.length} lessons · {unitActivities.length} activities
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleLock(unit)}
                      className="whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {unit.isUnlocked ? 'Lock Unit' : 'Unlock Unit'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenUnitLessons(unit.unitId)}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                    >
                      <span>View Lessons</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(unit)}
                      className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      aria-label={`Edit ${unit.title}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingUnit(unit)}
                      className="rounded-md p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"
                      aria-label={`Delete ${unit.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <SlideOverDrawer
        open={drawerOpen}
        title={editingUnit ? `Edit Unit ${editingUnit.unitNumber}` : 'Create Learning Unit'}
        subtitle={
          editingUnit
            ? `Document ID: learning_units/${editingUnit.unitId}`
            : 'Collection: learning_units'
        }
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="unit-id" className="block text-xs font-medium text-slate-700">
                Document ID (unitId)
              </label>
              <input
                id="unit-id"
                type="text"
                value={formState.unitId}
                disabled={Boolean(editingUnit)}
                onChange={(e) => setFormState((prev) => ({ ...prev, unitId: e.target.value }))}
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                required
              />
            </div>

            <div>
              <label htmlFor="unit-number" className="block text-xs font-medium text-slate-700">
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
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="unit-title" className="block text-xs font-medium text-slate-700">
              Title
            </label>
            <input
              id="unit-title"
              type="text"
              value={formState.title}
              onChange={(e) => setFormState((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="e.g., Pagbati aw Pagkilala"
              className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
              required
            />
          </div>

          <div>
            <label htmlFor="unit-category" className="block text-xs font-medium text-slate-700">
              Category
            </label>
            <input
              id="unit-category"
              type="text"
              value={formState.category}
              onChange={(e) => setFormState((prev) => ({ ...prev, category: e.target.value }))}
              placeholder="e.g., Foundations, Family & Community, Nature"
              className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
              required
            />
          </div>

          <div>
            <label htmlFor="unit-desc" className="block text-xs font-medium text-slate-700">
              Description
            </label>
            <textarea
              id="unit-desc"
              rows={3}
              value={formState.description}
              onChange={(e) => setFormState((prev) => ({ ...prev, description: e.target.value }))}
              className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <label className="flex items-center gap-2.5 pt-1 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={formState.isUnlocked}
              onChange={(e) =>
                setFormState((prev) => ({ ...prev, isUnlocked: e.target.checked }))
              }
              className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
            />
            <span>Unit is unlocked for learners (isUnlocked)</span>
          </label>

          {formError && (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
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
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingUnit(null)}
      />
    </div>
  );
}
