import { useMemo, useState, type FormEvent } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { ACHIEVEMENT_ICON_NAMES, AchievementIcon } from '../lib/achievementIcons';
import type { Achievement, LearnerUser } from '../types/lumad';
import { ConfirmDialog } from './ConfirmDialog';
import { SlideOverDrawer } from './SlideOverDrawer';

interface AchievementsViewProps {
  achievements: Achievement[];
  users: LearnerUser[];
  onCreate: (achievement: Achievement) => Promise<void>;
  onUpdate: (achievementId: string, patch: Partial<Achievement>) => Promise<void>;
  onDelete: (achievementId: string) => Promise<void>;
}

export function AchievementsView({
  achievements,
  users,
  onCreate,
  onUpdate,
  onDelete,
}: AchievementsViewProps) {
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingBadge, setEditingBadge] = useState<Achievement | null>(null);
  const [deletingBadge, setDeletingBadge] = useState<Achievement | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [formState, setFormState] = useState<Achievement>({
    achievementId: '',
    title: '',
    description: '',
    iconName: 'Award',
    xpRequirement: 100,
  });

  const sortedAchievements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...achievements]
      .sort((a, b) => a.xpRequirement - b.xpRequirement)
      .filter((a) => {
        if (!q) return true;
        return (
          a.title.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q) ||
          a.achievementId.toLowerCase().includes(q)
        );
      });
  }, [achievements, search]);

  const openCreate = () => {
    setEditingBadge(null);
    setFormError(null);
    setFormState({
      achievementId: `ach_${Date.now().toString(36)}`,
      title: '',
      description: '',
      iconName: 'Award',
      xpRequirement: 250,
    });
    setDrawerOpen(true);
  };

  const openEdit = (badge: Achievement) => {
    setEditingBadge(badge);
    setFormError(null);
    setFormState({ ...badge });
    setDrawerOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!formState.achievementId.trim() || !formState.title.trim()) {
      setFormError('Achievement ID and title are required.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload: Achievement = {
        ...formState,
        achievementId: formState.achievementId.trim(),
        title: formState.title.trim(),
        description: formState.description.trim(),
        iconName: formState.iconName.trim() || 'Award',
        xpRequirement: Math.max(0, Number(formState.xpRequirement) || 0),
      };
      if (editingBadge) {
        await onUpdate(editingBadge.achievementId, payload);
      } else {
        await onCreate(payload);
      }
      setDrawerOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save badge.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingBadge) return;
    setSaving(true);
    try {
      await onDelete(deletingBadge.achievementId);
      setDeletingBadge(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 max-w-sm min-w-[220px]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search badges by title or ID..."
            className="w-full rounded-md border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
            aria-label="Search achievements"
          />
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New Badge</span>
        </button>
      </div>

      {sortedAchievements.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-sm text-slate-500">
            {achievements.length === 0
              ? 'No gamification badges defined yet.'
              : 'No badges match your search.'}
          </p>
          {achievements.length === 0 && (
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              Create First Badge
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sortedAchievements.map((badge) => {
            const unlockedCount = users.filter((u) => u.totalXp >= badge.xpRequirement).length;

            return (
              <article
                key={badge.achievementId}
                className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700">
                        <AchievementIcon iconName={badge.iconName} className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-base font-semibold text-slate-900 truncate">
                          {badge.title}
                        </h3>
                        <div className="font-mono text-xs text-slate-400 truncate">
                          {badge.achievementId} · {badge.iconName}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(badge)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
                        aria-label={`Edit ${badge.title}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingBadge(badge)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        aria-label={`Delete ${badge.title}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <p className="mt-3 text-sm text-slate-600">{badge.description}</p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                  <span className="font-mono font-semibold text-slate-800 tabular-nums">
                    Unlock at {badge.xpRequirement.toLocaleString()} XP
                  </span>
                  <span className="font-mono text-slate-500 tabular-nums">
                    {unlockedCount} / {users.length} learners earned
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <SlideOverDrawer
        open={drawerOpen}
        title={editingBadge ? `Edit Badge: ${editingBadge.title}` : 'Create Achievement Badge'}
        subtitle={
          editingBadge
            ? `Document ID: achievements/${editingBadge.achievementId}`
            : 'Collection: achievements'
        }
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ach-id" className="block text-xs font-medium text-slate-700">
                Document ID (`achievementId`)
              </label>
              <input
                id="ach-id"
                type="text"
                value={formState.achievementId}
                disabled={Boolean(editingBadge)}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, achievementId: e.target.value }))
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                required
              />
            </div>

            <div>
              <label htmlFor="ach-xp" className="block text-xs font-medium text-slate-700">
                XP Requirement (`xpRequirement`)
              </label>
              <input
                id="ach-xp"
                type="number"
                min={0}
                value={formState.xpRequirement}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, xpRequirement: Number(e.target.value) }))
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="ach-title" className="block text-xs font-medium text-slate-700">
              Badge Title (`title`)
            </label>
            <input
              id="ach-title"
              type="text"
              value={formState.title}
              onChange={(e) => setFormState((prev) => ({ ...prev, title: e.target.value }))}
              className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
              required
            />
          </div>

          <div>
            <label htmlFor="ach-desc" className="block text-xs font-medium text-slate-700">
              Description (`description`)
            </label>
            <textarea
              id="ach-desc"
              rows={2}
              value={formState.description}
              onChange={(e) =>
                setFormState((prev) => ({ ...prev, description: e.target.value }))
              }
              className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700">
              Icon (`iconName`: <span className="font-mono">{formState.iconName}</span>)
            </span>
            <div className="mt-2 grid grid-cols-6 gap-2">
              {ACHIEVEMENT_ICON_NAMES.map((name) => {
                const selected = formState.iconName === name;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setFormState((prev) => ({ ...prev, iconName: name }))}
                    className={`flex flex-col items-center justify-center gap-1 rounded-md border p-2.5 text-[11px] transition-colors ${
                      selected
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                    title={name}
                  >
                    <AchievementIcon iconName={name} className="h-4 w-4" />
                  </button>
                );
              })}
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
              {saving ? 'Saving...' : editingBadge ? 'Update Badge' : 'Create Badge'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(deletingBadge)}
        title="Delete Achievement Badge"
        description={
          deletingBadge
            ? `Permanently delete badge "${deletingBadge.title}" (${deletingBadge.achievementId})?`
            : ''
        }
        confirmLabel="Delete Badge"
        isLoading={saving}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingBadge(null)}
      />
    </div>
  );
}
