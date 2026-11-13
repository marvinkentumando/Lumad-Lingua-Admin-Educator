import { useMemo, useState, type FormEvent } from 'react';
import { BarChart3, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { LearnerUser, LearningUnit, Lesson } from '../types/lumad';
import { ConfirmDialog } from './ConfirmDialog';
import { SlideOverDrawer } from './SlideOverDrawer';

interface UsersViewProps {
  users: LearnerUser[];
  units: LearningUnit[];
  lessons: Lesson[];
  onCreate: (user: LearnerUser) => Promise<void>;
  onUpdate: (userId: string, patch: Partial<LearnerUser>) => Promise<void>;
  onDelete: (userId: string) => Promise<void>;
  onInspectProgress: (userId: string) => void;
}

export function UsersView({
  users,
  units,
  lessons,
  onCreate,
  onUpdate,
  onDelete,
  onInspectProgress,
}: UsersViewProps) {
  const [search, setSearch] = useState('');
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<LearnerUser | null>(null);
  const [deletingUser, setDeletingUser] = useState<LearnerUser | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [formState, setFormState] = useState<LearnerUser>({
    userId: '',
    name: '',
    email: '',
    totalXp: 0,
    level: 1,
    streakDays: 0,
    currentUnitId: units[0]?.unitId ?? '',
    currentLessonId: lessons[0]?.lessonId ?? '',
  });

  const unitMap = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);
  const lessonMap = useMemo(() => new Map(lessons.map((l) => [l.lessonId, l])), [lessons]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (unitFilter !== 'all' && u.currentUnitId !== unitFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.userId.toLowerCase().includes(q)
      );
    });
  }, [users, search, unitFilter]);

  const openCreate = () => {
    const defaultUnitId = units[0]?.unitId ?? '';
    const defaultLessonId =
      lessons.find((l) => l.unitId === defaultUnitId)?.lessonId ?? lessons[0]?.lessonId ?? '';
    setEditingUser(null);
    setFormError(null);
    setFormState({
      userId: `uid_${Date.now().toString(36)}`,
      name: '',
      email: '',
      totalXp: 0,
      level: 1,
      streakDays: 0,
      currentUnitId: defaultUnitId,
      currentLessonId: defaultLessonId,
    });
    setDrawerOpen(true);
  };

  const openEdit = (user: LearnerUser) => {
    setEditingUser(user);
    setFormError(null);
    setFormState({ ...user });
    setDrawerOpen(true);
  };

  const handleUnitChange = (newUnitId: string) => {
    const unitLessons = lessons.filter((l) => l.unitId === newUnitId);
    const keepCurrent = unitLessons.some((l) => l.lessonId === formState.currentLessonId);
    setFormState((prev) => ({
      ...prev,
      currentUnitId: newUnitId,
      currentLessonId: keepCurrent ? prev.currentLessonId : unitLessons[0]?.lessonId ?? prev.currentLessonId,
    }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!formState.userId.trim() || !formState.name.trim() || !formState.email.trim()) {
      setFormError('User ID, name, and email are required.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload: LearnerUser = {
        ...formState,
        userId: formState.userId.trim(),
        name: formState.name.trim(),
        email: formState.email.trim(),
        totalXp: Math.max(0, Number(formState.totalXp) || 0),
        level: Math.max(1, Number(formState.level) || 1),
        streakDays: Math.max(0, Number(formState.streakDays) || 0),
      };
      if (editingUser) {
        await onUpdate(editingUser.userId, payload);
      } else {
        await onCreate(payload);
      }
      setDrawerOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save learner record.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingUser) return;
    setSaving(true);
    try {
      await onDelete(deletingUser.userId);
      setDeletingUser(null);
    } finally {
      setSaving(false);
    }
  };

  const lessonsForSelectedUnit = lessons.filter((l) => l.unitId === formState.currentUnitId);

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
              placeholder="Search name, email, or UID..."
              className="w-full rounded-md border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              aria-label="Search learner accounts"
            />
          </div>

          <select
            value={unitFilter}
            onChange={(e) => setUnitFilter(e.target.value)}
            aria-label="Filter learners by current unit"
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
          >
            <option value="all">All Units ({users.length})</option>
            {units.map((u) => (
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
          <span>Add Learner</span>
        </button>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="px-4 py-3">Learner</th>
                <th className="px-4 py-3">UID</th>
                <th className="px-4 py-3 text-right">Total XP</th>
                <th className="px-4 py-3 text-right">Level</th>
                <th className="px-4 py-3 text-right">Streak</th>
                <th className="px-4 py-3">Current Placement</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-sm text-slate-500">
                    {users.length === 0 ? (
                      <div className="space-y-3">
                        <p>No learner accounts found in the users collection.</p>
                        <button
                          type="button"
                          onClick={openCreate}
                          className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
                        >
                          Add First Learner
                        </button>
                      </div>
                    ) : (
                      'No learner accounts match the current search or unit filter.'
                    )}
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => {
                  const unit = unitMap.get(user.currentUnitId);
                  const lesson = lessonMap.get(user.currentLessonId);

                  return (
                    <tr key={user.userId} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{user.name}</div>
                        <div className="text-xs text-slate-500">{user.email}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{user.userId}</td>
                      <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums">
                        {user.totalXp.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {user.level}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {user.streakDays}d
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-xs font-medium text-slate-800">
                          {unit ? `Unit ${unit.unitNumber}: ${unit.title}` : user.currentUnitId || 'Unassigned'}
                        </div>
                        <div className="text-xs text-slate-500">
                          {lesson ? lesson.title : user.currentLessonId || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onInspectProgress(user.userId)}
                            className="rounded-md p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                            title="Inspect user_progress telemetry"
                            aria-label={`Inspect progress for ${user.name}`}
                          >
                            <BarChart3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(user)}
                            className="rounded-md p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                            title="Update learner progress"
                            aria-label={`Edit ${user.name}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingUser(user)}
                            className="rounded-md p-2 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
                            title="Delete learner account"
                            aria-label={`Delete ${user.name}`}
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
        title={editingUser ? `Edit Learner: ${editingUser.name}` : 'Create Learner Account'}
        subtitle={editingUser ? `Document ID: users/${editingUser.userId}` : 'Collection: users'}
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="user-id" className="block text-xs font-medium text-slate-700">
              Document ID (`userId` / Firebase Auth UID)
            </label>
            <input
              id="user-id"
              type="text"
              value={formState.userId}
              disabled={Boolean(editingUser)}
              onChange={(e) => setFormState((prev) => ({ ...prev, userId: e.target.value }))}
              className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="user-name" className="block text-xs font-medium text-slate-700">
                Full Name
              </label>
              <input
                id="user-name"
                type="text"
                value={formState.name}
                onChange={(e) => setFormState((prev) => ({ ...prev, name: e.target.value }))}
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
                required
              />
            </div>

            <div>
              <label htmlFor="user-email" className="block text-xs font-medium text-slate-700">
                Email Address
              </label>
              <input
                id="user-email"
                type="email"
                value={formState.email}
                onChange={(e) => setFormState((prev) => ({ ...prev, email: e.target.value }))}
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label htmlFor="user-xp" className="block text-xs font-medium text-slate-700">
                Total XP
              </label>
              <input
                id="user-xp"
                type="number"
                min={0}
                value={formState.totalXp}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, totalXp: Number(e.target.value) }))
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="user-level" className="block text-xs font-medium text-slate-700">
                Level
              </label>
              <input
                id="user-level"
                type="number"
                min={1}
                value={formState.level}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, level: Number(e.target.value) }))
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="user-streak" className="block text-xs font-medium text-slate-700">
                Streak Days
              </label>
              <input
                id="user-streak"
                type="number"
                min={0}
                value={formState.streakDays}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, streakDays: Number(e.target.value) }))
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="user-unit" className="block text-xs font-medium text-slate-700">
                Current Unit (`currentUnitId`)
              </label>
              <select
                id="user-unit"
                value={formState.currentUnitId}
                onChange={(e) => handleUnitChange(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Select unit</option>
                {units.map((u) => (
                  <option key={u.unitId} value={u.unitId}>
                    Unit {u.unitNumber}: {u.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="user-lesson" className="block text-xs font-medium text-slate-700">
                Current Lesson (`currentLessonId`)
              </label>
              <select
                id="user-lesson"
                value={formState.currentLessonId}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, currentLessonId: e.target.value }))
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Select lesson</option>
                {(lessonsForSelectedUnit.length > 0 ? lessonsForSelectedUnit : lessons).map((l) => (
                  <option key={l.lessonId} value={l.lessonId}>
                    {l.title}
                  </option>
                ))}
              </select>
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
              {saving ? 'Saving...' : editingUser ? 'Save Progress' : 'Create Learner'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(deletingUser)}
        title="Delete Learner Account"
        description={
          deletingUser
            ? `Permanently delete ${deletingUser.name} (${deletingUser.userId}) and their linked user_progress telemetry record?`
            : ''
        }
        confirmLabel="Delete Account"
        isLoading={saving}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingUser(null)}
      />
    </div>
  );
}
