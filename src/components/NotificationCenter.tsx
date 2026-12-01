import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  CheckCheck,
  Mail,
  MailOpen,
  ShieldCheck,
  SlidersHorizontal,
  Smile,
  Users,
} from 'lucide-react';
import type { AppNotification, NavSection, NotificationCategory } from '../types/lumad';

interface NotificationCenterProps {
  notifications: AppNotification[];
  currentUserId?: string | null;
  syncNotice?: string | null;
  onMarkRead: (notificationId: string) => void;
  onMarkUnread?: (notificationId: string) => void;
  onMarkAllRead: () => void;
  onNavigate?: (section: NavSection) => void;
}

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(iso).toLocaleDateString();
}

function getCategoryIcon(category: NotificationCategory) {
  switch (category) {
    case 'curriculum':
      return <BookOpen className="h-3.5 w-3.5 text-forest-600" aria-hidden="true" />;
    case 'users':
      return <Users className="h-3.5 w-3.5 text-gold-700" aria-hidden="true" />;
    case 'security':
      return <ShieldCheck className="h-3.5 w-3.5 text-semantic-red-dark" aria-hidden="true" />;
    case 'sentiment':
      return <Smile className="h-3.5 w-3.5 text-forest-700" aria-hidden="true" />;
    case 'system':
    default:
      return <SlidersHorizontal className="h-3.5 w-3.5 text-cream-text2" aria-hidden="true" />;
  }
}

export function NotificationCenter({
  notifications,
  currentUserId,
  syncNotice,
  onMarkRead,
  onMarkUnread,
  onMarkAllRead,
  onNavigate,
}: NotificationCenterProps) {
  const [open, setOpen] = useState(false);
  const [filterTab, setFilterTab] = useState<'all' | 'unread'>('all');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const unreadCount = useMemo(() => {
    if (!currentUserId) return notifications.length;
    return notifications.filter((n) => !n.readBy.includes(currentUserId)).length;
  }, [notifications, currentUserId]);

  const visibleNotifications = useMemo(() => {
    if (filterTab === 'all') return notifications;
    if (!currentUserId) return notifications;
    return notifications.filter((n) => !n.readBy.includes(currentUserId));
  }, [notifications, filterTab, currentUserId]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        className="brand-btn-secondary relative inline-flex items-center justify-center rounded-[12px] p-2 text-cream-text hover:bg-gold-50"
      >
        <Bell className="h-4 w-4 text-forest-600" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-[8px] bg-terracotta px-1 font-mono text-[10px] font-extrabold text-white shadow-xs">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications panel"
          className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] sm:w-96 rounded-[18px] border border-cream-border bg-cream-surface shadow-xl z-40 overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-cream-border bg-cream-tint/60 px-4 py-3">
            <div>
              <h3 className="font-display text-sm font-bold text-cream-text">Notifications</h3>
              <p className="text-[11px] font-medium text-cream-text2">
                {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-[10px] border border-cream-border bg-cream-surface p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setFilterTab('all')}
                  className={`rounded-[8px] px-2 py-0.5 transition-colors ${
                    filterTab === 'all'
                      ? 'bg-forest-600 text-white'
                      : 'text-cream-text2 hover:text-cream-text'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setFilterTab('unread')}
                  className={`rounded-[8px] px-2 py-0.5 transition-colors ${
                    filterTab === 'unread'
                      ? 'bg-forest-600 text-white'
                      : 'text-cream-text2 hover:text-cream-text'
                  }`}
                >
                  Unread
                </button>
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="inline-flex items-center gap-1 rounded-[10px] px-2 py-1 text-[11px] font-bold text-forest-700 hover:bg-forest-500/10"
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Mark all</span>
                </button>
              )}
            </div>
          </div>

          {syncNotice && (
            <div className="border-b border-gold-300/60 bg-gold-50 px-4 py-2 text-[11px] font-medium text-gold-900">
              {syncNotice}
            </div>
          )}

          <div className="max-h-96 overflow-y-auto divide-y divide-cream-border/60">
            {visibleNotifications.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-cream-text2">
                {filterTab === 'unread'
                  ? 'No unread notifications right now.'
                  : 'No notifications yet. Activity alerts for curriculum edits, user roles, and security actions appear here.'}
              </div>
            ) : (
              visibleNotifications.map((item) => {
                const isUnread = currentUserId ? !item.readBy.includes(currentUserId) : true;
                return (
                  <div
                    key={item.id}
                    className={`flex items-start gap-2.5 px-4 py-3 transition-colors hover:bg-gold-50/70 ${
                      isUnread ? 'bg-gold-50/40' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isUnread) {
                          onMarkRead(item.id);
                        }
                        if (item.targetSection && onNavigate) {
                          onNavigate(item.targetSection);
                          setOpen(false);
                        }
                      }}
                      className="flex min-w-0 flex-1 items-start gap-3 text-left"
                    >
                      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border border-cream-border bg-cream-tint">
                        {getCategoryIcon(item.category)}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold text-cream-text">
                            {item.title}
                          </span>
                          <span className="shrink-0 text-[10px] font-semibold text-cream-text3">
                            {formatRelativeTime(item.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs leading-snug text-cream-text2">{item.message}</p>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {item.actorEmail && (
                            <span className="truncate text-[10px] font-medium text-cream-text3">
                              By {item.actorEmail}
                            </span>
                          )}
                          {item.source === 'cron' && (
                            <span className="rounded bg-forest-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-forest-700">
                              Scheduled
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 flex-col items-end gap-1.5 pt-0.5">
                      {isUnread && (
                        <span
                          className="h-2 w-2 rounded-full bg-terracotta"
                          aria-label="Unread"
                        />
                      )}
                      {isUnread ? (
                        <button
                          type="button"
                          onClick={() => onMarkRead(item.id)}
                          title="Mark as read"
                          aria-label={`Mark "${item.title}" as read`}
                          className="rounded-[8px] p-1 text-cream-text3 hover:bg-forest-500/10 hover:text-forest-700"
                        >
                          <MailOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : (
                        onMarkUnread && (
                          <button
                            type="button"
                            onClick={() => onMarkUnread(item.id)}
                            title="Mark as unread"
                            aria-label={`Mark "${item.title}" as unread`}
                            className="rounded-[8px] p-1 text-cream-text3 hover:bg-gold-500/15 hover:text-gold-800"
                          >
                            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
