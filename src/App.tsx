import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import { Database, MailCheck, ShieldAlert, X } from 'lucide-react';
import { AuthActionView, type PendingAuthAction } from './components/AuthActionView';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ForcePasswordChangeView } from './components/ForcePasswordChangeView';
import { Sidebar } from './components/Sidebar';
import { SignInView } from './components/SignInView';
import { TopNavbar } from './components/TopNavbar';

const AccountModal = lazy(() =>
  import('./components/AccountModal').then((m) => ({ default: m.AccountModal }))
);
const ActivitiesView = lazy(() =>
  import('./components/ActivitiesView').then((m) => ({ default: m.ActivitiesView }))
);
const AnalyticsDashboardView = lazy(() =>
  import('./components/AnalyticsDashboardView').then((m) => ({ default: m.AnalyticsDashboardView }))
);
const AudioRecordingsView = lazy(() =>
  import('./components/AudioRecordingsView').then((m) => ({ default: m.AudioRecordingsView }))
);
const AuditLogsView = lazy(() =>
  import('./components/AuditLogsView').then((m) => ({ default: m.AuditLogsView }))
);
const CurriculumHealthModal = lazy(() =>
  import('./components/CurriculumHealthModal').then((m) => ({ default: m.CurriculumHealthModal }))
);
const DataPortabilityModal = lazy(() =>
  import('./components/DataPortabilityModal').then((m) => ({ default: m.DataPortabilityModal }))
);
const EducatorClassroomsView = lazy(() =>
  import('./components/EducatorClassroomsView').then((m) => ({ default: m.EducatorClassroomsView }))
);
const EducatorLearnersView = lazy(() =>
  import('./components/EducatorLearnersView').then((m) => ({ default: m.EducatorLearnersView }))
);
const GlobalSearchModal = lazy(() =>
  import('./components/GlobalSearchModal').then((m) => ({ default: m.GlobalSearchModal }))
);
const LessonsView = lazy(() =>
  import('./components/LessonsView').then((m) => ({ default: m.LessonsView }))
);
const OverviewView = lazy(() =>
  import('./components/OverviewView').then((m) => ({ default: m.OverviewView }))
);
const PronunciationEvaluationView = lazy(() =>
  import('./components/PronunciationEvaluationView').then((m) => ({
    default: m.PronunciationEvaluationView,
  }))
);
const SentimentOverviewView = lazy(() =>
  import('./components/SentimentOverviewView').then((m) => ({ default: m.SentimentOverviewView }))
);
const SentimentCommunityView = lazy(() =>
  import('./components/SentimentCommunityView').then((m) => ({ default: m.SentimentCommunityView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const UnitsView = lazy(() =>
  import('./components/UnitsView').then((m) => ({ default: m.UnitsView }))
);
const UsersView = lazy(() =>
  import('./components/UsersView').then((m) => ({ default: m.UsersView }))
);
const VocabularyView = lazy(() =>
  import('./components/VocabularyView').then((m) => ({ default: m.VocabularyView }))
);
import {
  adminProvisionUser,
  completeFirstLoginServer,
  deleteAuthUserServer,
  requestBrandedEmailVerification,
  requestBrandedPasswordReset,
  subscribeNotificationStream,
  type ProvisionUserInput,
} from './lib/authService';
import { auth, googleProvider } from './lib/firebase';
import { lookupLearnerByIdentifier } from './lib/educatorLearnerHelpers';
import {
  batchUpdateFirestoreDocuments,
  bulkDeleteActivities,
  bulkDeleteLessons,
  bulkDeleteUnits,
  bulkDeleteVocabulary,
  bulkImportActivities,
  bulkImportLessonFlashcards,
  bulkImportLessons,
  bulkImportUnits,
  bulkImportVocabulary,
  bulkUpdateActivityAudioPaths,
  bulkUpdateLessonFlashcardAudioPaths,
  bulkUpdateVocabularyAudioReferences,
  clearAdminRoleCache,
  clearMustChangePassword,
  clearTelemetryCaches,
  createAppNotification,
  createFirestoreDocument,
  DEFAULT_APP_SETTINGS,
  deleteAdminRecord,
  deleteFirestoreDocument,
  deleteUserProgressRecord,
  ensureAdminBootstrap,
  fetchAdminRecords,
  fetchAppSettings,
  fetchAuditLogs,
  fetchAuditLogsPage,
  fetchFirstLoginState,
  fetchLumadSnapshot,
  fetchVocabularyEntries,
  importDatasetToFirestore,
  isCurrentUserSuspended,
  lookupLearnerInFirestore,
  markAllNotificationsRead,
  markNotificationRead,
  recordAuditLog,
  removeUserFromAllClassrooms,
  resolveAdminRole,
  saveAppSettings,
  seedMissingFirestoreData,
  setUserRole,
  subscribeToAdminRecords,
  subscribeToAppSettings,
  subscribeToAuditLogs,
  subscribeToLumadDatabase,
  subscribeToNotifications,
  updateAdminProfileName,
  updateFirestoreDocument,
  updateVocabularyCache,
} from './lib/firestoreService';
import type {
  AdminRecord,
  AdminRole,
  AppNotification,
  AppSettings,
  AuditActionType,
  AuditLogEntry,
  Classroom,
  CollectionName,
  LearnerUser,
  LearningActivity,
  LearningUnit,
  Lesson,
  LessonFlashcard,
  LumadDatabase,
  NavSection,
  NotificationCategory,
  VocabularyAudioReference,
  VocabularyEntry,
} from './types/lumad';

const SECTION_META: Record<NavSection, { title: string; subtitle: string }> = {
  overview: {
    title: 'Overview',
    subtitle: 'Mansaka curriculum hierarchy, dictionary coverage, and learner telemetry.',
  },
  analytics_dashboard: {
    title: 'Analytics & Mastery',
    subtitle:
      'Track learner mastery, per-lesson star ratings, quiz scores, XP impact, and speaking accuracy in one place.',
  },
  classrooms: {
    title: 'Classrooms & Cohorts',
    subtitle: 'Organize student cohorts, assign Mansaka units, monitor pacing, and export class reports.',
  },
  learning_units: {
    title: 'Learning Units',
    subtitle: 'Manage curriculum units, ordering, categories, and unlock states.',
  },
  lessons: {
    title: 'Lessons',
    subtitle: 'Manage unit lessons, ordering sequence, and completion XP rewards.',
  },
  learning_activities: {
    title: 'Learning Activities',
    subtitle: 'Author multiple choice, listening, arrangement, matching, and pronunciation drills.',
  },
  vocabulary: {
    title: 'Mansaka-English Dictionary',
    subtitle: 'Curate Mansaka terms, translations, example sentences, and reference audio links.',
  },
  audio_recordings: {
    title: 'Audio Recordings',
    subtitle: 'Manage native-speaker recordings in Supabase Storage, speaker metadata, archiving, and word links.',
  },
  users: {
    title: 'User Management',
    subtitle:
      'View all registered users, assign Administrator, Educator, or Learner roles, inspect progress, or manage accounts.',
  },
  learners: {
    title: 'My Learners',
    subtitle:
      'Track enrolled students across your classrooms, monitor mastery and study streaks, and manage class enrollments.',
  },
  system_settings: {
    title: 'System & Integration Settings',
    subtitle: 'Configure the Mansaka pronunciation algorithm, sentiment analysis model, and Apify scraper integration.',
  },
  sentiment_dashboard: {
    title: 'Sentiment Analytics',
    subtitle: 'High-level sentiment metrics, classification trends, simulator, and benchmark evaluation.',
  },
  sentiment_logs: {
    title: 'Sentiment Logs & Feed',
    subtitle: 'Real-time learner sentiment stream, bulk keyword dictionaries, and Apify community feed.',
  },
  sentiment_keywords: {
    title: 'Bulk Keywords & Datasets',
    subtitle: 'Curate positive, negative, and neutral keyword dictionaries for sentiment classification.',
  },
  sentiment_benchmarks: {
    title: 'Benchmarks & Community Feed',
    subtitle: 'Evaluate sentiment classification models against benchmark datasets and monitor Apify Facebook feeds.',
  },
  audit_logs: {
    title: 'Audit Log',
    subtitle: 'Track administrative actions, role changes, bulk imports, and security events.',
  },
  pronunciation_evaluation: {
    title: 'Pronunciation Model Evaluation',
    subtitle:
      'Compare DTW + HMM, DTW, and HMM acoustic scoring, threshold sensitivity, and native-speaker calibration.',
  },
};

const EDUCATOR_RESTRICTED_SECTIONS = new Set<NavSection>([
  'users',
  'system_settings',
  'sentiment_dashboard',
  'sentiment_logs',
  'sentiment_keywords',
  'sentiment_benchmarks',
  'pronunciation_evaluation',
  'audit_logs',
]);

function parseErrorMessage(err: unknown): { message: string; isPermissionError: boolean } {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: string; path?: string };
    const inner = parsed.error ?? raw;
    const isPerm =
      inner.toLowerCase().includes('permission') || inner.toLowerCase().includes('insufficient');
    return {
      message: parsed.path ? `${inner} (${parsed.path})` : inner,
      isPermissionError: isPerm,
    };
  } catch {
    const isPerm =
      raw.toLowerCase().includes('permission') || raw.toLowerCase().includes('insufficient');
    return { message: raw, isPermissionError: isPerm };
  }
}

function formatAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 8 characters with uppercase, lowercase, and a number.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is currently disabled for this workspace. Contact your system administrator.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for sign-in. Contact your system administrator.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed.';
  }
}

function parsePendingAuthActionFromUrl(): PendingAuthAction | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode');
  const oobCode = params.get('oobCode')?.trim();
  if (
    oobCode &&
    (mode === 'verifyEmail' || mode === 'resetPassword' || mode === 'recoverEmail')
  ) {
    return { mode, oobCode };
  }
  return null;
}

const VALID_NAV_SECTIONS = new Set<NavSection>([
  'overview',
  'analytics_dashboard',
  'users',
  'learners',
  'learning_units',
  'lessons',
  'learning_activities',
  'vocabulary',
  'audio_recordings',
  'classrooms',
  'system_settings',
  'sentiment_dashboard',
  'sentiment_logs',
  'sentiment_keywords',
  'sentiment_benchmarks',
  'pronunciation_evaluation',
  'audit_logs',
]);

function parseRouteFromHash(): { section: NavSection; filterId?: string } {
  if (typeof window === 'undefined') return { section: 'overview' };
  const rawHash = window.location.hash.replace(/^#\/?/, '');
  const [sectionRaw, queryRaw] = rawHash.split('?');
  const cleanSection = (sectionRaw ?? '').trim() as NavSection;
  let section = VALID_NAV_SECTIONS.has(cleanSection) ? cleanSection : 'overview';
  if ((section as string) === 'sentiment_keywords') section = 'sentiment_logs';
  if ((section as string) === 'sentiment_benchmarks') section = 'sentiment_dashboard';
  const params = new URLSearchParams(queryRaw ?? '');
  const filterId =
    section === 'lessons'
      ? params.get('unit') ?? undefined
      : section === 'learning_activities'
        ? params.get('lesson') ?? undefined
        : section === 'analytics_dashboard'
          ? params.get('focus') ?? undefined
          : undefined;
  return { section, filterId: filterId?.trim() || undefined };
}

function buildRouteHash(section: NavSection, filterId?: string): string {
  const cleanFilter = filterId?.trim();
  if (section === 'lessons' && cleanFilter && cleanFilter !== 'all') {
    return `#/${section}?unit=${encodeURIComponent(cleanFilter)}`;
  }
  if (section === 'learning_activities' && cleanFilter && cleanFilter !== 'all') {
    return `#/${section}?lesson=${encodeURIComponent(cleanFilter)}`;
  }
  if (section === 'analytics_dashboard' && cleanFilter) {
    return `#/${section}?focus=${encodeURIComponent(cleanFilter)}`;
  }
  return `#/${section}`;
}

export default function App() {
  const initialRoute = useMemo(() => parseRouteFromHash(), []);
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [adminRole, setAdminRole] = useState<AdminRole>('learner');
  const [previewRole, setPreviewRole] = useState<AdminRole | null>(null);
  const [db, setDb] = useState<LumadDatabase | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [adminRoles, setAdminRoles] = useState<Record<string, AdminRole>>({});
  const [adminRecords, setAdminRecords] = useState<AdminRecord[]>([]);
  const [adminSyncError, setAdminSyncError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [activeSection, setActiveSection] = useState<NavSection>(initialRoute.section);
  const [unitFilterForLessons, setUnitFilterForLessons] = useState<string>(
    initialRoute.section === 'lessons' && initialRoute.filterId ? initialRoute.filterId : 'all'
  );
  const [lessonFilterForActivities, setLessonFilterForActivities] = useState<string>(
    initialRoute.section === 'learning_activities' && initialRoute.filterId
      ? initialRoute.filterId
      : 'all'
  );
  const [analyticsFocusUserId, setAnalyticsFocusUserId] = useState<string | undefined>(
    initialRoute.section === 'analytics_dashboard' ? initialRoute.filterId : undefined
  );
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [pendingNavConfirm, setPendingNavConfirm] = useState<{
    section: NavSection;
    filterId?: string;
  } | null>(null);
  const [portabilityOpen, setPortabilityOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [healthAuditOpen, setHealthAuditOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const stored = localStorage.getItem('lumad_theme');
    if (stored) return stored === 'dark';
    return document.documentElement.classList.contains('dark');
  });

  const handleToggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      if (next) {
        document.documentElement.classList.add('dark');
        localStorage.setItem('lumad_theme', 'dark');
      } else {
        document.documentElement.classList.remove('dark');
        localStorage.setItem('lumad_theme', 'light');
      }
      return next;
    });
  };

  const [pendingAuthAction, setPendingAuthAction] = useState<PendingAuthAction | null>(() =>
    parsePendingAuthActionFromUrl()
  );
  const recentPasswordResetEmailRef = useRef<string | null>(null);
  const [roleResolutionError, setRoleResolutionError] = useState<string | null>(null);
  const [retryingRoleCheck, setRetryingRoleCheck] = useState(false);

  const [emailVerified, setEmailVerified] = useState(false);
  const [accountSuspended, setAccountSuspended] = useState(false);
  const [firstLoginState, setFirstLoginState] = useState<{
    mustChangePassword: boolean;
    tempPasswordExpiresAt?: string;
  } | null>(null);
  const [verificationSending, setVerificationSending] = useState(false);
  const [verificationRefreshing, setVerificationRefreshing] = useState(false);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [sseNotifications, setSseNotifications] = useState<AppNotification[]>([]);
  const [notificationsSyncNotice, setNotificationsSyncNotice] = useState<string | null>(null);
  const [locallyReadIds, setLocallyReadIds] = useState<Set<string>>(() => new Set());
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [olderAuditLogs, setOlderAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditLogsHasMore, setAuditLogsHasMore] = useState(false);
  const [loadingMoreAuditLogs, setLoadingMoreAuditLogs] = useState(false);
  const [auditLogsLoading, setAuditLogsLoading] = useState(false);
  const [auditSyncError, setAuditSyncError] = useState<string | null>(null);

  const mergedAuditLogs = useMemo(() => {
    if (olderAuditLogs.length === 0) return auditLogs;
    const byId = new Map<string, AuditLogEntry>();
    for (const entry of olderAuditLogs) byId.set(entry.id, entry);
    for (const entry of auditLogs) byId.set(entry.id, entry);
    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [auditLogs, olderAuditLogs]);

  const activeRole: AdminRole = adminRole === 'admin' && previewRole ? previewRole : adminRole;
  const isEducatorView = activeRole === 'educator';
  const isPasswordProviderUser = Boolean(
    currentUser?.providerData.some((p) => p.providerId === 'password')
  );
  const requiresEmailVerificationGate = Boolean(
    currentUser &&
      adminRole !== 'learner' &&
      !emailVerified &&
      isPasswordProviderUser &&
      !firstLoginState?.mustChangePassword
  );

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!db || !currentUser || adminRole === 'learner') return;
    const handleShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [db, currentUser, adminRole]);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem('lumad_recent_pw_reset_email');
      if (saved) recentPasswordResetEmailRef.current = saved;
    } catch {
      // Ignore sessionStorage errors
    }
  }, []);

  const resolveUserSessionState = useCallback(async (user: User) => {
    let role: AdminRole = 'learner';
    let suspended = false;
    let nextFirstLogin: { mustChangePassword: boolean; tempPasswordExpiresAt?: string } = {
      mustChangePassword: false,
    };
    let resolutionErr: string | null = null;

    if (recentPasswordResetEmailRef.current === null) {
      try {
        const saved = sessionStorage.getItem('lumad_recent_pw_reset_email');
        if (saved) recentPasswordResetEmailRef.current = saved;
      } catch {
        // Ignore sessionStorage errors
      }
    }

    try {
      const [resolvedRole, isSusp, firstLogin] = await Promise.race([
        Promise.all([
          resolveAdminRole(user),
          isCurrentUserSuspended(user.uid),
          fetchFirstLoginState(user.uid),
        ]),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('ROLE_CHECK_TIMEOUT')), 12_000)
        ),
      ]);
      role = resolvedRole;
      suspended = isSusp;
      nextFirstLogin = firstLogin;
    } catch {
      const verifiedBootstrap =
        user.emailVerified === true &&
        Boolean(user.email) &&
        user.email!.toLowerCase() === 'marvinkentumando@gmail.com';
      if (verifiedBootstrap) {
        role = 'admin';
      } else {
        resolutionErr =
          'We could not verify your portal permissions due to a slow or interrupted network connection.';
      }
    }

    if (!resolutionErr && nextFirstLogin.mustChangePassword) {
      const sameTabResetMatches = Boolean(
        recentPasswordResetEmailRef.current &&
          user.email?.toLowerCase() === recentPasswordResetEmailRef.current
      );
      if (sameTabResetMatches) {
        recentPasswordResetEmailRef.current = null;
        try {
          sessionStorage.removeItem('lumad_recent_pw_reset_email');
        } catch {
          // Ignore sessionStorage errors
        }
        try {
          const { persistedByServer } = await completeFirstLoginServer({
            fromPasswordReset: true,
          });
          if (!persistedByServer) {
            await clearMustChangePassword(user.uid);
          }
        } catch {
          await clearMustChangePassword(user.uid).catch(() => {});
        }
        nextFirstLogin = { mustChangePassword: false };
      } else {
        try {
          const syncRes = await completeFirstLoginServer({ syncIfReset: true });
          if (syncRes.syncedFromReset) {
            if (!syncRes.persistedByServer) {
              await clearMustChangePassword(user.uid).catch(() => {});
            }
            nextFirstLogin = { mustChangePassword: false };
          }
        } catch {
          // Non-blocking fallback: keep forced change gate active
        }
      }
    }

    if (!suspended && !resolutionErr) {
      if (role === 'admin') {
        void ensureAdminBootstrap(user);
      }

      try {
        const loggedUid = sessionStorage.getItem('lumad_session_logged_uid');
        if (loggedUid !== user.uid) {
          sessionStorage.setItem('lumad_session_logged_uid', user.uid);
          void recordAuditLog({
            action: 'login',
            collection: 'auth_sessions',
            targetId: user.uid,
            summary: `Signed in (${user.email ?? user.uid}) as ${role}`,
            actorRole: role,
            actorName: user.displayName ?? undefined,
            status: 'success',
            details: {
              emailVerified: user.emailVerified,
              providers: user.providerData.map((p) => p.providerId),
            },
          }).catch(() => {});
        }
      } catch {
        // Ignore sessionStorage errors
      }
    }

    return { role, suspended, nextFirstLogin, resolutionErr };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        if (cancelled) return;
        setCurrentUser(null);
        setEmailVerified(false);
        setAccountSuspended(false);
        setRoleResolutionError(null);
        setFirstLoginState(null);
        setAdminRole('learner');
        setPreviewRole(null);
        setAuthReady(true);
        return;
      }

      const resolved = await resolveUserSessionState(user);
      if (cancelled) return;
      setCurrentUser(user);
      setEmailVerified(Boolean(user.emailVerified));
      setAccountSuspended(resolved.suspended);
      setRoleResolutionError(resolved.resolutionErr);
      setFirstLoginState(resolved.nextFirstLogin);
      setAdminRole(resolved.suspended ? 'learner' : resolved.role);
      setPreviewRole(null);
      setAuthReady(true);
    });
    return () => {
      cancelled = true;
      unsubAuth();
    };
  }, [resolveUserSessionState]);

  const handleRetryRoleResolution = async () => {
    if (!auth.currentUser) return;
    setRetryingRoleCheck(true);
    try {
      clearAdminRoleCache(auth.currentUser.uid);
      const resolved = await resolveUserSessionState(auth.currentUser);
      setEmailVerified(Boolean(auth.currentUser.emailVerified));
      setAccountSuspended(resolved.suspended);
      setRoleResolutionError(resolved.resolutionErr);
      setFirstLoginState(resolved.nextFirstLogin);
      setAdminRole(resolved.suspended ? 'learner' : resolved.role);
    } finally {
      setRetryingRoleCheck(false);
    }
  };

  useEffect(() => {
    const uid = currentUser?.uid;
    if (!uid) {
      setLocallyReadIds(new Set());
      return;
    }
    try {
      const readRaw = localStorage.getItem(`lumad_notif_read_${uid}`);
      const parsed = JSON.parse(readRaw || '[]');
      setLocallyReadIds(new Set(Array.isArray(parsed) ? (parsed as string[]) : []));
    } catch {
      setLocallyReadIds(new Set());
    }
  }, [currentUser?.uid]);

  useEffect(() => {
    if (activeRole !== 'admin' && EDUCATOR_RESTRICTED_SECTIONS.has(activeSection)) {
      setActiveSection('overview');
      if (typeof window !== 'undefined' && window.location.hash !== '#/overview') {
        window.history.replaceState(null, '', '#/overview');
      }
    }
  }, [activeRole, activeSection]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleHashNavigation = () => {
      const next = parseRouteFromHash();
      if (activeRole !== 'admin' && EDUCATOR_RESTRICTED_SECTIONS.has(next.section)) {
        setActiveSection('overview');
        window.history.replaceState(null, '', '#/overview');
        return;
      }
      if (next.section === 'lessons') {
        setUnitFilterForLessons(next.filterId ?? 'all');
      } else if (next.section === 'learning_activities') {
        setLessonFilterForActivities(next.filterId ?? 'all');
      } else if (next.section === 'analytics_dashboard') {
        setAnalyticsFocusUserId(next.filterId);
      }
      setActiveSection(next.section);
    };
    window.addEventListener('hashchange', handleHashNavigation);
    window.addEventListener('popstate', handleHashNavigation);
    return () => {
      window.removeEventListener('hashchange', handleHashNavigation);
      window.removeEventListener('popstate', handleHashNavigation);
    };
  }, [activeRole]);

  useEffect(() => {
    if (!authReady) return;
    if (
      !currentUser ||
      adminRole === 'learner' ||
      Boolean(roleResolutionError) ||
      accountSuspended ||
      firstLoginState?.mustChangePassword ||
      requiresEmailVerificationGate
    ) {
      setLoading(false);
      setError(null);
      setPermissionBlocked(false);
      return;
    }

    setLoading(true);
    setError(null);
    setPermissionBlocked(false);

    const unsubscribe = subscribeToLumadDatabase(
      adminRole,
      (snapshot) => {
        setDb(snapshot);
        setLoading(false);
        setPermissionBlocked(false);
        setError(null);
      },
      (err) => {
        const parsed = parseErrorMessage(err);
        setLoading(false);
        if (parsed.isPermissionError && !auth.currentUser) {
          setPermissionBlocked(true);
          setError(null);
        } else {
          setError(parsed.message);
        }
      }
    );

    const unsubAdmins = subscribeToAdminRecords(
      (records) => {
        setAdminRecords(records);
        const rolesMap: Record<string, AdminRole> = {};
        for (const rec of records) {
          rolesMap[rec.userId] = rec.role;
        }
        setAdminRoles(rolesMap);
        setAdminSyncError(null);
      },
      (err) => {
        const parsed = parseErrorMessage(err);
        setAdminSyncError(parsed.message);
      }
    );

    const unsubSettings = subscribeToAppSettings(
      (nextSettings) => {
        setAppSettings(nextSettings);
      },
      (err) => {
        const parsed = parseErrorMessage(err);
        if (!parsed.isPermissionError) {
          setError(parsed.message);
        }
      }
    );

    const unsubNotifications = subscribeToNotifications(
      (items) => {
        setNotifications(items);
        setNotificationsSyncNotice(null);
      },
      (err) => {
        const parsed = parseErrorMessage(err);
        setNotificationsSyncNotice(
          parsed.isPermissionError
            ? 'Firestore rules restrict notifications sync; showing session & real-time alerts.'
            : parsed.message
        );
      }
    );

    const unsubSse = subscribeNotificationStream((incoming) => {
      if (incoming.length === 0) return;
      setSseNotifications((prev) => {
        const byId = new Map(prev.map((n) => [n.id, n]));
        for (const item of incoming) {
          byId.set(item.id, item);
        }
        return Array.from(byId.values())
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, 40);
      });
    });

    return () => {
      unsubscribe();
      unsubAdmins();
      unsubSettings();
      unsubNotifications();
      unsubSse();
    };
  }, [
    authReady,
    currentUser,
    adminRole,
    roleResolutionError,
    accountSuspended,
    firstLoginState?.mustChangePassword,
    requiresEmailVerificationGate,
  ]);

  useEffect(() => {
    if (
      !authReady ||
      !currentUser ||
      activeRole !== 'admin' ||
      Boolean(roleResolutionError) ||
      accountSuspended ||
      firstLoginState?.mustChangePassword ||
      requiresEmailVerificationGate
    ) {
      return;
    }
    setAuditLogsLoading(true);
    const unsubAudit = subscribeToAuditLogs(
      (entries) => {
        setAuditLogs(entries);
        setAuditLogsHasMore((prev) => prev || entries.length >= 100);
        setAuditSyncError(null);
        setAuditLogsLoading(false);
      },
      (err) => {
        const parsed = parseErrorMessage(err);
        setAuditSyncError(parsed.message);
        setAuditLogsLoading(false);
      }
    );
    return () => {
      unsubAudit();
    };
  }, [
    authReady,
    currentUser,
    activeRole,
    roleResolutionError,
    accountSuspended,
    firstLoginState?.mustChangePassword,
    requiresEmailVerificationGate,
  ]);

  const handleRefresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [snapshot, nextSettings] = await Promise.all([
        fetchLumadSnapshot(adminRole),
        fetchAppSettings().catch(() => DEFAULT_APP_SETTINGS),
      ]);
      setDb(snapshot);
      setAppSettings(nextSettings);
      setPermissionBlocked(false);
      try {
        const records = await fetchAdminRecords();
        setAdminRecords(records);
        const rolesMap: Record<string, AdminRole> = {};
        for (const rec of records) {
          rolesMap[rec.userId] = rec.role;
        }
        setAdminRoles(rolesMap);
        setAdminSyncError(null);
      } catch (adminErr) {
        const parsed = parseErrorMessage(adminErr);
        setAdminSyncError(parsed.message);
      }
      if (activeRole === 'admin') {
        try {
          const entries = await fetchAuditLogs();
          setAuditLogs(entries);
          setAuditSyncError(null);
        } catch (auditErr) {
          const parsed = parseErrorMessage(auditErr);
          setAuditSyncError(parsed.message);
        }
      }
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
    } finally {
      setLoading(false);
    }
  }, [adminRole, activeRole]);

  const logAdminEvent = useCallback(
    (params: {
      action: AuditActionType;
      collection: string;
      targetId?: string;
      summary: string;
      notificationTitle: string;
      notificationMessage: string;
      category: NotificationCategory;
      targetSection?: NavSection;
      status?: 'success' | 'failed';
      recipientRoles?: AdminRole[];
      recipientUid?: string;
      skipNotification?: boolean;
      details?: Record<string, unknown>;
    }) => {
      if (!currentUser) return;
      const actorRoleForLog = adminRole;
      const effectiveDetails =
        adminRole === 'admin' && previewRole
          ? { ...(params.details ?? {}), previewingAs: previewRole }
          : params.details;
      const actorEmailForLog = currentUser.email ?? 'unknown';
      const actorUidForLog = currentUser.uid;
      const actorNameForLog =
        currentUser.displayName?.trim() ||
        (actorEmailForLog !== 'unknown' ? actorEmailForLog.split('@')[0] : 'Staff User');
      const statusForLog = params.status ?? 'success';

      void recordAuditLog({
        action: params.action,
        collection: params.collection,
        targetId: params.targetId,
        summary: params.summary,
        actorRole: actorRoleForLog,
        actorName: actorNameForLog,
        status: statusForLog,
        details: effectiveDetails,
      }).catch(() => {
        const localEntry: AuditLogEntry = {
          id: `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          action: params.action,
          collection: params.collection,
          targetId: params.targetId,
          summary: params.summary,
          actorUid: actorUidForLog,
          actorName: actorNameForLog,
          actorEmail: actorEmailForLog,
          actorRole: actorRoleForLog,
          status: statusForLog,
          details: effectiveDetails,
          createdAt: new Date().toISOString(),
        };
        setAuditLogs((prev) => [localEntry, ...prev].slice(0, 100));
      });

      if (!params.skipNotification) {
        const defaultRoles: AdminRole[] =
          params.recipientRoles ??
          (params.category === 'security' || params.category === 'users' || params.category === 'system'
            ? ['admin']
            : ['admin', 'educator']);
        void createAppNotification({
          title: params.notificationTitle,
          message: params.notificationMessage,
          category: params.category,
          targetSection: params.targetSection,
          actorEmail: actorEmailForLog,
          recipientRoles: defaultRoles,
          recipientUid: params.recipientUid,
        }).catch(() => {
          const localNotif: AppNotification = {
            id: `local_notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            title: params.notificationTitle,
            message: params.notificationMessage,
            category: params.category,
            targetSection: params.targetSection,
            actorEmail: actorEmailForLog,
            recipientRoles: defaultRoles,
            recipientUid: params.recipientUid,
            readBy: [],
            createdAt: new Date().toISOString(),
          };
          setNotifications((prev) => [localNotif, ...prev].slice(0, 40));
        });
      }
    },
    [currentUser, adminRole, previewRole]
  );

  const handleRefreshAuditLogs = useCallback(async () => {
    setAuditLogsLoading(true);
    try {
      const page = await fetchAuditLogsPage({ pageSize: 100 });
      setAuditLogs(page.entries);
      setOlderAuditLogs([]);
      setAuditLogsHasMore(page.hasMore);
      setAuditSyncError(null);
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setAuditSyncError(parsed.message);
    } finally {
      setAuditLogsLoading(false);
    }
  }, []);

  const handleLoadMoreAuditLogs = useCallback(async () => {
    if (loadingMoreAuditLogs || !auditLogsHasMore) return;
    const oldest = mergedAuditLogs[mergedAuditLogs.length - 1];
    if (!oldest) return;
    setLoadingMoreAuditLogs(true);
    try {
      const page = await fetchAuditLogsPage({ pageSize: 100, cursorIso: oldest.createdAt });
      setOlderAuditLogs((prev) => {
        const byId = new Map<string, AuditLogEntry>();
        for (const item of prev) byId.set(item.id, item);
        for (const item of page.entries) byId.set(item.id, item);
        return Array.from(byId.values());
      });
      setAuditLogsHasMore(page.hasMore);
      setAuditSyncError(null);
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setAuditSyncError(parsed.message);
    } finally {
      setLoadingMoreAuditLogs(false);
    }
  }, [loadingMoreAuditLogs, auditLogsHasMore, mergedAuditLogs]);

  const mergedNotifications = useMemo(() => {
    const byId = new Map<string, AppNotification>();
    for (const item of sseNotifications) {
      byId.set(item.id, item);
    }
    for (const item of notifications) {
      byId.set(item.id, item);
    }
    const combined = Array.from(byId.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    if (!currentUser) return combined;
    return combined
      .filter((item) => {
        if (item.recipientUid && item.recipientUid !== currentUser.uid) {
          return false;
        }
        if (
          Array.isArray(item.recipientRoles) &&
          item.recipientRoles.length > 0 &&
          !item.recipientRoles.includes(activeRole)
        ) {
          return false;
        }
        return true;
      })
      .map((item) => {
        if (locallyReadIds.has(item.id) && !item.readBy.includes(currentUser.uid)) {
          return { ...item, readBy: [...item.readBy, currentUser.uid] };
        }
        return item;
      });
  }, [notifications, sseNotifications, locallyReadIds, currentUser, activeRole]);

  const firestoreNotificationIds = useMemo(
    () => new Set(notifications.map((n) => n.id)),
    [notifications]
  );

  const persistLocalReadSet = useCallback((uid: string, readSet: Set<string>) => {
    try {
      localStorage.setItem(`lumad_notif_read_${uid}`, JSON.stringify(Array.from(readSet).slice(-200)));
    } catch {
      // Ignore localStorage quota/privacy errors
    }
  }, []);

  const handleMarkNotificationRead = useCallback(
    (notificationId: string) => {
      const uid = currentUser?.uid;
      if (!uid) return;
      const nextRead = new Set(locallyReadIds);
      nextRead.add(notificationId);
      setLocallyReadIds(nextRead);
      persistLocalReadSet(uid, nextRead);
      if (
        firestoreNotificationIds.has(notificationId) ||
        (!notificationId.startsWith('local_') &&
          !notificationId.startsWith('sse_') &&
          !notificationId.startsWith('cron_'))
      ) {
        void markNotificationRead(notificationId, uid).catch(() => {});
      }
    },
    [currentUser?.uid, firestoreNotificationIds, locallyReadIds, persistLocalReadSet]
  );

  const handleMarkAllNotificationsRead = useCallback(() => {
    const uid = currentUser?.uid;
    if (!uid) return;
    const unreadIds = mergedNotifications
      .filter((n) => !n.readBy.includes(uid))
      .map((n) => n.id);
    if (unreadIds.length === 0) return;
    const nextRead = new Set(locallyReadIds);
    for (const id of unreadIds) {
      nextRead.add(id);
    }
    setLocallyReadIds(nextRead);
    persistLocalReadSet(uid, nextRead);
    const remoteIds = unreadIds.filter(
      (id) =>
        firestoreNotificationIds.has(id) ||
        (!id.startsWith('local_') && !id.startsWith('sse_') && !id.startsWith('cron_'))
    );
    if (remoteIds.length > 0) {
      void markAllNotificationsRead(remoteIds, uid).catch(() => {});
    }
  }, [
    currentUser?.uid,
    firestoreNotificationIds,
    mergedNotifications,
    locallyReadIds,
    persistLocalReadSet,
  ]);

  const handleSaveSettings = async (
    next: Pick<AppSettings, 'pronunciationAlgorithm' | 'sentimentAnalysisModel' | 'apifyEnabled'>
  ) => {
    try {
      await saveAppSettings(next);
      logAdminEvent({
        action: 'settings_update',
        collection: 'system_config',
        targetId: 'app_settings',
        summary: `Updated system settings (Speech: ${next.pronunciationAlgorithm}, Sentiment: ${next.sentimentAnalysisModel}, Apify: ${next.apifyEnabled ? 'enabled' : 'disabled'})`,
        notificationTitle: 'System settings updated',
        notificationMessage: `Speech model: ${next.pronunciationAlgorithm}, Sentiment: ${next.sentimentAnalysisModel}`,
        category: 'system',
        targetSection: 'system_settings',
        details: next,
      });
      showToast('System settings saved.');
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Signed in to Firebase.');
    } catch (err) {
      const msg = formatAuthError(err);
      setError(msg);
      throw new Error(msg);
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setError(null);
    try {
      await signInWithEmailAndPassword(auth, email, password);
      showToast('Signed in to Firebase.');
    } catch (err) {
      const msg = formatAuthError(err);
      throw new Error(msg);
    }
  };

  const handlePasswordReset = async (email: string) => {
    setError(null);
    try {
      await requestBrandedPasswordReset(email);
      showToast('Password reset link sent.');
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message.toLowerCase().includes('failed to fetch') || message.toLowerCase().includes('network')) {
        try {
          await sendPasswordResetEmail(auth, email);
          showToast('Password reset email sent.');
          return;
        } catch (fbErr) {
          throw new Error(formatAuthError(fbErr));
        }
      }
      throw new Error(message || 'Unable to send password reset email.');
    }
  };

  const handleAdminSendUserPasswordReset = async (email: string) => {
    try {
      await requestBrandedPasswordReset(email);
      logAdminEvent({
        action: 'auth_action',
        collection: 'auth_users',
        targetId: email,
        summary: `Sent password reset email to ${email}`,
        notificationTitle: 'Password reset sent',
        notificationMessage: `Reset link dispatched to ${email}`,
        category: 'security',
        targetSection: 'users',
        details: { targetEmail: email },
      });
      showToast(`Password reset email sent to ${email}.`);
    } catch (err) {
      const msg = formatAuthError(err);
      logAdminEvent({
        action: 'auth_action',
        collection: 'auth_users',
        targetId: email,
        summary: `Failed sending password reset to ${email}: ${msg}`,
        notificationTitle: 'Password reset failed',
        notificationMessage: `Reset email failed for ${email}`,
        category: 'security',
        targetSection: 'users',
        status: 'failed',
      });
      throw new Error(msg);
    }
  };

  const handleAdminProvisionUser = async (input: ProvisionUserInput) => {
    try {
      const provisioned = await adminProvisionUser(input);
      setAdminRoles((prev) => ({ ...prev, [provisioned.userId]: provisioned.role }));
      setAdminRecords((prev) => [
        ...prev.filter((r) => r.userId !== provisioned.userId),
        {
          userId: provisioned.userId,
          role: provisioned.role,
          name: provisioned.name,
          email: provisioned.email,
          status: 'active',
          mustChangePassword: true,
          tempPasswordExpiresAt: provisioned.tempPasswordExpiresAt,
          updatedAt: new Date().toISOString(),
        },
      ]);
      if (provisioned.role === 'learner') {
        setDb((prev) =>
          prev
            ? {
                ...prev,
                users: [
                  {
                    userId: provisioned.userId,
                    name: provisioned.name,
                    email: provisioned.email,
                    totalXp: 0,
                    level: 1,
                    streakDays: 0,
                    currentUnitId: input.currentUnitId ?? '',
                    currentLessonId: input.currentLessonId ?? '',
                    status: 'active',
                    mustChangePassword: true,
                    tempPasswordExpiresAt: provisioned.tempPasswordExpiresAt,
                  },
                  ...prev.users.filter((u) => u.userId !== provisioned.userId),
                ],
                user_progress: [
                  ...prev.user_progress.filter((p) => p.userId !== provisioned.userId),
                  {
                    userId: provisioned.userId,
                    lessonStars: {},
                    completedLessonIds: [],
                    totalLessonsCompleted: 0,
                    overallMasteryPercentage: 0,
                  },
                ],
              }
            : prev
        );
      }
      logAdminEvent({
        action: 'create',
        collection: 'auth_users',
        targetId: provisioned.userId,
        summary: `Provisioned ${provisioned.role} account (${provisioned.email}) with 24h temporary credentials`,
        notificationTitle: 'New user account provisioned',
        notificationMessage: `${provisioned.email} (${provisioned.role}) emailed temporary login credentials.`,
        category: 'users',
        targetSection: 'users',
        details: {
          email: provisioned.email,
          role: provisioned.role,
          tempPasswordExpiresAt: provisioned.tempPasswordExpiresAt,
        },
      });
      showToast(`Account created and temporary password emailed to ${provisioned.email}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to provision user account.';
      logAdminEvent({
        action: 'create',
        collection: 'auth_users',
        targetId: input.email,
        summary: `Failed provisioning ${input.email}: ${msg}`,
        notificationTitle: 'User provisioning failed',
        notificationMessage: `Could not create account for ${input.email}.`,
        category: 'security',
        targetSection: 'users',
        status: 'failed',
      });
      throw new Error(msg);
    }
  };

  const handleCompleteForcedPasswordChange = async (
    currentTempPassword: string,
    newPassword: string
  ) => {
    const user = auth.currentUser;
    if (!user || !user.email) {
      throw new Error('You must be signed in with your temporary credentials first.');
    }
    if (firstLoginState?.tempPasswordExpiresAt) {
      const expMs = Date.parse(firstLoginState.tempPasswordExpiresAt);
      if (Number.isFinite(expMs) && expMs < Date.now()) {
        throw new Error(
          'Your temporary credentials have expired. Please request a fresh password reset email below.'
        );
      }
    }
    try {
      const credential = EmailAuthProvider.credential(user.email, currentTempPassword);
      await reauthenticateWithCredential(user, credential);
      await completeFirstLoginServer({ verifyOnly: true });
      await updatePassword(user, newPassword);
      let cleared = false;
      try {
        const { persistedByServer } = await completeFirstLoginServer();
        cleared = persistedByServer;
      } catch {
        cleared = false;
      }
      if (!cleared) {
        await clearMustChangePassword(user.uid);
      }
      setFirstLoginState({ mustChangePassword: false });
      setAdminRecords((prev) =>
        prev.map((rec) =>
          rec.userId === user.uid
            ? { ...rec, mustChangePassword: false, tempPasswordExpiresAt: undefined }
            : rec
        )
      );
      logAdminEvent({
        action: 'auth_action',
        collection: 'auth_users',
        targetId: user.uid,
        summary: `Completed mandatory first-login password change for ${user.email}`,
        notificationTitle: 'Account password activated',
        notificationMessage: `${user.email} replaced temporary credentials with a personal password.`,
        category: 'security',
        targetSection: 'users',
      });
      showToast('Password updated! Temporary credentials invalidated.');
    } catch (err) {
      const msg = formatAuthError(err);
      throw new Error(msg);
    }
  };

  const handleResendVerificationEmail = async () => {
    if (!auth.currentUser) return;
    setVerificationSending(true);
    try {
      try {
        await requestBrandedEmailVerification();
      } catch {
        await sendEmailVerification(auth.currentUser);
      }
      showToast(`Verification email sent to ${auth.currentUser.email ?? 'your inbox'}.`);
    } catch (err) {
      showToast(formatAuthError(err));
    } finally {
      setVerificationSending(false);
    }
  };

  const handleRefreshVerificationStatus = async () => {
    if (!auth.currentUser) return;
    setVerificationRefreshing(true);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      const verified = Boolean(auth.currentUser.emailVerified);
      setEmailVerified(verified);
      setCurrentUser(auth.currentUser);
      if (verified) {
        const refreshedRole = await resolveAdminRole(auth.currentUser);
        setAdminRole(refreshedRole);
        logAdminEvent({
          action: 'auth_action',
          collection: 'auth_users',
          targetId: auth.currentUser.uid,
          summary: `Verified email address for ${auth.currentUser.email ?? auth.currentUser.uid}`,
          notificationTitle: 'Email verified',
          notificationMessage: `${auth.currentUser.email ?? 'Account'} completed email verification.`,
          category: 'security',
        });
        showToast('Email verified! Your session has been refreshed.');
      } else {
        showToast('Email is still unverified. Check your inbox or spam folder.');
      }
    } catch (err) {
      showToast(formatAuthError(err));
    } finally {
      setVerificationRefreshing(false);
    }
  };

  const handleUpdateAccountProfile = async (displayName: string) => {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('You must be signed in to update your profile.');
    }
    try {
      await updateProfile(user, { displayName });
      await user.reload();
      setCurrentUser(auth.currentUser);
      setDb((prev) =>
        prev
          ? {
              ...prev,
              users: prev.users.map((u) =>
                u.userId === user.uid ? { ...u, name: displayName } : u
              ),
            }
          : prev
      );
      if (db?.users.some((u) => u.userId === user.uid)) {
        void updateFirestoreDocument('users', user.uid, { name: displayName }).catch(() => {});
      }
      void updateAdminProfileName(user.uid, displayName).catch(() => {});
      setAdminRecords((prev) =>
        prev.map((r) => (r.userId === user.uid ? { ...r, name: displayName } : r))
      );
      logAdminEvent({
        action: 'auth_action',
        collection: 'auth_users',
        targetId: user.uid,
        summary: `Updated display name to "${displayName}"`,
        notificationTitle: 'Profile updated',
        notificationMessage: `${user.email ?? user.uid} updated their display name.`,
        category: 'users',
      });
      showToast('Profile display name updated.');
    } catch (err) {
      const msg = formatAuthError(err);
      throw new Error(msg);
    }
  };

  const handleChangeAccountPassword = async (currentPassword: string, newPassword: string) => {
    const user = auth.currentUser;
    if (!user || !user.email) {
      throw new Error('Password changes require an email-based signed-in account.');
    }
    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);
      logAdminEvent({
        action: 'auth_action',
        collection: 'auth_users',
        targetId: user.uid,
        summary: `Changed account password for ${user.email}`,
        notificationTitle: 'Password changed',
        notificationMessage: `Account password updated for ${user.email}.`,
        category: 'security',
      });
      showToast('Password updated.');
    } catch (err) {
      const msg = formatAuthError(err);
      throw new Error(msg);
    }
  };

  const handleSignOut = async () => {
    if (currentUser) {
      await recordAuditLog({
        action: 'logout',
        collection: 'auth_sessions',
        targetId: currentUser.uid,
        summary: `Signed out (${currentUser.email ?? currentUser.uid})`,
        actorRole: activeRole,
        actorName: currentUser.displayName ?? undefined,
        status: 'success',
      }).catch(() => {});
    }
    try {
      sessionStorage.removeItem('lumad_session_logged_uid');
    } catch {
      // Ignore sessionStorage errors
    }
    clearAdminRoleCache(currentUser?.uid);
    clearTelemetryCaches();
    setDb(null);
    setPreviewRole(null);
    setAccountModalOpen(false);
    setAccountSuspended(false);
    setRoleResolutionError(null);
    setFirstLoginState(null);
    setAppSettings(DEFAULT_APP_SETTINGS);
    setNotifications([]);
    setSseNotifications([]);
    setNotificationsSyncNotice(null);
    setLocallyReadIds(new Set());
    setAuditLogs([]);
    setAuditSyncError(null);
    setEmailVerified(false);
    await signOut(auth);
    showToast('Signed out.');
  };

  const toNavSection = (collection: CollectionName): NavSection =>
    collection === 'user_progress' ? 'analytics_dashboard' : collection;

  const commitNavigate = (section: NavSection, filterId?: string) => {
    let resolvedSection: NavSection =
      (section as string) === 'user_progress' ? 'analytics_dashboard' : section;
    if ((resolvedSection as string) === 'sentiment_keywords') resolvedSection = 'sentiment_logs';
    if ((resolvedSection as string) === 'sentiment_benchmarks') resolvedSection = 'sentiment_dashboard';
    if (activeRole !== 'admin' && EDUCATOR_RESTRICTED_SECTIONS.has(resolvedSection)) {
      setActiveSection('overview');
      if (typeof window !== 'undefined' && window.location.hash !== '#/overview') {
        window.history.replaceState(null, '', '#/overview');
      }
      return;
    }
    if (resolvedSection === 'lessons') {
      setUnitFilterForLessons(filterId ?? 'all');
    } else if (resolvedSection === 'learning_activities') {
      setLessonFilterForActivities(filterId ?? 'all');
    } else if (resolvedSection === 'analytics_dashboard') {
      setAnalyticsFocusUserId(filterId);
    }
    setActiveSection(resolvedSection);
    if (typeof window !== 'undefined') {
      const targetHash = buildRouteHash(resolvedSection, filterId);
      if (window.location.hash !== targetHash) {
        window.history.pushState(null, '', targetHash);
      }
    }
  };

  const handleNavigate = (section: NavSection, filterId?: string) => {
    let resolvedSection: NavSection =
      (section as string) === 'user_progress' ? 'analytics_dashboard' : section;
    if ((resolvedSection as string) === 'sentiment_keywords') resolvedSection = 'sentiment_logs';
    if ((resolvedSection as string) === 'sentiment_benchmarks') resolvedSection = 'sentiment_dashboard';
    if (
      activeSection === 'system_settings' &&
      settingsDirty &&
      resolvedSection !== 'system_settings'
    ) {
      setPendingNavConfirm({ section: resolvedSection, filterId });
      return;
    }
    commitNavigate(resolvedSection, filterId);
  };

  const handleLookupLearner = useCallback(
    async (identifier: string) => {
      const clean = identifier.trim();
      if (!clean) {
        return { user: null, reason: 'Enter a student email address or User ID (UID).' };
      }
      const local = lookupLearnerByIdentifier(db?.users ?? [], clean, adminRoles);
      if (local.user) return local;
      if (
        local.reason &&
        (local.reason.includes('cannot be enrolled') || local.reason.includes('currently suspended'))
      ) {
        return local;
      }
      return lookupLearnerInFirestore(clean, adminRoles);
    },
    [db?.users, adminRoles]
  );

  const handleCreate = async <K extends CollectionName>(
    collection: K,
    payload: LumadDatabase[K][number],
    label: string
  ) => {
    try {
      await createFirestoreDocument(collection, payload);
      if (collection === 'vocabulary') {
        const newEntry = payload as VocabularyEntry;
        setDb((prev) => {
          if (!prev) return prev;
          const nextVocab = [
            newEntry,
            ...prev.vocabulary.filter((w) => w.wordId !== newEntry.wordId),
          ];
          void updateVocabularyCache(nextVocab);
          return { ...prev, vocabulary: nextVocab };
        });
      }
      const record = payload as unknown as Record<string, unknown>;
      const targetId = String(
        record.unitId ??
          record.lessonId ??
          record.activityId ??
          record.wordId ??
          record.userId ??
          record.classId ??
          ''
      ).trim();
      logAdminEvent({
        action: 'create',
        collection,
        targetId: targetId || undefined,
        summary: `Created ${label}${targetId ? ` (${targetId})` : ''}`,
        notificationTitle: `${label} created`,
        notificationMessage: `Added a new ${label.toLowerCase()} in ${collection}.`,
        category: collection === 'users' ? 'users' : 'curriculum',
        targetSection: toNavSection(collection),
      });
      showToast(`${label} saved.`);
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleUpdate = async <K extends CollectionName>(
    collection: K,
    id: string,
    patch: Partial<LumadDatabase[K][number]>,
    label: string
  ) => {
    try {
      await updateFirestoreDocument(collection, id, patch);
      if (collection === 'vocabulary') {
        const vocabPatch = patch as Partial<VocabularyEntry>;
        setDb((prev) => {
          if (!prev) return prev;
          const nextVocab = prev.vocabulary.map((w) =>
            w.wordId === id ? { ...w, ...vocabPatch } : w
          );
          void updateVocabularyCache(nextVocab);
          return { ...prev, vocabulary: nextVocab };
        });
      }
      logAdminEvent({
        action: 'update',
        collection,
        targetId: id,
        summary: `Updated ${label} (${id})`,
        notificationTitle: `${label} updated`,
        notificationMessage: `Modified ${label.toLowerCase()} ${id}.`,
        category: collection === 'users' ? 'users' : 'curriculum',
        targetSection: toNavSection(collection),
        details: { changedFields: Object.keys(patch as Record<string, unknown>) },
      });
      showToast(`${label} updated.`);
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleBatchUpdate = async <K extends CollectionName>(
    collection: K,
    updates: Array<{ id: string; patch: Partial<LumadDatabase[K][number]> }>,
    label: string
  ) => {
    try {
      await batchUpdateFirestoreDocuments(collection, updates);
      logAdminEvent({
        action: 'update',
        collection,
        targetId: updates.map((u) => u.id).join(','),
        summary: `Reordered ${label} (${updates.length} items)`,
        notificationTitle: `${label} reordered`,
        notificationMessage: `Updated ordering for ${updates.length} ${label.toLowerCase()} items.`,
        category: 'curriculum',
        targetSection: toNavSection(collection),
      });
      showToast(`${label} order updated.`);
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleUpdateUserRole = async (
    userId: string,
    role: AdminRole,
    email: string,
    status?: 'active' | 'suspended',
    name?: string
  ) => {
    try {
      await setUserRole(userId, role, email, status, name);
      const cleanName = name?.trim();
      if ((status || cleanName) && db?.users.some((u) => u.userId === userId)) {
        const userPatch: Partial<LearnerUser> = {
          ...(status ? { status } : {}),
          ...(cleanName ? { name: cleanName } : {}),
        };
        await updateFirestoreDocument('users', userId, userPatch).catch(() => {});
        setDb((prev) =>
          prev
            ? {
                ...prev,
                users: prev.users.map((u) =>
                  u.userId === userId ? { ...u, ...userPatch } : u
                ),
              }
            : prev
        );
      }
      let removedFromClassrooms = 0;
      if ((role === 'admin' || role === 'educator') && db?.classrooms.length) {
        removedFromClassrooms = await removeUserFromAllClassrooms(userId, db.classrooms).catch(() => 0);
      }
      setAdminRoles((prev) => ({ ...prev, [userId]: role }));
      setAdminRecords((prev) => {
        const idx = prev.findIndex((r) => r.userId === userId);
        const existing = idx >= 0 ? prev[idx] : undefined;
        const updated: AdminRecord = {
          userId,
          role,
          name: cleanName || existing?.name,
          email,
          status: status ?? existing?.status ?? 'active',
          mustChangePassword: existing?.mustChangePassword,
          tempPasswordExpiresAt: existing?.tempPasswordExpiresAt,
          updatedAt: new Date().toISOString(),
        };
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = updated;
          return next;
        }
        return [...prev, updated];
      });
      logAdminEvent({
        action: 'role_change',
        collection: 'admins',
        targetId: userId,
        summary: `Updated ${email || userId} to role ${role}${status ? ` (${status})` : ''}`,
        notificationTitle: 'User access updated',
        notificationMessage: `${email || userId} assigned role: ${role}${status ? ` · status: ${status}` : ''}`,
        category: 'security',
        targetSection: 'users',
        details: {
          email,
          newRole: role,
          ...(status ? { status } : {}),
          ...(removedFromClassrooms > 0 ? { removedFromClassrooms } : {}),
        },
      });
      showToast(
        status === 'suspended'
          ? `Account ${email || userId} suspended.`
          : removedFromClassrooms > 0
            ? `Role for ${email || userId} updated to ${role} and removed from ${removedFromClassrooms} classroom roster${removedFromClassrooms === 1 ? '' : 's'}.`
            : `Role for ${email || userId} updated to ${role}.`
      );
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleBulkUpdateUserRoles = async (
    targets: Array<{
      userId: string;
      role: AdminRole;
      email: string;
      status?: 'active' | 'suspended';
      name?: string;
    }>,
    mode: 'role' | 'status',
    summaryTargetLabel: string
  ): Promise<number> => {
    const succeeded: typeof targets = [];
    const currentClassrooms = db?.classrooms ? [...db.classrooms] : [];
    const userIdsInDb = new Set((db?.users ?? []).map((u) => u.userId));
    let totalRemovedFromClassrooms = 0;

    try {
      for (const target of targets) {
        await setUserRole(target.userId, target.role, target.email, target.status, target.name);
        if (target.status && userIdsInDb.has(target.userId)) {
          await updateFirestoreDocument('users', target.userId, { status: target.status }).catch(
            () => {}
          );
        }
        if ((target.role === 'admin' || target.role === 'educator') && currentClassrooms.length) {
          const removed = await removeUserFromAllClassrooms(target.userId, currentClassrooms).catch(
            () => 0
          );
          totalRemovedFromClassrooms += removed;
        }
        succeeded.push(target);
      }
    } finally {
      if (succeeded.length > 0) {
        setAdminRoles((prev) => {
          const next = { ...prev };
          for (const item of succeeded) {
            next[item.userId] = item.role;
          }
          return next;
        });
        setAdminRecords((prev) => {
          const map = new Map(prev.map((r) => [r.userId, r]));
          const nowIso = new Date().toISOString();
          for (const item of succeeded) {
            const existing = map.get(item.userId);
            map.set(item.userId, {
              userId: item.userId,
              role: item.role,
              name: item.name?.trim() || existing?.name,
              email: item.email,
              status: item.status ?? existing?.status ?? 'active',
              mustChangePassword: existing?.mustChangePassword,
              tempPasswordExpiresAt: existing?.tempPasswordExpiresAt,
              updatedAt: nowIso,
            });
          }
          return Array.from(map.values());
        });
      }
    }

    logAdminEvent({
      action: 'role_change',
      collection: 'admins',
      summary:
        mode === 'role'
          ? `Bulk updated role to ${summaryTargetLabel} for ${succeeded.length} user(s)`
          : `Bulk ${summaryTargetLabel === 'suspended' ? 'suspended' : 'activated'} ${succeeded.length} user account(s)`,
      notificationTitle: mode === 'role' ? 'Bulk role update' : 'Bulk account status update',
      notificationMessage:
        mode === 'role'
          ? `Updated ${succeeded.length} account(s) to ${summaryTargetLabel}.`
          : `${summaryTargetLabel === 'suspended' ? 'Suspended' : 'Activated'} ${succeeded.length} selected account(s).`,
      category: 'security',
      targetSection: 'users',
      details: {
        mode,
        target: summaryTargetLabel,
        count: succeeded.length,
        ...(totalRemovedFromClassrooms > 0 ? { removedFromClassrooms: totalRemovedFromClassrooms } : {}),
      },
    });
    return succeeded.length;
  };

  const handleDeleteAdminOnly = async (userId: string) => {
    try {
      await deleteAdminRecord(userId);
      await deleteUserProgressRecord(userId);
      if (db?.classrooms.length) {
        await removeUserFromAllClassrooms(userId, db.classrooms).catch(() => 0);
      }
      setDb((prev) =>
        prev
          ? { ...prev, user_progress: prev.user_progress.filter((p) => p.userId !== userId) }
          : prev
      );
      const authRes = await deleteAuthUserServer(userId).catch((err) => ({
        authDeleted: false,
        userNotFoundInAuth: false,
        reason: err instanceof Error ? err.message : 'Server auth removal unavailable',
      }));
      const authSkippedWarning = !authRes.authDeleted && !authRes.userNotFoundInAuth;
      setAdminRecords((prev) => prev.filter((r) => r.userId !== userId));
      setAdminRoles((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
      logAdminEvent({
        action: 'delete',
        collection: 'admins',
        targetId: userId,
        summary: `Removed admin role record (${userId})${authRes.authDeleted ? ' and deleted Firebase Auth login' : authSkippedWarning ? ' (Auth login retained)' : ''}`,
        notificationTitle: 'Role record removed',
        notificationMessage: `Removed role entry for user ${userId}.`,
        category: 'security',
        targetSection: 'users',
      });
      if (authSkippedWarning) {
        setError(
          `Removed Firestore role records for ${userId}, but their Firebase Authentication login remains active because server-side Auth deletion is unavailable.`
        );
      }
      showToast(
        authRes.authDeleted
          ? 'Role entry and Firebase Auth login deleted.'
          : authSkippedWarning
            ? 'Role entry removed. Auth login could not be deleted automatically.'
            : 'Role entry removed.'
      );
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleDelete = async (collection: CollectionName, id: string, label: string) => {
    if (!db) return;
    try {
      const cascaded = await deleteFirestoreDocument(collection, id, db);
      let authDeleted = false;
      let authSkippedWarning = false;
      if (collection === 'vocabulary') {
        setDb((prev) => {
          if (!prev) return prev;
          const nextVocab = prev.vocabulary.filter((w) => w.wordId !== id);
          void updateVocabularyCache(nextVocab);
          return { ...prev, vocabulary: nextVocab };
        });
      }
      if (collection === 'users') {
        const authRes = await deleteAuthUserServer(id).catch((err) => ({
          authDeleted: false,
          userNotFoundInAuth: false,
          reason: err instanceof Error ? err.message : 'Server auth removal unavailable',
        }));
        authDeleted = authRes.authDeleted;
        authSkippedWarning = !authRes.authDeleted && !authRes.userNotFoundInAuth;
        setAdminRecords((prev) => prev.filter((r) => r.userId !== id));
        setAdminRoles((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        if (authSkippedWarning) {
          setError(
            `Deleted Firestore records for user ${id}, but their Firebase Authentication login remains active until removed via Firebase Console or a configured Service Account.`
          );
        }
      }
      logAdminEvent({
        action: 'delete',
        collection,
        targetId: id,
        summary: `Deleted ${label} (${id})${cascaded > 0 ? ` with ${cascaded} cascaded record(s)` : ''}${authDeleted ? ' + Firebase Auth login' : authSkippedWarning ? ' (Auth login retained)' : ''}`,
        notificationTitle: `${label} deleted`,
        notificationMessage: `Deleted ${label.toLowerCase()} ${id}.`,
        category: collection === 'users' ? 'users' : 'curriculum',
        targetSection: toNavSection(collection),
        details:
          cascaded > 0 || authDeleted || authSkippedWarning
            ? {
                ...(cascaded > 0 ? { cascadedRecords: cascaded } : {}),
                ...(authDeleted ? { authDeleted: true } : {}),
                ...(authSkippedWarning ? { authLoginRetained: true } : {}),
              }
            : undefined,
      });
      const suffix = cascaded > 0 ? ` (${cascaded} linked record(s) removed)` : '';
      showToast(
        `${label} deleted${suffix}${
          authDeleted
            ? ' and Auth login removed'
            : authSkippedWarning
              ? '. Note: Auth credentials remain active until removed on the server'
              : ''
        }.`
      );
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleImport = async (incoming: LumadDatabase) => {
    try {
      await importDatasetToFirestore(incoming, activeRole, true);
      const freshVocab = await fetchVocabularyEntries(true);
      setDb((prev) => (prev ? { ...prev, vocabulary: freshVocab } : prev));
      logAdminEvent({
        action: 'bulk_import',
        collection: 'database',
        summary: 'Replaced dataset via JSON import',
        notificationTitle: 'Full dataset imported',
        notificationMessage: 'Curriculum and user dataset replaced from JSON backup.',
        category: 'system',
        targetSection: 'overview',
      });
      showToast('Dataset imported.');
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleBulkImportVocabulary = async (
    entries: VocabularyEntry[],
    mode: 'skipExisting' | 'overwriteExisting'
  ) => {
    try {
      const currentVocab = db?.vocabulary ?? [];
      const knownExistingIds =
        currentVocab.length > 0 ? new Set(currentVocab.map((w) => w.wordId)) : undefined;
      const summary = await bulkImportVocabulary(entries, mode, knownExistingIds);
      if (summary.created > 0 || summary.updated > 0) {
        const mergeVocab = (base: VocabularyEntry[]): VocabularyEntry[] => {
          const byId = new Map<string, VocabularyEntry>();
          for (const existing of base) {
            byId.set(existing.wordId, existing);
          }
          for (const entry of entries) {
            const docId = entry.wordId.trim();
            if (!docId) continue;
            const existing = byId.get(docId);
            if (existing && mode === 'skipExisting') continue;
            byId.set(
              docId,
              existing ? { ...existing, ...entry, wordId: docId } : { ...entry, wordId: docId }
            );
          }
          return Array.from(byId.values());
        };
        const mergedVocab = mergeVocab(currentVocab);
        setDb((prev) => (prev ? { ...prev, vocabulary: mergeVocab(prev.vocabulary) } : prev));
        void updateVocabularyCache(mergedVocab);
      }
      const parts: string[] = [];
      if (summary.created > 0) parts.push(`${summary.created} added`);
      if (summary.updated > 0) parts.push(`${summary.updated} updated`);
      if (summary.skipped > 0) parts.push(`${summary.skipped} skipped`);
      logAdminEvent({
        action: 'bulk_import',
        collection: 'vocabulary',
        summary: `Bulk CSV import on vocabulary (${summary.created} added, ${summary.updated} updated, ${summary.skipped} skipped)`,
        notificationTitle: 'Vocabulary CSV imported',
        notificationMessage: parts.length > 0 ? parts.join(', ') : 'Import completed',
        category: 'curriculum',
        targetSection: 'vocabulary',
        details: { ...summary, mode },
      });
      showToast(
        parts.length > 0
          ? `Vocabulary CSV import: ${parts.join(', ')}.`
          : 'No new vocabulary entries imported.'
      );
      return summary;
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleBulkImportActivities = async (
    activities: LearningActivity[],
    mode: 'skipExisting' | 'overwriteExisting'
  ) => {
    try {
      const summary = await bulkImportActivities(activities, mode);
      const parts: string[] = [];
      if (summary.created > 0) parts.push(`${summary.created} added`);
      if (summary.updated > 0) parts.push(`${summary.updated} updated`);
      if (summary.skipped > 0) parts.push(`${summary.skipped} skipped`);
      logAdminEvent({
        action: 'bulk_import',
        collection: 'learning_activities',
        summary: `Bulk CSV import on learning_activities (${summary.created} added, ${summary.updated} updated, ${summary.skipped} skipped)`,
        notificationTitle: 'Activities CSV imported',
        notificationMessage: parts.length > 0 ? parts.join(', ') : 'Import completed',
        category: 'curriculum',
        targetSection: 'learning_activities',
        details: { ...summary, mode },
      });
      showToast(
        parts.length > 0
          ? `Activities CSV import: ${parts.join(', ')}.`
          : 'No new activities imported.'
      );
      return summary;
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleBulkImportUnits = async (
    units: LearningUnit[],
    mode: 'skipExisting' | 'overwriteExisting'
  ) => {
    try {
      const summary = await bulkImportUnits(units, mode);
      const parts: string[] = [];
      if (summary.created > 0) parts.push(`${summary.created} added`);
      if (summary.updated > 0) parts.push(`${summary.updated} updated`);
      if (summary.skipped > 0) parts.push(`${summary.skipped} skipped`);
      logAdminEvent({
        action: 'bulk_import',
        collection: 'learning_units',
        summary: `Bulk CSV import on learning_units (${summary.created} added, ${summary.updated} updated, ${summary.skipped} skipped)`,
        notificationTitle: 'Units CSV imported',
        notificationMessage: parts.length > 0 ? parts.join(', ') : 'Import completed',
        category: 'curriculum',
        targetSection: 'learning_units',
        details: { ...summary, mode },
      });
      showToast(
        parts.length > 0
          ? `Units CSV import: ${parts.join(', ')}.`
          : 'No new units imported.'
      );
      return summary;
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleBulkImportLessons = async (
    lessons: Lesson[],
    mode: 'skipExisting' | 'overwriteExisting'
  ) => {
    try {
      const summary = await bulkImportLessons(lessons, mode);
      const parts: string[] = [];
      if (summary.created > 0) parts.push(`${summary.created} added`);
      if (summary.updated > 0) parts.push(`${summary.updated} updated`);
      if (summary.skipped > 0) parts.push(`${summary.skipped} skipped`);
      logAdminEvent({
        action: 'bulk_import',
        collection: 'lessons',
        summary: `Bulk CSV import on lessons (${summary.created} added, ${summary.updated} updated, ${summary.skipped} skipped)`,
        notificationTitle: 'Lessons CSV imported',
        notificationMessage: parts.length > 0 ? parts.join(', ') : 'Import completed',
        category: 'curriculum',
        targetSection: 'lessons',
        details: { ...summary, mode },
      });
      showToast(
        parts.length > 0
          ? `Lessons CSV import: ${parts.join(', ')}.`
          : 'No new lessons imported.'
      );
      return summary;
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleBulkDeleteActivities = async (activityIds?: string[]) => {
    try {
      const deletedCount = await bulkDeleteActivities(activityIds);
      if (deletedCount > 0) {
        logAdminEvent({
          action: 'bulk_delete',
          collection: 'learning_activities',
          summary: `Bulk deleted ${deletedCount} learning activit${deletedCount === 1 ? 'y' : 'ies'}`,
          notificationTitle: 'Activities bulk deleted',
          notificationMessage: `Removed ${deletedCount} learning activit${deletedCount === 1 ? 'y' : 'ies'}.`,
          category: 'curriculum',
          targetSection: 'learning_activities',
          details: { deletedCount },
        });
      }
      showToast(
        deletedCount > 0
          ? `Deleted ${deletedCount} learning activit${deletedCount === 1 ? 'y' : 'ies'}.`
          : 'No learning activities to delete.'
      );
      return deletedCount;
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
      throw new Error(parsed.message);
    }
  };

  const handleBulkDeleteUnits = async () => {
    try {
      const deletedCount = await bulkDeleteUnits();
      if (deletedCount > 0) {
        logAdminEvent({
          action: 'bulk_delete',
          collection: 'learning_units',
          summary: `Bulk deleted ${deletedCount} learning unit${deletedCount === 1 ? '' : 's'}`,
          notificationTitle: 'Learning units bulk deleted',
          notificationMessage: `Removed ${deletedCount} learning unit${deletedCount === 1 ? '' : 's'}.`,
          category: 'curriculum',
          targetSection: 'learning_units',
          details: { deletedCount },
        });
      }
      showToast(
        deletedCount > 0
          ? `Deleted ${deletedCount} learning unit${deletedCount === 1 ? '' : 's'}.`
          : 'No learning units to delete.'
      );
      return deletedCount;
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
      throw new Error(parsed.message);
    }
  };

  const handleBulkDeleteLessons = async () => {
    try {
      const deletedCount = await bulkDeleteLessons();
      if (deletedCount > 0) {
        logAdminEvent({
          action: 'bulk_delete',
          collection: 'lessons',
          summary: `Bulk deleted ${deletedCount} lesson${deletedCount === 1 ? '' : 's'}`,
          notificationTitle: 'Lessons bulk deleted',
          notificationMessage: `Removed ${deletedCount} lesson${deletedCount === 1 ? '' : 's'}.`,
          category: 'curriculum',
          targetSection: 'lessons',
          details: { deletedCount },
        });
      }
      showToast(
        deletedCount > 0
          ? `Deleted ${deletedCount} lesson${deletedCount === 1 ? '' : 's'}.`
          : 'No lessons to delete.'
      );
      return deletedCount;
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
      throw new Error(parsed.message);
    }
  };

  const handleBulkDeleteVocabulary = async () => {
    try {
      const deletedCount = await bulkDeleteVocabulary();
      if (deletedCount > 0) {
        setDb((prev) => (prev ? { ...prev, vocabulary: [] } : prev));
        void updateVocabularyCache([]);
        logAdminEvent({
          action: 'bulk_delete',
          collection: 'vocabulary',
          summary: `Bulk deleted ${deletedCount} vocabulary entr${deletedCount === 1 ? 'y' : 'ies'}`,
          notificationTitle: 'Vocabulary bulk deleted',
          notificationMessage: `Removed ${deletedCount} dictionary entr${deletedCount === 1 ? 'y' : 'ies'}.`,
          category: 'curriculum',
          targetSection: 'vocabulary',
          details: { deletedCount },
        });
      }
      showToast(
        deletedCount > 0
          ? `Deleted ${deletedCount} dictionary entr${deletedCount === 1 ? 'y' : 'ies'}.`
          : 'No dictionary entries to delete.'
      );
      return deletedCount;
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
      throw new Error(parsed.message);
    }
  };

  const handleBulkImportFlashcards = async (
    entries: { lessonId: string; card: LessonFlashcard }[],
    mode: 'appendSkipDuplicates' | 'replaceDeck'
  ) => {
    try {
      const summary = await bulkImportLessonFlashcards(
        entries,
        db?.lessons ?? [],
        mode
      );
      logAdminEvent({
        action: 'bulk_import',
        collection: 'lessons',
        summary: `Imported ${summary.cardsAdded} flashcard(s) across ${summary.lessonsUpdated} lesson(s)`,
        notificationTitle: 'Flashcards imported',
        notificationMessage: `${summary.cardsAdded} cards added across ${summary.lessonsUpdated} lessons.`,
        category: 'curriculum',
        targetSection: 'lessons',
        details: { ...summary, mode },
      });
      showToast(
        summary.cardsAdded > 0
          ? `Imported ${summary.cardsAdded} flashcard${summary.cardsAdded === 1 ? '' : 's'} across ${summary.lessonsUpdated} lesson${summary.lessonsUpdated === 1 ? '' : 's'}.`
          : 'No new flashcards imported.'
      );
      return summary;
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    }
  };

  const handleResetSeed = async () => {
    setSeeding(true);
    try {
      const { createSeedDatabase } = await import('./shared/seedData');
      await seedMissingFirestoreData(createSeedDatabase());
      const freshVocab = await fetchVocabularyEntries(true);
      setDb((prev) => (prev ? { ...prev, vocabulary: freshVocab } : prev));
      logAdminEvent({
        action: 'seed_reset',
        collection: 'database',
        summary: 'Seeded Mansaka sample dataset to Firestore',
        notificationTitle: 'Sample dataset seeded',
        notificationMessage: 'Mansaka starter curriculum dataset written to Firestore.',
        category: 'system',
        targetSection: 'overview',
      });
      showToast('Mansaka sample dataset written to Firestore.');
    } catch (err) {
      const parsed = parseErrorMessage(err);
      throw new Error(parsed.message);
    } finally {
      setSeeding(false);
    }
  };

  const meta = SECTION_META[activeSection];
  const sectionTitle =
    activeRole === 'educator' && activeSection === 'classrooms'
      ? 'My Classrooms'
      : meta.title;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const roleSuffix =
      currentUser && adminRole !== 'learner'
        ? activeRole === 'educator'
          ? 'Lumad Lingua Educator'
          : 'Lumad Lingua Admin'
        : 'Lumad Lingua Portal';
    document.title = currentUser && db ? `${sectionTitle} — ${roleSuffix}` : roleSuffix;
  }, [sectionTitle, activeRole, adminRole, currentUser, db]);

  const sectionSubtitle =
    activeSection === 'overview' && isEducatorView
      ? 'Classroom cohorts, student mastery tracking, and read-only Mansaka curriculum reference.'
      : activeSection === 'classrooms' && !isEducatorView
        ? 'View all educator classrooms, inspect rosters, export reports, reassign lead educators, or delete inactive cohorts.'
        : isEducatorView &&
            (activeSection === 'learning_units' ||
              activeSection === 'lessons' ||
              activeSection === 'learning_activities' ||
              activeSection === 'vocabulary' ||
              activeSection === 'audio_recordings')
          ? `Read-only classroom reference — ${meta.subtitle.toLowerCase()}`
          : meta.subtitle;

  const educatorAccounts = useMemo(
    () =>
      adminRecords
        .filter(
          (r): r is AdminRecord & { role: 'educator' } =>
            r.role === 'educator' &&
            r.status !== 'suspended' &&
            Boolean(r.email?.trim())
        )
        .map((r) => ({ userId: r.userId, email: r.email.trim(), role: r.role }))
        .sort((a, b) => a.email.localeCompare(b.email)),
    [adminRecords]
  );

  const educatorScopedDb = useMemo<LumadDatabase | null>(() => {
    if (!db) return null;
    if (adminRole !== 'educator') return db;

    const uid = currentUser?.uid ?? '';
    const email = (currentUser?.email ?? '').trim().toLowerCase();
    const ownedClassrooms = db.classrooms.filter((c) => {
      if (uid && c.educatorUid && c.educatorUid === uid) return true;
      if (email && c.educatorEmail.trim().toLowerCase() === email) return true;
      return false;
    });
    const enrolledIds = new Set(
      ownedClassrooms
        .flatMap((c) => c.studentIds)
        .filter((id) => {
          const role = adminRoles[id];
          return !role || role === 'learner';
        })
    );
    return {
      ...db,
      classrooms: ownedClassrooms,
      users: db.users.filter((u) => enrolledIds.has(u.userId)),
      user_progress: db.user_progress.filter((p) => enrolledIds.has(p.userId)),
    };
  }, [db, adminRole, currentUser, adminRoles]);

  const isEmptyDatabase =
    db !== null &&
    db.users.length === 0 &&
    db.learning_units.length === 0 &&
    db.lessons.length === 0 &&
    db.learning_activities.length === 0 &&
    db.vocabulary.length === 0 &&
    db.user_progress.length === 0 &&
    db.classrooms.length === 0;

  if (pendingAuthAction) {
    return (
      <AuthActionView
        action={pendingAuthAction}
        onVerified={(verifiedEmail) => {
          setEmailVerified(true);
          if (auth.currentUser) {
            setCurrentUser(auth.currentUser);
            void resolveAdminRole(auth.currentUser)
              .then((r) => setAdminRole(r))
              .catch(() => {});
          }
          if (verifiedEmail) {
            showToast(`Email ${verifiedEmail} verified.`);
          }
        }}
        onPasswordResetCompleted={(email) => {
          const normalized = email.toLowerCase();
          recentPasswordResetEmailRef.current = normalized;
          try {
            sessionStorage.setItem('lumad_recent_pw_reset_email', normalized);
          } catch {
            // Ignore sessionStorage errors
          }
        }}
        onDone={() => {
          setPendingAuthAction(null);
          if (typeof window !== 'undefined' && window.location.search) {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }}
      />
    );
  }

  if (currentUser && accountSuspended) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream-bg p-4">
        <div className="brand-modal w-full max-w-md p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[20px] border border-semantic-red/30 bg-semantic-red/10 text-semantic-red-dark">
            <ShieldAlert className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-bold text-cream-text">
            Account Suspended
          </h1>
          <p className="mt-2 text-xs font-semibold text-cream-text2 truncate" title={currentUser.email ?? ''}>
            {currentUser.email}
          </p>
          <p className="mt-4 text-sm leading-relaxed text-cream-text2">
            Your Lumad Lingua account has been suspended by an administrator. Contact your program
            coordinator if you believe this is in error.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="brand-btn-secondary mt-6 w-full py-2.5 text-sm font-bold"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  if (currentUser && firstLoginState?.mustChangePassword) {
    return (
      <ForcePasswordChangeView
        email={currentUser.email ?? ''}
        displayName={currentUser.displayName}
        tempPasswordExpiresAt={firstLoginState.tempPasswordExpiresAt}
        onCompletePasswordChange={handleCompleteForcedPasswordChange}
        onRequestPasswordReset={handlePasswordReset}
        onSignOut={handleSignOut}
      />
    );
  }

  if (currentUser && roleResolutionError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream-bg p-4">
        <div className="brand-modal w-full max-w-md p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[20px] border border-gold-300 bg-gold-100 text-gold-800">
            <ShieldAlert className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-bold text-cream-text">
            Connection Interrupted
          </h1>
          <p className="mt-2 text-xs font-semibold text-cream-text2 truncate" title={currentUser.email ?? ''}>
            {currentUser.email}
          </p>
          <p className="mt-4 text-sm leading-relaxed text-cream-text2">{roleResolutionError}</p>
          <div className="mt-6 space-y-2.5">
            <button
              type="button"
              onClick={() => void handleRetryRoleResolution()}
              disabled={retryingRoleCheck}
              className="brand-btn-primary w-full py-2.5 text-sm font-bold disabled:opacity-50"
            >
              {retryingRoleCheck ? 'Verifying Permissions...' : 'Retry Verification'}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="brand-btn-secondary w-full py-2.5 text-sm font-bold"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (currentUser && adminRole === 'learner') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream-bg p-4">
        <div className="brand-modal w-full max-w-md p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[20px] border border-gold-300 bg-gold-100 text-gold-800">
            <svg
              viewBox="0 0 32 32"
              className="h-8 w-8 text-gold-800"
              fill="none"
              aria-hidden="true"
            >
              <rect width="32" height="32" rx="10" fill="#FFC200" fillOpacity="0.3" />
              <path
                d="M16 6L24 16L16 26L8 16L16 6Z"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
              <path d="M16 11L20.5 16L16 21L11.5 16L16 11Z" fill="currentColor" />
            </svg>
          </div>

          <h1 className="mt-5 font-display text-2xl font-bold text-cream-text">
            Mobile App Access Required
          </h1>
          <p className="mt-2 text-xs font-semibold text-cream-text2 truncate" title={currentUser.email ?? ''}>
            {currentUser.email}
          </p>

          <p className="mt-4 text-sm leading-relaxed text-cream-text2">
            The Lumad Lingua web portal is restricted to Administrators and Educators. Please sign in on
            the Lumad Lingua mobile app to continue your Mansaka learning journey!
          </p>

          {!emailVerified && (
            <div className="mt-5 rounded-[16px] border border-gold-400/60 bg-gold-50 p-4 text-left">
              <div className="flex items-start gap-2.5">
                <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-gold-800" aria-hidden="true" />
                <div className="space-y-2 text-xs">
                  <p className="font-bold text-gold-900">Verify your email address</p>
                  <p className="text-gold-900/90 leading-relaxed">
                    Your account email has not been verified yet. Check your inbox or click below to resend the verification link.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleResendVerificationEmail()}
                      disabled={verificationSending}
                      className="brand-btn-gold px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                    >
                      {verificationSending ? 'Sending...' : 'Resend Verification Email'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRefreshVerificationStatus()}
                      disabled={verificationRefreshing}
                      className="brand-btn-secondary px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                    >
                      {verificationRefreshing ? 'Checking...' : "I've Verified"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleSignOut}
            className="brand-btn-secondary mt-6 w-full py-2.5 text-sm font-bold"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  if (requiresEmailVerificationGate && currentUser) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-forest-900 p-4 py-10">
        <div className="pointer-events-none absolute -top-32 -left-32 h-96 w-96 rounded-full bg-forest-500/30 blur-3xl" />
        <div className="pointer-events-none absolute -right-32 -bottom-32 h-96 w-96 rounded-full bg-gold-500/20 blur-3xl" />

        <div className="brand-modal relative z-10 w-full max-w-md border-2 border-gold-500/30 bg-cream-surface p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[20px] border-2 border-gold-400 bg-forest-700 text-gold-400 shadow-[0_4px_0_0_#1E3A22]">
            <MailCheck className="h-7 w-7" aria-hidden="true" />
          </div>

          <h1 className="mt-5 font-display text-2xl font-bold text-cream-text">
            Verify Your Email Address
          </h1>
          <p className="mt-2 text-xs font-semibold text-cream-text2 truncate" title={currentUser.email ?? ''}>
            {currentUser.email}
          </p>
          <p className="mt-4 text-sm leading-relaxed text-cream-text2">
            Email validation is required before full portal access is granted. Open the verification link sent to your inbox, then click <strong>I&apos;ve Verified — Continue</strong>.
          </p>

          <div className="mt-6 space-y-2.5">
            <button
              type="button"
              onClick={() => void handleRefreshVerificationStatus()}
              disabled={verificationRefreshing}
              className="brand-btn-primary w-full py-2.5 text-sm font-bold disabled:opacity-50"
            >
              {verificationRefreshing ? 'Checking Verification...' : "I've Verified — Continue"}
            </button>
            <button
              type="button"
              onClick={() => void handleResendVerificationEmail()}
              disabled={verificationSending}
              className="brand-btn-gold w-full py-2.5 text-sm font-bold disabled:opacity-50"
            >
              {verificationSending ? 'Sending Email...' : 'Resend Verification Email'}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="brand-btn-secondary w-full py-2.5 text-sm font-bold"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!authReady && !permissionBlocked) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-cream-bg p-6">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-forest-200 border-t-forest-700" />
          <div>
            <p className="font-display text-lg font-bold text-cream-text">Lumad Lingua</p>
            <p className="mt-0.5 text-xs font-medium text-cream-text2">Verifying session...</p>
          </div>
        </div>
      </div>
    );
  }

  if ((authReady || permissionBlocked) && !currentUser) {
    return (
      <SignInView
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onPasswordReset={handlePasswordReset}
        initialNotice={
          permissionBlocked
            ? 'Please sign in with an authorized Administrator or Educator account to access the console.'
            : null
        }
      />
    );
  }

  const totalUnifiedUsersCount = db
    ? new Set([
        ...db.users.map((u) => u.userId),
        ...adminRecords.map((r) => r.userId),
        ...db.user_progress.map((p) => p.userId),
        ...(currentUser?.uid ? [currentUser.uid] : []),
      ]).size
    : 0;

  return (
    <div className="flex min-h-screen bg-cream-bg text-cream-text">
      {db && (
        <Sidebar
          activeSection={activeSection}
          onSelectSection={(sec) => handleNavigate(sec)}
          db={educatorScopedDb ?? db}
          activeRole={activeRole}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          totalUsersCount={totalUnifiedUsersCount}
          userRoles={adminRoles}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <TopNavbar
          sectionTitle={sectionTitle}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenGlobalSearch={db ? () => setGlobalSearchOpen(true) : undefined}
          resolvedRole={adminRole}
          activeRole={activeRole}
          onSwitchRolePreview={(role) => setPreviewRole(role === 'admin' ? null : 'educator')}
          onOpenPortability={() => setPortabilityOpen(true)}
          onOpenAccount={() => setAccountModalOpen(true)}
          onNavigate={(section) => handleNavigate(section)}
          userEmail={currentUser?.email}
          onSignIn={handleGoogleSignIn}
          onSignOut={handleSignOut}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
          notifications={mergedNotifications}
          currentUserId={currentUser?.uid ?? null}
          notificationsSyncNotice={notificationsSyncNotice}
          onMarkNotificationRead={handleMarkNotificationRead}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
        />

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-8">
          <p className="mb-6 text-sm font-medium text-cream-text2">{sectionSubtitle}</p>

          {currentUser && !emailVerified && (
            <div
              className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-gold-400/60 bg-gold-50 dark:bg-gold-500/15 px-5 py-3.5 text-sm text-gold-900 dark:text-gold-200"
              role="status"
            >
              <div className="flex items-start gap-3">
                <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-gold-800 dark:text-gold-400" aria-hidden="true" />
                <div>
                  <p className="font-bold">Email Verification Pending</p>
                  <p className="text-xs text-gold-900/90 dark:text-gold-300">
                    Please verify <span className="font-semibold text-gold-950 dark:text-gold-100">{currentUser.email}</span> so server-side admin verification checks succeed without interruption.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleResendVerificationEmail()}
                  disabled={verificationSending}
                  className="brand-btn-gold whitespace-nowrap px-3.5 py-1.5 text-xs font-bold disabled:opacity-50"
                >
                  {verificationSending ? 'Sending...' : 'Resend Verification Email'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleRefreshVerificationStatus()}
                  disabled={verificationRefreshing}
                  className="brand-btn-secondary whitespace-nowrap px-3.5 py-1.5 text-xs font-bold disabled:opacity-50"
                >
                  {verificationRefreshing ? 'Checking...' : "I've Verified — Refresh"}
                </button>
              </div>
            </div>
          )}

          {error && (
            <div
              className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-semantic-red/35 bg-semantic-red/10 px-5 py-3.5 text-sm font-medium text-semantic-red-dark"
              role="alert"
            >
              <span>{error}</span>
              <div className="flex items-center gap-2">
                {!currentUser && (
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    className="brand-btn-primary whitespace-nowrap px-3.5 py-1.5 text-xs"
                  >
                    Sign in with Google
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRefresh}
                  className="brand-btn-secondary whitespace-nowrap px-3.5 py-1.5 text-xs"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  className="rounded-[10px] p-1.5 text-semantic-red-dark hover:bg-semantic-red/15"
                  aria-label="Dismiss alert"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {isEmptyDatabase && activeRole === 'admin' && !error && (
            <div className="brand-card mb-6 flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div>
                <h2 className="font-display text-base font-semibold text-cream-text">
                  No Lumad Lingua curriculum documents found yet
                </h2>
                <p className="mt-0.5 text-xs text-cream-text2">
                  Start adding units, dictionary words, and learners manually, or seed the starter
                  Mansaka curriculum.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleResetSeed().catch(() => {})}
                disabled={seeding}
                className="brand-btn-gold inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-xs disabled:opacity-50"
              >
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{seeding ? 'Seeding...' : 'Seed Sample Mansaka Data'}</span>
              </button>
            </div>
          )}

          {loading && !db ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="brand-card h-28 animate-pulse" />
                ))}
              </div>
              <div className="brand-card h-80 animate-pulse" />
            </div>
          ) : (
            db && (
              <ErrorBoundary
                resetKey={activeSection}
                title="View failed to render"
                description="An unexpected error occurred in this section. Reload this view or switch sections."
                actionLabel="Reload View"
                onReset={() => void handleRefresh()}
              >
                <Suspense
                  fallback={
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                        {[1, 2, 3, 4].map((i) => (
                          <div key={i} className="brand-card h-28 animate-pulse" />
                        ))}
                      </div>
                      <div className="brand-card h-80 animate-pulse" />
                    </div>
                  }
                >
                {activeSection === 'overview' && (
                  <OverviewView
                    db={educatorScopedDb ?? db}
                    adminRole={activeRole}
                    adminRoles={adminRoles}
                    auditLogs={auditLogs}
                    auditLogsLoading={auditLogsLoading}
                    auditSyncError={auditSyncError}
                    onRefreshAuditLogs={handleRefreshAuditLogs}
                    onNavigate={handleNavigate}
                    onOpenHealthAudit={
                      activeRole === 'admin' ? () => setHealthAuditOpen(true) : undefined
                    }
                  />
                )}

                {activeSection === 'analytics_dashboard' && (
                  <AnalyticsDashboardView
                    db={educatorScopedDb ?? db}
                    userRoles={adminRoles}
                    isEducatorView={isEducatorView}
                    configuredPronunciationAlgorithm={appSettings.pronunciationAlgorithm}
                    initialFocusUserId={analyticsFocusUserId}
                    onClearFocusUser={() => setAnalyticsFocusUserId(undefined)}
                    onNavigate={handleNavigate}
                    onNotify={showToast}
                  />
                )}

                {activeSection === 'classrooms' && (
                  <EducatorClassroomsView
                    classrooms={(educatorScopedDb ?? db).classrooms}
                    users={(isEducatorView ? educatorScopedDb : db)!.users}
                    userRoles={adminRoles}
                    units={db.learning_units}
                    lessons={db.lessons}
                    progressList={(educatorScopedDb ?? db).user_progress}
                    currentUserEmail={currentUser?.email}
                    currentUserUid={currentUser?.uid}
                    restrictToOwned={adminRole === 'educator'}
                    adminGovernanceOnly={!isEducatorView}
                    isAdminPreview={adminRole === 'admin' && activeRole === 'educator'}
                    educatorAccounts={educatorAccounts}
                    onCreate={(classroom: Classroom) =>
                      handleCreate('classrooms', classroom, 'Classroom')
                    }
                    onUpdate={(id, patch) =>
                      handleUpdate('classrooms', id, patch, 'Classroom')
                    }
                    onDelete={(id) => handleDelete('classrooms', id, 'Classroom')}
                    onLookupLearner={handleLookupLearner}
                    onInspectProgress={(userId) => handleNavigate('analytics_dashboard', userId)}
                    onNotify={showToast}
                  />
                )}

                {activeSection === 'learners' && (
                  <EducatorLearnersView
                    classrooms={(educatorScopedDb ?? db).classrooms}
                    users={(educatorScopedDb ?? db).users}
                    userRoles={adminRoles}
                    units={db.learning_units}
                    lessons={db.lessons}
                    progressList={(educatorScopedDb ?? db).user_progress}
                    onUpdateClassroom={(id, patch) =>
                      handleUpdate('classrooms', id, patch, 'Classroom')
                    }
                    onLookupLearner={handleLookupLearner}
                    onInspectProgress={(userId) => handleNavigate('analytics_dashboard', userId)}
                    onNavigateToClassrooms={() => handleNavigate('classrooms')}
                    onNotify={showToast}
                  />
                )}

                {activeSection === 'users' && activeRole === 'admin' && (
                  <UsersView
                    users={db.users}
                    userRoles={adminRoles}
                    adminRecords={adminRecords}
                    userProgress={db.user_progress}
                    classrooms={db.classrooms}
                    adminSyncError={adminSyncError}
                    currentUserId={currentUser?.uid ?? null}
                    currentUserEmail={currentUser?.email ?? null}
                    currentUserDisplayName={currentUser?.displayName ?? null}
                    onProvisionUser={handleAdminProvisionUser}
                    onCreate={(user: LearnerUser) =>
                      handleCreate('users', user, 'User account')
                    }
                    onUpdate={(id, patch) =>
                      handleUpdate('users', id, patch, 'User account')
                    }
                    onUpdateRole={handleUpdateUserRole}
                    onBulkUpdateRoles={handleBulkUpdateUserRoles}
                    onDelete={(id) => handleDelete('users', id, 'User account')}
                    onDeleteAdminOnly={handleDeleteAdminOnly}
                    onSendPasswordReset={handleAdminSendUserPasswordReset}
                    onInspectProgress={(userId) => handleNavigate('analytics_dashboard', userId)}
                    onNotify={showToast}
                  />
                )}

                {activeSection === 'learning_units' && (
                  <UnitsView
                    units={db.learning_units}
                    lessons={db.lessons}
                    activities={db.learning_activities}
                    readOnly={isEducatorView}
                    onCreate={(unit: LearningUnit) =>
                      handleCreate('learning_units', unit, 'Learning unit')
                    }
                    onUpdate={(id, patch) =>
                      handleUpdate('learning_units', id, patch, 'Learning unit')
                    }
                    onBatchUpdate={(updates) =>
                      handleBatchUpdate('learning_units', updates, 'Learning unit')
                    }
                    onDelete={(id) => handleDelete('learning_units', id, 'Learning unit')}
                    onOpenUnitLessons={(unitId) => handleNavigate('lessons', unitId)}
                    onDeleteAll={handleBulkDeleteUnits}
                    onImportUnits={handleBulkImportUnits}
                    onNotify={showToast}
                  />
                )}

                {activeSection === 'lessons' && (
                  <LessonsView
                    lessons={db.lessons}
                    units={db.learning_units}
                    activities={db.learning_activities}
                    vocabulary={db.vocabulary}
                    initialUnitFilter={unitFilterForLessons}
                    readOnly={isEducatorView}
                    onCreate={(lesson: Lesson) => handleCreate('lessons', lesson, 'Lesson')}
                    onUpdate={(id, patch) => handleUpdate('lessons', id, patch, 'Lesson')}
                    onBatchUpdate={(updates) =>
                      handleBatchUpdate('lessons', updates, 'Lesson')
                    }
                    onDelete={(id) => handleDelete('lessons', id, 'Lesson')}
                    onOpenLessonActivities={(lessonId) =>
                      handleNavigate('learning_activities', lessonId)
                    }
                    onImportFlashcards={handleBulkImportFlashcards}
                    onDeleteAll={handleBulkDeleteLessons}
                    onImportLessons={handleBulkImportLessons}
                    onNotify={showToast}
                  />
                )}

                {activeSection === 'learning_activities' && (
                  <ActivitiesView
                    activities={db.learning_activities}
                    lessons={db.lessons}
                    units={db.learning_units}
                    vocabulary={db.vocabulary}
                    initialLessonFilter={lessonFilterForActivities}
                    readOnly={isEducatorView}
                    onCreate={(activity: LearningActivity) =>
                      handleCreate('learning_activities', activity, 'Learning activity')
                    }
                    onUpdate={(id, patch) =>
                      handleUpdate('learning_activities', id, patch, 'Learning activity')
                    }
                    onBatchUpdate={(updates) =>
                      handleBatchUpdate('learning_activities', updates, 'Learning activity')
                    }
                    onDelete={(id) =>
                      handleDelete('learning_activities', id, 'Learning activity')
                    }
                    onBulkImport={handleBulkImportActivities}
                    onDeleteAll={handleBulkDeleteActivities}
                    onNotify={showToast}
                  />
                )}

                {activeSection === 'vocabulary' && (
                  <VocabularyView
                    vocabulary={db.vocabulary}
                    readOnly={isEducatorView}
                    onCreate={(word: VocabularyEntry) =>
                      handleCreate('vocabulary', word, 'Vocabulary entry')
                    }
                    onUpdate={(id, patch) =>
                      handleUpdate('vocabulary', id, patch, 'Vocabulary entry')
                    }
                    onDelete={(id) => handleDelete('vocabulary', id, 'Vocabulary entry')}
                    onBulkImport={handleBulkImportVocabulary}
                    onDeleteAll={handleBulkDeleteVocabulary}
                    onNotify={showToast}
                  />
                )}

                {activeSection === 'audio_recordings' && (
                  <AudioRecordingsView
                    vocabulary={db.vocabulary}
                    activities={db.learning_activities}
                    lessons={db.lessons}
                    readOnly={isEducatorView}
                    onSyncVocabularyAudio={async (
                      updates: Array<{
                        wordId: string;
                        audioUrl: string;
                        audioRecordings: VocabularyAudioReference[];
                      }>
                    ) => {
                      await bulkUpdateVocabularyAudioReferences(updates);
                      const updateMap = new Map(updates.map((u) => [u.wordId, u]));
                      setDb((prev) => {
                        if (!prev) return prev;
                        const nextVocab = prev.vocabulary.map((w) => {
                          const upd = updateMap.get(w.wordId);
                          return upd
                            ? {
                                ...w,
                                audioUrl: upd.audioUrl,
                                audioRecordings: upd.audioRecordings,
                              }
                            : w;
                        });
                        void updateVocabularyCache(nextVocab);
                        return { ...prev, vocabulary: nextVocab };
                      });
                    }}
                    onSyncActivityAudio={async (
                      updates: Array<{ activityId: string; audioAssetPath: string }>
                    ) => {
                      await bulkUpdateActivityAudioPaths(updates);
                      const updateMap = new Map(
                        updates.map((u) => [u.activityId, u.audioAssetPath])
                      );
                      setDb((prev) =>
                        prev
                          ? {
                              ...prev,
                              learning_activities: prev.learning_activities.map((a) =>
                                updateMap.has(a.activityId)
                                  ? { ...a, audioAssetPath: updateMap.get(a.activityId)! }
                                  : a
                              ),
                            }
                          : prev
                      );
                    }}
                    onSyncLessonFlashcardAudio={async (
                      updates: Array<{ lessonId: string; flashcards: LessonFlashcard[] }>
                    ) => {
                      await bulkUpdateLessonFlashcardAudioPaths(updates);
                      const updateMap = new Map(updates.map((u) => [u.lessonId, u.flashcards]));
                      setDb((prev) =>
                        prev
                          ? {
                              ...prev,
                              lessons: prev.lessons.map((l) =>
                                updateMap.has(l.lessonId)
                                  ? { ...l, flashcards: updateMap.get(l.lessonId)! }
                                  : l
                              ),
                            }
                          : prev
                      );
                    }}
                    onLogAudioEvent={(evt) =>
                      logAdminEvent({
                        action: evt.action,
                        collection: 'audio_recordings',
                        targetId: evt.targetId,
                        summary: evt.summary,
                        notificationTitle: 'Audio library updated',
                        notificationMessage: evt.summary,
                        category: 'curriculum',
                        targetSection: 'audio_recordings',
                        details: evt.details,
                      })
                    }
                    onNotify={showToast}
                  />
                )}

                {activeSection === 'system_settings' && activeRole === 'admin' && (
                  <SettingsView
                    settings={appSettings}
                    onSave={handleSaveSettings}
                    onNavigate={handleNavigate}
                    onDirtyChange={setSettingsDirty}
                    onAuditTokenEvent={(evt) =>
                      logAdminEvent({
                        action: 'settings_update',
                        collection: 'app_settings',
                        targetId: evt.targetId ?? 'apify_tokens',
                        summary: evt.summary,
                        notificationTitle: 'Apify tokens updated',
                        notificationMessage: evt.summary,
                        category: 'security',
                        targetSection: 'system_settings',
                        details: evt.details,
                      })
                    }
                  />
                )}

                {activeSection === 'pronunciation_evaluation' && activeRole === 'admin' && (
                  <PronunciationEvaluationView
                    db={db}
                    userRoles={adminRoles}
                    configuredAlgorithm={appSettings.pronunciationAlgorithm}
                    onNavigate={handleNavigate}
                    onAuditEvent={(evt) =>
                      logAdminEvent({
                        action: 'settings_update',
                        collection: 'pronunciation_calibration',
                        targetId: evt.targetId,
                        summary: evt.summary,
                        notificationTitle: 'Pronunciation calibration updated',
                        notificationMessage: evt.summary,
                        category: 'system',
                        targetSection: 'pronunciation_evaluation',
                        details: evt.details,
                      })
                    }
                    onNotify={showToast}
                  />
                )}

                {activeSection === 'sentiment_dashboard' && activeRole === 'admin' && (
                  <SentimentOverviewView
                    sentimentModel={appSettings.sentimentAnalysisModel}
                    onNavigate={handleNavigate}
                    onAuditEvent={(evt) =>
                      logAdminEvent({
                        action: 'sentiment_action',
                        collection: 'sentiment_analysis',
                        targetId: evt.targetId,
                        summary: evt.summary,
                        notificationTitle:
                          evt.status === 'failed'
                            ? 'Sentiment analysis issue'
                            : 'Sentiment analysis updated',
                        notificationMessage: evt.summary,
                        category: 'sentiment',
                        targetSection: 'sentiment_dashboard',
                        status: evt.status ?? 'success',
                        details: evt.details,
                      })
                    }
                  />
                )}

                {activeSection === 'sentiment_logs' && activeRole === 'admin' && (
                  <SentimentCommunityView
                    apifyEnabled={appSettings.apifyEnabled}
                    sentimentModel={appSettings.sentimentAnalysisModel}
                    onNavigate={handleNavigate}
                    onOpenSettings={() => handleNavigate('system_settings')}
                    onAuditEvent={(evt) =>
                      logAdminEvent({
                        action: 'sentiment_action',
                        collection: 'sentiment_analysis',
                        targetId: evt.targetId,
                        summary: evt.summary,
                        notificationTitle:
                          evt.status === 'failed'
                            ? 'Sentiment analysis issue'
                            : 'Sentiment analysis updated',
                        notificationMessage: evt.summary,
                        category: 'sentiment',
                        targetSection: 'sentiment_logs',
                        status: evt.status ?? 'success',
                        details: evt.details,
                      })
                    }
                  />
                )}

                {activeSection === 'audit_logs' && activeRole === 'admin' && (
                  <AuditLogsView
                    logs={mergedAuditLogs}
                    loading={auditLogsLoading}
                    syncError={auditSyncError}
                    hasMore={auditLogsHasMore}
                    loadingMore={loadingMoreAuditLogs}
                    onRefresh={() => void handleRefreshAuditLogs()}
                    onLoadMore={() => void handleLoadMoreAuditLogs()}
                    onNotify={showToast}
                  />
                )}
                </Suspense>
              </ErrorBoundary>
            )
          )}
        </main>
      </div>

      {db && globalSearchOpen && (
        <Suspense fallback={null}>
          <GlobalSearchModal
            open={globalSearchOpen}
            db={educatorScopedDb ?? db}
            activeRole={activeRole}
            onClose={() => setGlobalSearchOpen(false)}
            onNavigate={handleNavigate}
          />
        </Suspense>
      )}

      {db && activeRole === 'admin' && healthAuditOpen && (
        <Suspense fallback={null}>
          <CurriculumHealthModal
            open={healthAuditOpen}
            db={db}
            onClose={() => setHealthAuditOpen(false)}
            onNavigate={handleNavigate}
            onNotify={showToast}
          />
        </Suspense>
      )}

      {db && activeRole === 'admin' && portabilityOpen && (
        <Suspense fallback={null}>
          <DataPortabilityModal
            open={portabilityOpen}
            db={db}
            isEmptyDatabase={isEmptyDatabase}
            onClose={() => setPortabilityOpen(false)}
            onImport={handleImport}
            onResetSeed={handleResetSeed}
            onNotify={showToast}
          />
        </Suspense>
      )}

      {currentUser && accountModalOpen && (
        <Suspense fallback={null}>
          <AccountModal
            open={accountModalOpen}
            email={currentUser.email ?? ''}
            uid={currentUser.uid}
            displayName={currentUser.displayName ?? ''}
            emailVerified={emailVerified}
            providers={currentUser.providerData.map((p) => p.providerId).filter(Boolean)}
            role={activeRole}
            verificationSending={verificationSending}
            verificationRefreshing={verificationRefreshing}
            onClose={() => setAccountModalOpen(false)}
            onUpdateProfile={handleUpdateAccountProfile}
            onChangePassword={handleChangeAccountPassword}
            onSendPasswordReset={handlePasswordReset}
            onResendVerification={handleResendVerificationEmail}
            onRefreshVerification={handleRefreshVerificationStatus}
          />
        </Suspense>
      )}

      <ConfirmDialog
        open={Boolean(pendingNavConfirm)}
        title="Discard unsaved settings?"
        description="You have unsaved changes in System Settings. Leaving this screen will discard those pending changes."
        confirmLabel="Leave Without Saving"
        onConfirm={() => {
          const target = pendingNavConfirm;
          setPendingNavConfirm(null);
          setSettingsDirty(false);
          if (target) {
            commitNavigate(target.section, target.filterId);
          }
        }}
        onCancel={() => setPendingNavConfirm(null)}
      />

      {toast && (
        <div
          className="fixed bottom-5 right-5 z-50 max-w-[calc(100vw-2.5rem)] rounded-[16px] border border-gold-500/50 bg-forest-700 px-4 py-2.5 text-sm font-bold text-gold-50 shadow-[0_4px_0_0_#030A04]"
          role="status"
          aria-live="polite"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
