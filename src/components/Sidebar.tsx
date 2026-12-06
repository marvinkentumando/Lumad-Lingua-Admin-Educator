import { useEffect, useState } from 'react';
import {
  BookA,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Database,
  GraduationCap,
  History,
  Layers,
  LayoutDashboard,
  ListChecks,
  LogIn,
  LogOut,
  Mic,
  SlidersHorizontal,
  Smile,
  TrendingUp,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import type { AdminRole, LumadDatabase, NavSection } from '../types/lumad';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  db: LumadDatabase;
  resolvedRole: AdminRole;
  activeRole: AdminRole;
  onSwitchRolePreview?: (role: AdminRole) => void;
  onOpenPortability: () => void;
  onOpenAccount?: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  userEmail?: string | null;
  totalUsersCount?: number;
  userRoles?: Record<string, AdminRole>;
  onSignIn: () => void;
  onSignOut: () => void;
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
  resolvedRole,
  activeRole,
  onSwitchRolePreview,
  onOpenPortability,
  onOpenAccount,
  mobileOpen,
  onCloseMobile,
  userEmail,
  totalUsersCount,
  userRoles,
  onSignIn,
  onSignOut,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState(false);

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
                id: 'system_settings',
                label: 'System Settings',
                icon: SlidersHorizontal,
              },
              {
                id: 'sentiment_dashboard',
                label: 'Sentiment Dashboard',
                icon: Smile,
              },
              {
                id: 'audit_logs',
                label: 'Audit Log',
                icon: History,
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

  const roleLabel =
    resolvedRole === 'admin' && activeRole === 'educator'
      ? 'Admin (Educator Preview)'
      : activeRole === 'admin'
        ? 'Administrator'
        : 'Educator';

  const navContent = (
    <div className="flex h-full flex-col border-r border-forest-600 bg-forest-700 text-forest-50 select-none">
      <div className={`flex items-center border-b border-forest-500/70 px-4 py-4 ${collapsed ? 'justify-center' : 'justify-between'}`}>
        {!collapsed && (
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

        {collapsed && (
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
            onClick={() => setCollapsed(!collapsed)}
            className="hidden lg:flex rounded-[12px] p-1.5 text-forest-100 hover:bg-forest-500 hover:text-gold-50 transition-colors"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-[12px] p-1.5 text-forest-100 hover:bg-forest-500 hover:text-gold-50 lg:hidden"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <nav
        className="flex-1 space-y-6 overflow-y-auto px-3.5 py-5 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
        aria-label="Primary navigation"
      >
        {groups.map((group) => (
          <div key={group.label}>
            {!collapsed && (
              <div className="px-3 text-[11px] font-extrabold uppercase tracking-[1.2px] text-forest-200 truncate">
                {group.label}
              </div>
            )}
            <ul className={`mt-2 space-y-1.5 ${collapsed ? 'flex flex-col items-center' : ''}`}>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <li key={item.id} className={collapsed ? 'w-full flex justify-center' : ''}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSection(item.id);
                        onCloseMobile();
                      }}
                      title={collapsed ? item.label : undefined}
                      className={`flex items-center rounded-[16px] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 ${
                        collapsed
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
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </span>
                      {!collapsed && typeof item.count === 'number' && (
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

      <div className="space-y-3 border-t border-forest-500/70 bg-forest-600/60 p-3.5">
        {resolvedRole === 'admin' && onSwitchRolePreview && !collapsed && (
          <div className="rounded-[16px] border border-forest-400/60 bg-forest-700/80 p-1">
            <div className="grid grid-cols-2 gap-1">
              {(['admin', 'educator'] as const).map((roleOption) => {
                const isSelected = activeRole === roleOption;
                return (
                  <button
                    key={roleOption}
                    type="button"
                    onClick={() => onSwitchRolePreview(roleOption)}
                    className={`rounded-[12px] px-2.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-gold-500 text-forest-900 shadow-[0_2px_0_0_#B88500]'
                        : 'text-forest-100 hover:bg-forest-500/70 hover:text-gold-100'
                    }`}
                  >
                    {roleOption === 'admin' ? 'Admin' : 'Educator'}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeRole === 'admin' && (
          <button
            type="button"
            onClick={() => {
              onOpenPortability();
              onCloseMobile();
            }}
            title={collapsed ? 'Export & Import Data' : undefined}
            className={`flex items-center rounded-[16px] border border-forest-400/70 bg-forest-500 font-bold text-gold-50 shadow-[0_2px_0_0_#061209] transition-all hover:bg-forest-400 active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 whitespace-nowrap ${
              collapsed ? 'justify-center p-3 text-xs' : 'w-full gap-2.5 px-3.5 py-2.5 text-sm'
            }`}
          >
            <Database className="h-4 w-4 shrink-0 text-gold-400" aria-hidden="true" />
            {!collapsed && <span>Export &amp; Import Data</span>}
          </button>
        )}

        {userEmail ? (
          <div className={`space-y-2.5 ${collapsed ? 'flex flex-col items-center' : 'px-1 pt-0.5'}`}>
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-forest-50" title={userEmail}>
                  {userEmail}
                </div>
                <div className="text-[11px] font-medium text-gold-300">{roleLabel}</div>
              </div>
            )}
            <div className={`flex items-center gap-2 ${collapsed ? 'w-full flex-col' : ''}`}>
              {onOpenAccount && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenAccount();
                    onCloseMobile();
                  }}
                  title={collapsed ? `Account (${userEmail})` : undefined}
                  aria-label="Open account and security settings"
                  className={`inline-flex items-center justify-center gap-1.5 rounded-[12px] border border-forest-400/60 bg-forest-500/70 font-bold text-forest-50 hover:bg-forest-400 whitespace-nowrap ${
                    collapsed ? 'w-full p-2.5 text-xs' : 'flex-1 px-2.5 py-1.5 text-xs'
                  }`}
                >
                  <UserCog className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {!collapsed && <span>Account</span>}
                </button>
              )}
              <button
                type="button"
                onClick={onSignOut}
                title={collapsed ? 'Sign out' : undefined}
                className={`inline-flex items-center justify-center gap-1.5 rounded-[12px] border border-forest-400/60 bg-forest-500/70 font-bold text-forest-50 hover:bg-forest-400 whitespace-nowrap ${
                  collapsed ? 'w-full p-2.5 text-xs' : 'flex-1 px-2.5 py-1.5 text-xs'
                }`}
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {!collapsed && <span>Sign out</span>}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            title={collapsed ? 'Sign in' : undefined}
            className={`brand-btn-gold flex items-center justify-center gap-2 text-xs whitespace-nowrap ${
              collapsed ? 'w-full p-3' : 'w-full px-3 py-2.5'
            }`}
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            {!collapsed && <span>Sign in</span>}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden shrink-0 lg:block lg:sticky lg:top-0 lg:h-screen transition-all duration-300 ${
          collapsed ? 'lg:w-20' : 'lg:w-64'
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
