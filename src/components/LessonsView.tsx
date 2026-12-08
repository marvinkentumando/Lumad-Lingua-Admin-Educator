import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Download,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  LearningActivity,
  LearningUnit,
  Lesson,
  LessonFlashcard,
  VocabularyEntry,
} from '../types/lumad';
import type { BulkFlashcardsImportResult, BulkLessonsImportResult } from '../lib/firestoreService';
import { buildLessonsCsv } from '../lib/curriculumCsvExport';
import { ConfirmDialog } from './ConfirmDialog';
import { PaginationBar } from './PaginationBar';
import { SlideOverDrawer } from './SlideOverDrawer';
import { LessonStudyModal } from './LessonStudyModal';
import { LessonFlashcardsModal } from './LessonFlashcardsModal';
import { FlashcardsCsvImportModal } from './FlashcardsCsvImportModal';
import { LessonsCsvImportModal } from './LessonsCsvImportModal';

const LESSONS_PAGE_SIZE = 15;

interface LessonsViewProps {
  lessons: Lesson[];
  units: LearningUnit[];
  activities: LearningActivity[];
  vocabulary?: VocabularyEntry[];
  initialUnitFilter?: string;
  readOnly?: boolean;
  onCreate: (lesson: Lesson) => Promise<void>;
  onUpdate: (lessonId: string, patch: Partial<Lesson>) => Promise<void>;
  onBatchUpdate?: (updates: Array<{ id: string; patch: Partial<Lesson> }>) => Promise<void>;
  onDelete: (lessonId: string) => Promise<void>;
  onOpenLessonActivities: (lessonId: string) => void;
  onImportFlashcards?: (
    entries: { lessonId: string; card: LessonFlashcard }[],
    mode: 'appendSkipDuplicates' | 'replaceDeck'
  ) => Promise<BulkFlashcardsImportResult>;
  onDeleteAll?: () => Promise<number>;
  onImportLessons?: (
    lessons: Lesson[],
    mode: 'skipExisting' | 'overwriteExisting'
  ) => Promise<BulkLessonsImportResult>;
  onNotify?: (message: string) => void;
}

export function LessonsView({
  lessons,
  units,
  activities,
  vocabulary = [],
  initialUnitFilter = 'all',
  readOnly = false,
  onCreate,
  onUpdate,
  onBatchUpdate,
  onDelete,
  onOpenLessonActivities,
  onImportFlashcards,
  onDeleteAll,
  onImportLessons,
  onNotify,
}: LessonsViewProps) {
  const [search, setSearch] = useState('');
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [importLessonsModalOpen, setImportLessonsModalOpen] = useState(false);
  const [unitFilter, setUnitFilter] = useState<string>(initialUnitFilter);
  const [currentPage, setCurrentPage] = useState(1);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [importFlashcardsOpen, setImportFlashcardsOpen] = useState(false);
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState<string>('');
  const [deletingLesson, setDeletingLesson] = useState<Lesson | null>(null);
  const [studyLessonId, setStudyLessonId] = useState<string | null>(null);
  const [flashcardsLessonId, setFlashcardsLessonId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reorderingLessonId, setReorderingLessonId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const studyLesson = useMemo(
    () => (studyLessonId ? lessons.find((l) => l.lessonId === studyLessonId) ?? null : null),
    [lessons, studyLessonId]
  );

  const flashcardsLesson = useMemo(
    () =>
      flashcardsLessonId ? lessons.find((l) => l.lessonId === flashcardsLessonId) ?? null : null,
    [lessons, flashcardsLessonId]
  );

  useEffect(() => {
    setUnitFilter(initialUnitFilter);
    setCurrentPage(1);
  }, [initialUnitFilter]);

  const sortedUnits = useMemo(
    () => [...units].sort((a, b) => a.unitNumber - b.unitNumber),
    [units]
  );
  const unitMap = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);
  const activityCountByLessonId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const act of activities) {
      counts.set(act.lessonId, (counts.get(act.lessonId) ?? 0) + 1);
    }
    return counts;
  }, [activities]);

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

  const totalPages = Math.max(1, Math.ceil(filteredLessons.length / LESSONS_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedLessons = useMemo(() => {
    const start = (safePage - 1) * LESSONS_PAGE_SIZE;
    return filteredLessons.slice(start, start + LESSONS_PAGE_SIZE);
  }, [filteredLessons, safePage]);

  const handleExportCsv = () => {
    const csv = buildLessonsCsv(filteredLessons, unitMap, activityCountByLessonId);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mansaka_lessons_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${filteredLessons.length} lesson(s) to CSV.`);
  };

  const lessonsByUnitSorted = useMemo(() => {
    const map = new Map<string, Lesson[]>();
    for (const lesson of lessons) {
      const list = map.get(lesson.unitId) ?? [];
      list.push(lesson);
      map.set(lesson.unitId, list);
    }
    for (const [, list] of map.entries()) {
      list.sort((a, b) => a.lessonOrder - b.lessonOrder);
    }
    return map;
  }, [lessons]);

  const isFormDirty = drawerOpen && JSON.stringify(formState) !== initialFormSnapshot;

  const handleMoveLesson = async (lesson: Lesson, direction: -1 | 1) => {
    const unitLessons = lessonsByUnitSorted.get(lesson.unitId) ?? [];
    const idx = unitLessons.findIndex((l) => l.lessonId === lesson.lessonId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= unitLessons.length) return;

    const neighbor = unitLessons[targetIdx];
    const currentOrder = lesson.lessonOrder;
    const neighborOrder =
      neighbor.lessonOrder === currentOrder
        ? direction > 0
          ? currentOrder + 1
          : Math.max(1, currentOrder - 1)
        : neighbor.lessonOrder;
    const swappedCurrent = neighborOrder;
    const swappedNeighbor = neighborOrder === currentOrder ? idx + 1 : currentOrder;

    setActionError(null);
    setReorderingLessonId(lesson.lessonId);
    try {
      if (onBatchUpdate) {
        await onBatchUpdate([
          { id: lesson.lessonId, patch: { lessonOrder: swappedCurrent } },
          { id: neighbor.lessonId, patch: { lessonOrder: swappedNeighbor } },
        ]);
      } else {
        await onUpdate(lesson.lessonId, { lessonOrder: swappedCurrent });
        await onUpdate(neighbor.lessonId, { lessonOrder: swappedNeighbor });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reorder lessons.';
      setActionError(msg);
      onNotify?.(msg);
    } finally {
      setReorderingLessonId(null);
    }
  };

  const openCreate = () => {
    const defaultUnitId =
      unitFilter !== 'all' ? unitFilter : sortedUnits[0]?.unitId ?? '';
    const existingInUnit = lessons.filter((l) => l.unitId === defaultUnitId);
    const nextOrder =
      existingInUnit.length > 0
        ? Math.max(...existingInUnit.map((l) => l.lessonOrder)) + 1
        : 1;
    const initial: Lesson = {
      lessonId: `lesson_${Date.now().toString(36)}`,
      unitId: defaultUnitId,
      title: '',
      description: '',
      lessonOrder: nextOrder,
      xpReward: 50,
    };
    setEditingLesson(null);
    setFormError(null);
    setFormState(initial);
    setInitialFormSnapshot(JSON.stringify(initial));
    setDrawerOpen(true);
  };

  const openEdit = (lesson: Lesson) => {
    const initial = { ...lesson };
    setEditingLesson(lesson);
    setFormError(null);
    setFormState(initial);
    setInitialFormSnapshot(JSON.stringify(initial));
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
    setDeleteError(null);
    try {
      await onDelete(deletingLesson.lessonId);
      setDeletingLesson(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete lesson.');
    } finally {
      setSaving(false);
    }
  };

  const linkedActivityCount = deletingLesson
    ? activityCountByLessonId.get(deletingLesson.lessonId) ?? 0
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
              placeholder="Search lessons by title or description..."
              className="brand-input w-full py-2 pl-10 pr-3 text-sm"
              aria-label="Search lessons"
            />
          </div>

          <select
            value={unitFilter}
            onChange={(e) => {
              setUnitFilter(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Filter lessons by learning unit"
            className="brand-input px-3.5 py-2 text-sm font-medium"
          >
            <option value="all">All Units ({lessons.length})</option>
            {sortedUnits.map((u) => (
              <option key={u.unitId} value={u.unitId}>
                Unit {u.unitNumber}: {u.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {filteredLessons.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm"
              aria-label="Export lessons to CSV"
            >
              <Download className="h-4 w-4 text-forest-700 dark:text-gold-400" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          )}
          {!readOnly && (
            <>
              {onDeleteAll && lessons.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteAllOpen(true);
                  }}
                  className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm text-semantic-red-dark hover:bg-semantic-red/10"
                  title="Delete all lessons"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Delete All Lessons ({lessons.length})</span>
                </button>
              )}
              {onImportFlashcards && (
                <button
                  type="button"
                  onClick={() => setImportFlashcardsOpen(true)}
                  className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm text-forest-500"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Import Flashcards CSV</span>
                </button>
              )}
              {onImportLessons && (
                <button
                  type="button"
                  onClick={() => setImportLessonsModalOpen(true)}
                  className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm text-forest-500"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Import Lessons CSV</span>
                </button>
              )}
              <button
                type="button"
                onClick={openCreate}
                className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm"
              >
                <Plus className="h-4 w-4 text-gold-400" aria-hidden="true" />
                <span>New Lesson</span>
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

      {!readOnly && search.trim() && lessons.length > 1 && (
        <p className="text-xs font-medium text-cream-text2">
          Clear the search box to reorder lessons within each unit.
        </p>
      )}

      <div className="brand-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Lesson Title &amp; Description</th>
                <th className="px-4 py-3">Parent Unit</th>
                <th className="px-4 py-3 text-right">Activities</th>
                <th className="px-4 py-3 text-right">XP Reward</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-border/60">
              {filteredLessons.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-sm text-cream-text2">
                    {lessons.length === 0 ? (
                      <div className="space-y-3">
                        <p>No lessons have been created yet.</p>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={openCreate}
                            className="brand-btn-primary px-4 py-2 text-sm"
                          >
                            Create First Lesson
                          </button>
                        )}
                      </div>
                    ) : (
                      'No lessons match the current filter.'
                    )}
                  </td>
                </tr>
              ) : (
                paginatedLessons.map((lesson) => {
                  const unit = unitMap.get(lesson.unitId);
                  const actCount = activityCountByLessonId.get(lesson.lessonId) ?? 0;
                  const siblingLessons = lessonsByUnitSorted.get(lesson.unitId) ?? [];
                  const siblingIdx = siblingLessons.findIndex((l) => l.lessonId === lesson.lessonId);
                  const showReorder = !readOnly && !search.trim() && siblingLessons.length > 1;

                  return (
                    <tr key={lesson.lessonId} className="transition-colors hover:bg-gold-50">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-cream-text2 tabular-nums">
                        <div className="inline-flex items-center gap-1.5">
                          <span>#{lesson.lessonOrder}</span>
                          {showReorder && (
                            <span className="inline-flex items-center gap-0.5 rounded-[10px] border border-cream-border bg-cream-tint/40 p-0.5">
                              <button
                                type="button"
                                onClick={() => void handleMoveLesson(lesson, -1)}
                                disabled={siblingIdx <= 0 || reorderingLessonId !== null}
                                className="rounded-[7px] p-1 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-30"
                                aria-label={`Move ${lesson.title} up`}
                                title="Move lesson earlier"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleMoveLesson(lesson, 1)}
                                disabled={
                                  siblingIdx >= siblingLessons.length - 1 ||
                                  reorderingLessonId !== null
                                }
                                className="rounded-[7px] p-1 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-30"
                                aria-label={`Move ${lesson.title} down`}
                                title="Move lesson later"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-display text-base font-semibold text-cream-text">
                          {lesson.title}
                        </div>
                        <div className="mt-0.5 text-xs text-cream-text2 line-clamp-1">
                          {lesson.description}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {unit ? (
                          <div className="text-xs font-medium text-cream-text">
                            <span className="font-mono font-semibold text-forest-500">
                              Unit {unit.unitNumber}
                            </span>{' '}
                            · {unit.title}
                          </div>
                        ) : (
                          <span className="text-xs font-bold text-terracotta">Unassigned Unit</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-cream-text tabular-nums">
                        {actCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-semantic-green-dark tabular-nums">
                        +{lesson.xpReward} XP
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setStudyLessonId(lesson.lessonId)}
                            className="brand-btn-gold inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs text-forest-900"
                            title="Preview lesson overview, study flashcards, and test interactive drills"
                          >
                            <BookOpen className="h-3 w-3" aria-hidden="true" />
                            <span>Study &amp; Play</span>
                          </button>
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => setFlashcardsLessonId(lesson.lessonId)}
                              className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs text-forest-500"
                              title="Edit curated vocabulary flashcards for this lesson"
                            >
                              <Layers className="h-3 w-3" aria-hidden="true" />
                              <span>
                                {lesson.flashcards && lesson.flashcards.length > 0
                                  ? `Flashcards (${lesson.flashcards.length})`
                                  : 'Flashcards'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenLessonActivities(lesson.lessonId)}
                            className="brand-btn-secondary inline-flex items-center gap-1 whitespace-nowrap px-3 py-1.5 text-xs text-forest-500"
                          >
                            <span>Exercises</span>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                          {!readOnly && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(lesson)}
                                className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
                                aria-label={`Edit ${lesson.title}`}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingLesson(lesson)}
                                className="rounded-[12px] p-2 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark"
                                aria-label={`Delete ${lesson.title}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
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

      <PaginationBar
        currentPage={safePage}
        totalPages={totalPages}
        totalItems={filteredLessons.length}
        pageSize={LESSONS_PAGE_SIZE}
        itemLabel="lessons"
        onPageChange={setCurrentPage}
      />

      <SlideOverDrawer
        open={drawerOpen}
        title={editingLesson ? `Edit Lesson: ${editingLesson.title}` : 'Create Unit Lesson'}
        subtitle={editingLesson ? `ID: ${editingLesson.lessonId}` : 'New Unit Lesson'}
        copyId={editingLesson?.lessonId}
        hasUnsavedChanges={isFormDirty}
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lesson-id" className="block text-xs font-bold text-cream-text">
                Document ID (lessonId)
              </label>
              <input
                id="lesson-id"
                type="text"
                value={formState.lessonId}
                disabled={Boolean(editingLesson)}
                onChange={(e) => setFormState((prev) => ({ ...prev, lessonId: e.target.value }))}
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm disabled:bg-cream-tint/60 disabled:text-cream-text2"
                required
              />
            </div>

            <div>
              <label htmlFor="lesson-unit" className="block text-xs font-bold text-cream-text">
                Parent Unit (unitId)
              </label>
              <select
                id="lesson-unit"
                value={formState.unitId}
                onChange={(e) => setFormState((prev) => ({ ...prev, unitId: e.target.value }))}
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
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
            <label htmlFor="lesson-title" className="block text-xs font-bold text-cream-text">
              Lesson Title
            </label>
            <input
              id="lesson-title"
              type="text"
              value={formState.title}
              onChange={(e) => setFormState((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="e.g., Maayad na Allaw (Basic Greetings)"
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label htmlFor="lesson-desc" className="block text-xs font-bold text-cream-text">
              Description
            </label>
            <textarea
              id="lesson-desc"
              rows={3}
              value={formState.description}
              onChange={(e) => setFormState((prev) => ({ ...prev, description: e.target.value }))}
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lesson-order" className="block text-xs font-bold text-cream-text">
                Lesson Order (lessonOrder)
              </label>
              <input
                id="lesson-order"
                type="number"
                min={1}
                value={formState.lessonOrder}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, lessonOrder: Number(e.target.value) }))
                }
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm tabular-nums"
                required
              />
            </div>

            <div>
              <label htmlFor="lesson-xp" className="block text-xs font-bold text-cream-text">
                XP Reward (xpReward)
              </label>
              <input
                id="lesson-xp"
                type="number"
                min={0}
                value={formState.xpReward}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, xpReward: Number(e.target.value) }))
                }
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm tabular-nums"
                required
              />
            </div>
          </div>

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
        error={deleteError}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setDeleteError(null);
          setDeletingLesson(null);
        }}
      />

      <LessonStudyModal
        open={Boolean(studyLesson)}
        lesson={studyLesson}
        unit={studyLesson ? unitMap.get(studyLesson.unitId) : undefined}
        activities={activities}
        vocabulary={vocabulary}
        onClose={() => setStudyLessonId(null)}
        onNavigateToExercises={() => {
          if (studyLesson) {
            onOpenLessonActivities(studyLesson.lessonId);
            setStudyLessonId(null);
          }
        }}
        onEditFlashcards={
          !readOnly && studyLesson
            ? () => {
                const targetId = studyLesson.lessonId;
                setStudyLessonId(null);
                setFlashcardsLessonId(targetId);
              }
            : undefined
        }
      />

      <LessonFlashcardsModal
        open={Boolean(flashcardsLesson)}
        lesson={flashcardsLesson}
        unit={flashcardsLesson ? unitMap.get(flashcardsLesson.unitId) : undefined}
        activities={activities}
        vocabulary={vocabulary}
        onClose={() => setFlashcardsLessonId(null)}
        onSave={async (lessonId: string, flashcards: LessonFlashcard[]) => {
          await onUpdate(lessonId, { flashcards });
        }}
        onNotify={onNotify}
      />

      {onImportFlashcards && (
        <FlashcardsCsvImportModal
          open={importFlashcardsOpen}
          lessons={lessons}
          vocabulary={vocabulary}
          onClose={() => setImportFlashcardsOpen(false)}
          onImport={onImportFlashcards}
        />
      )}

      <ConfirmDialog
        open={deleteAllOpen}
        title="Delete All Lessons"
        description={`Permanently delete all ${lessons.length} lesson(s)? This will also cascade delete all associated exercises.`}
        confirmLabel="Delete All Lessons"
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
            setDeleteError(err instanceof Error ? err.message : 'Unable to delete all lessons.');
          } finally {
            setSaving(false);
          }
        }}
        onCancel={() => {
          setDeleteError(null);
          setDeleteAllOpen(false);
        }}
      />

      {onImportLessons && (
        <LessonsCsvImportModal
          open={importLessonsModalOpen}
          units={units}
          onClose={() => setImportLessonsModalOpen(false)}
          onImport={onImportLessons}
        />
      )}
    </div>
  );
}

