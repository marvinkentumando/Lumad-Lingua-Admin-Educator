import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  BookOpen,
  Calendar,
  Check,
  Copy,
  Download,
  GraduationCap,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserCog,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AdminRole,
  Classroom,
  LearnerUser,
  LearningUnit,
  Lesson,
  UserProgress,
} from '../types/lumad';
import { toCsvRow } from '../lib/csvExport';
import {
  generateUniqueJoinCode,
  type LearnerLookupResult,
} from '../lib/educatorLearnerHelpers';
import { ConfirmDialog } from './ConfirmDialog';
import { PaginationBar } from './PaginationBar';
import { SlideOverDrawer } from './SlideOverDrawer';

interface EducatorClassroomsViewProps {
  classrooms: Classroom[];
  users: LearnerUser[];
  userRoles?: Record<string, AdminRole>;
  units: LearningUnit[];
  lessons: Lesson[];
  progressList: UserProgress[];
  currentUserEmail?: string | null;
  currentUserUid?: string | null;
  restrictToOwned?: boolean;
  adminGovernanceOnly?: boolean;
  isAdminPreview?: boolean;
  educatorAccounts?: Array<{ userId: string; email: string; role: 'admin' | 'educator' }>;
  onCreate: (classroom: Classroom) => Promise<void>;
  onUpdate: (classId: string, patch: Partial<Classroom>) => Promise<void>;
  onDelete: (classId: string) => Promise<void>;
  onLookupLearner?: (identifier: string) => Promise<LearnerLookupResult>;
  onInspectProgress: (userId: string) => void;
  onNotify?: (message: string) => void;
}

function getDefaultSchoolYear(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-indexed; June (5) onward starts upcoming SY
  const startYear = month >= 5 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

function getSuggestedSchoolYears(): string[] {
  const now = new Date();
  const base = now.getFullYear() - 1;
  return [
    `${base}-${base + 1}`,
    `${base + 1}-${base + 2}`,
    `${base + 2}-${base + 3}`,
    `${base + 3}-${base + 4}`,
  ];
}

function normalizeAndValidateSchoolYear(raw: string): { value: string; error?: string } {
  const stripped = raw
    .trim()
    .replace(/^sy\s*/i, '')
    .replace(/[–—/]/g, '-')
    .replace(/\s*-\s*/g, '-');
  if (!stripped) return { value: '' };
  const match = /^(\d{4})-(\d{4})$/.exec(stripped);
  if (!match) {
    return {
      value: stripped,
      error: 'School Year must follow YYYY-YYYY format (e.g., 2025-2026).',
    };
  }
  const startYear = Number(match[1]);
  const endYear = Number(match[2]);
  if (endYear !== startYear + 1 || startYear < 2000 || startYear > 2100) {
    return {
      value: stripped,
      error: 'School Year end year must be one year after the start year (e.g., 2025-2026).',
    };
  }
  return { value: `${startYear}-${endYear}` };
}

export function EducatorClassroomsView({
  classrooms,
  users,
  userRoles,
  units,
  lessons,
  progressList,
  currentUserEmail,
  currentUserUid,
  restrictToOwned = false,
  adminGovernanceOnly = false,
  isAdminPreview = false,
  educatorAccounts = [],
  onCreate,
  onUpdate,
  onDelete,
  onLookupLearner,
  onInspectProgress,
  onNotify,
}: EducatorClassroomsViewProps) {
  const [search, setSearch] = useState('');
  const [schoolYearFilter, setSchoolYearFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [page, setPage] = useState(1);
  const CLASSROOMS_PAGE_SIZE = 12;
  const [archivingClassId, setArchivingClassId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState('');
  const [rosterClassId, setRosterClassId] = useState<string | null>(null);
  const [editingClass, setEditingClass] = useState<Classroom | null>(null);
  const [deletingClass, setDeletingClass] = useState<Classroom | null>(null);
  const [reassigningClass, setReassigningClass] = useState<Classroom | null>(null);
  const [reassignEmail, setReassignEmail] = useState('');
  const [reassignSaving, setReassignSaving] = useState(false);
  const [reassignError, setReassignError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [rosterSaving, setRosterSaving] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [studentSearch, setStudentSearch] = useState('');
  const [enrollCandidateId, setEnrollCandidateId] = useState('');
  const [manualStudentUid, setManualStudentUid] = useState('');
  const [bulkEnrollOpen, setBulkEnrollOpen] = useState(false);
  const [bulkEnrollText, setBulkEnrollText] = useState('');
  const [bulkEnrollResult, setBulkEnrollResult] = useState<{
    enrolled: number;
    alreadyEnrolled: number;
    notFound: string[];
  } | null>(null);

  const learnerUsers = useMemo(
    () =>
      users.filter((u) => {
        const role = userRoles?.[u.userId];
        return !role || role === 'learner';
      }),
    [users, userRoles]
  );

  const userMap = useMemo(() => new Map(learnerUsers.map((u) => [u.userId, u])), [learnerUsers]);
  const progressMap = useMemo(
    () => new Map(progressList.map((p) => [p.userId, p])),
    [progressList]
  );
  const sortedUnits = useMemo(
    () => [...units].sort((a, b) => a.unitNumber - b.unitNumber),
    [units]
  );
  const unitMap = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);

  const [formState, setFormState] = useState<Classroom>({
    classId: '',
    name: '',
    schoolOrCenter: '',
    schoolYear: '',
    joinCode: '',
    educatorEmail: currentUserEmail ?? '',
    educatorUid: currentUserUid ?? undefined,
    studentIds: [],
    assignedUnitIds: [],
    status: 'active',
    notes: '',
  });

  const ownedClassrooms = useMemo(() => {
    if (!restrictToOwned) return classrooms;
    const normalizedEmail = (currentUserEmail ?? '').trim().toLowerCase();
    return classrooms.filter((c) => {
      if (currentUserUid && c.educatorUid && c.educatorUid === currentUserUid) return true;
      if (normalizedEmail && c.educatorEmail.trim().toLowerCase() === normalizedEmail) return true;
      return false;
    });
  }, [classrooms, restrictToOwned, currentUserUid, currentUserEmail]);

  const hasArchivedClassrooms = useMemo(
    () => ownedClassrooms.some((c) => c.status === 'archived'),
    [ownedClassrooms]
  );

  const effectiveStatusFilter = hasArchivedClassrooms ? statusFilter : 'active';

  const existingJoinCodes = useMemo(
    () =>
      classrooms
        .filter((c) => c.classId !== editingClass?.classId)
        .map((c) => c.joinCode),
    [classrooms, editingClass]
  );

  const availableSchoolYears = useMemo(() => {
    const years = new Set<string>();
    for (const c of ownedClassrooms) {
      const sy = (c.schoolYear ?? '').trim();
      if (sy) years.add(sy);
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [ownedClassrooms]);

  const hasUnassignedSchoolYear = useMemo(
    () => ownedClassrooms.some((c) => !(c.schoolYear ?? '').trim()),
    [ownedClassrooms]
  );

  const suggestedSchoolYears = useMemo(() => getSuggestedSchoolYears(), []);

  const filteredClassrooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...ownedClassrooms]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((c) => {
        const clsStatus = c.status === 'archived' ? 'archived' : 'active';
        if (effectiveStatusFilter !== 'all' && clsStatus !== effectiveStatusFilter) {
          return false;
        }
        const sy = (c.schoolYear ?? '').trim();
        if (schoolYearFilter === '__unassigned__' && sy) return false;
        if (schoolYearFilter !== 'all' && schoolYearFilter !== '__unassigned__' && sy !== schoolYearFilter) {
          return false;
        }
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.schoolOrCenter.toLowerCase().includes(q) ||
          sy.toLowerCase().includes(q) ||
          c.joinCode.toLowerCase().includes(q) ||
          (adminGovernanceOnly && c.educatorEmail.toLowerCase().includes(q))
        );
      });
  }, [ownedClassrooms, effectiveStatusFilter, schoolYearFilter, search, adminGovernanceOnly]);

  useEffect(() => {
    setPage(1);
  }, [search, schoolYearFilter, effectiveStatusFilter]);

  const totalClassroomPages = Math.max(1, Math.ceil(filteredClassrooms.length / CLASSROOMS_PAGE_SIZE));
  const currentClassroomPage = Math.min(page, totalClassroomPages);
  const paginatedClassrooms = useMemo(() => {
    const start = (currentClassroomPage - 1) * CLASSROOMS_PAGE_SIZE;
    return filteredClassrooms.slice(start, start + CLASSROOMS_PAGE_SIZE);
  }, [filteredClassrooms, currentClassroomPage]);

  const isFormDirty = Boolean(drawerOpen && initialFormSnapshot && JSON.stringify(formState) !== initialFormSnapshot);

  const activeRosterClass = useMemo(
    () => ownedClassrooms.find((c) => c.classId === rosterClassId) ?? null,
    [ownedClassrooms, rosterClassId]
  );

  const openCreate = () => {
    setEditingClass(null);
    setFormError(null);
    setStudentSearch('');
    const defaultLead =
      isAdminPreview && educatorAccounts.length > 0
        ? educatorAccounts[0]
        : { userId: currentUserUid ?? '', email: currentUserEmail ?? '' };
    const nextState: Classroom = {
      classId: `class_${Date.now().toString(36)}`,
      name: '',
      schoolOrCenter: '',
      schoolYear: getDefaultSchoolYear(),
      joinCode: generateUniqueJoinCode('MANSAKA', classrooms.map((c) => c.joinCode)),
      educatorEmail: defaultLead.email,
      educatorUid: defaultLead.userId || undefined,
      studentIds: [],
      assignedUnitIds: sortedUnits.slice(0, 2).map((u) => u.unitId),
      status: 'active',
      notes: '',
    };
    setFormState(nextState);
    setInitialFormSnapshot(JSON.stringify(nextState));
    setDrawerOpen(true);
  };

  const openEdit = (classroom: Classroom) => {
    setEditingClass(classroom);
    setFormError(null);
    setStudentSearch('');
    const nextState: Classroom = {
      ...classroom,
      schoolYear: classroom.schoolYear ?? '',
      studentIds: [...classroom.studentIds],
      assignedUnitIds: [...classroom.assignedUnitIds],
      status: classroom.status === 'archived' ? 'archived' : 'active',
      notes: classroom.notes ?? '',
    };
    setFormState(nextState);
    setInitialFormSnapshot(JSON.stringify(nextState));
    setDrawerOpen(true);
  };

  const openReassign = (classroom: Classroom) => {
    setReassigningClass(classroom);
    setReassignEmail(classroom.educatorEmail ?? '');
    setReassignError(null);
  };

  const handleReassignSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reassigningClass) return;
    const cleanEmail = reassignEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setReassignError('Please enter a valid educator email address.');
      return;
    }
    const lower = cleanEmail.toLowerCase();
    const matchedEducator = educatorAccounts.find(
      (acc) => acc.email.trim().toLowerCase() === lower
    );
    if (!matchedEducator) {
      setReassignError(
        'Select or enter a registered active Educator account. Unregistered or non-educator accounts cannot own classrooms.'
      );
      return;
    }

    setReassignSaving(true);
    setReassignError(null);
    try {
      await onUpdate(reassigningClass.classId, {
        educatorEmail: matchedEducator.email,
        educatorUid: matchedEducator.userId,
      });
      onNotify?.(`Reassigned "${reassigningClass.name}" to ${matchedEducator.email}.`);
      setReassigningClass(null);
    } catch (err) {
      setReassignError(err instanceof Error ? err.message : 'Unable to reassign lead educator.');
    } finally {
      setReassignSaving(false);
    }
  };

  const handleCopyCode = async (classroom: Classroom) => {
    try {
      await navigator.clipboard.writeText(classroom.joinCode);
      setCopiedCodeId(classroom.classId);
      window.setTimeout(() => setCopiedCodeId(null), 1500);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  const toggleUnitInForm = (unitId: string) => {
    setFormState((prev) => {
      const exists = prev.assignedUnitIds.includes(unitId);
      return {
        ...prev,
        assignedUnitIds: exists
          ? prev.assignedUnitIds.filter((id) => id !== unitId)
          : [...prev.assignedUnitIds, unitId],
      };
    });
  };

  const toggleStudentInForm = (userId: string) => {
    setFormState((prev) => {
      const exists = prev.studentIds.includes(userId);
      return {
        ...prev,
        studentIds: exists
          ? prev.studentIds.filter((id) => id !== userId)
          : [...prev.studentIds, userId],
      };
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!formState.classId.trim() || !formState.name.trim()) {
      setFormError('Classroom ID and class name are required.');
      return;
    }
    const syResult = normalizeAndValidateSchoolYear(formState.schoolYear ?? '');
    if (syResult.error) {
      setFormError(syResult.error);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload: Classroom = {
        classId: formState.classId.trim(),
        name: formState.name.trim(),
        schoolOrCenter: formState.schoolOrCenter.trim() || 'Community Learning Center',
        schoolYear: syResult.value,
        joinCode: (
          formState.joinCode.trim() ||
          generateUniqueJoinCode(formState.name, existingJoinCodes)
        ).toUpperCase(),
        educatorEmail: formState.educatorEmail.trim() || currentUserEmail || '',
        ...(formState.educatorUid ? { educatorUid: formState.educatorUid } : {}),
        studentIds: formState.studentIds,
        assignedUnitIds: formState.assignedUnitIds,
        status: editingClass
          ? formState.status === 'archived'
            ? 'archived'
            : 'active'
          : 'active',
        notes: (formState.notes ?? '').trim(),
      };
      if (editingClass) {
        await onUpdate(editingClass.classId, payload);
      } else {
        await onCreate(payload);
      }
      setDrawerOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save classroom.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async (classroom: Classroom) => {
    const nextStatus: 'active' | 'archived' =
      classroom.status === 'archived' ? 'active' : 'archived';
    setArchivingClassId(classroom.classId);
    try {
      await onUpdate(classroom.classId, { status: nextStatus });
      onNotify?.(
        nextStatus === 'archived'
          ? `Archived classroom "${classroom.name}".`
          : `Restored classroom "${classroom.name}" to active cohorts.`
      );
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : `Unable to update status for "${classroom.name}".`
      );
    } finally {
      setArchivingClassId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingClass) return;
    setSaving(true);
    setDeleteError(null);
    try {
      await onDelete(deletingClass.classId);
      if (rosterClassId === deletingClass.classId) {
        setRosterClassId(null);
      }
      setDeletingClass(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete classroom.');
    } finally {
      setSaving(false);
    }
  };

  const handleEnrollInRoster = async (classroom: Classroom, identifier: string): Promise<boolean> => {
    const clean = identifier.trim();
    if (!clean) return false;

    setRosterSaving(true);
    setRosterError(null);
    try {
      let resolvedUid = userMap.has(clean) ? clean : '';
      if (!resolvedUid) {
        const lower = clean.toLowerCase();
        const localEmailMatch = users.find((u) => u.email.trim().toLowerCase() === lower);
        if (localEmailMatch) {
          resolvedUid = localEmailMatch.userId;
        } else if (onLookupLearner) {
          const lookup = await onLookupLearner(clean);
          if (!lookup.user) {
            setRosterError(
              lookup.reason ??
                `No learner profile found matching "${clean}". Check the exact email or User ID.`
            );
            return false;
          }
          resolvedUid = lookup.user.userId;
        }
      }

      if (!resolvedUid) {
        setRosterError(
          `No learner profile found matching "${clean}". Verify the email address or User ID.`
        );
        return false;
      }

      if (classroom.studentIds.includes(resolvedUid)) {
        setRosterError('That student is already enrolled in this classroom.');
        return false;
      }

      await onUpdate(classroom.classId, {
        studentIds: [...classroom.studentIds, resolvedUid],
      });
      setEnrollCandidateId('');
      return true;
    } catch (err) {
      setRosterError(err instanceof Error ? err.message : 'Unable to enroll student in classroom.');
      return false;
    } finally {
      setRosterSaving(false);
    }
  };

  const handleBulkEnrollInRoster = async (classroom: Classroom) => {
    const rawTokens = bulkEnrollText
      .split(/[\r\n,;]+/)
      .map((s) => s.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);

    const tokens: string[] = [];
    const seenToken = new Set<string>();
    for (const token of rawTokens) {
      const lower = token.toLowerCase();
      if (lower === 'email' || lower === 'uid' || lower === 'userid' || lower === 'student_id') {
        continue;
      }
      if (!seenToken.has(lower)) {
        seenToken.add(lower);
        tokens.push(token);
      }
    }

    if (tokens.length === 0) {
      setRosterError('Paste one or more learner emails or User IDs (one per line or comma-separated).');
      return;
    }

    setRosterSaving(true);
    setRosterError(null);
    setBulkEnrollResult(null);

    try {
      const existingSet = new Set(classroom.studentIds);
      const newlyAddedUids: string[] = [];
      let alreadyEnrolled = 0;
      const notFound: string[] = [];

      for (const token of tokens) {
        let resolvedUid = userMap.has(token) ? token : '';
        if (!resolvedUid) {
          const lower = token.toLowerCase();
          const localMatch = learnerUsers.find(
            (u) => u.email.trim().toLowerCase() === lower || u.userId === token
          );
          if (localMatch) {
            resolvedUid = localMatch.userId;
          } else if (onLookupLearner) {
            const lookup = await onLookupLearner(token);
            if (lookup.user) {
              resolvedUid = lookup.user.userId;
            }
          }
        }

        if (!resolvedUid) {
          notFound.push(token);
          continue;
        }
        if (existingSet.has(resolvedUid)) {
          alreadyEnrolled += 1;
          continue;
        }
        existingSet.add(resolvedUid);
        newlyAddedUids.push(resolvedUid);
      }

      if (newlyAddedUids.length > 0) {
        await onUpdate(classroom.classId, {
          studentIds: [...classroom.studentIds, ...newlyAddedUids],
        });
        onNotify?.(
          `Enrolled ${newlyAddedUids.length} learner${newlyAddedUids.length === 1 ? '' : 's'} into "${classroom.name}".`
        );
      }

      setBulkEnrollResult({
        enrolled: newlyAddedUids.length,
        alreadyEnrolled,
        notFound,
      });

      if (newlyAddedUids.length > 0 && notFound.length === 0) {
        setBulkEnrollText('');
      }
    } catch (err) {
      setRosterError(err instanceof Error ? err.message : 'Unable to bulk enroll learners.');
    } finally {
      setRosterSaving(false);
    }
  };

  const handleRemoveFromRoster = async (classroom: Classroom, studentId: string) => {
    setRosterSaving(true);
    setRosterError(null);
    try {
      await onUpdate(classroom.classId, {
        studentIds: classroom.studentIds.filter((id) => id !== studentId),
      });
    } catch (err) {
      setRosterError(err instanceof Error ? err.message : 'Unable to remove student from classroom.');
    } finally {
      setRosterSaving(false);
    }
  };

  const handleExportClassCsv = (classroom: Classroom) => {
    const enrolled = classroom.studentIds
      .map((id) => userMap.get(id))
      .filter((u): u is LearnerUser => Boolean(u));

    const lines = [
      'Classroom,School Year,Student Name,Level,Total XP,Streak Days,Lessons Completed,Total Lessons,Overall Mastery %,Status',
      ...enrolled.map((student) => {
        const prog = progressMap.get(student.userId);
        const mastery = prog?.overallMasteryPercentage ?? 0;
        const completed = prog?.totalLessonsCompleted ?? 0;
        const needsSupport = mastery < 50 || student.streakDays === 0;
        return toCsvRow([
          classroom.name,
          classroom.schoolYear ?? '',
          student.name,
          student.level,
          student.totalXp,
          student.streakDays,
          completed,
          lessons.length,
          mastery,
          needsSupport ? 'Needs Support' : 'On Track',
        ]);
      }),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const slug = classroom.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    anchor.href = url;
    anchor.download = `${slug || 'classroom'}-progress-report.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported progress report for "${classroom.name}" to CSV.`);
  };

  const handleExportAllClassroomsCsv = () => {
    const activeList = classrooms.filter((c: Classroom) => c.status !== 'archived');
    const lines = [
      'Classroom ID,Classroom Name,School or Center,School Year,Join Code,Enrolled Students Count,Assigned Units',
      ...activeList.map((c: Classroom) =>
        toCsvRow([
          c.classId,
          c.name,
          c.schoolOrCenter,
          c.schoolYear ?? '',
          c.joinCode,
          c.studentIds.length,
          c.assignedUnitIds.join('; '),
        ])
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `all-classrooms-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${activeList.length} classrooms summary to CSV.`);
  };

  const filteredModalStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return [...learnerUsers]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((u) => {
        if (!q) return true;
        return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
      });
  }, [learnerUsers, studentSearch]);

  const unenrolledRosterCandidates = useMemo(() => {
    if (!activeRosterClass) return [];
    const enrolledSet = new Set(activeRosterClass.studentIds);
    return [...learnerUsers]
      .filter((u) => !enrolledSet.has(u.userId))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [activeRosterClass, learnerUsers]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3 min-w-[220px]">
          <div className="relative w-full sm:flex-1 sm:max-w-sm sm:min-w-[220px]">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cream-text3"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search classes by name, school, SY, or code..."
              className="brand-input w-full py-2 pl-10 pr-3 text-sm"
              aria-label="Search classrooms"
            />
          </div>

          {availableSchoolYears.length > 0 && (
            <select
              value={schoolYearFilter}
              onChange={(e) => setSchoolYearFilter(e.target.value)}
              aria-label="Filter classrooms by school year"
              className="brand-input w-full px-3.5 py-2 text-sm font-medium sm:w-auto"
            >
              <option value="all">All School Years</option>
              {availableSchoolYears.map((sy) => (
                <option key={sy} value={sy}>
                  SY {sy}
                </option>
              ))}
              {hasUnassignedSchoolYear && (
                <option value="__unassigned__">No School Year</option>
              )}
            </select>
          )}

          {hasArchivedClassrooms && (
            <select
              value={effectiveStatusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'active' | 'archived' | 'all')
              }
              aria-label="Filter classrooms by archive status"
              className="brand-input w-full px-3.5 py-2 text-sm font-medium sm:w-auto"
            >
              <option value="active">Active Classrooms</option>
              <option value="archived">Archived Classrooms</option>
              <option value="all">All Classrooms</option>
            </select>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportAllClassroomsCsv}
            disabled={classrooms.length === 0}
            className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm font-bold disabled:opacity-50"
          >
            <Download className="h-4 w-4 text-forest-600" aria-hidden="true" />
            <span>Export All CSV</span>
          </button>
          {!adminGovernanceOnly && (
            <button
              type="button"
              onClick={openCreate}
              className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm"
            >
              <Plus className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>New Classroom</span>
            </button>
          )}
        </div>
      </div>

      {filteredClassrooms.length === 0 ? (
        <div className="brand-card px-6 py-12 text-center">
          <p className="text-sm text-cream-text2">
            {ownedClassrooms.length === 0
              ? adminGovernanceOnly
                ? 'No classrooms created yet. Educators create and manage classrooms from their teaching console (or via Educator Preview).'
                : 'No classrooms or learning cohorts created yet.'
              : 'No classrooms match your search or selected filters.'}
          </p>
          {ownedClassrooms.length === 0 ? (
            !adminGovernanceOnly ? (
              <button
                type="button"
                onClick={openCreate}
                className="brand-btn-primary mt-4 px-4 py-2 text-sm"
              >
                Create First Classroom
              </button>
            ) : null
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSchoolYearFilter('all');
                setStatusFilter('active');
              }}
              className="brand-btn-secondary mt-4 px-4 py-2 text-xs"
            >
              Clear Filters
            </button>
          )}
        </div>
      ) : (
        <>
          <span className="sr-only" aria-live="polite">
            {copiedCodeId ? 'Join code copied to clipboard.' : ''}
          </span>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {paginatedClassrooms.map((classroom) => {
            const enrolled = classroom.studentIds
              .map((id) => userMap.get(id))
              .filter((u): u is LearnerUser => Boolean(u));
            const enrolledWithProgress = enrolled.filter((u) => progressMap.has(u.userId));
            const hasClassProgress = enrolledWithProgress.length > 0;
            const avgMastery = hasClassProgress
              ? Math.round(
                  enrolledWithProgress.reduce(
                    (sum, u) => sum + (progressMap.get(u.userId)?.overallMasteryPercentage ?? 0),
                    0
                  ) / enrolledWithProgress.length
                )
              : 0;
            const atRiskCount = enrolled.filter((u) => {
              const mastery = progressMap.get(u.userId)?.overallMasteryPercentage ?? 0;
              return mastery < 50 || u.streakDays === 0;
            }).length;

            return (
              <article key={classroom.classId} className="brand-card flex flex-col justify-between p-5">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-forest-200 bg-forest-50 text-forest-500">
                        <GraduationCap className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-lg font-semibold text-cream-text truncate">
                            {classroom.name}
                          </h3>
                          {classroom.status === 'archived' && (
                            <span className="shrink-0 rounded-[10px] border border-cream-border bg-cream-tint px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-cream-text2">
                              Archived
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-cream-text2">
                          <span className="truncate">
                            {classroom.schoolOrCenter || 'Community Learning Center'}
                          </span>
                          {classroom.schoolYear && (
                            <span className="inline-flex shrink-0 items-center gap-1 font-mono font-semibold text-forest-700">
                              <Calendar className="h-3 w-3 text-forest-500" aria-hidden="true" />
                              <span>SY {classroom.schoolYear}</span>
                            </span>
                          )}
                        </p>
                        {adminGovernanceOnly && (
                          <p className="mt-0.5 text-[11px] font-medium text-cream-text2 truncate">
                            Lead Educator:{' '}
                            <span className="font-semibold text-cream-text">
                              {classroom.educatorEmail || 'Unassigned'}
                            </span>
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {adminGovernanceOnly ? (
                        <button
                          type="button"
                          onClick={() => openReassign(classroom)}
                          className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
                          aria-label={`Reassign lead educator for ${classroom.name}`}
                          title="Reassign lead educator"
                        >
                          <UserCog className="h-4 w-4" />
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(classroom)}
                            className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
                            aria-label={`Edit ${classroom.name}`}
                            title="Edit classroom"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={archivingClassId === classroom.classId}
                            onClick={() => void handleToggleArchive(classroom)}
                            className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-50"
                            aria-label={
                              classroom.status === 'archived'
                                ? `Restore ${classroom.name}`
                                : `Archive ${classroom.name}`
                            }
                            title={
                              classroom.status === 'archived'
                                ? 'Restore classroom'
                                : 'Archive classroom'
                            }
                          >
                            {classroom.status === 'archived' ? (
                              <ArchiveRestore className="h-4 w-4 text-forest-600" />
                            ) : (
                              <Archive className="h-4 w-4" />
                            )}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeletingClass(classroom)}
                        className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark"
                        aria-label={`Delete ${classroom.name}`}
                        title="Delete classroom"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {classroom.notes && (
                    <p className="mt-3 text-sm text-cream-text2 line-clamp-2">{classroom.notes}</p>
                  )}

                  <div className="mt-4 grid grid-cols-1 gap-2.5 rounded-[16px] border border-cream-border bg-cream-tint/45 p-3 sm:grid-cols-3 sm:gap-3">
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-[0.6px] text-cream-text2">
                        Students
                      </div>
                      <div className="mt-0.5 font-display text-xl font-bold text-cream-text tabular-nums">
                        {enrolled.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-[0.6px] text-cream-text2">
                        Avg Mastery
                      </div>
                      <div className="mt-0.5 font-display text-xl font-bold text-semantic-green-dark tabular-nums">
                        {enrolled.length > 0 && hasClassProgress ? `${avgMastery}%` : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-[0.6px] text-cream-text2">
                        Units Assigned
                      </div>
                      <div className="mt-0.5 font-display text-xl font-bold text-forest-500 tabular-nums">
                        {classroom.assignedUnitIds.length}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-cream-border/70 pt-3.5">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => handleCopyCode(classroom)}
                      className="inline-flex items-center gap-1.5 font-mono font-bold text-gold-800 hover:text-gold-900"
                      title="Copy class join code"
                    >
                      <span>Code: {classroom.joinCode}</span>
                      {copiedCodeId === classroom.classId ? (
                        <Check className="h-3.5 w-3.5 text-semantic-green-dark" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>

                    {atRiskCount > 0 && (
                      <span className="inline-flex items-center gap-1 font-bold text-terracotta">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{atRiskCount} need support</span>
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setEnrollCandidateId('');
                      setRosterError(null);
                      setBulkEnrollResult(null);
                      setBulkEnrollOpen(false);
                      setRosterClassId(classroom.classId);
                    }}
                    className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-1.5 text-xs text-forest-500"
                  >
                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Class Roster &amp; Report</span>
                  </button>
                </div>
              </article>
            );
          })}
          </div>
          <PaginationBar
            currentPage={currentClassroomPage}
            totalPages={totalClassroomPages}
            totalItems={filteredClassrooms.length}
            pageSize={CLASSROOMS_PAGE_SIZE}
            itemLabel="classrooms"
            onPageChange={setPage}
          />
        </>
      )}

      {/* Classroom Roster & Progress Report Drawer */}
      <SlideOverDrawer
        open={Boolean(activeRosterClass)}
        title={activeRosterClass ? activeRosterClass.name : 'Class Roster'}
        subtitle={
          activeRosterClass
            ? `${activeRosterClass.schoolOrCenter}${activeRosterClass.schoolYear ? ` · SY ${activeRosterClass.schoolYear}` : ''} · Code: ${activeRosterClass.joinCode}`
            : undefined
        }
        copyId={activeRosterClass?.joinCode}
        hasUnsavedChanges={Boolean(manualStudentUid.trim() || (bulkEnrollOpen && bulkEnrollText.trim()))}
        onClose={() => setRosterClassId(null)}
      >
        {activeRosterClass && (() => {
          const enrolled = activeRosterClass.studentIds
            .map((id) => userMap.get(id))
            .filter((u): u is LearnerUser => Boolean(u))
            .sort((a, b) => {
              const mA = progressMap.get(a.userId)?.overallMasteryPercentage ?? 0;
              const mB = progressMap.get(b.userId)?.overallMasteryPercentage ?? 0;
              return mB - mA;
            });

          const rosterWithProgress = enrolled.filter((u) => progressMap.has(u.userId));
          const hasRosterProgress = rosterWithProgress.length > 0;
          const avgMastery = hasRosterProgress
            ? Math.round(
                rosterWithProgress.reduce(
                  (sum, u) => sum + (progressMap.get(u.userId)?.overallMasteryPercentage ?? 0),
                  0
                ) / rosterWithProgress.length
              )
            : 0;

          const assignedUnits = activeRosterClass.assignedUnitIds
            .map((id) => unitMap.get(id))
            .filter((u): u is LearningUnit => Boolean(u));

          return (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-cream-border bg-cream-tint/50 p-4">
                <div className="flex items-center gap-6">
                  <div>
                    <div className="text-xs font-semibold text-cream-text2">Enrolled</div>
                    <div className="mt-0.5 font-display text-2xl font-bold text-cream-text tabular-nums">
                      {enrolled.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-cream-text2">Avg Mastery</div>
                    <div className="mt-0.5 font-display text-2xl font-bold text-semantic-green-dark tabular-nums">
                      {enrolled.length > 0 && hasRosterProgress ? `${avgMastery}%` : '—'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleExportClassCsv(activeRosterClass)}
                  disabled={enrolled.length === 0}
                  className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap px-3.5 py-2 text-xs disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
                  <span>Export Class CSV</span>
                </button>
              </div>

              {assignedUnits.length > 0 && (
                <div>
                  <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-cream-text">
                    <BookOpen className="h-4 w-4 text-forest-500" aria-hidden="true" />
                    <span>Assigned Mansaka Units</span>
                  </h3>
                  <div className="mt-2 space-y-1.5">
                    {assignedUnits.map((u) => (
                      <div
                        key={u.unitId}
                        className="flex items-center justify-between rounded-[12px] border border-cream-border bg-cream-surface px-3 py-2 text-xs"
                      >
                        <span className="font-semibold text-cream-text">
                          Unit {u.unitNumber}: {u.title}
                        </span>
                        <span className="text-cream-text2">{u.category}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {adminGovernanceOnly ? (
                <div className="rounded-[16px] border border-cream-border bg-cream-tint/45 px-4 py-3 text-xs text-cream-text2">
                  Lead Educator:{' '}
                  <span className="font-semibold text-cream-text">
                    {activeRosterClass.educatorEmail || 'Unassigned'}
                  </span>
                  . Roster enrollment and class details are managed by the assigned educator (or via Educator Preview).
                </div>
              ) : activeRosterClass.status === 'archived' ? (
                <div className="rounded-[16px] border border-gold-400/50 bg-gold-50 px-4 py-3 text-xs text-gold-900">
                  This classroom is archived. Unarchive it before enrolling or removing learners.
                </div>
              ) : (
                <div>
                  <h3 className="font-display text-sm font-semibold text-cream-text">
                    Enroll Student
                  </h3>
                  {unenrolledRosterCandidates.length > 0 && (
                    <div className="mt-2 flex items-center gap-2">
                      <select
                        value={enrollCandidateId}
                        onChange={(e) => setEnrollCandidateId(e.target.value)}
                        aria-label="Select student to enroll"
                        className="brand-input flex-1 px-3 py-2 text-sm"
                      >
                        <option value="">Choose a learner to enroll...</option>
                        {unenrolledRosterCandidates.map((u) => (
                          <option key={u.userId} value={u.userId}>
                            {u.name} (Lvl {u.level} · {u.totalXp.toLocaleString()} XP)
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!enrollCandidateId || rosterSaving}
                        onClick={() => void handleEnrollInRoster(activeRosterClass, enrollCandidateId)}
                        className="brand-btn-gold inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs disabled:opacity-50"
                      >
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{rosterSaving ? 'Adding...' : 'Enroll'}</span>
                      </button>
                    </div>
                  )}
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="text"
                      value={manualStudentUid}
                      disabled={rosterSaving}
                      onChange={(e) => {
                        setManualStudentUid(e.target.value);
                        if (rosterError) setRosterError(null);
                      }}
                      placeholder="Enroll by Student Email or User ID (UID)..."
                      aria-label="Enroll student by email or User ID"
                      className="brand-input flex-1 px-3 py-2 text-xs disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={!manualStudentUid.trim() || rosterSaving}
                      onClick={async () => {
                        const cleanUid = manualStudentUid.trim();
                        if (!cleanUid) return;
                        const ok = await handleEnrollInRoster(activeRosterClass, cleanUid);
                        if (ok) setManualStudentUid('');
                      }}
                      className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs disabled:opacity-50"
                    >
                      <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{rosterSaving ? 'Adding...' : 'Enroll'}</span>
                    </button>
                  </div>
                  <div className="mt-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setBulkEnrollOpen((prev) => !prev);
                        setBulkEnrollResult(null);
                        setRosterError(null);
                      }}
                      className="text-xs font-bold text-forest-600 dark:text-gold-400 hover:underline"
                    >
                      {bulkEnrollOpen ? 'Hide Bulk Enroll' : '+ Bulk Enroll via Paste / CSV'}
                    </button>

                    {bulkEnrollOpen && (
                      <div className="mt-2 space-y-2.5 rounded-[16px] border border-cream-border bg-cream-tint/35 p-3.5">
                        <label
                          htmlFor="bulk-enroll-textarea"
                          className="block text-xs font-bold text-cream-text"
                        >
                          Paste Student Emails or User IDs (one per line or comma-separated)
                        </label>
                        <textarea
                          id="bulk-enroll-textarea"
                          rows={4}
                          value={bulkEnrollText}
                          disabled={rosterSaving}
                          onChange={(e) => {
                            setBulkEnrollText(e.target.value);
                            if (rosterError) setRosterError(null);
                          }}
                          placeholder={'learner1@school.edu\nlearner2@school.edu, uid_abc123'}
                          className="brand-input w-full px-3 py-2 font-mono text-xs disabled:opacity-50"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] text-cream-text2">
                            Registered learner accounts only; duplicates are skipped automatically.
                          </span>
                          <button
                            type="button"
                            disabled={!bulkEnrollText.trim() || rosterSaving}
                            onClick={() => void handleBulkEnrollInRoster(activeRosterClass)}
                            className="brand-btn-gold inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-1.5 text-xs text-forest-900 disabled:opacity-50"
                          >
                            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{rosterSaving ? 'Enrolling...' : 'Enroll All Listed'}</span>
                          </button>
                        </div>

                        {bulkEnrollResult && (
                          <div className="rounded-[12px] border border-cream-border bg-cream-surface px-3 py-2 text-xs space-y-1">
                            <div className="font-bold text-cream-text">
                              Enrolled: <span className="text-semantic-green-dark">{bulkEnrollResult.enrolled}</span>
                              {bulkEnrollResult.alreadyEnrolled > 0 && (
                                <span className="ml-2 text-cream-text2">
                                  · Already enrolled: {bulkEnrollResult.alreadyEnrolled}
                                </span>
                              )}
                              {bulkEnrollResult.notFound.length > 0 && (
                                <span className="ml-2 text-terracotta">
                                  · Not matched: {bulkEnrollResult.notFound.length}
                                </span>
                              )}
                            </div>
                            {bulkEnrollResult.notFound.length > 0 && (
                              <div className="font-mono text-[11px] text-cream-text2 break-all">
                                Unmatched: {bulkEnrollResult.notFound.slice(0, 8).join(', ')}
                                {bulkEnrollResult.notFound.length > 8
                                  ? ` (+${bulkEnrollResult.notFound.length - 8} more)`
                                  : ''}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  {rosterError && (
                    <p
                      className="mt-2 rounded-[12px] border border-semantic-red/30 bg-semantic-red/10 px-3 py-2 text-xs font-medium text-semantic-red-dark"
                      role="alert"
                    >
                      {rosterError}
                    </p>
                  )}
                  <p className="mt-1.5 text-[11px] text-cream-text2">
                    Share join code <span className="font-mono font-bold text-gold-800 dark:text-gold-400 bg-gold-500/10 px-1.5 py-0.5 rounded-[6px]">{activeRosterClass.joinCode}</span> for learners to join from the mobile app, or enroll an existing student by exact Email or User ID.
                  </p>
                </div>
              )}

              <div>
                <h3 className="font-display text-sm font-semibold text-cream-text">
                  Enrolled Students ({enrolled.length})
                </h3>
                {enrolled.length === 0 ? (
                  <p className="mt-2 rounded-[16px] border border-cream-border bg-cream-tint/35 px-4 py-6 text-center text-xs text-cream-text2">
                    No students enrolled in this class yet. Use the controls above or share the join code to add learners.
                  </p>
                ) : (
                  <div className="mt-2 divide-y divide-cream-border/60 rounded-[20px] border border-cream-border bg-cream-surface">
                    {enrolled.map((student) => {
                      const prog = progressMap.get(student.userId);
                      const mastery = prog?.overallMasteryPercentage ?? 0;
                      const completed = prog?.totalLessonsCompleted ?? 0;
                      const needsSupport = mastery < 50 || student.streakDays === 0;

                      return (
                        <div
                          key={student.userId}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-sm text-cream-text truncate">
                                {student.name}
                              </span>
                              {needsSupport && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-terracotta">
                                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                  <span>Needs support</span>
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-xs text-cream-text2">
                              Lvl <span className="font-mono">{student.level}</span> ·{' '}
                              <span className="font-mono text-gold-800 dark:text-gold-400 font-bold">
                                {student.totalXp.toLocaleString()} XP
                              </span>{' '}
                              · <span className="font-mono">{student.streakDays}d</span> streak ·{' '}
                              <span className="font-mono">
                                {completed}/{lessons.length}
                              </span>{' '}
                              lessons
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`font-mono text-xs font-bold tabular-nums ${
                                mastery >= 70
                                  ? 'text-semantic-green-dark'
                                  : mastery >= 40
                                    ? 'text-gold-800'
                                    : 'text-terracotta'
                              }`}
                            >
                              {mastery}%
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setRosterClassId(null);
                                onInspectProgress(student.userId);
                              }}
                              className="brand-btn-secondary px-2.5 py-1 text-xs text-forest-500"
                            >
                              Stars
                            </button>
                            {!adminGovernanceOnly && activeRosterClass.status !== 'archived' && (
                              <button
                                type="button"
                                disabled={rosterSaving}
                                onClick={() =>
                                  void handleRemoveFromRoster(activeRosterClass, student.userId)
                                }
                                className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark disabled:opacity-50"
                                aria-label={`Remove ${student.name} from class`}
                                title="Remove from class"
                              >
                                <UserMinus className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </SlideOverDrawer>

      {/* Create / Edit Classroom Drawer */}
      <SlideOverDrawer
        open={drawerOpen}
        title={editingClass ? `Edit Classroom: ${editingClass.name}` : 'Create Classroom'}
        subtitle={editingClass ? `ID: ${editingClass.classId}` : 'New Teaching Cohort'}
        copyId={editingClass?.classId}
        hasUnsavedChanges={isFormDirty}
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="class-name" className="block text-xs font-bold text-cream-text">
                Classroom / Cohort Name
              </label>
              <input
                id="class-name"
                type="text"
                value={formState.name}
                onChange={(e) => setFormState((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="e.g., Grade 4 Mansaka — Section A"
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
                required
              />
            </div>

            <div>
              <label htmlFor="class-code" className="block text-xs font-bold text-cream-text">
                Join Code
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  id="class-code"
                  type="text"
                  value={formState.joinCode}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, joinCode: e.target.value.toUpperCase() }))
                  }
                  className="brand-input flex-1 px-3.5 py-2 font-mono text-sm uppercase"
                  required
                />
                <button
                  type="button"
                  onClick={() =>
                    setFormState((prev) => ({
                      ...prev,
                      joinCode: generateUniqueJoinCode(
                        prev.name || 'MANSAKA',
                        existingJoinCodes
                      ),
                    }))
                  }
                  title="Generate a unique join code"
                  className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-forest-600" aria-hidden="true" />
                  <span>{editingClass ? 'Regenerate' : 'Generate'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="class-school" className="block text-xs font-bold text-cream-text">
                School or Learning Center
              </label>
              <input
                id="class-school"
                type="text"
                value={formState.schoolOrCenter}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, schoolOrCenter: e.target.value }))
                }
                placeholder="e.g., Maragusan Central School"
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="class-school-year" className="block text-xs font-bold text-cream-text">
                School Year
              </label>
              <input
                id="class-school-year"
                type="text"
                list="classroom-school-year-options"
                value={formState.schoolYear ?? ''}
                onChange={(e) => {
                  setFormState((prev) => ({ ...prev, schoolYear: e.target.value }));
                  if (formError) setFormError(null);
                }}
                onBlur={() => {
                  const normalized = normalizeAndValidateSchoolYear(formState.schoolYear ?? '');
                  if (!normalized.error) {
                    setFormState((prev) => ({ ...prev, schoolYear: normalized.value }));
                  }
                }}
                placeholder={`e.g., ${getDefaultSchoolYear()}`}
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm"
              />
              <datalist id="classroom-school-year-options">
                {suggestedSchoolYears.map((sy) => (
                  <option key={sy} value={sy} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label htmlFor="class-educator" className="block text-xs font-bold text-cream-text">
              Lead Educator
            </label>
            {isAdminPreview && educatorAccounts.length > 0 ? (
              <select
                id="class-educator"
                value={formState.educatorEmail}
                onChange={(e) => {
                  const selectedEmail = e.target.value;
                  const matched = educatorAccounts.find(
                    (acc) => acc.email.toLowerCase() === selectedEmail.toLowerCase()
                  );
                  setFormState((prev) => ({
                    ...prev,
                    educatorEmail: matched?.email ?? selectedEmail,
                    educatorUid: matched?.userId ?? prev.educatorUid,
                  }));
                }}
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
              >
                {formState.educatorEmail &&
                  !educatorAccounts.some(
                    (acc) => acc.email.toLowerCase() === formState.educatorEmail.toLowerCase()
                  ) && (
                    <option value={formState.educatorEmail}>
                      {formState.educatorEmail} (Current Lead)
                    </option>
                  )}
                {educatorAccounts.map((acc) => (
                  <option key={acc.userId} value={acc.email}>
                    {acc.email}
                  </option>
                ))}
              </select>
            ) : (
              <>
                <input
                  id="class-educator"
                  type="email"
                  value={formState.educatorEmail}
                  disabled
                  className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm disabled:bg-cream-tint/60 disabled:text-cream-text2"
                />
                <p className="mt-1 text-[11px] text-cream-text2">
                  Ownership stays synced to your Lead Educator account. Administrators can reassign ownership from the Classrooms table.
                </p>
              </>
            )}
          </div>

          <div>
            <span className="block text-xs font-bold text-cream-text">
              Assigned Learning Units ({formState.assignedUnitIds.length} selected)
            </span>
            <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto rounded-[16px] border border-cream-border bg-cream-tint/35 p-3">
              {sortedUnits.length === 0 ? (
                <p className="text-xs text-cream-text2">No curriculum units available yet.</p>
              ) : (
                sortedUnits.map((unit) => {
                  const checked = formState.assignedUnitIds.includes(unit.unitId);
                  return (
                    <label
                      key={unit.unitId}
                      className="flex cursor-pointer items-center gap-2.5 rounded-[12px] px-2 py-1.5 text-xs hover:bg-gold-50"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleUnitInForm(unit.unitId)}
                        className="h-4 w-4 accent-forest-500"
                      />
                      <span className="font-mono font-semibold text-forest-500">
                        Unit {unit.unitNumber}
                      </span>
                      <span className="font-semibold text-cream-text truncate">{unit.title}</span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="block text-xs font-bold text-cream-text">
                Enrolled Students ({formState.studentIds.length} selected)
              </span>
            </div>
            <input
              type="search"
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              placeholder="Filter learners by name..."
              className="brand-input mt-1.5 w-full px-3 py-1.5 text-xs"
              aria-label="Filter learners for enrollment"
            />
            <div className="mt-2 max-h-44 space-y-1 overflow-y-auto rounded-[16px] border border-cream-border bg-cream-tint/35 p-3">
              {filteredModalStudents.length === 0 ? (
                <p className="text-xs text-cream-text2">No learners found.</p>
              ) : (
                filteredModalStudents.map((u) => {
                  const checked = formState.studentIds.includes(u.userId);
                  return (
                    <label
                      key={u.userId}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-[12px] px-2 py-1.5 text-xs hover:bg-gold-50"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleStudentInForm(u.userId)}
                          className="h-4 w-4 accent-forest-500"
                        />
                        <span className="font-semibold text-cream-text truncate">{u.name}</span>
                      </span>
                      <span className="font-mono text-[11px] text-cream-text2 shrink-0">
                        Lvl {u.level} · {u.totalXp.toLocaleString()} XP
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div>
            <label htmlFor="class-notes" className="block text-xs font-bold text-cream-text">
              Pacing &amp; Teaching Notes
            </label>
            <textarea
              id="class-notes"
              rows={2}
              value={formState.notes ?? ''}
              onChange={(e) => setFormState((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder="Weekly focus, cultural notes, or pronunciation reminders..."
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
            />
          </div>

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
              {saving ? 'Saving...' : editingClass ? 'Update Classroom' : 'Create Classroom'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      {/* Admin Reassign Lead Educator Drawer */}
      <SlideOverDrawer
        open={Boolean(reassigningClass)}
        title={reassigningClass ? `Reassign Lead Educator` : 'Reassign Lead Educator'}
        subtitle={
          reassigningClass
            ? `${reassigningClass.name}${reassigningClass.schoolYear ? ` · SY ${reassigningClass.schoolYear}` : ''}`
            : undefined
        }
        copyId={reassigningClass?.classId}
        hasUnsavedChanges={Boolean(
          reassigningClass &&
            reassignEmail.trim() !== (reassigningClass.educatorEmail ?? '').trim()
        )}
        onClose={() => setReassigningClass(null)}
      >
        {reassigningClass && (
          <form onSubmit={handleReassignSubmit} className="space-y-4">
            <div className="rounded-[16px] border border-cream-border bg-cream-tint/45 p-3.5 text-xs leading-relaxed text-cream-text2">
              Current Lead Educator:{' '}
              <span className="font-semibold text-cream-text">
                {reassigningClass.educatorEmail || 'Unassigned'}
              </span>
              . Reassigning transfers ownership of this classroom and its roster to the new educator.
            </div>

            {educatorAccounts.length > 0 && (
              <div>
                <label
                  htmlFor="reassign-educator-select"
                  className="block text-xs font-bold text-cream-text"
                >
                  Select Registered Educator
                </label>
                <select
                  id="reassign-educator-select"
                  value={
                    educatorAccounts.some(
                      (acc) => acc.email.toLowerCase() === reassignEmail.trim().toLowerCase()
                    )
                      ? reassignEmail.trim()
                      : ''
                  }
                  onChange={(e) => {
                    if (e.target.value) {
                      setReassignEmail(e.target.value);
                      if (reassignError) setReassignError(null);
                    }
                  }}
                  className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
                >
                  <option value="">Choose an educator account...</option>
                  {educatorAccounts.map((acc) => (
                    <option key={acc.userId} value={acc.email}>
                      {acc.email}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label
                htmlFor="reassign-educator-email"
                className="block text-xs font-bold text-cream-text"
              >
                New Lead Educator Email
              </label>
              <input
                id="reassign-educator-email"
                type="email"
                value={reassignEmail}
                onChange={(e) => {
                  setReassignEmail(e.target.value);
                  if (reassignError) setReassignError(null);
                }}
                placeholder="educator@example.com"
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
                required
              />
            </div>

            {reassignError && (
              <p
                className="rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 px-3.5 py-2.5 text-sm font-medium text-semantic-red-dark"
                role="alert"
              >
                {reassignError}
              </p>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-cream-border/70 pt-4">
              <button
                type="button"
                onClick={() => setReassigningClass(null)}
                className="brand-btn-secondary px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reassignSaving}
                className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50"
              >
                <UserCog className="h-4 w-4 text-gold-400" aria-hidden="true" />
                <span>{reassignSaving ? 'Reassigning...' : 'Save Lead Educator'}</span>
              </button>
            </div>
          </form>
        )}
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(deletingClass)}
        title="Delete Classroom"
        description={
          deletingClass
            ? `Delete "${deletingClass.name}"? Enrolled learner accounts and their personal progress will remain intact.`
            : ''
        }
        confirmLabel="Delete Classroom"
        isLoading={saving}
        error={deleteError}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setDeleteError(null);
          setDeletingClass(null);
        }}
      />
    </div>
  );
}
