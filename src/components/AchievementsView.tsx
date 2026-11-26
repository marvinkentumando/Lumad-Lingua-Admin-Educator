import { useMemo, useState, type FormEvent } from 'react';
import { Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import {
  ACHIEVEMENT_EMOJI_PRESETS,
  AchievementIcon,
  LEGACY_ICON_TO_EMOJI,
  resolveAchievementEmoji,
} from '../lib/achievementIcons';
import type { Achievement, LearnerUser } from '../types/lumad';
import { ConfirmDialog } from './ConfirmDialog';
import { SlideOverDrawer } from './SlideOverDrawer';

const STARTER_BADGE_IDS = [
  'ach_first_step',
  'ach_word_collector',
  'ach_dedicated_flame',
  'ach_voice_keeper',
  'ach_highland_scholar',
  'ach_mansaka_steward',
];

interface AchievementsViewProps {
  achievements: Achievement[];
  users: LearnerUser[];
  onCreate: (achievement: Achievement) => Promise<void>;
  onUpdate: (achievementId: string, patch: Partial<Achievement>) => Promise<void>;
  onDelete: (achievementId: string) => Promise<void>;
  onSeedStarterBadges?: () => Promise<void>;
}

export function AchievementsView({
  achievements,
  users,
  onCreate,
  onUpdate,
  onDelete,
  onSeedStarterBadges,
}: AchievementsViewProps) {
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingBadge, setEditingBadge] = useState<Achievement | null>(null);
  const [deletingBadge, setDeletingBadge] = useState<Achievement | null>(null);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const missingStarterCount = useMemo(() => {
    const existingIds = new Set(achievements.map((a) => a.achievementId));
    return STARTER_BADGE_IDS.filter((id) => !existingIds.has(id)).length;
  }, [achievements]);

  const [formState, setFormState] = useState<Achievement>({
    achievementId: '',
    title: '',
    description: '',
    iconName: '🏆',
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
      iconName: '🏆',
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
        iconName: resolveAchievementEmoji(formState.iconName),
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

  const handleSeedStarter = async () => {
    if (!onSeedStarterBadges) return;
    setSeeding(true);
    try {
      await onSeedStarterBadges();
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative w-full sm:flex-1 sm:max-w-sm sm:min-w-[220px]">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cream-text3"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search badges by title or description..."
            className="brand-input w-full py-2 pl-10 pr-3 text-sm"
            aria-label="Search achievements"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onSeedStarterBadges && missingStarterCount > 0 && (
            <button
              type="button"
              onClick={handleSeedStarter}
              disabled={seeding}
              className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm text-forest-500 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4 text-gold-700" aria-hidden="true" />
              <span>
                {seeding
                  ? 'Seeding...'
                  : `Seed Starter Badges (${missingStarterCount})`}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={openCreate}
            className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm"
          >
            <Plus className="h-4 w-4 text-gold-400" aria-hidden="true" />
            <span>New Badge</span>
          </button>
        </div>
      </div>

      {sortedAchievements.length === 0 ? (
        <div className="brand-card px-6 py-12 text-center">
          <p className="text-sm text-cream-text2">
            {achievements.length === 0
              ? 'No gamification badges defined yet.'
              : 'No badges match your search.'}
          </p>
          {achievements.length === 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              {onSeedStarterBadges && (
                <button
                  type="button"
                  onClick={handleSeedStarter}
                  disabled={seeding}
                  className="brand-btn-gold inline-flex items-center gap-2 px-4 py-2 text-sm text-forest-900 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>{seeding ? 'Seeding...' : 'Seed 6 Starter Badges'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={openCreate}
                className="brand-btn-primary px-4 py-2 text-sm"
              >
                Create First Badge
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sortedAchievements.map((badge) => {
            const unlockedCount = users.filter((u) => u.totalXp >= badge.xpRequirement).length;

            return (
              <article key={badge.achievementId} className="brand-card flex flex-col justify-between p-5">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] border border-gold-300 bg-gold-100 shadow-xs">
                        <AchievementIcon iconName={badge.iconName} className="text-2xl" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display text-lg font-semibold text-cream-text truncate">
                          {badge.title}
                        </h3>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(badge)}
                        className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
                        aria-label={`Edit ${badge.title}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingBadge(badge)}
                        className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark"
                        aria-label={`Delete ${badge.title}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <p className="mt-3 text-sm text-cream-text2">{badge.description}</p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-cream-border/70 pt-3 text-xs">
                  <span className="font-mono font-bold text-gold-800 tabular-nums">
                    Unlock at {badge.xpRequirement.toLocaleString()} XP
                  </span>
                  <span className="font-mono font-medium text-cream-text2 tabular-nums">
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
        subtitle={editingBadge ? `ID: ${editingBadge.achievementId}` : 'New Achievement Badge'}
        copyId={editingBadge?.achievementId}
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ach-id" className="block text-xs font-bold text-cream-text">
                Document ID (achievementId)
              </label>
              <input
                id="ach-id"
                type="text"
                value={formState.achievementId}
                disabled={Boolean(editingBadge)}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, achievementId: e.target.value }))
                }
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm disabled:bg-cream-tint/60 disabled:text-cream-text2"
                required
              />
            </div>

            <div>
              <label htmlFor="ach-xp" className="block text-xs font-bold text-cream-text">
                XP Requirement (xpRequirement)
              </label>
              <input
                id="ach-xp"
                type="number"
                min={0}
                value={formState.xpRequirement}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, xpRequirement: Number(e.target.value) }))
                }
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm tabular-nums"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="ach-title" className="block text-xs font-bold text-cream-text">
              Badge Title (title)
            </label>
            <input
              id="ach-title"
              type="text"
              value={formState.title}
              onChange={(e) => setFormState((prev) => ({ ...prev, title: e.target.value }))}
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label htmlFor="ach-desc" className="block text-xs font-bold text-cream-text">
              Description (description)
            </label>
            <textarea
              id="ach-desc"
              rows={2}
              value={formState.description}
              onChange={(e) =>
                setFormState((prev) => ({ ...prev, description: e.target.value }))
              }
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="block text-xs font-bold text-cream-text">
                Badge Emoji
              </span>
              {LEGACY_ICON_TO_EMOJI[formState.iconName] && (
                <span className="text-[11px] font-medium text-cream-text2">
                  Legacy icon &ldquo;{formState.iconName}&rdquo; maps to{' '}
                  {LEGACY_ICON_TO_EMOJI[formState.iconName]}
                </span>
              )}
            </div>

            <div className="mt-2 grid grid-cols-4 sm:grid-cols-6 gap-2">
              {ACHIEVEMENT_EMOJI_PRESETS.map((preset) => {
                const resolvedCurrent = resolveAchievementEmoji(formState.iconName);
                const selected = resolvedCurrent === preset.emoji;
                return (
                  <button
                    key={preset.emoji}
                    type="button"
                    onClick={() => setFormState((prev) => ({ ...prev, iconName: preset.emoji }))}
                    className={`flex items-center justify-center rounded-[12px] border py-2.5 text-xl transition-colors ${
                      selected
                        ? 'border-gold-600 bg-gold-100 shadow-xs ring-1 ring-gold-500'
                        : 'border-cream-border bg-cream-surface hover:bg-gold-50'
                    }`}
                    title={preset.label}
                    aria-label={preset.label}
                  >
                    <span role="img" aria-hidden="true">
                      {preset.emoji}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-gold-300 bg-gold-100">
                <AchievementIcon iconName={formState.iconName} className="text-xl" />
              </div>
              <div className="flex-1">
                <label htmlFor="ach-custom-emoji" className="sr-only">
                  Custom Emoji
                </label>
                <input
                  id="ach-custom-emoji"
                  type="text"
                  value={LEGACY_ICON_TO_EMOJI[formState.iconName] ?? formState.iconName}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, iconName: e.target.value }))
                  }
                  placeholder="Or paste any emoji (e.g. 🦅)"
                  className="brand-input w-full px-3 py-2 text-sm"
                />
              </div>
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
