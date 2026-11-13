import {
  Award,
  BookOpen,
  Compass,
  Crown,
  Feather,
  Flame,
  Milestone,
  Shield,
  Star,
  Sunrise,
  Trophy,
  Volume2,
  type LucideIcon,
} from 'lucide-react';

export const ACHIEVEMENT_ICON_MAP: Record<string, LucideIcon> = {
  Award,
  BookOpen,
  Compass,
  Crown,
  Feather,
  Flame,
  Milestone,
  Shield,
  Star,
  Sunrise,
  Trophy,
  Volume2,
};

export const ACHIEVEMENT_ICON_NAMES = Object.keys(ACHIEVEMENT_ICON_MAP);

export function AchievementIcon({
  iconName,
  className = 'w-5 h-5',
}: {
  iconName: string;
  className?: string;
}) {
  const IconComponent = ACHIEVEMENT_ICON_MAP[iconName] || Award;
  return <IconComponent className={className} aria-hidden="true" />;
}
