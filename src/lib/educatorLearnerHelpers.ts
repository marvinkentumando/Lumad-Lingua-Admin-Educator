import type {
  AdminRole,
  Classroom,
  LearnerUser,
  LearningUnit,
  UserProgress,
} from '../types/lumad';

export interface EducatorLearnerRow {
  user: LearnerUser;
  enrolledClassrooms: Classroom[];
  schoolYears: string[];
  mastery: number;
  completedLessons: number;
  totalLessons: number;
  needsSupport: boolean;
  currentUnitTitle: string;
}

export interface LearnerLookupResult {
  user: LearnerUser | null;
  reason?: string;
}

export function lookupLearnerByIdentifier(
  users: LearnerUser[],
  identifier: string,
  userRoles?: Record<string, AdminRole>
): LearnerLookupResult {
  const clean = identifier.trim();
  if (!clean) {
    return { user: null, reason: 'Enter a student email address or User ID (UID).' };
  }

  const lower = clean.toLowerCase();
  const match =
    users.find((u) => u.userId === clean) ??
    users.find((u) => u.email.trim().toLowerCase() === lower) ??
    null;

  if (!match) {
    return {
      user: null,
      reason: `No learner account found matching "${clean}". Check the exact email or User ID.`,
    };
  }

  const role = userRoles?.[match.userId];
  if (role && role !== 'learner') {
    return {
      user: null,
      reason: `"${match.email || match.userId}" is a staff (${role}) account and cannot be enrolled as a learner.`,
    };
  }

  if (match.status === 'suspended') {
    return {
      user: null,
      reason: `Learner account "${match.name || match.email}" is currently suspended.`,
    };
  }

  return { user: match };
}

export function generateUniqueJoinCode(
  name: string,
  existingJoinCodes: Iterable<string> = []
): string {
  const used = new Set(Array.from(existingJoinCodes, (c) => c.trim().toUpperCase()).filter(Boolean));
  const prefix =
    name
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 5) || 'LUMAD';
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, 'X');
    const candidate = `${prefix}-${rand}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  return `${prefix}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export function buildEducatorLearnerRows(params: {
  users: LearnerUser[];
  classrooms: Classroom[];
  progressList: UserProgress[];
  lessonsCount: number;
  units: LearningUnit[];
  userRoles?: Record<string, AdminRole>;
  includeArchived?: boolean;
}): EducatorLearnerRow[] {
  const {
    users,
    classrooms,
    progressList,
    lessonsCount,
    units,
    userRoles,
    includeArchived = false,
  } = params;

  const userMap = new Map(users.map((u) => [u.userId, u]));
  const progressMap = new Map(progressList.map((p) => [p.userId, p]));
  const unitTitleMap = new Map(units.map((u) => [u.unitId, u.title]));

  const classroomsByStudent = new Map<string, Classroom[]>();
  for (const classroom of classrooms) {
    if (!includeArchived && classroom.status === 'archived') continue;
    for (const studentId of classroom.studentIds) {
      const role = userRoles?.[studentId];
      if (role && role !== 'learner') continue;
      const existing = classroomsByStudent.get(studentId);
      if (existing) {
        if (!existing.some((c) => c.classId === classroom.classId)) {
          existing.push(classroom);
        }
      } else {
        classroomsByStudent.set(studentId, [classroom]);
      }
    }
  }

  const rows: EducatorLearnerRow[] = [];
  for (const [studentId, enrolledClassrooms] of classroomsByStudent.entries()) {
    const role = userRoles?.[studentId];
    if (role && role !== 'learner') continue;
    const user = userMap.get(studentId);
    if (!user) continue;

    const prog = progressMap.get(studentId);
    const mastery = prog?.overallMasteryPercentage ?? 0;
    const completedLessons = prog?.totalLessonsCompleted ?? 0;
    const needsSupport = mastery < 50 || user.streakDays === 0;
    const schoolYears = Array.from(
      new Set(
        enrolledClassrooms
          .map((c) => (c.schoolYear ?? '').trim())
          .filter(Boolean)
      )
    ).sort((a, b) => b.localeCompare(a));

    rows.push({
      user,
      enrolledClassrooms: [...enrolledClassrooms].sort((a, b) => a.name.localeCompare(b.name)),
      schoolYears,
      mastery,
      completedLessons,
      totalLessons: lessonsCount,
      needsSupport,
      currentUnitTitle: unitTitleMap.get(user.currentUnitId) ?? 'Unassigned',
    });
  }

  return rows.sort((a, b) => a.user.name.localeCompare(b.user.name));
}
