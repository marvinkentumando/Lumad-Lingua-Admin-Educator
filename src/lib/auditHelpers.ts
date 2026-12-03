import type { AuditActionType, AuditLogEntry } from '../types/lumad';

export const AUDIT_ACTION_LABELS: Record<AuditActionType, string> = {
  create: 'Create',
  update: 'Update',
  delete: 'Delete',
  role_change: 'Role Change',
  bulk_import: 'Bulk Import',
  bulk_delete: 'Bulk Delete',
  settings_update: 'Settings Update',
  seed_reset: 'Seed / Reset',
  auth_action: 'Auth & Security',
  login: 'Sign In',
  logout: 'Sign Out',
  register: 'Registration',
  sentiment_action: 'Sentiment Analysis',
};

export function getAuditActionBadgeClasses(action: AuditActionType): string {
  switch (action) {
    case 'create':
    case 'bulk_import':
    case 'register':
      return 'bg-semantic-green/12 text-semantic-green-dark border-semantic-green/30';
    case 'delete':
    case 'bulk_delete':
      return 'bg-semantic-red/12 text-semantic-red-dark border-semantic-red/30';
    case 'role_change':
    case 'auth_action':
    case 'login':
    case 'logout':
      return 'bg-gold-500/15 text-gold-900 border-gold-400/50';
    case 'settings_update':
    case 'seed_reset':
    case 'sentiment_action':
      return 'bg-forest-500/12 text-forest-800 border-forest-400/40';
    case 'update':
    default:
      return 'bg-cream-tint text-cream-text border-cream-border';
  }
}

export function getRecentAuditLogs(logs: AuditLogEntry[], maxCount = 5): AuditLogEntry[] {
  if (!Array.isArray(logs) || logs.length === 0 || maxCount <= 0) {
    return [];
  }
  return [...logs]
    .sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return (Number.isFinite(timeB) ? timeB : 0) - (Number.isFinite(timeA) ? timeA : 0);
    })
    .slice(0, maxCount);
}
