import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  ChevronDown,
  ChevronRight,
  Download,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AdminRole, AuditActionType, AuditLogEntry } from '../types/lumad';
import { AUDIT_ACTION_LABELS, getAuditActionBadgeClasses } from '../lib/auditHelpers';
import { toCsvRow } from '../lib/csvExport';
import { purgeAuditLogsOlderThan } from '../lib/firestoreService';
import { TableRowsSkeleton } from './SkeletonLoaders';

interface AuditLogsViewProps {
  logs: AuditLogEntry[];
  loading: boolean;
  syncError?: string | null;
  hasMore?: boolean;
  loadingMore?: boolean;
  onRefresh: () => void;
  onLoadMore?: () => void;
  onNotify?: (message: string) => void;
}

export function AuditLogsView({
  logs,
  loading,
  syncError,
  hasMore = false,
  loadingMore = false,
  onRefresh,
  onLoadMore,
  onNotify,
}: AuditLogsViewProps) {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<'all' | AuditActionType>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | AdminRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [archiveModalOpen, setArchiveModalOpen] = useState(false);
  const [retentionDays, setRetentionDays] = useState<'30' | '60' | '90'>('60');
  const [pruning, setPruning] = useState(false);

  const cutoffIso = useMemo(() => {
    const days = parseInt(retentionDays, 10);
    return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  }, [retentionDays]);

  const candidateLogs = useMemo(() => {
    return logs.filter((l) => l.createdAt < cutoffIso);
  }, [logs, cutoffIso]);

  const handleExecuteArchiveAndPrune = async () => {
    setPruning(true);
    try {
      const result = await purgeAuditLogsOlderThan(cutoffIso);
      const archiveData = result.purgedLogs.length > 0 ? result.purgedLogs : candidateLogs;
      if (archiveData.length > 0) {
        const blob = new Blob([JSON.stringify(archiveData, null, 2)], {
          type: 'application/json',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `audit-archive-${retentionDays}days-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
      }
      onNotify?.(
        result.deletedCount > 0
          ? `Successfully archived and pruned ${result.deletedCount} audit log entries.`
          : 'No audit logs older than the chosen retention period were found.'
      );
      setArchiveModalOpen(false);
      onRefresh();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Failed to prune audit logs.');
    } finally {
      setPruning(false);
    }
  };

  const stats = useMemo(() => {
    let curriculum = 0;
    let security = 0;
    let bulk = 0;
    for (const log of logs) {
      if (
        log.collection === 'learning_units' ||
        log.collection === 'lessons' ||
        log.collection === 'learning_activities' ||
        log.collection === 'vocabulary' ||
        log.collection === 'achievements'
      ) {
        curriculum += 1;
      }
      if (
        log.action === 'role_change' ||
        log.action === 'auth_action' ||
        log.action === 'login' ||
        log.action === 'logout' ||
        log.action === 'register' ||
        log.action === 'settings_update'
      ) {
        security += 1;
      }
      if (log.action === 'bulk_import' || log.action === 'bulk_delete' || log.action === 'seed_reset') {
        bulk += 1;
      }
    }
    return { total: logs.length, curriculum, security, bulk };
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;
    return logs.filter((entry) => {
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (roleFilter !== 'all' && entry.actorRole !== roleFilter) return false;
      const entryStatus = entry.status ?? 'success';
      if (statusFilter !== 'all' && entryStatus !== statusFilter) return false;
      if (fromMs !== null || toMs !== null) {
        const entryMs = new Date(entry.createdAt).getTime();
        if (Number.isNaN(entryMs)) return false;
        if (fromMs !== null && entryMs < fromMs) return false;
        if (toMs !== null && entryMs > toMs) return false;
      }
      if (!q) return true;
      return (
        entry.summary.toLowerCase().includes(q) ||
        (entry.actorName ?? '').toLowerCase().includes(q) ||
        entry.actorEmail.toLowerCase().includes(q) ||
        entry.actorUid.toLowerCase().includes(q) ||
        entry.collection.toLowerCase().includes(q) ||
        (entry.targetId ?? '').toLowerCase().includes(q)
      );
    });
  }, [logs, actionFilter, roleFilter, statusFilter, dateFrom, dateTo, search]);

  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 25;

  useEffect(() => {
    setCurrentPage(1);
  }, [search, actionFilter, roleFilter, statusFilter, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
  const paginatedLogs = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredLogs.slice(start, start + pageSize);
  }, [filteredLogs, currentPage, pageSize]);

  const handleExportCsv = () => {
    const headers = [
      'Timestamp',
      'Action',
      'Status',
      'Module / Collection',
      'Target ID',
      'Actor Name',
      'Actor Email',
      'Actor UID',
      'Actor Role',
      'Summary',
    ];
    const lines = [
      headers.join(','),
      ...filteredLogs.map((l) =>
        toCsvRow([
          l.createdAt,
          AUDIT_ACTION_LABELS[l.action],
          l.status ?? 'success',
          l.collection,
          l.targetId ?? '',
          l.actorName ?? '',
          l.actorEmail,
          l.actorUid,
          l.actorRole,
          l.summary,
        ])
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lumad-lingua-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${filteredLogs.length} audit log entries to CSV.`);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="brand-card p-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">
              Recent Events
            </span>
            <p className="mt-1 font-display text-2xl font-bold text-cream-text tabular-nums">
              {stats.total}
            </p>
          </div>
          <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-forest-500/12 text-forest-700">
            <Activity className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>

        <div className="brand-card p-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">
              Curriculum Actions
            </span>
            <p className="mt-1 font-display text-2xl font-bold text-forest-700 tabular-nums">
              {stats.curriculum}
            </p>
          </div>
          <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-semantic-green/12 text-semantic-green-dark">
            <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>

        <div className="brand-card p-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">
              Roles &amp; Security
            </span>
            <p className="mt-1 font-display text-2xl font-bold text-gold-800 tabular-nums">
              {stats.security}
            </p>
          </div>
          <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-gold-500/15 text-gold-800">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>

        <div className="brand-card p-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">
              Bulk Operations
            </span>
            <p className="mt-1 font-display text-2xl font-bold text-terracotta tabular-nums">
              {stats.bulk}
            </p>
          </div>
          <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-terracotta/12 text-terracotta">
            <Upload className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>
      </div>

      {syncError && (
        <div
          className="rounded-[16px] border border-gold-400/60 bg-gold-50 px-4 py-3 text-xs font-medium text-gold-900"
          role="alert"
        >
          <strong>Firestore Audit Sync Notice:</strong> {syncError}. Showing session activity recorded locally; ensure Firestore rules allow admin read/write on <code className="font-mono font-bold">audit_logs</code> for cross-session persistence.
        </div>
      )}

      <div className="brand-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cream-border bg-cream-tint/50 px-5 py-4">
          <div className="flex flex-wrap items-center gap-3 min-w-0 w-full sm:w-auto sm:flex-1 sm:min-w-[240px]">
            <div className="relative w-full sm:flex-1 sm:min-w-[200px] sm:max-w-md">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-cream-text3"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by user name, email, module, or summary..."
                aria-label="Search audit logs"
                className="brand-input w-full py-2 pl-9 pr-3 text-xs"
              />
            </div>

            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value as 'all' | AuditActionType)}
              aria-label="Filter audit logs by action"
              className="brand-input px-3 py-2 text-xs font-semibold"
            >
              <option value="all">All Actions</option>
              {(Object.keys(AUDIT_ACTION_LABELS) as AuditActionType[]).map((key) => (
                <option key={key} value={key}>
                  {AUDIT_ACTION_LABELS[key]}
                </option>
              ))}
            </select>

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | AdminRole)}
              aria-label="Filter audit logs by role"
              className="brand-input px-3 py-2 text-xs font-semibold"
            >
              <option value="all">All Roles</option>
              <option value="admin">Admin</option>
              <option value="educator">Educator</option>
              <option value="learner">Learner</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'success' | 'failed')}
              aria-label="Filter audit logs by status"
              className="brand-input px-3 py-2 text-xs font-semibold"
            >
              <option value="all">All Statuses</option>
              <option value="success">Success</option>
              <option value="failed">Failed</option>
            </select>

            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label="Filter audit logs from date"
                title="From date"
                className="brand-input px-2.5 py-1.5 text-xs font-medium"
              />
              <span className="text-xs text-cream-text3" aria-hidden="true">
                –
              </span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                aria-label="Filter audit logs to date"
                title="To date"
                className="brand-input px-2.5 py-1.5 text-xs font-medium"
              />
            </div>

            {(search ||
              actionFilter !== 'all' ||
              roleFilter !== 'all' ||
              statusFilter !== 'all' ||
              dateFrom ||
              dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setActionFilter('all');
                  setRoleFilter('all');
                  setStatusFilter('all');
                  setDateFrom('');
                  setDateTo('');
                }}
                className="text-xs font-bold text-forest-600 hover:underline"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="brand-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-forest-600 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredLogs.length === 0}
              className="brand-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-forest-600" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setArchiveModalOpen(true)}
              className="brand-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-terracotta hover:bg-terracotta/10"
              title="Archive and prune old audit logs to keep Firestore lean"
            >
              <Archive className="h-3.5 w-3.5 text-terracotta" aria-hidden="true" />
              <span>Archive &amp; Prune</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-cream-border bg-cream-tint/60 text-[11px] font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Module / Scope</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">User &amp; Role</th>
                <th className="px-4 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-border/60">
              {loading && filteredLogs.length === 0 ? (
                <TableRowsSkeleton rows={6} cols={7} />
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-sm text-cream-text2">
                    No audit events match your filters yet.
                  </td>
                </tr>
              ) : (
                paginatedLogs.map((entry) => {
                  const isExpanded = expandedId === entry.id;
                  const entryStatus = entry.status ?? 'success';
                  return (
                    <Fragment key={entry.id}>
                      <tr className="transition-colors hover:bg-gold-50/70">
                        <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-cream-text2">
                          {new Date(entry.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-[10px] border px-2 py-0.5 text-[11px] font-bold ${getAuditActionBadgeClasses(
                              entry.action
                            )}`}
                          >
                            {AUDIT_ACTION_LABELS[entry.action]}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-[10px] border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                              entryStatus === 'failed'
                                ? 'border-semantic-red/30 bg-semantic-red/12 text-semantic-red-dark'
                                : 'border-semantic-green/30 bg-semantic-green/12 text-semantic-green-dark'
                            }`}
                          >
                            {entryStatus}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] font-semibold text-cream-text">
                          {entry.collection}
                          {entry.targetId ? ` / ${entry.targetId}` : ''}
                        </td>
                        <td className="px-4 py-3 font-medium text-cream-text max-w-md">
                          {entry.summary}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-semibold text-cream-text">
                            {entry.actorName || entry.actorEmail}
                          </div>
                          {entry.actorName && entry.actorName !== entry.actorEmail && (
                            <div className="text-[11px] text-cream-text2">{entry.actorEmail}</div>
                          )}
                          <div className="text-[10px] uppercase tracking-wider text-cream-text3">
                            {entry.actorRole}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                            aria-expanded={isExpanded}
                            aria-controls={`audit-details-${entry.id}`}
                            className="inline-flex items-center gap-1 rounded-[10px] border border-cream-border bg-cream-surface px-2.5 py-1 text-[11px] font-bold text-cream-text hover:bg-gold-50"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <ChevronRight className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span>{isExpanded ? 'Hide' : 'Inspect'}</span>
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr
                          key={`${entry.id}_details`}
                          id={`audit-details-${entry.id}`}
                          className="bg-cream-tint/40"
                        >
                          <td colSpan={7} className="px-5 py-3 text-xs">
                            <div className="flex flex-wrap gap-x-6 gap-y-2 text-cream-text2">
                              <span>
                                <strong className="text-cream-text">Event ID:</strong>{' '}
                                <code className="font-mono">{entry.id}</code>
                              </span>
                              <span>
                                <strong className="text-cream-text">Actor UID:</strong>{' '}
                                <code className="font-mono">{entry.actorUid}</code>
                              </span>
                              {entry.targetId && (
                                <span>
                                  <strong className="text-cream-text">Target ID:</strong>{' '}
                                  <code className="font-mono">{entry.targetId}</code>
                                </span>
                              )}
                            </div>
                            {entry.details && Object.keys(entry.details).length > 0 && (
                              <pre className="mt-2 overflow-x-auto rounded-[12px] border border-cream-border bg-cream-surface p-3 font-mono text-[11px] text-cream-text">
                                {JSON.stringify(entry.details, null, 2)}
                              </pre>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {(filteredLogs.length > 0 || (hasMore && onLoadMore)) && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-cream-border bg-cream-tint/30 px-5 py-3 text-xs text-cream-text2">
            <div className="flex flex-wrap items-center gap-3">
              {filteredLogs.length > 0 && (
                <span>
                  Showing <strong className="text-cream-text">{(currentPage - 1) * pageSize + 1}</strong> to{' '}
                  <strong className="text-cream-text">{Math.min(currentPage * pageSize, filteredLogs.length)}</strong> of{' '}
                  <strong className="text-cream-text">{filteredLogs.length}</strong> events
                </span>
              )}
              {hasMore && onLoadMore && (
                <button
                  type="button"
                  onClick={onLoadMore}
                  disabled={loadingMore}
                  className="brand-btn-secondary px-3 py-1.5 text-xs font-bold text-forest-700 disabled:opacity-50"
                >
                  {loadingMore ? 'Loading older logs...' : 'Load Older Logs'}
                </button>
              )}
            </div>
            {filteredLogs.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="brand-btn-secondary px-3 py-1.5 text-xs font-bold disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="font-mono text-xs font-bold text-cream-text">
                  Page {currentPage} of {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  className="brand-btn-secondary px-3 py-1.5 text-xs font-bold disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {archiveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="archive-modal-title"
        >
          <div className="brand-modal w-full max-w-md overflow-hidden bg-cream-surface">
            <div className="flex items-center justify-between border-b border-cream-border/70 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-terracotta/15 text-terracotta">
                  <Archive className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="archive-modal-title" className="font-display text-sm font-bold text-cream-text">
                    Archive &amp; Prune Audit Logs
                  </h3>
                  <p className="text-[11px] text-cream-text2">
                    Maintain lean database storage without losing audit history
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setArchiveModalOpen(false)}
                className="text-cream-text2 hover:text-cream-text rounded-md p-1"
                aria-label="Close dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-cream-text2 leading-relaxed">
                Pruning permanently removes older audit entries from Firestore to keep quotas low. Before deleting, a complete JSON archive file will be automatically downloaded to your device as a backup.
              </p>

              <div>
                <label className="block text-xs font-bold text-cream-text mb-1.5">
                  Retention Window
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['30', '60', '90'] as const).map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setRetentionDays(days)}
                      className={`rounded-[12px] border px-3 py-2 text-xs font-bold transition-colors ${
                        retentionDays === days
                          ? 'border-terracotta bg-terracotta/10 text-terracotta'
                          : 'border-cream-border bg-cream-tint/60 text-cream-text2 hover:text-cream-text'
                      }`}
                    >
                      &gt; {days} Days Old
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-[12px] border border-cream-border bg-cream-tint/40 p-3 text-xs space-y-1">
                <div className="flex justify-between text-cream-text2">
                  <span>Cutoff Date:</span>
                  <span className="font-mono font-bold text-cream-text">
                    {new Date(cutoffIso).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex justify-between text-cream-text2">
                  <span>Candidate Entries (Loaded):</span>
                  <span className="font-mono font-bold text-terracotta">
                    {candidateLogs.length} entries
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-cream-border">
                <button
                  type="button"
                  onClick={() => setArchiveModalOpen(false)}
                  disabled={pruning}
                  className="brand-btn-secondary px-3 py-1.5 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleExecuteArchiveAndPrune}
                  disabled={pruning}
                  className="brand-btn-primary bg-terracotta hover:bg-terracotta-dark border-terracotta px-4 py-1.5 text-xs font-bold text-white flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{pruning ? 'Archiving & Pruning...' : 'Download Archive & Prune'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
