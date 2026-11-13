import {
  Award,
  BarChart3,
  BookA,
  BookOpen,
  Database,
  Layers,
  LayoutDashboard,
  ListChecks,
  LogIn,
  LogOut,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import type { AdminRole, LumadDatabase, NavSection } from '../types/lumad';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  db: LumadDatabase;
  adminRole: AdminRole;
  onOpenPortability: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  userEmail?: string | null;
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
  adminRole,
  onOpenPortability,
  mobileOpen,
  onCloseMobile,
  userEmail,
  onSignIn,
  onSignOut,
}: SidebarProps) {
  const groups: NavGroup[] = [
    {
      label: 'Console',
      items: [{ id: 'overview', label: 'Overview', icon: LayoutDashboard }],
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
      label: 'Language & Rewards',
      items: [
        {
          id: 'vocabulary',
          label: 'Vocabulary',
          icon: BookA,
          count: db.vocabulary.length,
        },
        {
          id: 'achievements',
          label: 'Achievements',
          icon: Award,
          count: db.achievements.length,
        },
      ],
    },
  ];

  if (adminRole === 'superAdmin') {
    groups.push({
      label: 'Learners',
      items: [
        {
          id: 'users',
          label: 'Learner Accounts',
          icon: Users,
          count: db.users.length,
        },
        {
          id: 'user_progress',
          label: 'Progress & Mastery',
          icon: BarChart3,
          count: db.user_progress.length,
        },
      ],
    });
  }

  groups.push({
    label: 'System',
    items: [
      {
        id: 'system_settings',
        label: 'Algorithm Settings',
        icon: SlidersHorizontal,
      },
    ],
  });

  const navContent = (
    <div className="flex h-full flex-col border-r border-forest-600 bg-forest-700 text-forest-50">
      <div className="flex items-center justify-between border-b border-forest-500/70 px-5 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <svg
            viewBox="0 0 32 32"
            className="h-9 w-9 shrink-0 text-gold-500"
            fill="none"
            aria-hidden="true"
          >
            <rect width="32" height="32" rx="10" fill="#1E3A22" stroke="#FFC200" strokeOpacity="0.35" />
            <path
              d="M16 6L24 16L16 26L8 16L16 6Z"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinejoin="round"
            />
            <path d="M16 11L20.5 16L16 21L11.5 16L16 11Z" fill="currentColor" />
          </svg>
          <span className="font-display text-lg font-bold tracking-tight text-gold-50 whitespace-nowrap truncate">
            Lumad Lingua
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-[12px] p-1.5 text-forest-100 hover:bg-forest-500 hover:text-gold-50 lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3.5 py-5" aria-label="Primary navigation">
        {groups.map((group) => (
          <div key={group.label}>
            <div className="px-3 text-[11px] font-extrabold uppercase tracking-[1.2px] text-forest-200">
              {group.label}
            </div>
            <ul className="mt-2 space-y-1.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSection(item.id);
                        onCloseMobile();
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-[16px] px-3.5 py-2.5 text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 ${
                        active
                          ? 'bg-gold-500 text-forest-900 font-bold shadow-[0_3px_0_0_#B88500]'
                          : 'text-forest-50/90 font-semibold hover:bg-forest-500/80 hover:text-gold-100'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 whitespace-nowrap truncate">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-forest-900' : 'text-forest-200'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && (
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
        <button
          type="button"
          onClick={() => {
            onOpenPortability();
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-[16px] border border-forest-400/70 bg-forest-500 px-3.5 py-2.5 text-sm font-bold text-gold-50 shadow-[0_2px_0_0_#061209] transition-all hover:bg-forest-400 active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 whitespace-nowrap"
        >
          <Database className="h-4 w-4 shrink-0 text-gold-400" aria-hidden="true" />
          <span>Export &amp; Import Data</span>
        </button>

        {userEmail ? (
          <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-forest-50" title={userEmail}>
                {userEmail}
              </div>
              <div className="text-[11px] font-medium text-gold-300">
                {adminRole === 'superAdmin' ? 'Super Admin' : 'Content Admin'}
              </div>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex shrink-0 items-center gap-1 rounded-[12px] border border-forest-400/60 bg-forest-500/70 px-2.5 py-1.5 text-xs font-bold text-forest-50 hover:bg-forest-400 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="brand-btn-gold flex w-full items-center justify-center gap-2 px-3 py-2.5 text-xs whitespace-nowrap"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign in with Google</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-64 shrink-0 lg:block">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-forest-900/60" onClick={onCloseMobile} aria-hidden="true" />
          <aside className="relative z-10 w-64 max-w-[80vw]">{navContent}</aside>
        </div>
      )}
    </>
  );
}

