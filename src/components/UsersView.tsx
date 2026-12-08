import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Check,
  Copy,
  Download,
  GraduationCap,
  Info,
  KeyRound,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users as UsersIcon,
} from 'lucide-react';
import type {
  AdminRecord,
  AdminRole,
  Classroom,
  LearnerUser,
  UserProgress,
} from '../types/lumad';
import type { ProvisionUserInput } from '../lib/authService';
import { toCsvRow } from '../lib/csvExport';
import { ConfirmDialog } from './ConfirmDialog';
import { PaginationBar } from './PaginationBar';
import { SlideOverDrawer } from './SlideOverDrawer';

interface UsersViewProps {
  users: LearnerUser[];
  userRoles: Record<string, AdminRole>;
  adminRecords?: AdminRecord[];
  userProgress?: UserProgress[];
  classrooms?: Classroom[];
  adminSyncError?: string | null;
  currentUserId?: string | null;
  currentUserEmail?: string | null;
  currentUserDisplayName?: string | null;
  onProvisionUser?: (input: ProvisionUserInput) => Promise<void>;
  onCreate: (user: LearnerUser) => Promise<void>;
  onUpdate: (userId: string, patch: Partial<LearnerUser>) => Promise<void>;
  onUpdateRole: (
    userId: string,
    role: AdminRole,
    email: string,
    status?: 'active' | 'suspended',
    name?: string
  ) => Promise<void>;
  onBulkUpdateRoles?: (
    targets: Array<{
      userId: string;
      role: AdminRole;
      email: string;
      status?: 'active' | 'suspended';
      name?: string;
    }>,
    mode: 'role' | 'status',
    summaryTargetLabel: string
  ) => Promise<number>;
  onDelete: (userId: string) => Promise<void>;
  onDeleteAdminOnly?: (userId: string) => Promise<void>;
  onSendPasswordReset?: (email: string) => Promise<void>;
  onInspectProgress: (userId: string) => void;
  onNotify?: (message: string) => void;
}

interface UnifiedUserRow extends LearnerUser {
  role: AdminRole;
  hasLearnerProfile: boolean;
  hasProgressOnly?: boolean;
}

function getInitials(name: string, email: string): string {
  const source = name.trim() || email.trim() || 'U';
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function UsersView({
  users,
  userRoles,
  adminRecords = [],
  userProgress = [],
  classrooms = [],
  adminSyncError = null,
  currentUserId = null,
  currentUserEmail = null,
  currentUserDisplayName = null,
  onProvisionUser,
  onCreate,
  onUpdate,
  onUpdateRole,
  onBulkUpdateRoles,
  onDelete,
  onDeleteAdminOnly,
  onSendPasswordReset,
  onInspectProgress,
  onNotify,
}: UsersViewProps) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | AdminRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [sortBy, setSortBy] = useState<'default' | 'name' | 'role' | 'status'>('default');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState('');
  const [editingUser, setEditingUser] = useState<UnifiedUserRow | null>(null);
  const [deletingUser, setDeletingUser] = useState<UnifiedUserRow | null>(null);
  const [pendingAdminPromotion, setPendingAdminPromotion] = useState<UnifiedUserRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;
  const [selectedRoleState, setSelectedRoleState] = useState<AdminRole>('learner');
  const [selectedStatusState, setSelectedStatusState] = useState<'active' | 'suspended'>('active');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkRole, setBulkRole] = useState<AdminRole>('learner');
  const [bulkApplying, setBulkApplying] = useState(false);
  const [resetSending, setResetSending] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [formState, setFormState] = useState<LearnerUser>({
    userId: '',
    name: '',
    email: '',
    totalXp: 0,
    level: 1,
    streakDays: 0,
    currentUnitId: '',
    currentLessonId: '',
    status: 'active',
  });

  const adminRecordMap = useMemo(
    () => new Map(adminRecords.map((r) => [r.userId, r])),
    [adminRecords]
  );

  const getLedClassroomsForUser = useMemo(() => {
    return (userId: string, email: string) => {
      const normalizedEmail = email.trim().toLowerCase();
      return classrooms.filter(
        (c) =>
          (c.educatorUid && c.educatorUid === userId) ||
          (normalizedEmail && c.educatorEmail.trim().toLowerCase() === normalizedEmail)
      );
    };
  }, [classrooms]);

  const formatLedClassroomGuardMessage = (
    userName: string,
    led: Classroom[],
    action: 'demote' | 'delete'
  ): string => {
    const names = led
      .slice(0, 3)
      .map((c) => `"${c.name}"`)
      .join(', ');
    const extra = led.length > 3 ? ` and ${led.length - 3} more` : '';
    const verb = action === 'delete' ? 'delete' : 'change the role to Learner for';
    return `Cannot ${verb} ${userName}: this account still leads ${led.length} classroom${led.length === 1 ? '' : 's'} (${names}${extra}). Reassign or delete those classrooms in Classrooms first.`;
  };

  // Merge Firestore `users` with `admins` collection records so every registered user appears
  const unifiedUsers = useMemo<UnifiedUserRow[]>(() => {
    const byId = new Map<string, UnifiedUserRow>();

    for (const u of users) {
      const role = userRoles[u.userId] ?? 'learner';
      const adminRec = adminRecordMap.get(u.userId);
      const status =
        u.status === 'suspended' || adminRec?.status === 'suspended' ? 'suspended' : 'active';
      const resolvedName =
        u.name && u.name !== 'Unnamed User'
          ? u.name
          : adminRec?.name?.trim() || u.name;
      byId.set(u.userId, {
        ...u,
        name: resolvedName,
        role,
        status,
        hasLearnerProfile: true,
      });
    }

    for (const rec of adminRecords) {
      if (!byId.has(rec.userId)) {
        const displayName =
          rec.name?.trim() ||
          (rec.email ? rec.email.split('@')[0] : `Account (${rec.userId.slice(0, 6)})`);
        byId.set(rec.userId, {
          userId: rec.userId,
          name: displayName,
          email: rec.email,
          totalXp: 0,
          level: 1,
          streakDays: 0,
          currentUnitId: '',
          currentLessonId: '',
          role: rec.role,
          status: rec.status === 'suspended' ? 'suspended' : 'active',
          hasLearnerProfile: false,
        });
      }
    }

    for (const prog of userProgress) {
      if (!byId.has(prog.userId)) {
        byId.set(prog.userId, {
          userId: prog.userId,
          name: `Learner (${prog.userId.slice(0, 6)})`,
          email: '',
          totalXp: 0,
          level: 1,
          streakDays: 0,
          currentUnitId: '',
          currentLessonId: '',
          role: userRoles[prog.userId] ?? 'learner',
          status: adminRecordMap.get(prog.userId)?.status === 'suspended' ? 'suspended' : 'active',
          hasLearnerProfile: false,
          hasProgressOnly: true,
        });
      }
    }

    if (currentUserId && !byId.has(currentUserId)) {
      const email = currentUserEmail ?? '';
      byId.set(currentUserId, {
        userId: currentUserId,
        name:
          currentUserDisplayName?.trim() ||
          (email ? email.split('@')[0] : 'Current Administrator'),
        email,
        totalXp: 0,
        level: 1,
        streakDays: 0,
        currentUnitId: '',
        currentLessonId: '',
        role: userRoles[currentUserId] ?? 'admin',
        status: 'active',
        hasLearnerProfile: false,
      });
    }

    const roleOrder: Record<AdminRole, number> = { admin: 0, educator: 1, learner: 2 };
    return Array.from(byId.values()).sort((a, b) => {
      const roleDiff = roleOrder[a.role] - roleOrder[b.role];
      if (roleDiff !== 0) return roleDiff;
      return a.name.localeCompare(b.name);
    });
  }, [
    users,
    adminRecords,
    adminRecordMap,
    userProgress,
    userRoles,
    currentUserId,
    currentUserEmail,
    currentUserDisplayName,
  ]);

  const activeAdminCount = useMemo(
    () => unifiedUsers.filter((u) => u.role === 'admin' && u.status !== 'suspended').length,
    [unifiedUsers]
  );

  const roleCounts = useMemo(() => {
    const counts = { total: unifiedUsers.length, admin: 0, educator: 0, learner: 0, suspended: 0 };
    for (const u of unifiedUsers) {
      counts[u.role] += 1;
      if (u.status === 'suspended') counts.suspended += 1;
    }
    return counts;
  }, [unifiedUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = unifiedUsers.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter !== 'all' && (u.status ?? 'active') !== statusFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.userId.toLowerCase().includes(q)
      );
    });
    if (sortBy === 'default') return filtered;
    const dir = sortDir === 'asc' ? 1 : -1;
    const roleOrder: Record<AdminRole, number> = { admin: 0, educator: 1, learner: 2 };
    return [...filtered].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name) * dir;
      if (sortBy === 'role') return (roleOrder[a.role] - roleOrder[b.role]) * dir;
      return ((a.status ?? 'active').localeCompare(b.status ?? 'active')) * dir;
    });
  }, [unifiedUsers, search, roleFilter, statusFilter, sortBy, sortDir]);

  const toggleUserSort = (col: 'name' | 'role' | 'status') => {
    if (sortBy !== col) {
      setSortBy(col);
      setSortDir('asc');
      return;
    }
    setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
  };

  useEffect(() => {
    setPage(1);
  }, [search, roleFilter, statusFilter, sortBy, sortDir]);

  useEffect(() => {
    const validIds = new Set(unifiedUsers.map((u) => u.userId));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [unifiedUsers]);

  const paginatedUsers = useMemo(
    () => filteredUsers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredUsers, page]
  );

  const selectedUsers = useMemo(
    () => unifiedUsers.filter((u) => selectedIds.has(u.userId)),
    [unifiedUsers, selectedIds]
  );

  const allPageSelected =
    paginatedUsers.length > 0 && paginatedUsers.every((u) => selectedIds.has(u.userId));

  const toggleSelectUser = (uid: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const u of paginatedUsers) next.delete(u.userId);
      } else {
        for (const u of paginatedUsers) next.add(u.userId);
      }
      return next;
    });
  };

  const isDrawerDirty = Boolean(
    drawerOpen &&
      initialFormSnapshot &&
      JSON.stringify({ formState, selectedRoleState, selectedStatusState }) !== initialFormSnapshot
  );

  const openCreate = () => {
    setEditingUser(null);
    setFormError(null);
    setResetFeedback(null);
    const nextRole: AdminRole = 'learner';
    const nextStatus: 'active' | 'suspended' = 'active';
    const nextForm: LearnerUser = {
      userId: `uid_${Date.now().toString(36)}`,
      name: '',
      email: '',
      totalXp: 0,
      level: 1,
      streakDays: 0,
      currentUnitId: '',
      currentLessonId: '',
      status: 'active',
    };
    setSelectedRoleState(nextRole);
    setSelectedStatusState(nextStatus);
    setFormState(nextForm);
    setInitialFormSnapshot(
      JSON.stringify({ formState: nextForm, selectedRoleState: nextRole, selectedStatusState: nextStatus })
    );
    setDrawerOpen(true);
  };

  const openEdit = (user: UnifiedUserRow) => {
    setEditingUser(user);
    setFormError(null);
    setResetFeedback(null);
    const nextRole = user.role;
    const nextStatus: 'active' | 'suspended' = user.status === 'suspended' ? 'suspended' : 'active';
    const nextForm: LearnerUser = {
      userId: user.userId,
      name: user.name,
      email: user.email,
      totalXp: user.totalXp,
      level: user.level,
      streakDays: user.streakDays,
      currentUnitId: user.currentUnitId,
      currentLessonId: user.currentLessonId,
      status: nextStatus,
    };
    setSelectedRoleState(nextRole);
    setSelectedStatusState(nextStatus);
    setFormState(nextForm);
    setInitialFormSnapshot(
      JSON.stringify({ formState: nextForm, selectedRoleState: nextRole, selectedStatusState: nextStatus })
    );
    setDrawerOpen(true);
  };

  const handleSendResetClick = async () => {
    const targetEmail = (formState.email || editingUser?.email || '').trim();
    if (!targetEmail || !onSendPasswordReset) return;
    setResetSending(true);
    setResetFeedback(null);
    try {
      await onSendPasswordReset(targetEmail);
      setResetFeedback({
        type: 'success',
        message: `Password reset email sent to ${targetEmail}.`,
      });
    } catch (err) {
      setResetFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to send password reset email.',
      });
    } finally {
      setResetSending(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanId = formState.userId.trim();
    const cleanName = formState.name.trim();
    const cleanEmail = formState.email.trim();
    if (!cleanName || !cleanEmail || (editingUser && !cleanId)) {
      setFormError('Full name and email address are required.');
      return;
    }
    if (!editingUser) {
      const duplicateByEmail = unifiedUsers.find(
        (u) => u.email.trim().toLowerCase() === cleanEmail.toLowerCase()
      );
      if (duplicateByEmail) {
        setFormError(
          `An account with email "${cleanEmail}" already exists (${duplicateByEmail.userId}). Edit that record instead of creating a duplicate.`
        );
        return;
      }
    }
    setSaving(true);
    setFormError(null);
    try {
      if (!editingUser && onProvisionUser) {
        await onProvisionUser({
          name: cleanName,
          email: cleanEmail,
          role: selectedRoleState,
        });
        setDrawerOpen(false);
        return;
      }

      if (!cleanId) {
        setFormError('User ID, name, and email are required.');
        return;
      }
      if (editingUser && currentUserId && editingUser.userId === currentUserId) {
        const currentStatus = editingUser.status === 'suspended' ? 'suspended' : 'active';
        if (selectedRoleState !== editingUser.role || selectedStatusState !== currentStatus) {
          setFormError('You cannot change your own administrator role or suspend your own active session.');
          setSaving(false);
          return;
        }
      }
      if (
        editingUser &&
        editingUser.role === 'admin' &&
        editingUser.status !== 'suspended' &&
        activeAdminCount <= 1 &&
        (selectedRoleState !== 'admin' || selectedStatusState === 'suspended')
      ) {
        setFormError('Cannot demote or suspend the last active administrator account.');
        setSaving(false);
        return;
      }
      if (editingUser && selectedRoleState === 'learner' && editingUser.role !== 'learner') {
        const led = getLedClassroomsForUser(editingUser.userId, editingUser.email);
        if (led.length > 0) {
          setFormError(formatLedClassroomGuardMessage(editingUser.name, led, 'demote'));
          setSaving(false);
          return;
        }
      }
      if (editingUser && editingUser.hasLearnerProfile) {
        await onUpdate(editingUser.userId, {
          name: cleanName,
          status: selectedStatusState,
        });
      } else if (selectedRoleState === 'learner') {
        const payload: LearnerUser = {
          userId: cleanId,
          name: cleanName,
          email: cleanEmail,
          totalXp: 0,
          level: 1,
          streakDays: 0,
          currentUnitId: '',
          currentLessonId: '',
          status: selectedStatusState,
        };
        await onCreate(payload);
      }
      await onUpdateRole(cleanId, selectedRoleState, cleanEmail, selectedStatusState, cleanName);
      setDrawerOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save user record.');
    } finally {
      setSaving(false);
    }
  };

  const handleInlineRoleChange = async (user: UnifiedUserRow, nextRole: AdminRole) => {
    if (nextRole === user.role) return;
    if (currentUserId && user.userId === currentUserId) {
      setActionError('You cannot change your own administrator role.');
      return;
    }
    if (
      user.role === 'admin' &&
      user.status !== 'suspended' &&
      activeAdminCount <= 1 &&
      nextRole !== 'admin'
    ) {
      setActionError('Cannot demote the last active administrator account.');
      return;
    }
    if (nextRole === 'learner' && user.role !== 'learner') {
      const led = getLedClassroomsForUser(user.userId, user.email);
      if (led.length > 0) {
        setActionError(formatLedClassroomGuardMessage(user.name, led, 'demote'));
        return;
      }
    }
    setActionError(null);
    setUpdatingRoleId(user.userId);
    try {
      await onUpdateRole(user.userId, nextRole, user.email, user.status ?? 'active', user.name);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : `Unable to change role for ${user.email || user.userId}.`
      );
    } finally {
      setUpdatingRoleId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingUser) return;
    if (currentUserId && deletingUser.userId === currentUserId) {
      const msg = 'You cannot delete your own active administrator account.';
      setDeleteError(msg);
      setActionError(msg);
      return;
    }
    if (
      deletingUser.role === 'admin' &&
      deletingUser.status !== 'suspended' &&
      activeAdminCount <= 1
    ) {
      const msg = 'Cannot delete the last active administrator account.';
      setDeleteError(msg);
      setActionError(msg);
      return;
    }
    const led = getLedClassroomsForUser(deletingUser.userId, deletingUser.email);
    if (led.length > 0) {
      const msg = formatLedClassroomGuardMessage(deletingUser.name, led, 'delete');
      setDeleteError(msg);
      setActionError(msg);
      return;
    }
    setSaving(true);
    setActionError(null);
    setDeleteError(null);
    try {
      if (deletingUser.hasLearnerProfile || deletingUser.hasProgressOnly) {
        await onDelete(deletingUser.userId);
      } else if (onDeleteAdminOnly) {
        await onDeleteAdminOnly(deletingUser.userId);
      }
      setDeletingUser(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete user account.';
      setDeleteError(msg);
      setActionError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleCopyUid = async (uid: string) => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopiedId(uid);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unsupported
    }
  };

  const handleExportCsv = (targetRows: UnifiedUserRow[] = filteredUsers) => {
    const header = [
      'userId',
      'name',
      'email',
      'role',
      'status',
      'profileType',
    ];
    const rows = targetRows.map((u) =>
      toCsvRow([
        u.userId,
        u.name,
        u.email,
        u.role,
        u.status ?? 'active',
        u.hasLearnerProfile ? 'learner_profile' : u.hasProgressOnly ? 'progress_only' : 'role_only',
      ])
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `lumad-lingua-users-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${targetRows.length} user record${targetRows.length === 1 ? '' : 's'} to CSV.`);
  };

  const handleBulkRoleApply = async () => {
    const targets = selectedUsers.filter((u) => u.userId !== currentUserId);
    if (targets.length === 0) {
      setActionError('Select at least one other user account to update roles.');
      return;
    }
    if (bulkRole !== 'admin') {
      const affectedActiveAdmins = targets.filter(
        (u) => u.role === 'admin' && u.status !== 'suspended'
      ).length;
      if (affectedActiveAdmins > 0 && activeAdminCount - affectedActiveAdmins < 1) {
        setActionError('Cannot demote all remaining active administrator accounts.');
        return;
      }
    }
    if (bulkRole === 'learner') {
      for (const user of targets) {
        if (user.role !== 'learner') {
          const led = getLedClassroomsForUser(user.userId, user.email);
          if (led.length > 0) {
            setActionError(formatLedClassroomGuardMessage(user.name, led, 'demote'));
            return;
          }
        }
      }
    }
    setBulkApplying(true);
    setActionError(null);
    let updated = 0;
    try {
      if (onBulkUpdateRoles) {
        updated = await onBulkUpdateRoles(
          targets.map((user) => ({
            userId: user.userId,
            role: bulkRole,
            email: user.email,
            status: user.status ?? 'active',
            name: user.name,
          })),
          'role',
          bulkRole
        );
      } else {
        for (const user of targets) {
          await onUpdateRole(user.userId, bulkRole, user.email, user.status ?? 'active', user.name);
          updated += 1;
        }
      }
      setSelectedIds(new Set());
      onNotify?.(`Updated role to ${bulkRole} for ${updated} selected user${updated === 1 ? '' : 's'}.`);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : `Completed ${updated} of ${targets.length} updates before encountering an error.`
      );
    } finally {
      setBulkApplying(false);
    }
  };

  const handleBulkStatusApply = async (nextStatus: 'active' | 'suspended') => {
    const targets = selectedUsers.filter((u) => u.userId !== currentUserId);
    if (targets.length === 0) {
      setActionError('Select at least one other user account to update account status.');
      return;
    }
    if (nextStatus === 'suspended') {
      const affectedActiveAdmins = targets.filter(
        (u) => u.role === 'admin' && u.status !== 'suspended'
      ).length;
      if (affectedActiveAdmins > 0 && activeAdminCount - affectedActiveAdmins < 1) {
        setActionError('Cannot suspend all remaining active administrator accounts.');
        return;
      }
    }
    setBulkApplying(true);
    setActionError(null);
    let updated = 0;
    try {
      if (onBulkUpdateRoles) {
        updated = await onBulkUpdateRoles(
          targets.map((user) => ({
            userId: user.userId,
            role: user.role,
            email: user.email,
            status: nextStatus,
            name: user.name,
          })),
          'status',
          nextStatus
        );
      } else {
        for (const user of targets) {
          await onUpdateRole(user.userId, user.role, user.email, nextStatus, user.name);
          updated += 1;
        }
      }
      setSelectedIds(new Set());
      onNotify?.(
        `${nextStatus === 'suspended' ? 'Suspended' : 'Activated'} ${updated} selected account${updated === 1 ? '' : 's'}.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : `Completed ${updated} of ${targets.length} updates before encountering an error.`
      );
    } finally {
      setBulkApplying(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Role Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setRoleFilter('all')}
          className={`brand-card p-4 text-left transition-all hover:border-forest-400 ${
            roleFilter === 'all' ? 'ring-2 ring-forest-500/30 border-forest-500' : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">
              All Users
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-forest-500/10 text-forest-700">
              <UsersIcon className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-2 font-display text-3xl font-extrabold text-cream-text tabular-nums">
            {roleCounts.total}
          </p>
          <p className="mt-0.5 text-xs text-cream-text2">Total registered accounts</p>
        </button>

        <button
          type="button"
          onClick={() => setRoleFilter(roleFilter === 'admin' ? 'all' : 'admin')}
          className={`brand-card p-4 text-left transition-all hover:border-gold-500 ${
            roleFilter === 'admin' ? 'ring-2 ring-gold-500/40 border-gold-500' : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">
              Admins
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-gold-500/15 text-gold-800">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-2 font-display text-3xl font-extrabold text-gold-800 tabular-nums">
            {roleCounts.admin}
          </p>
          <p className="mt-0.5 text-xs text-cream-text2">Full console privileges</p>
        </button>

        <button
          type="button"
          onClick={() => setRoleFilter(roleFilter === 'educator' ? 'all' : 'educator')}
          className={`brand-card p-4 text-left transition-all hover:border-forest-400 ${
            roleFilter === 'educator' ? 'ring-2 ring-forest-500/30 border-forest-500' : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">
              Educators
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-forest-100/70 text-forest-700">
              <GraduationCap className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-2 font-display text-3xl font-extrabold text-forest-600 tabular-nums">
            {roleCounts.educator}
          </p>
          <p className="mt-0.5 text-xs text-cream-text2">Classroom &amp; progress access</p>
        </button>

        <button
          type="button"
          onClick={() => setRoleFilter(roleFilter === 'learner' ? 'all' : 'learner')}
          className={`brand-card p-4 text-left transition-all hover:border-semantic-green ${
            roleFilter === 'learner' ? 'ring-2 ring-semantic-green/30 border-semantic-green' : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-cream-text2">
              Learners
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-semantic-green/10 text-semantic-green-dark">
              <UserCheck className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-2 font-display text-3xl font-extrabold text-semantic-green-dark tabular-nums">
            {roleCounts.learner}
          </p>
          <p className="mt-0.5 text-xs text-cream-text2">Mobile app students</p>
        </button>
      </div>

      {/* Filters & Actions Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 min-w-0 w-full sm:w-auto sm:flex-1 sm:min-w-[260px]">
          <div className="relative w-full sm:flex-1 sm:max-w-sm sm:min-w-[220px]">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cream-text3"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, email, or UID..."
              className="brand-input w-full py-2 pl-10 pr-3 text-sm"
              aria-label="Search user accounts"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | AdminRole)}
            aria-label="Filter users by system role"
            className="brand-input px-3.5 py-2 text-sm font-medium"
          >
            <option value="all">All Roles ({roleCounts.total})</option>
            <option value="admin">Administrators ({roleCounts.admin})</option>
            <option value="educator">Educators ({roleCounts.educator})</option>
            <option value="learner">Learners ({roleCounts.learner})</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'suspended')}
            aria-label="Filter users by account status"
            className="brand-input px-3.5 py-2 text-sm font-medium"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active ({roleCounts.total - roleCounts.suspended})</option>
            <option value="suspended">Suspended ({roleCounts.suspended})</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {filteredUsers.length > 0 && (
            <button
              type="button"
              onClick={() => handleExportCsv(filteredUsers)}
              className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap px-3.5 py-2 text-sm text-forest-600"
              title="Export filtered users list to CSV"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          )}
          <button
            type="button"
            onClick={openCreate}
            className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap px-4 py-2 text-sm"
          >
            <Plus className="h-4 w-4 text-gold-400" aria-hidden="true" />
            <span>Add User</span>
          </button>
        </div>
      </div>

      {(actionError || adminSyncError) && (
        <div
          className="rounded-[18px] border border-semantic-red/35 bg-semantic-red/10 px-4 py-3 text-sm text-semantic-red-dark"
          role="alert"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-bold">
                  {actionError ? 'Unable to update user role' : 'Unable to load admins role directory'}
                </p>
                <p className="text-xs leading-relaxed">{actionError ?? adminSyncError}</p>
                {(actionError ?? adminSyncError ?? '').toLowerCase().includes('permission') && (
                  <p className="text-xs leading-relaxed text-cream-text">
                    Check your Firebase Console → Firestore Rules for the <code className="font-mono font-bold">admins</code> collection so your administrator account has read/write access to <code className="font-mono">admins/{'{userId}'}</code>.
                  </p>
                )}
              </div>
            </div>
            {actionError && (
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="shrink-0 text-xs font-bold underline"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-forest-300 bg-forest-50/80 px-4 py-3 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-bold text-forest-800">
              {selectedIds.size} user{selectedIds.size === 1 ? '' : 's'} selected
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="font-semibold text-cream-text2 hover:text-cream-text hover:underline"
            >
              Clear selection
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkRole}
              onChange={(e) => setBulkRole(e.target.value as AdminRole)}
              aria-label="Bulk role selection"
              disabled={bulkApplying}
              className="brand-input px-2.5 py-1.5 text-xs font-semibold"
            >
              <option value="learner">Learner</option>
              <option value="educator">Educator</option>
              <option value="admin">Admin</option>
            </select>
            <button
              type="button"
              onClick={() => void handleBulkRoleApply()}
              disabled={bulkApplying}
              className="brand-btn-secondary px-3 py-1.5 text-xs font-bold text-forest-700 disabled:opacity-50"
            >
              {bulkApplying ? 'Applying...' : 'Apply Role'}
            </button>
            <button
              type="button"
              onClick={() => void handleBulkStatusApply('active')}
              disabled={bulkApplying}
              className="brand-btn-secondary px-3 py-1.5 text-xs font-bold text-semantic-green-dark disabled:opacity-50"
            >
              Activate
            </button>
            <button
              type="button"
              onClick={() => void handleBulkStatusApply('suspended')}
              disabled={bulkApplying}
              className="brand-btn-secondary px-3 py-1.5 text-xs font-bold text-semantic-red-dark disabled:opacity-50"
            >
              Suspend
            </button>
            <button
              type="button"
              onClick={() => handleExportCsv(selectedUsers)}
              disabled={bulkApplying}
              className="brand-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
              <span>Export Selected</span>
            </button>
          </div>
        </div>
      )}

      {/* Users Table */}
      <div className="brand-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-cream-border bg-cream-tint/40 px-4 py-2.5 text-xs font-bold text-cream-text2">
          <span>
            Showing {filteredUsers.length} of {unifiedUsers.length} user
            {unifiedUsers.length === 1 ? '' : 's'}
          </span>
          {(search || roleFilter !== 'all' || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setRoleFilter('all');
                setStatusFilter('all');
              }}
              className="text-forest-600 hover:underline"
            >
              Reset Filters
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={toggleSelectPage}
                    aria-label="Select all users on current page"
                    className="h-4 w-4 accent-forest-600"
                  />
                </th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleUserSort('name')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>User</span>
                    <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleUserSort('role')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Role</span>
                    <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleUserSort('status')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Account Status</span>
                    <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-border/60">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-sm text-cream-text2">
                    {unifiedUsers.length === 0 ? (
                      <div className="space-y-3">
                        <p>No user accounts found yet.</p>
                        <button
                          type="button"
                          onClick={openCreate}
                          className="brand-btn-primary px-4 py-2 text-sm"
                        >
                          Add First User
                        </button>
                      </div>
                    ) : (
                      'No user accounts match the current filters.'
                    )}
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((user) => {
                  const isCurrentUser = currentUserId !== null && user.userId === currentUserId;
                  const mustChangePassword = Boolean(adminRecordMap.get(user.userId)?.mustChangePassword);

                  return (
                    <tr
                      key={user.userId}
                      className={`transition-colors hover:bg-gold-50 ${
                        selectedIds.has(user.userId) ? 'bg-forest-50/40' : ''
                      }`}
                    >
                      <td className="w-10 px-4 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(user.userId)}
                          onChange={() => toggleSelectUser(user.userId)}
                          aria-label={`Select ${user.name}`}
                          className="h-4 w-4 accent-forest-600"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                              user.role === 'admin'
                                ? 'border border-gold-400 bg-gold-100 text-gold-900'
                                : user.role === 'educator'
                                  ? 'border border-forest-300 bg-forest-50 text-forest-700'
                                  : 'border border-cream-border bg-cream-tint text-cream-text2'
                            }`}
                          >
                            {getInitials(user.name, user.email)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-cream-text">{user.name}</span>
                              {isCurrentUser && (
                                <span className="rounded-[10px] border border-forest-400/50 bg-forest-50 px-2 py-0.5 text-[10px] font-bold text-forest-700">
                                  You
                                </span>
                              )}
                              {user.status === 'suspended' && (
                                <span className="rounded-[10px] border border-semantic-red/35 bg-semantic-red/10 px-2 py-0.5 text-[10px] font-bold text-semantic-red-dark">
                                  Suspended
                                </span>
                              )}
                              {adminRecordMap.get(user.userId)?.mustChangePassword && (
                                <span
                                  className="rounded-[10px] border border-gold-400/60 bg-gold-50 px-2 py-0.5 text-[10px] font-bold text-gold-900"
                                  title="User must change temporary password on first login"
                                >
                                  First-Login Pending
                                </span>
                              )}
                              {!user.hasLearnerProfile && !user.hasProgressOnly && (
                                <span
                                  className="rounded-[10px] border border-gold-400/60 bg-gold-100 px-2 py-0.5 text-[10px] font-bold text-gold-900"
                                  title="Account exists in admins role directory without a learner profile document yet"
                                >
                                  Role Only
                                </span>
                              )}
                              {user.hasProgressOnly && (
                                <span
                                  className="rounded-[10px] border border-cream-border bg-cream-tint px-2 py-0.5 text-[10px] font-bold text-cream-text2"
                                  title="Account exists in user_progress without a users profile document yet"
                                >
                                  Progress Only
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-cream-text2">{user.email || 'No email'}</div>
                            <button
                              type="button"
                              onClick={() => handleCopyUid(user.userId)}
                              className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-cream-text3 hover:text-forest-600"
                              title="Copy User ID"
                            >
                              <span>{user.userId}</span>
                              {copiedId === user.userId ? (
                                <Check className="h-3 w-3 text-semantic-green-dark" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3 w-3" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <select
                            value={user.role}
                            disabled={isCurrentUser || updatingRoleId === user.userId || bulkApplying}
                            onChange={(e) => {
                              const nextRole = e.target.value as AdminRole;
                              if (nextRole === 'admin' && user.role !== 'admin') {
                                setPendingAdminPromotion(user);
                                return;
                              }
                              void handleInlineRoleChange(user, nextRole);
                            }}
                            aria-label={`Change role for ${user.name}`}
                            className={`brand-input rounded-[12px] px-3 py-1 text-xs font-bold transition-colors disabled:opacity-50 ${
                              user.role === 'admin'
                                ? 'bg-gold-100 text-gold-900 border-gold-300 dark:bg-gold-500/20 dark:text-gold-300 dark:border-gold-500/40'
                                : user.role === 'educator'
                                  ? 'bg-forest-50 text-forest-700 border-forest-300 dark:bg-forest-800 dark:text-cream-text dark:border-forest-500/40'
                                  : 'bg-cream-tint text-cream-text2 border-cream-border'
                            }`}
                          >
                            <option value="admin">Administrator</option>
                            <option value="educator">Educator</option>
                            <option value="learner">Learner</option>
                          </select>
                          {updatingRoleId === user.userId && (
                            <span className="text-[11px] font-semibold text-cream-text2">
                              Saving...
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded-[10px] border px-2.5 py-0.5 text-xs font-bold ${
                              user.status === 'suspended'
                                ? 'border-semantic-red/35 bg-semantic-red/10 text-semantic-red-dark'
                                : 'border-semantic-green/35 bg-semantic-green/10 text-semantic-green-dark'
                            }`}
                          >
                            {user.status === 'suspended' ? 'Suspended' : 'Active'}
                          </span>
                          {mustChangePassword && (
                            <span
                              className="rounded-[10px] border border-gold-400/60 bg-gold-50 px-2 py-0.5 text-[11px] font-bold text-gold-900"
                              title="User must change temporary password on first login"
                            >
                              First-Login Pending
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-cream-text2">
                          {user.hasLearnerProfile
                            ? 'Learner profile synced'
                            : user.hasProgressOnly
                              ? 'Progress record only'
                              : 'Portal role directory'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          {user.role === 'learner' && (user.hasLearnerProfile || user.hasProgressOnly) && (
                            <button
                              type="button"
                              onClick={() => onInspectProgress(user.userId)}
                              className="rounded-[12px] p-2 text-cream-text2 transition-colors hover:bg-forest-50 hover:text-forest-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500"
                              title="Inspect learner mastery telemetry"
                              aria-label={`Inspect progress for ${user.name}`}
                            >
                              <BarChart3 className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEdit(user)}
                            className="rounded-[12px] p-2 text-cream-text2 transition-colors hover:bg-gold-100 hover:text-cream-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500"
                            title="Edit user account & role"
                            aria-label={`Edit ${user.name}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          {!isCurrentUser &&
                            (user.hasLearnerProfile || user.hasProgressOnly || onDeleteAdminOnly) && (
                            <button
                              type="button"
                              onClick={() => {
                                const isLastActiveAdmin =
                                  user.role === 'admin' &&
                                  user.status !== 'suspended' &&
                                  activeAdminCount <= 1;
                                const led = getLedClassroomsForUser(user.userId, user.email);
                                setDeleteError(
                                  isLastActiveAdmin
                                    ? 'Cannot delete the last active administrator account.'
                                    : led.length > 0
                                      ? formatLedClassroomGuardMessage(user.name, led, 'delete')
                                      : null
                                );
                                setDeletingUser(user);
                              }}
                              className="rounded-[12px] p-2 text-cream-text2 transition-colors hover:bg-semantic-red/10 hover:text-semantic-red-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-semantic-red"
                              title="Delete user account"
                              aria-label={`Delete ${user.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {filteredUsers.length > PAGE_SIZE && (
          <div className="border-t border-cream-border bg-cream-tint/20 p-3">
            <PaginationBar
              currentPage={page}
              totalPages={Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE))}
              totalItems={filteredUsers.length}
              pageSize={PAGE_SIZE}
              itemLabel="users"
              onPageChange={setPage}
            />
          </div>
        )}
      </div>

      <div className="flex items-start gap-2.5 rounded-[16px] border border-cream-border bg-cream-surface px-4 py-3 text-xs text-cream-text2">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-forest-600" aria-hidden="true" />
        <p className="leading-relaxed">
          This directory loads all profiles stored in Firestore (<code className="font-mono">users</code>,{' '}
          <code className="font-mono">admins</code>, and <code className="font-mono">user_progress</code>).
          Accounts that only exist in Firebase Authentication without a Firestore profile document yet
          cannot be listed by the browser SDK—they appear automatically after signing in, or you can
          add and assign a role using their Firebase Auth UID via <strong>Add User</strong>.
        </p>
      </div>

      <SlideOverDrawer
        open={drawerOpen}
        title={editingUser ? `Edit User: ${editingUser.name}` : 'Create User Account'}
        subtitle={editingUser ? `ID: ${editingUser.userId}` : 'New User Account & Role'}
        copyId={editingUser?.userId}
        hasUnsavedChanges={isDrawerDirty}
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {!editingUser && onProvisionUser ? (
            <div className="rounded-[16px] border border-gold-400/60 bg-gold-50 p-3.5 text-xs text-gold-900">
              <p className="font-bold">Automated Credential Provisioning</p>
              <p className="mt-1 leading-relaxed">
                A secure 14-character temporary password (valid for 24 hours) will be automatically generated and emailed to this address with Lumad Lingua branding. The user must replace it before accessing any features.
              </p>
            </div>
          ) : (
            <div>
              <label htmlFor="user-id" className="block text-xs font-bold text-cream-text">
                Document ID (userId / Firebase Auth UID)
              </label>
              <input
                id="user-id"
                type="text"
                value={formState.userId}
                disabled={Boolean(editingUser)}
                onChange={(e) => setFormState((prev) => ({ ...prev, userId: e.target.value }))}
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm disabled:bg-cream-tint/60 disabled:text-cream-text2"
                required
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="user-role-select" className="block text-xs font-bold text-cream-text">
                System Role (role)
              </label>
              <select
                id="user-role-select"
                value={selectedRoleState}
                disabled={Boolean(editingUser && currentUserId && editingUser.userId === currentUserId)}
                onChange={(e) => setSelectedRoleState(e.target.value as AdminRole)}
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm font-semibold disabled:opacity-60"
              >
                <option value="learner">Learner (App access only)</option>
                <option value="educator">Educator (Classrooms &amp; Progress)</option>
                <option value="admin">Administrator (Full Dashboard Access)</option>
              </select>
            </div>

            {editingUser || !onProvisionUser ? (
              <div>
                <label htmlFor="user-status-select" className="block text-xs font-bold text-cream-text">
                  Account Status
                </label>
                <select
                  id="user-status-select"
                  value={selectedStatusState}
                  disabled={Boolean(editingUser && currentUserId && editingUser.userId === currentUserId)}
                  onChange={(e) =>
                    setSelectedStatusState(e.target.value === 'suspended' ? 'suspended' : 'active')
                  }
                  className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm font-semibold disabled:opacity-60"
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended (Blocked)</option>
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-bold text-cream-text">Initial Status</label>
                <div className="mt-1.5 rounded-[12px] border border-cream-border bg-cream-tint/60 px-3.5 py-2 text-sm font-semibold text-cream-text2">
                  Active (First-Login Lock)
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="user-name" className="block text-xs font-bold text-cream-text">
                Full Name
              </label>
              <input
                id="user-name"
                type="text"
                value={formState.name}
                onChange={(e) => setFormState((prev) => ({ ...prev, name: e.target.value }))}
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm disabled:bg-cream-tint/60 disabled:text-cream-text2"
                required
              />
            </div>

            <div>
              <label htmlFor="user-email" className="block text-xs font-bold text-cream-text">
                Email Address
              </label>
              <input
                id="user-email"
                type="email"
                value={formState.email}
                disabled={Boolean(editingUser)}
                onChange={(e) => setFormState((prev) => ({ ...prev, email: e.target.value }))}
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm disabled:bg-cream-tint/60 disabled:text-cream-text2"
                required
              />
            </div>
          </div>

          {editingUser && onSendPasswordReset && (formState.email.trim() || editingUser.email.trim()) && (
            <div className="rounded-[16px] border border-cream-border bg-cream-tint/50 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-cream-text">Account Recovery</p>
                  <p className="text-[11px] text-cream-text2">
                    Send a Firebase password reset link to{' '}
                    <span className="font-semibold text-cream-text">
                      {(formState.email || editingUser.email).trim()}
                    </span>
                    .
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSendResetClick()}
                  disabled={resetSending || saving}
                  className="brand-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                >
                  <KeyRound className="h-3.5 w-3.5 text-forest-600" aria-hidden="true" />
                  <span>{resetSending ? 'Sending...' : 'Send Reset Email'}</span>
                </button>
              </div>
              {resetFeedback && (
                <p
                  className={`rounded-[10px] px-2.5 py-1.5 text-xs font-semibold ${
                    resetFeedback.type === 'success'
                      ? 'bg-semantic-green/10 text-semantic-green-dark border border-semantic-green/30'
                      : 'bg-semantic-red/10 text-semantic-red-dark border border-semantic-red/30'
                  }`}
                  role="status"
                >
                  {resetFeedback.message}
                </p>
              )}
            </div>
          )}

          {formError && (
            <p
              className="rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 px-3.5 py-2.5 text-sm font-medium text-semantic-red-dark"
              role="alert"
            >
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-cream-border/70 pt-4">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="brand-btn-secondary px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="brand-btn-primary px-4 py-2 text-sm disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingUser ? 'Save User & Role' : 'Create User'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(pendingAdminPromotion)}
        title="Grant Administrator Privileges?"
        description={
          pendingAdminPromotion
            ? `Promote ${pendingAdminPromotion.name} (${pendingAdminPromotion.email || pendingAdminPromotion.userId}) to Administrator? Administrators have full read/write access across curriculum, users, system settings, and audit logs.`
            : ''
        }
        confirmLabel="Promote to Admin"
        isLoading={Boolean(updatingRoleId)}
        onConfirm={() => {
          if (!pendingAdminPromotion) return;
          const target = pendingAdminPromotion;
          setPendingAdminPromotion(null);
          void handleInlineRoleChange(target, 'admin');
        }}
        onCancel={() => setPendingAdminPromotion(null)}
      />

      <ConfirmDialog
        open={Boolean(deletingUser)}
        title="Delete User Account"
        description={
          deletingUser
            ? deletingUser.hasLearnerProfile
              ? `Permanently delete ${deletingUser.name} (${deletingUser.email}), their Firestore progress and role records, and remove their Firebase Authentication login (when Service Account is configured)?`
              : deletingUser.hasProgressOnly
                ? `Permanently delete orphan progress records for ${deletingUser.name} (${deletingUser.userId})?`
                : `Remove role entry for ${deletingUser.name} (${deletingUser.email}) and delete their Firebase Authentication login (when Service Account is configured)?`
            : ''
        }
        confirmLabel="Delete Account"
        isLoading={saving}
        error={deleteError}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setDeleteError(null);
          setDeletingUser(null);
        }}
      />
    </div>
  );
}
