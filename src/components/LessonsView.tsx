import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { LearningActivity, LearningUnit, Lesson } from '../types/lumad';
import { ConfirmDialog } from './ConfirmDialog';
import { SlideOverDrawer } from './SlideOverDrawer';

interface LessonsViewProps {
  lessons: Lesson[];
  units: LearningUnit[];
  activities: LearningActivity[];
  initialUnitFilter?: string;
  onCreate: (lesson: Lesson) => Promise<void>;
  onUpdate: (lessonId: string, patch: Partial<Lesson>) => Promise<void>;
  onDelete: (lessonId: string) => Promise<void>;
  onOpenLessonActivities: (lessonId: string) => void;
}

export function LessonsView({
  lessons,
  units,
  activities,
  initialUnitFilter = 'all',
  onCreate,
  onUpdate,
  onDelete,
  onOpenLessonActivities,
}: LessonsViewProps) {
  const [search, setSearch] = useState('');
  const [unitFilter, setUnitFilter] = useState<string>(initialUnitFilter);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);
  const [deletingLesson, setDeletingLesson] = useState<Lesson | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setUnitFilter(initialUnitFilter);
  }, [initialUnitFilter]);

  const sortedUnits = useMemo(
    () => [...units].sort((a, b) => a.unitNumber - b.unitNumber),
    [units]
  );
  const unitMap = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);

  const [formState, setFormState] = useState<Lesson>({
    lessonId: '',
    unitId: sortedUnits[0]?.unitId ?? '',
    title: '',
    description: '',
    lessonOrder: 1,
    xpReward: 50,
  });

  const filteredLessons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...lessons]
      .sort((a, b) => {
        const unitA = unitMap.get(a.unitId)?.unitNumber ?? 999;
        const unitB = unitMap.get(b.unitId)?.unitNumber ?? 999;
        if (unitA !== unitB) return unitA - unitB;
        return a.lessonOrder - b.lessonOrder;
      })
      .filter((l) => {
        if (unitFilter !== 'all' && l.unitId !== unitFilter) return false;
        if (!q) return true;
        return (
          l.title.toLowerCase().includes(q) ||
          l.description.toLowerCase().includes(q) ||
          l.lessonId.toLowerCase().includes(q)
        );
      });
  }, [lessons, search, unitFilter, unitMap]);

  const openCreate = () => {
    const defaultUnitId =
      unitFilter !== 'all' ? unitFilter : sortedUnits[0]?.unitId ?? '';
    const existingInUnit = lessons.filter((l) => l.unitId === defaultUnitId);
    const nextOrder =
      existingInUnit.length > 0
        ? Math.max(...existingInUnit.map((l) => l.lessonOrder)) + 1
        : 1;
    setEditingLesson(null);
    setFormError(null);
    setFormState({
      lessonId: `lesson_${Date.now().toString(36)}`,
      unitId: defaultUnitId,
      title: '',
      description: '',
      lessonOrder: nextOrder,
      xpReward: 50,
    });
    setDrawerOpen(true);
  };

  const openEdit = (lesson: Lesson) => {
    setEditingLesson(lesson);
    setFormError(null);
    setFormState({ ...lesson });
    setDrawerOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!formState.lessonId.trim() || !formState.unitId.trim() || !formState.title.trim()) {
      setFormError('Lesson ID, unit, and title are required.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload: Lesson = {
        ...formState,
        lessonId: formState.lessonId.trim(),
        unitId: formState.unitId.trim(),
        title: formState.title.trim(),
        description: formState.description.trim(),
        lessonOrder: Math.max(1, Number(formState.lessonOrder) || 1),
        xpReward: Math.max(0, Number(formState.xpReward) || 0),
      };
      if (editingLesson) {
        await onUpdate(editingLesson.lessonId, payload);
      } else {
        await onCreate(payload);
      }
      setDrawerOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save lesson.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingLesson) return;
    setSaving(true);
    try {
      await onDelete(deletingLesson.lessonId);
      setDeletingLesson(null);
    } finally {
      setSaving(false);
    }
  };

  const linkedActivityCount = deletingLesson
    ? activities.filter((a) => a.lessonId === deletingLesson.lessonId).length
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
              placeholder="Search lessons by title or ID..."
              className="w-full rounded-md border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              aria-label="Search lessons"
            />
          </div>

          <select
            value={unitFilter}
            onChange={(e) => setUnitFilter(e.target.value)}
            aria-label="Filter lessons by learning unit"
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
          >
            <option value="all">All Units ({lessons.length})</option>
            {sortedUnits.map((u) => (
              <option key={u.unitId} value={u.unitId}>
                Unit {u.unitNumber}: {u.title}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New Lesson</span>
        </button>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Lesson Title &amp; Description</th>
                <th className="px-4 py-3">Parent Unit</th>
                <th className="px-4 py-3 text-right">Activities</th>
                <th className="px-4 py-3 text-right">XP Reward</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLessons.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-sm text-slate-500">
                    {lessons.length === 0 ? (
                      <div className="space-y-3">
                        <p>No lessons have been created yet.</p>
                        <button
                          type="button"
                          onClick={openCreate}
                          className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
                        >
                          Create First Lesson
                        </button>
                      </div>
                    ) : (
                      'No lessons match the current filter.'
                    )}
                  </td>
                </tr>
              ) : (
                filteredLessons.map((lesson) => {
                  const unit = unitMap.get(lesson.unitId);
                  const actCount = activities.filter((a) => a.lessonId === lesson.lessonId).length;

                  return (
                    <tr key={lesson.lessonId} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-700 tabular-nums">
                        #{lesson.lessonOrder}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{lesson.title}</div>
                        <div className="mt-0.5 text-xs text-slate-500 line-clamp-1">
                          {lesson.description}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                          {lesson.lessonId}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {unit ? (
                          <div className="text-xs text-slate-700">
                            <span className="font-mono font-medium">Unit {unit.unitNumber}</span> ·{' '}
                            {unit.title}
                          </div>
                        ) : (
                          <span className="font-mono text-xs text-amber-700">{lesson.unitId}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {actCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium text-emerald-700 tabular-nums">
                        +{lesson.xpReward} XP
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenLessonActivities(lesson.lessonId)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                          >
                            <span>Exercises</span>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(lesson)}
                            className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            aria-label={`Edit ${lesson.title}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingLesson(lesson)}
                            className="rounded-md p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"
                            aria-label={`Delete ${lesson.title}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <SlideOverDrawer
        open={drawerOpen}
        title={editingLesson ? `Edit Lesson: ${editingLesson.title}` : 'Create Unit Lesson'}
        subtitle={
          editingLesson ? `Document ID: lessons/${editingLesson.lessonId}` : 'Collection: lessons'
        }
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lesson-id" className="block text-xs font-medium text-slate-700">
                Document ID (`lessonId`)
              </label>
              <input
                id="lesson-id"
                type="text"
                value={formState.lessonId}
                disabled={Boolean(editingLesson)}
                onChange={(e) => setFormState((prev) => ({ ...prev, lessonId: e.target.value }))}
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                required
              />
            </div>

            <div>
              <label htmlFor="lesson-unit" className="block text-xs font-medium text-slate-700">
                Parent Unit (`unitId`)
              </label>
              <select
                id="lesson-unit"
                value={formState.unitId}
                onChange={(e) => setFormState((prev) => ({ ...prev, unitId: e.target.value }))}
                className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                required
              >
                <option value="">Select unit</option>
                {sortedUnits.map((u) => (
                  <option key={u.unitId} value={u.unitId}>
                    Unit {u.unitNumber}: {u.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="lesson-title" className="block text-xs font-medium text-slate-700">
              Lesson Title
            </label>
            <input
              id="lesson-title"
              type="text"
              value={formState.title}
              onChange={(e) => setFormState((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="e.g., Maayad na Allaw (Basic Greetings)"
              className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
              required
            />
          </div>

          <div>
            <label htmlFor="lesson-desc" className="block text-xs font-medium text-slate-700">
              Description
            </label>
            <textarea
              id="lesson-desc"
              rows={3}
              value={formState.description}
              onChange={(e) => setFormState((prev) => ({ ...prev, description: e.target.value }))}
              className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="lesson-order" className="block text-xs font-medium text-slate-700">
                Lesson Order (`lessonOrder`)
              </label>
              <input
                id="lesson-order"
                type="number"
                min={1}
                value={formState.lessonOrder}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, lessonOrder: Number(e.target.value) }))
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
                required
              />
            </div>

            <div>
              <label htmlFor="lesson-xp" className="block text-xs font-medium text-slate-700">
                XP Reward (`xpReward`)
              </label>
              <input
                id="lesson-xp"
                type="number"
                min={0}
                value={formState.xpReward}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, xpReward: Number(e.target.value) }))
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
                required
              />
            </div>
          </div>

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
              {saving ? 'Saving...' : editingLesson ? 'Update Lesson' : 'Create Lesson'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(deletingLesson)}
        title="Delete Lesson"
        description={
          deletingLesson
            ? `Delete "${deletingLesson.title}" (${deletingLesson.lessonId})? This will also remove ${linkedActivityCount} linked learning activity record(s).`
            : ''
        }
        confirmLabel="Delete Lesson"
        isLoading={saving}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingLesson(null)}
      />
    </div>
  );
}
