export interface AchievementEmojiPreset {
  emoji: string;
  label: string;
}

export const ACHIEVEMENT_EMOJI_PRESETS: AchievementEmojiPreset[] = [
  { emoji: '🏆', label: 'Trophy' },
  { emoji: '🥇', label: 'Gold Medal' },
  { emoji: '🔥', label: 'Streak Flame' },
  { emoji: '🧭', label: 'Explorer Compass' },
  { emoji: '📚', label: 'Vocabulary Books' },
  { emoji: '👑', label: 'Steward Crown' },
  { emoji: '🗣️', label: 'Voice Keeper' },
  { emoji: '🌟', label: 'Rising Star' },
  { emoji: '🛡️', label: 'Heritage Shield' },
  { emoji: '🌅', label: 'New Dawn' },
  { emoji: '🪶', label: 'Cultural Quill' },
  { emoji: '🎯', label: 'Milestone Target' },
  { emoji: '⛰️', label: 'Highland Mountain' },
  { emoji: '💎', label: 'Mastery Gem' },
  { emoji: '🌿', label: 'Nature Leaf' },
  { emoji: '🏅', label: 'Honor Medal' },
  { emoji: '🦉', label: 'Wisdom Owl' },
  { emoji: '🎉', label: 'Celebration' },
];

export const LEGACY_ICON_TO_EMOJI: Record<string, string> = {
  Award: '🏆',
  BookOpen: '📚',
  Compass: '🧭',
  Crown: '👑',
  Feather: '🪶',
  Flame: '🔥',
  Milestone: '🎯',
  Shield: '🛡️',
  Star: '🌟',
  Sunrise: '🌅',
  Trophy: '🏆',
  Volume2: '🗣️',
};

export function resolveAchievementEmoji(iconName: string): string {
  const trimmed = iconName.trim();
  if (!trimmed) return '🏆';
  return LEGACY_ICON_TO_EMOJI[trimmed] ?? trimmed;
}

export function AchievementIcon({
  iconName,
  className = 'text-xl',
}: {
  iconName: string;
  className?: string;
}) {
  const emoji = resolveAchievementEmoji(iconName);
  return (
    <span
      role="img"
      aria-hidden="true"
      className={`inline-flex items-center justify-center leading-none select-none ${className}`}
    >
      {emoji}
    </span>
  );
}
