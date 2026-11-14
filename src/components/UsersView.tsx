import { useMemo, useState, type FormEvent } from 'react';
import { BarChart3, Pencil, Plus, Search, Shield, Trash2 } from 'lucide-react';
import type { AdminRole, LearnerUser, LearningUnit, Lesson } from '../types/lumad';
import { ConfirmDialog } from './ConfirmDialog';
import { SlideOverDrawer } from './SlideOverDrawer';

interface UsersViewProps {
  users: LearnerUser[];
  units: LearningUnit[];
  lessons: Lesson[];
  userRoles: Record<string, AdminRole>;
  onCreate: (user: LearnerUser) => Promise<void>;
  onUpdate: (userId: string, patch: Partial<LearnerUser>) => Promise<void>;
  onUpdateRole: (userId: string, role: AdminRole, email: string) => Promise<void>;
  onDelete: (userId: string) => Promise<void>;
  onInspectProgress: (userId: string) => void;
}

export function UsersView({
  users,
  units,
  lessons,
  userRoles,
  onCreate,
  onUpdate,
  onUpdateRole,
  onDelete,
  onInspectProgress,
}: UsersViewProps) {
  const [search, setSearch] = useState('');
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<LearnerUser | null>(null);
  const [deletingUser, setDeletingUser] = useState<LearnerUser | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [selectedRoleState, setSelectedRoleState] = useState<AdminRole>('learner');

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
      const role = userRoles[u.userId] ?? 'learner';
      if (unitFilter !== 'all' && u.currentUnitId !== unitFilter) return false;
      if (roleFilter !== 'all' && role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.userId.toLowerCase().includes(q)
      );
    });
  }, [users, userRoles, search, unitFilter, roleFilter]);

  const openCreate = () => {
    const defaultUnitId = units[0]?.unitId ?? '';
    const defaultLessonId =
      lessons.find((l) => l.unitId === defaultUnitId)?.lessonId ?? lessons[0]?.lessonId ?? '';
    setEditingUser(null);
    setFormError(null);
    setSelectedRoleState('learner');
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
    setSelectedRoleState(userRoles[user.userId] ?? 'learner');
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
      await onUpdateRole(payload.userId, selectedRoleState, payload.email);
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
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cream-text3"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or email..."
              className="brand-input w-full py-2 pl-10 pr-3 text-sm"
              aria-label="Search learner accounts"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            aria-label="Filter users by system role"
            className="brand-input px-3.5 py-2 text-sm font-medium"
          >
            <option value="all">All Roles</option>
            <option value="admin">Administrators</option>
            <option value="educator">Educators</option>
            <option value="learner">Learners</option>
          </select>

          <select
            value={unitFilter}
            onChange={(e) => setUnitFilter(e.target.value)}
            aria-label="Filter learners by current unit"
            className="brand-input px-3.5 py-2 text-sm font-medium"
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
          className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm"
        >
          <Plus className="h-4 w-4 text-gold-400" aria-hidden="true" />
          <span>Add User / Account</span>
        </button>
      </div>

      <div className="brand-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                <th className="px-4 py-3">User Account</th>
                <th className="px-4 py-3">System Role</th>
                <th className="px-4 py-3 text-right">Total XP</th>
                <th className="px-4 py-3 text-right">Level / Streak</th>
                <th className="px-4 py-3">Current Placement</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-border/60">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-sm text-cream-text2">
                    {users.length === 0 ? (
                      <div className="space-y-3">
                        <p>No user accounts found yet.</p>
                        <button
                          type="button"
                          onClick={openCreate}
                          className="brand-btn-primary px-4 py-2 text-sm"
                        >
                          Add First User
                        </button>
                      </div>
                    ) : (
                      'No user accounts match the current filters.'
                    )}
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => {
                  const unit = unitMap.get(user.currentUnitId);
                  const lesson = lessonMap.get(user.currentLessonId);
                  const currentRole = userRoles[user.userId] ?? 'learner';

                  return (
                    <tr key={user.userId} className="transition-colors hover:bg-gold-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-cream-text">{user.name}</div>
                        <div className="text-xs text-cream-text2">{user.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={currentRole}
                          onChange={(e) =>
                            void onUpdateRole(user.userId, e.target.value as AdminRole, user.email)
                          }
                          aria-label={`Change role for ${user.name}`}
                          className={`rounded-[12px] px-3 py-1 text-xs font-bold transition-colors ${
                            currentRole === 'admin'
                              ? 'bg-gold-100 text-gold-900 border border-gold-300'
                              : currentRole === 'educator'
                                ? 'bg-forest-50 text-forest-700 border border-forest-300'
                                : 'bg-cream-tint text-cream-text2 border border-cream-border'
                          }`}
                        >
                          <option value="admin">Administrator</option>
                          <option value="educator">Educator</option>
                          <option value="learner">Learner</option>
                        </select>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-gold-800 tabular-nums">
                        {user.totalXp.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        <span className="font-bold text-cream-text">Lvl {user.level}</span>
                        <span className="text-cream-text2"> · </span>
                        <span className="font-semibold text-terracotta">{user.streakDays}d</span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-xs font-bold text-cream-text">
                          {unit ? `Unit ${unit.unitNumber}: ${unit.title}` : 'Unassigned'}
                        </div>
                        <div className="text-xs text-cream-text2">
                          {lesson ? lesson.title : 'Not started'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onInspectProgress(user.userId)}
                            className="rounded-[12px] p-2 text-cream-text2 transition-colors hover:bg-forest-50 hover:text-forest-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500"
                            title="Inspect learner mastery telemetry"
                            aria-label={`Inspect progress for ${user.name}`}
                          >
                            <BarChart3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(user)}
                            className="rounded-[12px] p-2 text-cream-text2 transition-colors hover:bg-gold-100 hover:text-cream-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500"
                            title="Update learner progress"
                            aria-label={`Edit ${user.name}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingUser(user)}
                            className="rounded-[12px] p-2 text-cream-text2 transition-colors hover:bg-semantic-red/10 hover:text-semantic-red-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-semantic-red"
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
        title={editingUser ? `Edit User: ${editingUser.name}` : 'Create User Account'}
        subtitle={editingUser ? `ID: ${editingUser.userId}` : 'New User Account & Role'}
        copyId={editingUser?.userId}
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="user-id" className="block text-xs font-bold text-cream-text">
              Document ID (userId / Firebase Auth UID)
            </label>
            <input
              id="user-id"
              type="text"
              value={formState.userId}
              disabled={Boolean(editingUser)}
              onChange={(e) => setFormState((prev) => ({ ...prev, userId: e.target.value }))}
              className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm disabled:bg-cream-tint/60 disabled:text-cream-text2"
              required
            />
          </div>

          <div>
            <label htmlFor="user-role-select" className="block text-xs font-bold text-cream-text">
              System Role (role)
            </label>
            <select
              id="user-role-select"
              value={selectedRoleState}
              onChange={(e) => setSelectedRoleState(e.target.value as AdminRole)}
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm font-semibold"
            >
              <option value="learner">Learner (App access only)</option>
              <option value="educator">Educator (Classrooms &amp; Progress)</option>
              <option value="admin">Administrator (Full Dashboard Access)</option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="user-name" className="block text-xs font-bold text-cream-text">
                Full Name
              </label>
              <input
                id="user-name"
                type="text"
                value={formState.name}
                onChange={(e) => setFormState((prev) => ({ ...prev, name: e.target.value }))}
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
                required
              />
            </div>

            <div>
              <label htmlFor="user-email" className="block text-xs font-bold text-cream-text">
                Email Address
              </label>
              <input
                id="user-email"
                type="email"
                value={formState.email}
                onChange={(e) => setFormState((prev) => ({ ...prev, email: e.target.value }))}
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label htmlFor="user-xp" className="block text-xs font-bold text-cream-text">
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
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="user-level" className="block text-xs font-bold text-cream-text">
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
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="user-streak" className="block text-xs font-bold text-cream-text">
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
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="user-unit" className="block text-xs font-bold text-cream-text">
                Current Unit (currentUnitId)
              </label>
              <select
                id="user-unit"
                value={formState.currentUnitId}
                onChange={(e) => handleUnitChange(e.target.value)}
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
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
              <label htmlFor="user-lesson" className="block text-xs font-bold text-cream-text">
                Current Lesson (currentLessonId)
              </label>
              <select
                id="user-lesson"
                value={formState.currentLessonId}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, currentLessonId: e.target.value }))
                }
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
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
              {saving ? 'Saving...' : editingUser ? 'Save User & Role' : 'Create User'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(deletingUser)}
        title="Delete User Account"
        description={
          deletingUser
            ? `Permanently delete ${deletingUser.name} (${deletingUser.email}) and their linked progress telemetry record?`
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
