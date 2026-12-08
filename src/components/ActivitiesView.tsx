import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  Download,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  ACTIVITY_TYPES,
  type ActivityType,
  type LearningActivity,
  type LearningUnit,
  type Lesson,
  type VocabularyEntry,
} from '../types/lumad';
import { buildActivitiesCsv } from '../lib/curriculumCsvExport';
import { ConfirmDialog } from './ConfirmDialog';
import { SlideOverDrawer } from './SlideOverDrawer';
import { PaginationBar } from './PaginationBar';
import { useAudioPlayback } from '../lib/useAudioPlayback';
import { useFocusTrap } from '../lib/useFocusTrap';
import { AudioAssetSelect } from './AudioAssetSelect';
import { ActivitiesCsvImportModal } from './ActivitiesCsvImportModal';
import { LessonStudyModal } from './LessonStudyModal';
import { ActivityPreviewModal } from './ActivityPreviewModal';
import type { BulkActivitiesImportResult } from '../lib/firestoreService';

const ACTIVITIES_PAGE_SIZE = 15;

interface ActivitiesViewProps {
  activities: LearningActivity[];
  lessons: Lesson[];
  units: LearningUnit[];
  vocabulary?: VocabularyEntry[];
  initialLessonFilter?: string;
  readOnly?: boolean;
  onCreate: (activity: LearningActivity) => Promise<void>;
  onUpdate: (activityId: string, patch: Partial<LearningActivity>) => Promise<void>;
  onBatchUpdate?: (
    updates: Array<{ id: string; patch: Partial<LearningActivity> }>
  ) => Promise<void>;
  onDelete: (activityId: string) => Promise<void>;
  onBulkImport?: (
    activities: LearningActivity[],
    mode: 'skipExisting' | 'overwriteExisting'
  ) => Promise<BulkActivitiesImportResult>;
  onDeleteAll?: (activityIds?: string[]) => Promise<number>;
  onNotify?: (message: string) => void;
}

const TYPE_LABEL_MAP: Record<ActivityType, string> = {
  multipleChoice: 'Multiple Choice',
  listeningExercise: 'Listening Exercise',
  wordArrangement: 'Word Arrangement',
  wordMatching: 'Word Matching',
  pronunciationPractice: 'Pronunciation Practice',
};

export function ActivitiesView({
  activities,
  lessons,
  units,
  vocabulary = [],
  initialLessonFilter = 'all',
  readOnly = false,
  onCreate,
  onUpdate,
  onBatchUpdate,
  onDelete,
  onBulkImport,
  onDeleteAll,
  onNotify,
}: ActivitiesViewProps) {
  const [search, setSearch] = useState('');
  const [lessonFilter, setLessonFilter] = useState<string>(initialLessonFilter);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [studyLesson, setStudyLesson] = useState<Lesson | null>(null);
  const [editingActivity, setEditingActivity] = useState<LearningActivity | null>(null);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState('');
  const [previewActivity, setPreviewActivity] = useState<LearningActivity | null>(null);
  const [deletingActivity, setDeletingActivity] = useState<LearningActivity | null>(null);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [deleteAllScope, setDeleteAllScope] = useState<'filtered' | 'all'>('all');
  const [deleteAllError, setDeleteAllError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reorderingActivityId, setReorderingActivityId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [newOptionText, setNewOptionText] = useState('');
  const [newTokenText, setNewTokenText] = useState('');
  const deleteAllModalRef = useRef<HTMLDivElement>(null);
  const { playingId, playAudio } = useAudioPlayback();

  useFocusTrap({
    open: Boolean(deleteAllOpen && onDeleteAll),
    containerRef: deleteAllModalRef,
    onEscape: () => {
      if (!saving) setDeleteAllOpen(false);
    },
  });

  const handlePlayAudio = (activity: LearningActivity) => {
    playAudio(
      activity.audioAssetPath,
      activity.targetMansaka.trim() || activity.questionText.trim(),
      activity.activityId
    );
  };

  useEffect(() => {
    setLessonFilter(initialLessonFilter);
    setCurrentPage(1);
  }, [initialLessonFilter]);

  const lessonMap = useMemo(() => new Map(lessons.map((l) => [l.lessonId, l])), [lessons]);
  const unitMap = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);

  const [formState, setFormState] = useState<LearningActivity>({
    activityId: '',
    lessonId: lessons[0]?.lessonId ?? '',
    activityOrder: 1,
    type: 'multipleChoice',
    questionText: '',
    options: ['', ''],
    correctOptionIndex: 0,
    correctArrangement: [],
    targetMansaka: '',
    audioAssetPath: '',
    xpReward: 15,
  });

  const isFormDirty = drawerOpen && JSON.stringify(formState) !== initialFormSnapshot;

  const lessonActivitiesSorted = useMemo(() => {
    const map = new Map<string, LearningActivity[]>();
    for (const act of activities) {
      const list = map.get(act.lessonId) ?? [];
      list.push(act);
      map.set(act.lessonId, list);
    }
    for (const [, list] of map.entries()) {
      list.sort((a, b) => {
        const orderA = a.activityOrder ?? Number.MAX_SAFE_INTEGER;
        const orderB = b.activityOrder ?? Number.MAX_SAFE_INTEGER;
        if (orderA !== orderB) return orderA - orderB;
        return a.activityId.localeCompare(b.activityId);
      });
    }
    return map;
  }, [activities]);

  const filteredActivities = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...activities]
      .sort((a, b) => {
        const lessonA = lessonMap.get(a.lessonId);
        const lessonB = lessonMap.get(b.lessonId);
        const unitA = lessonA ? unitMap.get(lessonA.unitId)?.unitNumber ?? 999 : 999;
        const unitB = lessonB ? unitMap.get(lessonB.unitId)?.unitNumber ?? 999 : 999;
        if (unitA !== unitB) return unitA - unitB;
        const lOrderA = lessonA?.lessonOrder ?? 999;
        const lOrderB = lessonB?.lessonOrder ?? 999;
        if (lOrderA !== lOrderB) return lOrderA - lOrderB;
        const aOrderA = a.activityOrder ?? Number.MAX_SAFE_INTEGER;
        const aOrderB = b.activityOrder ?? Number.MAX_SAFE_INTEGER;
        if (aOrderA !== aOrderB) return aOrderA - aOrderB;
        return a.activityId.localeCompare(b.activityId);
      })
      .filter((a) => {
        if (lessonFilter !== 'all' && a.lessonId !== lessonFilter) return false;
        if (typeFilter !== 'all' && a.type !== typeFilter) return false;
        if (!q) return true;
        return (
          a.questionText.toLowerCase().includes(q) ||
          a.targetMansaka.toLowerCase().includes(q) ||
          a.activityId.toLowerCase().includes(q)
        );
      });
  }, [activities, search, lessonFilter, typeFilter, lessonMap, unitMap]);

  const totalPages = Math.max(1, Math.ceil(filteredActivities.length / ACTIVITIES_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedActivities = useMemo(() => {
    const start = (safePage - 1) * ACTIVITIES_PAGE_SIZE;
    return filteredActivities.slice(start, start + ACTIVITIES_PAGE_SIZE);
  }, [filteredActivities, safePage]);

  const handleExportCsv = () => {
    const csv = buildActivitiesCsv(filteredActivities, lessonMap, unitMap);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mansaka_activities_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${filteredActivities.length} learning activity record(s) to CSV.`);
  };

  const canReorder = !readOnly && lessonFilter !== 'all' && !search.trim() && typeFilter === 'all';

  const handleMoveActivity = async (activity: LearningActivity, direction: -1 | 1) => {
    const list = lessonActivitiesSorted.get(activity.lessonId) ?? [];
    const idx = list.findIndex((a) => a.activityId === activity.activityId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;

    const neighbor = list[targetIdx];
    const currentOrder = activity.activityOrder ?? idx + 1;
    const rawNeighborOrder = neighbor.activityOrder ?? targetIdx + 1;
    const neighborOrder =
      rawNeighborOrder === currentOrder
        ? direction > 0
          ? currentOrder + 1
          : Math.max(1, currentOrder - 1)
        : rawNeighborOrder;
    const swappedCurrent = neighborOrder;
    const swappedNeighbor = neighborOrder === currentOrder ? idx + 1 : currentOrder;

    setActionError(null);
    setReorderingActivityId(activity.activityId);
    try {
      if (onBatchUpdate) {
        await onBatchUpdate([
          { id: activity.activityId, patch: { activityOrder: swappedCurrent } },
          { id: neighbor.activityId, patch: { activityOrder: swappedNeighbor } },
        ]);
      } else {
        await onUpdate(activity.activityId, { activityOrder: swappedCurrent });
        await onUpdate(neighbor.activityId, { activityOrder: swappedNeighbor });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reorder learning activities.';
      setActionError(msg);
      onNotify?.(msg);
    } finally {
      setReorderingActivityId(null);
    }
  };

  const openCreate = () => {
    const defaultLessonId =
      lessonFilter !== 'all' ? lessonFilter : lessons[0]?.lessonId ?? '';
    const existingForLesson = lessonActivitiesSorted.get(defaultLessonId) ?? [];
    const nextOrder =
      existingForLesson.length > 0
        ? Math.max(...existingForLesson.map((a, idx) => a.activityOrder ?? idx + 1)) + 1
        : 1;
    const initial: LearningActivity = {
      activityId: `act_${Date.now().toString(36)}`,
      lessonId: defaultLessonId,
      activityOrder: nextOrder,
      type: 'multipleChoice',
      questionText: '',
      options: ['Good day', 'Thank you'],
      correctOptionIndex: 0,
      correctArrangement: [],
      targetMansaka: '',
      audioAssetPath: '',
      xpReward: 15,
    };
    setEditingActivity(null);
    setFormError(null);
    setNewOptionText('');
    setNewTokenText('');
    setFormState(initial);
    setInitialFormSnapshot(JSON.stringify(initial));
    setDrawerOpen(true);
  };

  const openEdit = (activity: LearningActivity) => {
    const initial: LearningActivity = {
      ...activity,
      options: [...(activity.options ?? [])],
      correctArrangement: [...(activity.correctArrangement ?? [])],
    };
    setEditingActivity(activity);
    setFormError(null);
    setNewOptionText('');
    setNewTokenText('');
    setFormState(initial);
    setInitialFormSnapshot(JSON.stringify(initial));
    setDrawerOpen(true);
  };

  const handleAddOption = () => {
    const trimmed = newOptionText.trim();
    if (!trimmed) return;
    setFormState((prev) => ({
      ...prev,
      options: [...prev.options, trimmed],
    }));
    setNewOptionText('');
  };

  const handleRemoveOption = (index: number) => {
    setFormState((prev) => {
      const nextOptions = prev.options.filter((_, idx) => idx !== index);
      const nextCorrect =
        prev.correctOptionIndex >= nextOptions.length
          ? Math.max(0, nextOptions.length - 1)
          : prev.correctOptionIndex;
      return {
        ...prev,
        options: nextOptions,
        correctOptionIndex: nextCorrect,
      };
    });
  };

  const handleAddToken = () => {
    const trimmed = newTokenText.trim();
    if (!trimmed) return;
    setFormState((prev) => ({
      ...prev,
      correctArrangement: [...prev.correctArrangement, trimmed],
    }));
    setNewTokenText('');
  };

  const handleMoveToken = (index: number, direction: -1 | 1) => {
    setFormState((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.correctArrangement.length) return prev;
      const next = [...prev.correctArrangement];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...prev, correctArrangement: next };
    });
  };

  const handleRemoveToken = (index: number) => {
    setFormState((prev) => ({
      ...prev,
      correctArrangement: prev.correctArrangement.filter((_, idx) => idx !== index),
    }));
  };

  const handleSplitTargetToTokens = () => {
    const tokens = formState.targetMansaka
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length === 0) return;
    setFormState((prev) => ({
      ...prev,
      correctArrangement: tokens,
    }));
  };

  const handleTypeChange = (nextType: ActivityType) => {
    setFormError(null);
    setFormState((prev) => {
      const needsOptions =
        nextType === 'multipleChoice' ||
        nextType === 'listeningExercise' ||
        nextType === 'wordMatching';
      const nextOptions =
        needsOptions && prev.options.length < 2
          ? prev.options.length === 1
            ? [prev.options[0], '']
            : ['', '']
          : prev.options;
      return {
        ...prev,
        type: nextType,
        options: nextOptions,
        correctOptionIndex: Math.min(
          prev.correctOptionIndex,
          Math.max(0, nextOptions.length - 1)
        ),
      };
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!formState.activityId.trim() || !formState.lessonId.trim() || !formState.questionText.trim()) {
      setFormError('Activity ID, parent lesson, and question text are required.');
      return;
    }

    const isChoiceType =
      formState.type === 'multipleChoice' ||
      formState.type === 'listeningExercise' ||
      formState.type === 'wordMatching';
    const isArrangementType = formState.type === 'wordArrangement';
    const isPronunciationType = formState.type === 'pronunciationPractice';

    const cleanedOptions = formState.options.map((o) => o.trim()).filter(Boolean);
    const cleanedArrangement = formState.correctArrangement.map((t) => t.trim()).filter(Boolean);

    if (isChoiceType && cleanedOptions.length < 2) {
      setFormError('Provide at least 2 options for this activity type.');
      return;
    }

    if (isArrangementType && cleanedArrangement.length < 2) {
      setFormError('Provide at least 2 ordered tokens in the word arrangement sequence.');
      return;
    }

    if (isPronunciationType && !formState.targetMansaka.trim()) {
      setFormError('Target Mansaka phrase is required for pronunciation practice.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const finalOptions = isChoiceType
        ? cleanedOptions
        : isArrangementType
          ? cleanedOptions.length > 0
            ? cleanedOptions
            : [...cleanedArrangement]
          : [];

      const payload: LearningActivity = {
        ...formState,
        activityId: formState.activityId.trim(),
        lessonId: formState.lessonId.trim(),
        questionText: formState.questionText.trim(),
        options: finalOptions,
        correctOptionIndex: isChoiceType
          ? Math.min(
              Math.max(0, Number(formState.correctOptionIndex) || 0),
              Math.max(0, finalOptions.length - 1)
            )
          : 0,
        correctArrangement: isArrangementType ? cleanedArrangement : [],
        targetMansaka: formState.targetMansaka.trim(),
        audioAssetPath:
          formState.type === 'listeningExercise' || formState.type === 'pronunciationPractice'
            ? formState.audioAssetPath.trim()
            : '',
        xpReward: Math.max(0, Number(formState.xpReward) || 0),
      };

      if (editingActivity) {
        await onUpdate(editingActivity.activityId, payload);
      } else {
        await onCreate(payload);
      }
      setDrawerOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save activity.');
    } finally {
      setSaving(false);
    }
  };

  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleConfirmDelete = async () => {
    if (!deletingActivity) return;
    setSaving(true);
    setDeleteError(null);
    try {
      await onDelete(deletingActivity.activityId);
      setDeletingActivity(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete activity.');
    } finally {
      setSaving(false);
    }
  };

  const hasFilteredSubset =
    filteredActivities.length > 0 && filteredActivities.length < activities.length;

  const openDeleteAll = () => {
    setDeleteAllError(null);
    setDeleteAllScope(hasFilteredSubset ? 'filtered' : 'all');
    setDeleteAllOpen(true);
  };

  const handleConfirmDeleteAll = async () => {
    if (!onDeleteAll) return;
    setSaving(true);
    setDeleteAllError(null);
    try {
      const targetIds =
        deleteAllScope === 'filtered' && hasFilteredSubset
          ? filteredActivities.map((a) => a.activityId)
          : undefined;
      await onDeleteAll(targetIds);
      setDeleteAllOpen(false);
    } catch (err) {
      setDeleteAllError(err instanceof Error ? err.message : 'Unable to delete activities.');
    } finally {
      setSaving(false);
    }
  };

  const isChoiceEditor =
    formState.type === 'multipleChoice' ||
    formState.type === 'listeningExercise' ||
    formState.type === 'wordMatching';
  const isArrangementEditor = formState.type === 'wordArrangement';
  const isAudioEditor =
    formState.type === 'listeningExercise' || formState.type === 'pronunciationPractice';
  const isPronunciationEditor = formState.type === 'pronunciationPractice';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 min-w-0 w-full sm:w-auto sm:flex-1 sm:min-w-[260px]">
          <div className="relative w-full sm:flex-1 sm:max-w-xs sm:min-w-[200px]">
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
              placeholder="Search question or Mansaka target..."
              className="brand-input w-full py-2 pl-10 pr-3 text-sm"
              aria-label="Search learning activities"
            />
          </div>

          <select
            value={lessonFilter}
            onChange={(e) => {
              setLessonFilter(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Filter activities by lesson"
            className="brand-input px-3.5 py-2 text-sm font-medium"
          >
            <option value="all">All Lessons ({activities.length})</option>
            {lessons.map((l) => {
              const unit = unitMap.get(l.unitId);
              return (
                <option key={l.lessonId} value={l.lessonId}>
                  {unit ? `U${unit.unitNumber} · ` : ''}
                  {l.title}
                </option>
              );
            })}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Filter activities by exercise type"
            className="brand-input px-3.5 py-2 text-sm font-medium"
          >
            <option value="all">All Types</option>
            {ACTIVITY_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {filteredActivities.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap px-4 py-2 text-sm"
              aria-label="Export learning activities to CSV"
            >
              <Download className="h-4 w-4 text-forest-700 dark:text-gold-400" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          )}
          {lessons.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const target =
                  lessonFilter !== 'all'
                    ? (lessonMap.get(lessonFilter) ?? lessons[0])
                    : lessons[0];
                if (target) setStudyLesson(target);
              }}
              className="brand-btn-gold inline-flex items-center gap-2 whitespace-nowrap px-4 py-2 text-sm text-forest-900"
              title="Preview lesson with vocabulary flashcards & interactive exercise drills"
            >
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              <span>Study &amp; Play</span>
            </button>
          )}

          {!readOnly && (
            <>
              {onDeleteAll && activities.length > 0 && (
                <button
                  type="button"
                  onClick={openDeleteAll}
                  className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap border-semantic-red/35 px-4 py-2 text-sm text-semantic-red-dark hover:bg-semantic-red/10"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Delete All</span>
                </button>
              )}
              {onBulkImport && (
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap px-4 py-2 text-sm"
                >
                  <Upload className="h-4 w-4 text-forest-500" aria-hidden="true" />
                  <span>Import CSV</span>
                </button>
              )}
              <button
                type="button"
                onClick={openCreate}
                className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap px-4 py-2 text-sm"
              >
                <Plus className="h-4 w-4 text-gold-400" aria-hidden="true" />
                <span>New Activity</span>
              </button>
            </>
          )}
        </div>
      </div>

      {actionError && (
        <div
          className="flex items-center justify-between gap-3 rounded-[16px] border border-semantic-red/35 bg-semantic-red/10 px-4 py-3 text-sm font-medium text-semantic-red-dark"
          role="alert"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="rounded-[10px] px-2 py-1 text-xs font-bold hover:bg-semantic-red/10"
          >
            Dismiss
          </button>
        </div>
      )}

      {!readOnly && filteredActivities.length > 1 && !canReorder && (
        <p className="text-xs text-cream-text2">
          Select a single lesson (with search and type filter cleared) to reorder activities with Up/Down controls.
        </p>
      )}

      {filteredActivities.length === 0 ? (
        <div className="brand-card px-6 py-12 text-center">
          <p className="text-sm text-cream-text2">
            {activities.length === 0
              ? 'No learning activities created yet.'
              : 'No activities match the current filters.'}
          </p>
          {activities.length === 0 && !readOnly && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={openCreate}
                className="brand-btn-primary px-4 py-2 text-sm"
              >
                Create First Activity
              </button>
              {onBulkImport && (
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  className="brand-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-sm"
                >
                  <Upload className="h-4 w-4 text-forest-500" aria-hidden="true" />
                  <span>Import from CSV</span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="brand-card overflow-hidden">
            <div className="divide-y divide-cream-border/60">
              {paginatedActivities.map((activity) => {
                const lesson = lessonMap.get(activity.lessonId);
                const unit = lesson ? unitMap.get(lesson.unitId) : undefined;
                const expectsAudio =
                  activity.type === 'listeningExercise' ||
                  activity.type === 'pronunciationPractice';
                const hasAudio = activity.audioAssetPath.trim().length > 0;
                const lessonGroup = lessonActivitiesSorted.get(activity.lessonId) ?? [];
                const lessonPos = lessonGroup.findIndex((a) => a.activityId === activity.activityId);

                return (
                  <div
                    key={activity.activityId}
                    className="flex flex-col justify-between gap-4 p-5 transition-colors hover:bg-gold-50/70 lg:flex-row lg:items-start"
                  >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-cream-text2">
                      <span className="font-bold text-forest-500">
                        {TYPE_LABEL_MAP[activity.type] ?? activity.type}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium">
                        {unit ? `Unit ${unit.unitNumber} · ` : ''}
                        {lesson ? lesson.title : 'Unassigned Lesson'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono font-bold text-gold-800 tabular-nums">
                        +{activity.xpReward} XP
                      </span>
                    </div>

                    <div className="font-display text-base font-semibold text-cream-text">
                      {activity.questionText}
                    </div>

                    {(activity.targetMansaka || expectsAudio) && (
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-cream-text2">
                        {activity.targetMansaka && (
                          <div>
                            <span>Target Mansaka:</span>{' '}
                            <span className="font-semibold text-cream-text">
                              {activity.targetMansaka}
                            </span>
                          </div>
                        )}
                        {expectsAudio &&
                          (hasAudio ? (
                            <button
                              type="button"
                              onClick={() => handlePlayAudio(activity)}
                              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[12px] border px-3 py-1.5 text-xs font-bold transition-colors ${
                                playingId === activity.activityId
                                  ? 'border-forest-300 bg-forest-50 text-forest-500'
                                  : 'border-cream-border bg-cream-surface text-cream-text hover:bg-gold-50 hover:text-forest-500'
                              }`}
                              title="Play pronunciation audio"
                            >
                              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {playingId === activity.activityId ? 'Playing...' : 'Play Audio'}
                              </span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-terracotta">
                              <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Audio Missing</span>
                            </span>
                          ))}
                      </div>
                    )}

                    {activity.type === 'wordArrangement' && activity.correctArrangement.length > 0 && (
                      <div className="pt-1 text-xs text-cream-text2">
                        <span>Correct order:</span>{' '}
                        <span className="font-mono font-medium text-cream-text">
                          {activity.correctArrangement.join(' → ')}
                        </span>
                      </div>
                    )}

                    {(activity.type === 'multipleChoice' ||
                      activity.type === 'listeningExercise' ||
                      activity.type === 'wordMatching') &&
                      activity.options.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs">
                          {activity.options.map((opt, idx) => {
                            const isCorrect = idx === activity.correctOptionIndex;
                            return (
                              <span
                                key={`${activity.activityId}_opt_${idx}`}
                                className={`inline-flex items-center gap-1 ${
                                  isCorrect
                                    ? 'font-bold text-semantic-green-dark'
                                    : 'text-cream-text2'
                                }`}
                              >
                                {isCorrect && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                                <span className="font-mono text-[11px]">{idx + 1}.</span>
                                <span>{opt}</span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                  </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!readOnly && canReorder && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleMoveActivity(activity, -1)}
                            disabled={lessonPos <= 0 || reorderingActivityId !== null}
                            className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-30"
                            aria-label={`Move activity ${activity.activityId} up`}
                            title="Move Up"
                          >
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMoveActivity(activity, 1)}
                            disabled={
                              lessonPos < 0 ||
                              lessonPos >= lessonGroup.length - 1 ||
                              reorderingActivityId !== null
                            }
                            className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-30"
                            aria-label={`Move activity ${activity.activityId} down`}
                            title="Move Down"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setPreviewActivity(activity)}
                        className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
                        aria-label={`Preview activity ${activity.activityId}`}
                        title="Interactive Preview"
                      >
                        <Eye className="h-4 w-4 text-forest-600" />
                      </button>
                      {!readOnly && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(activity)}
                            className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
                            aria-label={`Edit activity ${activity.activityId}`}
                            title="Edit Activity"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingActivity(activity)}
                            className="rounded-[12px] p-2 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark"
                            aria-label={`Delete activity ${activity.activityId}`}
                            title="Delete Activity"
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
            totalItems={filteredActivities.length}
            pageSize={ACTIVITIES_PAGE_SIZE}
            itemLabel="activities"
            onPageChange={setCurrentPage}
          />
        </div>
      )}

      <SlideOverDrawer
        open={drawerOpen}
        title={
          editingActivity
            ? `Edit ${TYPE_LABEL_MAP[formState.type] ?? formState.type}`
            : `Create ${TYPE_LABEL_MAP[formState.type] ?? 'Learning Activity'}`
        }
        subtitle={
          editingActivity
            ? `ID: ${editingActivity.activityId} · ${TYPE_LABEL_MAP[formState.type]}`
            : `Type: ${TYPE_LABEL_MAP[formState.type]}`
        }
        copyId={editingActivity?.activityId}
        hasUnsavedChanges={isFormDirty}
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="act-id" className="block text-xs font-bold text-cream-text">
                Document ID (activityId)
              </label>
              <input
                id="act-id"
                type="text"
                value={formState.activityId}
                disabled={Boolean(editingActivity)}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, activityId: e.target.value }))
                }
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm disabled:bg-cream-tint/60 disabled:text-cream-text2"
                required
              />
            </div>

            <div>
              <label htmlFor="act-lesson" className="block text-xs font-bold text-cream-text">
                Parent Lesson (lessonId)
              </label>
              <select
                id="act-lesson"
                value={formState.lessonId}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, lessonId: e.target.value }))
                }
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
                required
              >
                <option value="">Select lesson</option>
                {lessons.map((l) => (
                  <option key={l.lessonId} value={l.lessonId}>
                    {l.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="act-type" className="block text-xs font-bold text-cream-text">
                Activity Type (type)
              </label>
              <select
                id="act-type"
                value={formState.type}
                onChange={(e) => handleTypeChange(e.target.value as ActivityType)}
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
              >
                {ACTIVITY_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="act-xp" className="block text-xs font-bold text-cream-text">
                XP Reward (xpReward)
              </label>
              <input
                id="act-xp"
                type="number"
                min={0}
                value={formState.xpReward}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, xpReward: Number(e.target.value) }))
                }
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor="act-question" className="block text-xs font-bold text-cream-text">
              {isPronunciationEditor
                ? 'Speaking Instruction (questionText)'
                : isArrangementEditor
                  ? 'Arrangement Prompt (questionText)'
                  : 'Question Prompt (questionText)'}
            </label>
            <textarea
              id="act-question"
              rows={2}
              value={formState.questionText}
              onChange={(e) =>
                setFormState((prev) => ({ ...prev, questionText: e.target.value }))
              }
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
              required
            />
          </div>

          <div className={`grid grid-cols-1 gap-4 ${isAudioEditor ? 'sm:grid-cols-2' : ''}`}>
            <div>
              <label htmlFor="act-mansaka" className="block text-xs font-bold text-cream-text">
                {isPronunciationEditor
                  ? 'Target Mansaka Phrase to Speak (targetMansaka)'
                  : 'Target Mansaka (targetMansaka)'}
              </label>
              <input
                id="act-mansaka"
                type="text"
                value={formState.targetMansaka}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, targetMansaka: e.target.value }))
                }
                placeholder="e.g., Maayad na allaw"
                required={isPronunciationEditor}
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
              />
            </div>

            {isAudioEditor && (
              <div>
                <label htmlFor="act-audio" className="block text-xs font-bold text-cream-text">
                  Audio Asset Path (audioAssetPath)
                </label>
                <div className="mt-1.5">
                  <AudioAssetSelect
                    id="act-audio"
                    value={formState.audioAssetPath}
                    onChange={(val) =>
                      setFormState((prev) => ({ ...prev, audioAssetPath: val }))
                    }
                    placeholder="audio/dataset/..."
                  />
                </div>
              </div>
            )}
          </div>

          {isChoiceEditor && (
            <div className="border-t border-cream-border/70 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-cream-text">
                  {formState.type === 'wordMatching'
                    ? 'Matching Choices & Correct Match'
                    : formState.type === 'listeningExercise'
                      ? 'Listening Choices & Correct Option'
                      : 'Multiple Choice Options & Correct Answer'}
                </span>
                <span className="text-xs text-cream-text2">Select radio for correct answer</span>
              </div>

              <div className="mt-2.5 space-y-2">
                {formState.options.map((opt, idx) => (
                  <div key={`edit_opt_${idx}`} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="correctOptionIndex"
                      checked={formState.correctOptionIndex === idx}
                      onChange={() =>
                        setFormState((prev) => ({ ...prev, correctOptionIndex: idx }))
                      }
                      aria-label={`Mark option ${idx + 1} as correct`}
                      className="h-4 w-4 accent-forest-500"
                    />
                    <input
                      type="text"
                      value={opt}
                      placeholder={`Option ${idx + 1}`}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormState((prev) => ({
                          ...prev,
                          options: prev.options.map((item, i) => (i === idx ? val : item)),
                        }));
                      }}
                      className="brand-input flex-1 px-3 py-1.5 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(idx)}
                      className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark"
                      aria-label={`Remove option ${idx + 1}`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newOptionText}
                    onChange={(e) => setNewOptionText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddOption();
                      }
                    }}
                    placeholder="Add an option..."
                    className="brand-input flex-1 px-3 py-1.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleAddOption}
                    className="brand-btn-secondary whitespace-nowrap px-3.5 py-1.5 text-xs"
                  >
                    Add Option
                  </button>
                </div>
              </div>
            </div>
          )}

          {isArrangementEditor && (
            <div className="space-y-4 border-t border-cream-border/70 pt-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-cream-text">
                    Correct Word Sequence (correctArrangement)
                  </span>
                  <button
                    type="button"
                    onClick={handleSplitTargetToTokens}
                    className="whitespace-nowrap text-xs font-bold text-forest-500 hover:text-forest-400"
                  >
                    Split targetMansaka
                  </button>
                </div>

                <div className="mt-2.5 space-y-2">
                  {formState.correctArrangement.map((token, idx) => (
                    <div key={`token_${idx}`} className="flex items-center gap-2">
                      <span className="w-6 text-right font-mono text-xs text-cream-text2 tabular-nums">
                        {idx + 1}.
                      </span>
                      <input
                        type="text"
                        value={token}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFormState((prev) => ({
                            ...prev,
                            correctArrangement: prev.correctArrangement.map((t, i) =>
                              i === idx ? val : t
                            ),
                          }));
                        }}
                        className="brand-input flex-1 px-3 py-1.5 font-mono text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => handleMoveToken(idx, -1)}
                        disabled={idx === 0}
                        className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-30"
                        aria-label="Move word up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveToken(idx, 1)}
                        disabled={idx === formState.correctArrangement.length - 1}
                        className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-30"
                        aria-label="Move word down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveToken(idx)}
                        className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark"
                        aria-label="Remove word"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={newTokenText}
                      onChange={(e) => setNewTokenText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddToken();
                        }
                      }}
                      placeholder="Add word token in correct order..."
                      className="brand-input flex-1 px-3 py-1.5 font-mono text-sm"
                    />
                    <button
                      type="button"
                      onClick={handleAddToken}
                      className="brand-btn-secondary whitespace-nowrap px-3.5 py-1.5 text-xs"
                    >
                      Add Token
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-cream-text">
                    Shuffled Word Bank (options)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setFormState((prev) => {
                        const shuffled = [...prev.correctArrangement];
                        for (let i = shuffled.length - 1; i > 0; i -= 1) {
                          const j = Math.floor(Math.random() * (i + 1));
                          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
                        }
                        return { ...prev, options: shuffled };
                      })
                    }
                    className="whitespace-nowrap text-xs font-bold text-forest-500 hover:text-forest-400"
                  >
                    Shuffle from sequence
                  </button>
                </div>
                <div className="mt-2 space-y-2">
                  {formState.options.map((opt, idx) => (
                    <div key={`wb_opt_${idx}`} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFormState((prev) => ({
                            ...prev,
                            options: prev.options.map((item, i) => (i === idx ? val : item)),
                          }));
                        }}
                        className="brand-input flex-1 px-3 py-1.5 font-mono text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveOption(idx)}
                        className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark"
                        aria-label={`Remove word bank token ${idx + 1}`}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={newOptionText}
                      onChange={(e) => setNewOptionText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddOption();
                        }
                      }}
                      placeholder="Add word bank or distractor token..."
                      className="brand-input flex-1 px-3 py-1.5 font-mono text-sm"
                    />
                    <button
                      type="button"
                      onClick={handleAddOption}
                      className="brand-btn-secondary whitespace-nowrap px-3.5 py-1.5 text-xs"
                    >
                      Add Word
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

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
              {saving ? 'Saving...' : editingActivity ? 'Update Activity' : 'Create Activity'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(deletingActivity)}
        title="Delete Learning Activity"
        description={
          deletingActivity
            ? `Permanently delete activity "${deletingActivity.activityId}"?`
            : ''
        }
        confirmLabel="Delete Activity"
        isLoading={saving}
        error={deleteError}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setDeleteError(null);
          setDeletingActivity(null);
        }}
      />

      {deleteAllOpen && onDeleteAll && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-all-activities-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) {
              setDeleteAllOpen(false);
            }
          }}
        >
          <div ref={deleteAllModalRef} tabIndex={-1} className="brand-modal w-full max-w-md p-6 outline-none">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-semantic-red/30 bg-semantic-red/10 text-semantic-red-dark">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3
                    id="delete-all-activities-title"
                    className="font-display text-lg font-semibold text-cream-text"
                  >
                    Delete Learning Activities
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-cream-text2">
                    {hasFilteredSubset
                      ? 'Choose whether to remove only the activities matching your current filters or clear all activities across every lesson.'
                      : `Permanently delete all ${activities.length} learning activit${activities.length === 1 ? 'y' : 'ies'}? This action cannot be undone.`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !saving && setDeleteAllOpen(false)}
                disabled={saving}
                className="rounded-[12px] p-1.5 text-cream-text2 transition-colors hover:bg-gold-100 hover:text-cream-text disabled:opacity-40"
                aria-label="Close delete all dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {hasFilteredSubset && (
              <div className="mt-4 space-y-2">
                <label className="flex cursor-pointer items-center gap-2.5 rounded-[14px] border border-cream-border bg-cream-surface px-3.5 py-2.5 text-sm hover:bg-gold-50/70">
                  <input
                    type="radio"
                    name="deleteAllScope"
                    checked={deleteAllScope === 'filtered'}
                    onChange={() => setDeleteAllScope('filtered')}
                    className="h-4 w-4 accent-semantic-red"
                  />
                  <span className="font-semibold text-cream-text">
                    Filtered activities only ({filteredActivities.length})
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-[14px] border border-cream-border bg-cream-surface px-3.5 py-2.5 text-sm hover:bg-gold-50/70">
                  <input
                    type="radio"
                    name="deleteAllScope"
                    checked={deleteAllScope === 'all'}
                    onChange={() => setDeleteAllScope('all')}
                    className="h-4 w-4 accent-semantic-red"
                  />
                  <span className="font-semibold text-cream-text">
                    All activities in curriculum ({activities.length})
                  </span>
                </label>
              </div>
            )}

            {deleteAllError && (
              <p
                className="mt-4 rounded-[14px] border border-semantic-red/30 bg-semantic-red/10 px-3.5 py-2.5 text-xs font-medium text-semantic-red-dark"
                role="alert"
              >
                {deleteAllError}
              </p>
            )}

            <div className="mt-6 flex items-center justify-end gap-3 border-t border-cream-border/70 pt-4">
              <button
                type="button"
                onClick={() => setDeleteAllOpen(false)}
                disabled={saving}
                className="brand-btn-secondary whitespace-nowrap shrink-0 px-4 py-2 text-sm disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteAll}
                disabled={saving}
                className="brand-btn-danger whitespace-nowrap shrink-0 px-4 py-2 text-sm disabled:opacity-50"
              >
                {saving
                  ? 'Deleting...'
                  : deleteAllScope === 'filtered' && hasFilteredSubset
                    ? `Delete ${filteredActivities.length} Filtered`
                    : `Delete All (${activities.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {onBulkImport && (
        <ActivitiesCsvImportModal
          open={importModalOpen}
          existingActivities={activities}
          lessons={lessons}
          onClose={() => setImportModalOpen(false)}
          onImport={onBulkImport}
        />
      )}

      <LessonStudyModal
        open={Boolean(studyLesson)}
        lesson={studyLesson}
        unit={studyLesson ? unitMap.get(studyLesson.unitId) : undefined}
        activities={activities}
        vocabulary={vocabulary}
        onClose={() => setStudyLesson(null)}
      />

      {previewActivity && (
        <ActivityPreviewModal
          activity={previewActivity}
          lessonTitle={lessonMap.get(previewActivity.lessonId)?.title}
          unitNumber={
            lessonMap.get(previewActivity.lessonId)
              ? unitMap.get(lessonMap.get(previewActivity.lessonId)!.unitId)?.unitNumber
              : undefined
          }
          onClose={() => setPreviewActivity(null)}
        />
      )}
    </div>
  );
}
