import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Database,
  History,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Search,
  Shield,
  SlidersHorizontal,
  Sun,
  User,
  UserCog,
} from 'lucide-react';
import type { AdminRole, AppNotification, NavSection } from '../types/lumad';
import { NotificationCenter } from './NotificationCenter';

interface TopNavbarProps {
  sectionTitle: string;
  onOpenMobileMenu: () => void;
  onOpenGlobalSearch?: () => void;
  resolvedRole: AdminRole;
  activeRole: AdminRole;
  onSwitchRolePreview?: (role: AdminRole) => void;
  onOpenPortability: () => void;
  onOpenAccount?: () => void;
  onNavigate: (section: NavSection) => void;
  userEmail?: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  notifications: AppNotification[];
  currentUserId: string | null;
  notificationsSyncNotice: string | null;
  onMarkNotificationRead: (notificationId: string) => void;
  onMarkAllNotificationsRead: () => void;
}

export function TopNavbar({
  sectionTitle,
  onOpenMobileMenu,
  onOpenGlobalSearch,
  resolvedRole,
  activeRole,
  onSwitchRolePreview,
  onOpenPortability,
  onOpenAccount,
  onNavigate,
  userEmail,
  onSignIn,
  onSignOut,
  isDark,
  onToggleTheme,
  notifications,
  currentUserId,
  notificationsSyncNotice,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
}: TopNavbarProps) {
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (
        e.key === 'ArrowDown' ||
        e.key === 'ArrowUp' ||
        e.key === 'Home' ||
        e.key === 'End'
      ) {
        const items = Array.from(
          menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []
        );
        if (items.length === 0) return;
        e.preventDefault();
        const currentIdx = items.findIndex((el) => el === document.activeElement);
        let nextIdx = 0;
        if (e.key === 'ArrowDown') {
          nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % items.length;
        } else if (e.key === 'ArrowUp') {
          nextIdx = currentIdx <= 0 ? items.length - 1 : currentIdx - 1;
        } else if (e.key === 'End') {
          nextIdx = items.length - 1;
        }
        items[nextIdx]?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [userMenuOpen]);

  const roleLabel =
    resolvedRole === 'admin' && activeRole === 'educator'
      ? 'Admin (Educator Preview)'
      : activeRole === 'admin'
        ? 'Administrator'
        : 'Educator';

  const initials = userEmail
    ? userEmail.split('@')[0].slice(0, 2).toUpperCase()
    : 'LL';

  return (
    <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-cream-border bg-cream-surface/95 px-4 py-3 backdrop-blur-xs sm:px-8">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text lg:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="hidden sm:inline-block h-2 w-2 rounded-full bg-gold-400 shadow-[0_0_8px_rgba(255,194,0,0.6)] shrink-0"
            aria-hidden="true"
          />
          <h1 className="font-display text-lg sm:text-xl font-bold text-cream-text truncate">
            {sectionTitle}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        {onOpenGlobalSearch && (
          <button
            type="button"
            onClick={onOpenGlobalSearch}
            title="Quick search (Ctrl+K)"
            aria-label="Open global quick search"
            className="brand-btn-secondary inline-flex h-9 items-center gap-2 rounded-[12px] px-2.5 sm:px-3 text-xs whitespace-nowrap"
          >
            <Search className="h-3.5 w-3.5 text-forest-600 dark:text-gold-400 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline text-cream-text2">Search...</span>
            <kbd className="hidden lg:inline rounded border border-cream-border bg-cream-tint/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-cream-text2">
              Ctrl K
            </kbd>
          </button>
        )}

        {/* Role Preview Switcher (Admins) */}
        {resolvedRole === 'admin' && onSwitchRolePreview && (
          <div
            className="hidden md:inline-flex items-center rounded-[12px] border border-cream-border bg-cream-tint/60 p-0.5"
            role="group"
            aria-label="Console role view"
          >
            {(['admin', 'educator'] as const).map((roleOption) => {
              const isSelected = activeRole === roleOption;
              return (
                <button
                  key={roleOption}
                  type="button"
                  onClick={() => onSwitchRolePreview(roleOption)}
                  className={`rounded-[10px] px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-forest-600 text-white shadow-xs dark:bg-gold-500 dark:text-forest-900'
                      : 'text-cream-text2 hover:text-cream-text'
                  }`}
                >
                  {roleOption === 'admin' ? 'Admin' : 'Educator'}
                </button>
              );
            })}
          </div>
        )}

        {/* Export & Import Data */}
        {activeRole === 'admin' && (
          <button
            type="button"
            onClick={onOpenPortability}
            title="Export & Import Data"
            aria-label="Export and Import Data"
            className="brand-btn-secondary hidden sm:inline-flex h-9 items-center gap-1.5 rounded-[12px] px-3 text-xs whitespace-nowrap"
          >
            <Database className="h-3.5 w-3.5 text-gold-700 dark:text-gold-400 shrink-0" aria-hidden="true" />
            <span className="hidden xl:inline">Export &amp; Import</span>
          </button>
        )}

        {/* Theme Toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label="Toggle color theme"
          className="brand-btn-secondary inline-flex h-9 w-9 items-center justify-center rounded-[12px] p-0"
        >
          {isDark ? (
            <Sun className="h-4 w-4 text-gold-400" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4 text-cream-text2" aria-hidden="true" />
          )}
        </button>

        {/* Notifications */}
        <NotificationCenter
          notifications={notifications}
          currentUserId={currentUserId}
          syncNotice={notificationsSyncNotice}
          onMarkRead={onMarkNotificationRead}
          onMarkAllRead={onMarkAllNotificationsRead}
          onNavigate={onNavigate}
        />

        {/* User Profile Dropdown or Sign In */}
        {userEmail ? (
          <div ref={menuRef} className="relative">
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setUserMenuOpen((prev) => !prev)}
              aria-expanded={userMenuOpen}
              aria-haspopup="menu"
              aria-label="Open account menu"
              className="brand-btn-secondary inline-flex h-9 items-center gap-2 rounded-[12px] pl-1.5 pr-2.5 text-xs"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-[8px] bg-gold-500 text-[11px] font-extrabold text-forest-900 shrink-0">
                {initials}
              </span>
              <span className="hidden xl:inline max-w-[140px] truncate font-bold text-cream-text">
                {userEmail}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-cream-text2 transition-transform ${
                  userMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {userMenuOpen && (
              <div
                role="menu"
                aria-label="Account menu"
                className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-[18px] border border-cream-border bg-cream-surface shadow-xl z-40 overflow-hidden"
              >
                <div className="border-b border-cream-border bg-cream-tint/60 px-4 py-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-gold-500 text-xs font-extrabold text-forest-900">
                      {initials}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-cream-text" title={userEmail}>
                        {userEmail}
                      </p>
                      <p className="inline-flex items-center gap-1 text-[11px] font-bold text-gold-700 dark:text-gold-400">
                        <Shield className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{roleLabel}</span>
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-1.5 space-y-1">
                  {/* Mobile Role Switcher */}
                  {resolvedRole === 'admin' && onSwitchRolePreview && (
                    <div className="md:hidden px-2 py-1.5 border-b border-cream-border/60 mb-1">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-cream-text3 mb-1.5">
                        Role Preview
                      </div>
                      <div className="grid grid-cols-2 gap-1 rounded-[10px] border border-cream-border bg-cream-tint/60 p-0.5">
                        {(['admin', 'educator'] as const).map((roleOption) => {
                          const isSelected = activeRole === roleOption;
                          return (
                            <button
                              key={roleOption}
                              type="button"
                              onClick={() => {
                                onSwitchRolePreview(roleOption);
                                setUserMenuOpen(false);
                              }}
                              className={`rounded-[8px] px-2 py-1 text-xs font-bold transition-colors ${
                                isSelected
                                  ? 'bg-forest-600 text-white dark:bg-gold-500 dark:text-forest-900'
                                  : 'text-cream-text2 hover:text-cream-text'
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
                      role="menuitem"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onOpenPortability();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-xs font-bold text-cream-text hover:bg-gold-50 sm:hidden"
                    >
                      <Database className="h-4 w-4 text-gold-700 dark:text-gold-400 shrink-0" aria-hidden="true" />
                      <span>Export &amp; Import Data</span>
                    </button>
                  )}

                  {onOpenAccount && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onOpenAccount();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-xs font-bold text-cream-text hover:bg-gold-50"
                    >
                      <UserCog className="h-4 w-4 text-forest-600 dark:text-gold-400 shrink-0" aria-hidden="true" />
                      <span>Account &amp; Security</span>
                    </button>
                  )}

                  {activeRole === 'admin' && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setUserMenuOpen(false);
                          onNavigate('system_settings');
                        }}
                        className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-xs font-bold text-cream-text hover:bg-gold-50"
                      >
                        <SlidersHorizontal className="h-4 w-4 text-forest-600 dark:text-gold-400 shrink-0" aria-hidden="true" />
                        <span>System Settings</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setUserMenuOpen(false);
                          onNavigate('audit_logs');
                        }}
                        className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-xs font-bold text-cream-text hover:bg-gold-50"
                      >
                        <History className="h-4 w-4 text-forest-600 dark:text-gold-400 shrink-0" aria-hidden="true" />
                        <span>Audit Log</span>
                      </button>
                    </>
                  )}

                  <div className="my-1 border-t border-cream-border/60" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onSignOut();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-xs font-bold text-semantic-red-dark hover:bg-semantic-red/10"
                  >
                    <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Sign out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="brand-btn-gold inline-flex h-9 items-center gap-1.5 rounded-[12px] px-3 text-xs whitespace-nowrap"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            <User className="sr-only" aria-hidden="true" />
            <span>Sign in</span>
          </button>
        )}
      </div>
    </header>
  );
}
