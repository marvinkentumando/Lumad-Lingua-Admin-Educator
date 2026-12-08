import { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookA,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  GraduationCap,
  History,
  Layers,
  LayoutDashboard,
  ListChecks,
  Mic,
  SlidersHorizontal,
  Smile,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { AdminRole, LumadDatabase, NavSection } from '../types/lumad';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  db: LumadDatabase;
  activeRole: AdminRole;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  totalUsersCount?: number;
  userRoles?: Record<string, AdminRole>;
}

interface NavGroup {
  label: string;
  items: {
    id: NavSection;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }[];
}

export function Sidebar({
  activeSection,
  onSelectSection,
  db,
  activeRole,
  mobileOpen,
  onCloseMobile,
  totalUsersCount,
  userRoles,
}: SidebarProps) {
  const [pinnedExpanded, setPinnedExpanded] = useState(false);
  const [hovered, setHovered] = useState(false);
  const isCollapsed = !(pinnedExpanded || hovered) && !mobileOpen;

  const activeEducatorClassrooms = db.classrooms.filter((c) => c.status !== 'archived');
  const activeEducatorLearnerIds = new Set(
    activeEducatorClassrooms
      .flatMap((c) => c.studentIds)
      .filter((id) => {
        const r = userRoles?.[id];
        return !r || r === 'learner';
      })
  );
  const activeEducatorLearnersCount = db.users.filter((u) =>
    activeEducatorLearnerIds.has(u.userId)
  ).length;

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mobileOpen, onCloseMobile]);

  const groups: NavGroup[] =
    activeRole === 'admin'
      ? [
          {
            label: 'Console',
            items: [
              { id: 'overview', label: 'Overview', icon: LayoutDashboard },
              { id: 'analytics_dashboard', label: 'Analytics & Mastery', icon: TrendingUp },
            ],
          },
          {
            label: 'Curriculum',
            items: [
              {
                id: 'learning_units',
                label: 'Learning Units',
                icon: Layers,
                count: db.learning_units.length,
              },
              {
                id: 'lessons',
                label: 'Lessons',
                icon: BookOpen,
                count: db.lessons.length,
              },
              {
                id: 'learning_activities',
                label: 'Activities',
                icon: ListChecks,
                count: db.learning_activities.length,
              },
            ],
          },
          {
            label: 'Language & Audio',
            items: [
              {
                id: 'vocabulary',
                label: 'Vocabulary',
                icon: BookA,
                count: db.vocabulary.length,
              },
              {
                id: 'audio_recordings',
                label: 'Audio Recordings',
                icon: Mic,
              },
            ],
          },
          {
            label: 'Learners & Teaching',
            items: [
              {
                id: 'classrooms',
                label: 'Classrooms',
                icon: GraduationCap,
                count: db.classrooms.length,
              },
              {
                id: 'users',
                label: 'User Management',
                icon: Users,
                count: totalUsersCount ?? db.users.length,
              },
            ],
          },
          {
            label: 'System',
            items: [
              {
                id: 'pronunciation_evaluation',
                label: 'Pronunciation Eval',
                icon: BarChart3,
              },
              {
                id: 'sentiment_dashboard',
                label: 'Sentiment Analytics',
                icon: Smile,
              },
              {
                id: 'sentiment_logs',
                label: 'Sentiment Logs & Feed',
                icon: Activity,
              },
            ],
          },
        ]
      : [
          {
            label: 'Teaching',
            items: [
              { id: 'overview', label: 'Overview', icon: LayoutDashboard },
              { id: 'analytics_dashboard', label: 'Analytics & Mastery', icon: TrendingUp },
              {
                id: 'classrooms',
                label: 'My Classrooms',
                icon: GraduationCap,
                count: activeEducatorClassrooms.length,
              },
              {
                id: 'learners',
                label: 'My Learners',
                icon: UserCheck,
                count: activeEducatorLearnersCount,
              },
            ],
          },
          {
            label: 'Curriculum Reference',
            items: [
              {
                id: 'learning_units',
                label: 'Learning Units',
                icon: Layers,
                count: db.learning_units.length,
              },
              {
                id: 'lessons',
                label: 'Lessons',
                icon: BookOpen,
                count: db.lessons.length,
              },
              {
                id: 'learning_activities',
                label: 'Activities',
                icon: ListChecks,
                count: db.learning_activities.length,
              },
              {
                id: 'vocabulary',
                label: 'Mansaka Dictionary',
                icon: BookA,
                count: db.vocabulary.length,
              },
              {
                id: 'audio_recordings',
                label: 'Audio Recordings',
                icon: Mic,
              },
            ],
          },
        ];

  const navContent = (
    <div className="flex h-full flex-col border-r border-forest-600 bg-forest-700 text-forest-50 select-none">
      <div
        className={`flex items-center border-b border-forest-500/70 ${
          isCollapsed ? 'flex-col gap-2 px-2 py-3.5' : 'justify-between px-4 py-4'
        }`}
      >
        {!isCollapsed && (
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/Untitled_Design__4__64ed2115.png"
              alt="Lumad Lingua Logo"
              className="h-9 w-9 shrink-0 rounded-[10px] object-cover"
            />
            <span className="font-display text-lg font-bold tracking-tight text-gold-50 whitespace-nowrap truncate">
              Lumad Lingua
            </span>
          </div>
        )}

        {isCollapsed && (
          <div title="Lumad Lingua">
            <img
              src="/assets/aistudio/Untitled_Design__4__64ed2115.png"
              alt="Lumad Lingua Logo"
              className="h-8 w-8 shrink-0 rounded-[8px] object-cover"
            />
          </div>
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPinnedExpanded((prev) => !prev)}
            aria-expanded={!isCollapsed}
            aria-label={pinnedExpanded ? 'Collapse navigation sidebar' : 'Pin sidebar expanded'}
            title={pinnedExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
            className="hidden lg:inline-flex rounded-[10px] p-1.5 text-forest-100 hover:bg-forest-500 hover:text-gold-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500"
          >
            {pinnedExpanded ? (
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-[12px] p-1.5 text-forest-100 hover:bg-forest-500 hover:text-gold-50 lg:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <nav
        className="flex-1 space-y-3 overflow-y-auto px-3.5 py-4 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
        aria-label="Primary navigation"
      >
        {groups.map((group, groupIdx) => (
          <div
            key={group.label}
            className={groupIdx > 0 ? 'border-t border-forest-500/45 pt-3' : ''}
          >
            {!isCollapsed && (
              <div className="px-3 pb-1.5 text-[10px] font-extrabold uppercase tracking-[0.9px] text-forest-100/75">
                {group.label}
              </div>
            )}
            <ul className={`space-y-1.5 ${isCollapsed ? 'flex flex-col items-center' : ''}`}>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <li key={item.id} className={isCollapsed ? 'w-full flex justify-center' : ''}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSection(item.id);
                        onCloseMobile();
                      }}
                      title={isCollapsed ? item.label : undefined}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      className={`flex items-center rounded-[16px] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 ${
                        isCollapsed
                          ? `justify-center p-3 ${
                              active
                                ? 'bg-gold-500 text-forest-900 font-bold shadow-[0_3px_0_0_#B88500]'
                                : 'text-forest-50/90 font-semibold hover:bg-forest-500/80 hover:text-gold-100'
                            }`
                          : `w-full justify-between gap-2 px-3.5 py-2.5 text-sm ${
                              active
                                ? 'bg-gold-500 text-forest-900 font-bold shadow-[0_3px_0_0_#B88500]'
                                : 'text-forest-50/90 font-semibold hover:bg-forest-500/80 hover:text-gold-100'
                            }`
                      }`}
                    >
                      <span className="flex items-center gap-2.5 whitespace-nowrap truncate">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-forest-900' : 'text-forest-200'
                          }`}
                          aria-hidden="true"
                        />
                        {!isCollapsed && <span className="truncate">{item.label}</span>}
                      </span>
                      {!isCollapsed && typeof item.count === 'number' && (
                        <span
                          className={`font-mono text-xs tabular-nums ${
                            active ? 'text-forest-900 font-bold' : 'text-forest-200'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );

  return (
    <>
      <aside
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className={`hidden shrink-0 lg:block lg:sticky lg:top-0 lg:h-screen transition-all duration-300 ${
          isCollapsed ? 'lg:w-20' : 'lg:w-64'
        }`}
      >
        {navContent}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-forest-900/60" onClick={onCloseMobile} aria-hidden="true" />
          <aside className="relative z-10 w-64 max-w-[80vw]">{navContent}</aside>
        </div>
      )}
    </>
  );
}
