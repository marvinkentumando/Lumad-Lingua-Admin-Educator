import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Search, Trash2, Volume2, X } from 'lucide-react';
import {
  ACTIVITY_TYPES,
  type ActivityType,
  type LearningActivity,
  type LearningUnit,
  type Lesson,
} from '../types/lumad';
import { ConfirmDialog } from './ConfirmDialog';
import { SlideOverDrawer } from './SlideOverDrawer';

interface ActivitiesViewProps {
  activities: LearningActivity[];
  lessons: Lesson[];
  units: LearningUnit[];
  initialLessonFilter?: string;
  onCreate: (activity: LearningActivity) => Promise<void>;
  onUpdate: (activityId: string, patch: Partial<LearningActivity>) => Promise<void>;
  onDelete: (activityId: string) => Promise<void>;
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
  initialLessonFilter = 'all',
  onCreate,
  onUpdate,
  onDelete,
}: ActivitiesViewProps) {
  const [search, setSearch] = useState('');
  const [lessonFilter, setLessonFilter] = useState<string>(initialLessonFilter);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<LearningActivity | null>(null);
  const [deletingActivity, setDeletingActivity] = useState<LearningActivity | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [newOptionText, setNewOptionText] = useState('');
  const [newTokenText, setNewTokenText] = useState('');

  useEffect(() => {
    setLessonFilter(initialLessonFilter);
  }, [initialLessonFilter]);

  const lessonMap = useMemo(() => new Map(lessons.map((l) => [l.lessonId, l])), [lessons]);
  const unitMap = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);

  const [formState, setFormState] = useState<LearningActivity>({
    activityId: '',
    lessonId: lessons[0]?.lessonId ?? '',
    type: 'multipleChoice',
    questionText: '',
    options: ['', ''],
    correctOptionIndex: 0,
    correctArrangement: [],
    targetMansaka: '',
    audioAssetPath: '',
    xpReward: 15,
  });

  const filteredActivities = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activities.filter((a) => {
      if (lessonFilter !== 'all' && a.lessonId !== lessonFilter) return false;
      if (typeFilter !== 'all' && a.type !== typeFilter) return false;
      if (!q) return true;
      return (
        a.questionText.toLowerCase().includes(q) ||
        a.targetMansaka.toLowerCase().includes(q) ||
        a.activityId.toLowerCase().includes(q)
      );
    });
  }, [activities, search, lessonFilter, typeFilter]);

  const openCreate = () => {
    const defaultLessonId =
      lessonFilter !== 'all' ? lessonFilter : lessons[0]?.lessonId ?? '';
    setEditingActivity(null);
    setFormError(null);
    setNewOptionText('');
    setNewTokenText('');
    setFormState({
      activityId: `act_${Date.now().toString(36)}`,
      lessonId: defaultLessonId,
      type: 'multipleChoice',
      questionText: '',
      options: ['Good day', 'Thank you'],
      correctOptionIndex: 0,
      correctArrangement: [],
      targetMansaka: '',
      audioAssetPath: '',
      xpReward: 15,
    });
    setDrawerOpen(true);
  };

  const openEdit = (activity: LearningActivity) => {
    setEditingActivity(activity);
    setFormError(null);
    setNewOptionText('');
    setNewTokenText('');
    setFormState({
      ...activity,
      options: [...(activity.options ?? [])],
      correctArrangement: [...(activity.correctArrangement ?? [])],
    });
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

  const handleConfirmDelete = async () => {
    if (!deletingActivity) return;
    setSaving(true);
    try {
      await onDelete(deletingActivity.activityId);
      setDeletingActivity(null);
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
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-xs min-w-[200px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search question or Mansaka target..."
              className="w-full rounded-md border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              aria-label="Search learning activities"
            />
          </div>

          <select
            value={lessonFilter}
            onChange={(e) => setLessonFilter(e.target.value)}
            aria-label="Filter activities by lesson"
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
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
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter activities by exercise type"
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
          >
            <option value="all">All Types</option>
            {ACTIVITY_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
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
          <span>New Activity</span>
        </button>
      </div>

      {filteredActivities.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-sm text-slate-500">
            {activities.length === 0
              ? 'No learning activities created yet.'
              : 'No activities match the current filters.'}
          </p>
          {activities.length === 0 && (
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              Create First Activity
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="divide-y divide-slate-200">
            {filteredActivities.map((activity) => {
              const lesson = lessonMap.get(activity.lessonId);
              const unit = lesson ? unitMap.get(lesson.unitId) : undefined;

              return (
                <div
                  key={activity.activityId}
                  className="flex flex-col justify-between gap-4 p-5 transition-colors hover:bg-slate-50/70 lg:flex-row lg:items-start"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-medium text-emerald-700">
                        {TYPE_LABEL_MAP[activity.type] ?? activity.type}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {unit ? `Unit ${unit.unitNumber}` : ''} {lesson ? `/ ${lesson.title}` : activity.lessonId}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-slate-400">{activity.activityId}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono font-medium text-slate-700 tabular-nums">
                        +{activity.xpReward} XP
                      </span>
                    </div>

                    <div className="text-sm font-semibold text-slate-900">{activity.questionText}</div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600">
                      {activity.targetMansaka && (
                        <div>
                          <span className="text-slate-400">Target Mansaka:</span>{' '}
                          <span className="font-medium text-slate-800">{activity.targetMansaka}</span>
                        </div>
                      )}
                      {activity.audioAssetPath && (
                        <div className="inline-flex items-center gap-1 font-mono text-slate-500">
                          <Volume2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          <span>{activity.audioAssetPath}</span>
                        </div>
                      )}
                    </div>

                    {activity.type === 'wordArrangement' && activity.correctArrangement.length > 0 && (
                      <div className="pt-1 text-xs text-slate-600">
                        <span className="text-slate-400">Correct order:</span>{' '}
                        <span className="font-mono text-slate-800">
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
                                  isCorrect ? 'font-semibold text-emerald-700' : 'text-slate-500'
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
                    <button
                      type="button"
                      onClick={() => openEdit(activity)}
                      className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      aria-label={`Edit activity ${activity.activityId}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingActivity(activity)}
                      className="rounded-md p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"
                      aria-label={`Delete activity ${activity.activityId}`}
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
        title={
          editingActivity
            ? `Edit ${TYPE_LABEL_MAP[formState.type] ?? formState.type}`
            : `Create ${TYPE_LABEL_MAP[formState.type] ?? 'Learning Activity'}`
        }
        subtitle={
          editingActivity
            ? `learning_activities/${editingActivity.activityId} · ${TYPE_LABEL_MAP[formState.type]}`
            : `Collection: learning_activities · ${TYPE_LABEL_MAP[formState.type]}`
        }
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="act-id" className="block text-xs font-medium text-slate-700">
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
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                required
              />
            </div>

            <div>
              <label htmlFor="act-lesson" className="block text-xs font-medium text-slate-700">
                Parent Lesson (lessonId)
              </label>
              <select
                id="act-lesson"
                value={formState.lessonId}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, lessonId: e.target.value }))
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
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
              <label htmlFor="act-type" className="block text-xs font-medium text-slate-700">
                Activity Type (type)
              </label>
              <select
                id="act-type"
                value={formState.type}
                onChange={(e) => handleTypeChange(e.target.value as ActivityType)}
                className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {ACTIVITY_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="act-xp" className="block text-xs font-medium text-slate-700">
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
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor="act-question" className="block text-xs font-medium text-slate-700">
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
              className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
              required
            />
          </div>

          <div className={`grid grid-cols-1 gap-4 ${isAudioEditor ? 'sm:grid-cols-2' : ''}`}>
            <div>
              <label htmlFor="act-mansaka" className="block text-xs font-medium text-slate-700">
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
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
              />
            </div>

            {isAudioEditor && (
              <div>
                <label htmlFor="act-audio" className="block text-xs font-medium text-slate-700">
                  Audio Asset Path (audioAssetPath)
                </label>
                <input
                  id="act-audio"
                  type="text"
                  value={formState.audioAssetPath}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, audioAssetPath: e.target.value }))
                  }
                  placeholder="assets/audio/greetings/..."
                  className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900"
                />
              </div>
            )}
          </div>

          {isChoiceEditor && (
            <div className="border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  {formState.type === 'wordMatching'
                    ? 'Matching Choices & Correct Match'
                    : formState.type === 'listeningExercise'
                      ? 'Listening Choices & Correct Option'
                      : 'Multiple Choice Options & Correct Answer'}
                </span>
                <span className="text-xs text-slate-500">Select radio for correct answer</span>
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
                      className="h-4 w-4 text-emerald-700 focus:ring-emerald-700"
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
                      className="flex-1 rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(idx)}
                      className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600"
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
                    className="flex-1 rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={handleAddOption}
                    className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Add Option
                  </button>
                </div>
              </div>
            </div>
          )}

          {isArrangementEditor && (
            <div className="space-y-4 border-t border-slate-200 pt-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Correct Word Sequence (correctArrangement)
                  </span>
                  <button
                    type="button"
                    onClick={handleSplitTargetToTokens}
                    className="whitespace-nowrap text-xs font-medium text-emerald-700 hover:text-emerald-800"
                  >
                    Split targetMansaka
                  </button>
                </div>

                <div className="mt-2.5 space-y-2">
                  {formState.correctArrangement.map((token, idx) => (
                    <div key={`token_${idx}`} className="flex items-center gap-2">
                      <span className="w-6 text-right font-mono text-xs text-slate-400 tabular-nums">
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
                        className="flex-1 rounded-md border border-slate-200 px-3 py-1.5 font-mono text-sm text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => handleMoveToken(idx, -1)}
                        disabled={idx === 0}
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        aria-label="Move word up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveToken(idx, 1)}
                        disabled={idx === formState.correctArrangement.length - 1}
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        aria-label="Move word down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveToken(idx)}
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600"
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
                      className="flex-1 rounded-md border border-slate-200 px-3 py-1.5 font-mono text-sm text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={handleAddToken}
                      className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Add Token
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Shuffled Word Bank (options)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setFormState((prev) => ({
                        ...prev,
                        options: [...prev.correctArrangement].sort(() => Math.random() - 0.5),
                      }))
                    }
                    className="whitespace-nowrap text-xs font-medium text-emerald-700 hover:text-emerald-800"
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
                        className="flex-1 rounded-md border border-slate-200 px-3 py-1.5 font-mono text-sm text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveOption(idx)}
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600"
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
                      className="flex-1 rounded-md border border-slate-200 px-3 py-1.5 font-mono text-sm text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={handleAddOption}
                      className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Add Word
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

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
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingActivity(null)}
      />
    </div>
  );
}
