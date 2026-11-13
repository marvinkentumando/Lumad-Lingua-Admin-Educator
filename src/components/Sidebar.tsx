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
  Users,
  X,
} from 'lucide-react';
import type { LumadDatabase, NavSection } from '../types/lumad';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  db: LumadDatabase;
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
    {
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
    },
  ];

  const navContent = (
    <div className="flex h-full flex-col border-r border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <svg
            viewBox="0 0 32 32"
            className="h-8 w-8 shrink-0 text-emerald-700"
            fill="none"
            aria-hidden="true"
          >
            <rect width="32" height="32" rx="6" fill="currentColor" fillOpacity="0.1" />
            <path
              d="M16 6L24 16L16 26L8 16L16 6Z"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinejoin="round"
            />
            <path
              d="M16 11L20.5 16L16 21L11.5 16L16 11Z"
              fill="currentColor"
            />
          </svg>
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap truncate">
            Lumad Lingua
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Primary navigation">
        {groups.map((group) => (
          <div key={group.label}>
            <div className="px-3 text-xs font-medium text-slate-400">{group.label}</div>
            <ul className="mt-2 space-y-1">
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
                      className={`flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 ${
                        active
                          ? 'bg-emerald-50 text-emerald-800'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 whitespace-nowrap truncate">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-700' : 'text-slate-400'}`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && (
                        <span
                          className={`font-mono text-xs tabular-nums ${
                            active ? 'text-emerald-700' : 'text-slate-400'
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

      <div className="space-y-2 border-t border-slate-200 p-3">
        <button
          type="button"
          onClick={() => {
            onOpenPortability();
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 whitespace-nowrap"
        >
          <Database className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <span>Export &amp; Import Data</span>
        </button>

        {userEmail ? (
          <div className="flex items-center justify-between gap-2 px-1 pt-1">
            <span className="truncate text-xs text-slate-500" title={userEmail}>
              {userEmail}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            <LogIn className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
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
          <div className="fixed inset-0 bg-slate-900/40" onClick={onCloseMobile} aria-hidden="true" />
          <aside className="relative z-10 w-64 max-w-[80vw]">{navContent}</aside>
        </div>
      )}
    </>
  );
}
