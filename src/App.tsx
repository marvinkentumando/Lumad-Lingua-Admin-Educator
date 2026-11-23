import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { Database, Menu, RefreshCw } from 'lucide-react';
import { AchievementsView } from './components/AchievementsView';
import { ActivitiesView } from './components/ActivitiesView';
import { DataPortabilityModal } from './components/DataPortabilityModal';
import { EducatorClassroomsView } from './components/EducatorClassroomsView';
import { LessonsView } from './components/LessonsView';
import { OverviewView } from './components/OverviewView';
import { ProgressView } from './components/ProgressView';
import { SentimentDashboardView } from './components/SentimentDashboardView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { SignInView } from './components/SignInView';
import { UnitsView } from './components/UnitsView';
import { UsersView } from './components/UsersView';
import { VocabularyView } from './components/VocabularyView';
import { auth, googleProvider, testFirestoreConnection } from './lib/firebase';
import {
  bulkDeleteActivities,
  bulkDeleteLessons,
  bulkDeleteUnits,
  bulkDeleteVocabulary,
  bulkImportActivities,
  bulkImportLessonFlashcards,
  bulkImportLessons,
  bulkImportUnits,
  bulkImportVocabulary,
  createFirestoreDocument,
  DEFAULT_APP_SETTINGS,
  deleteAdminRecord,
  deleteFirestoreDocument,
  ensureAdminBootstrap,
  ensureUserDocument,
  fetchAdminRecords,
  fetchAppSettings,
  fetchLumadSnapshot,
  importDatasetToFirestore,
  resolveAdminRole,
  saveAppSettings,
  seedMissingFirestoreData,
  seedStarterAchievements,
  setUserRole,
  subscribeToAdminRecords,
  subscribeToAppSettings,
  subscribeToLumadDatabase,
  updateFirestoreDocument,
} from './lib/firestoreService';
import { createSeedDatabase } from './shared/seedData';
import type {
  Achievement,
  AdminRecord,
  AdminRole,
  AppSettings,
  Classroom,
  CollectionName,
  LearnerUser,
  LearningActivity,
  LearningUnit,
  Lesson,
  LessonFlashcard,
  LumadDatabase,
  NavSection,
  VocabularyEntry,
} from './types/lumad';

const SECTION_META: Record<NavSection, { title: string; subtitle: string }> = {
  overview: {
    title: 'Overview',
    subtitle: 'Mansaka curriculum hierarchy, dictionary coverage, and learner telemetry.',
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
    subtitle: 'Curate Mansaka terms, translations, example sentences, and audio links.',
  },
  achievements: {
    title: 'Achievements',
    subtitle: 'Configure gamification badges, icons, and XP unlock thresholds.',
  },
  users: {
    title: 'User Management',
    subtitle:
      'View all registered users, assign Administrator, Educator, or Learner roles, inspect progress, or manage accounts.',
  },
  user_progress: {
    title: 'Progress & Mastery',
    subtitle: 'Read completed lesson histories, star ratings, and mastery telemetry.',
  },
  system_settings: {
    title: 'System & Integration Settings',
    subtitle: 'Configure the Mansaka pronunciation algorithm, sentiment analysis model, and Apify scraper integration.',
  },
  sentiment_dashboard: {
    title: 'Sentiment Dashboard & Dictionaries',
    subtitle: 'Real-time learner sentiment logs, metrics, and remote classification keywords.',
  },
};

const EDUCATOR_RESTRICTED_SECTIONS = new Set<NavSection>([
  'users',
  'achievements',
  'system_settings',
  'sentiment_dashboard',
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
      return 'Password must be at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Authentication Console.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Authentication -> Settings -> Authorized domains.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed.';
  }
}

export default function App() {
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

  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [unitFilterForLessons, setUnitFilterForLessons] = useState<string>('all');
  const [lessonFilterForActivities, setLessonFilterForActivities] = useState<string>('all');
  const [progressFocusUserId, setProgressFocusUserId] = useState<string | undefined>(undefined);
  const [portabilityOpen, setPortabilityOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const activeRole: AdminRole = adminRole === 'admin' && previewRole ? previewRole : adminRole;
  const isEducatorView = activeRole === 'educator';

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
    let cancelled = false;
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      let role: AdminRole = 'learner';
      if (user) {
        try {
          role = await Promise.race([
            resolveAdminRole(user),
            new Promise<AdminRole>((resolve) =>
              setTimeout(() => {
                resolve(
                  user.email && user.email.toLowerCase() === 'marvinkentumando@gmail.com'
                    ? 'admin'
                    : 'learner'
                );
              }, 5000)
            ),
          ]);
        } catch {
          role =
            user.email && user.email.toLowerCase() === 'marvinkentumando@gmail.com'
              ? 'admin'
              : 'learner';
        }
        void Promise.all([
          ensureUserDocument(user),
          role === 'admin' ? ensureAdminBootstrap(user) : Promise.resolve(),
        ]);
      }
      if (cancelled) return;
      setCurrentUser(user);
      setAdminRole(role);
      setPreviewRole(null);
      setAuthReady(true);
    });
    return () => {
      cancelled = true;
      unsubAuth();
    };
  }, []);

  useEffect(() => {
    if (activeRole !== 'admin' && EDUCATOR_RESTRICTED_SECTIONS.has(activeSection)) {
      setActiveSection('overview');
    }
  }, [activeRole, activeSection]);

  useEffect(() => {
    if (!authReady) return;
    if (!currentUser || adminRole === 'learner') {
      setLoading(false);
      setError(null);
      setPermissionBlocked(false);
      return;
    }

    setLoading(true);
    setError(null);
    setPermissionBlocked(false);
    void testFirestoreConnection();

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

    return () => {
      unsubscribe();
      unsubAdmins();
      unsubSettings();
    };
  }, [authReady, currentUser, adminRole]);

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
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
    } finally {
      setLoading(false);
    }
  }, [adminRole]);

  const handleSaveSettings = async (
    next: Pick<AppSettings, 'pronunciationAlgorithm' | 'sentimentAnalysisModel' | 'apifyEnabled'>
  ) => {
    try {
      await saveAppSettings(next);
      showToast('System settings saved.');
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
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

  const handleEmailSignUp = async (name: string, email: string, password: string) => {
    setError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (name.trim()) {
        await updateProfile(cred.user, { displayName: name.trim() });
      }
      await ensureUserDocument(cred.user, name.trim());
      showToast('Account created and signed in.');
    } catch (err) {
      const msg = formatAuthError(err);
      throw new Error(msg);
    }
  };

  const handlePasswordReset = async (email: string) => {
    setError(null);
    try {
      await sendPasswordResetEmail(auth, email);
      showToast('Password reset email sent.');
    } catch (err) {
      const msg = formatAuthError(err);
      throw new Error(msg);
    }
  };

  const handleSignOut = async () => {
    setDb(null);
    setPreviewRole(null);
    setAppSettings(DEFAULT_APP_SETTINGS);
    await signOut(auth);
    showToast('Signed out.');
  };

  const handleNavigate = (section: NavSection, filterId?: string) => {
    if (activeRole !== 'admin' && EDUCATOR_RESTRICTED_SECTIONS.has(section)) {
      setActiveSection('overview');
      return;
    }
    if (section === 'lessons') {
      setUnitFilterForLessons(filterId ?? 'all');
    } else if (section === 'learning_activities') {
      setLessonFilterForActivities(filterId ?? 'all');
    } else if (section === 'user_progress') {
      setProgressFocusUserId(filterId);
    }
    setActiveSection(section);
  };

  const handleCreate = async <K extends CollectionName>(
    collection: K,
    payload: LumadDatabase[K][number],
    label: string
  ) => {
    try {
      await createFirestoreDocument(collection, payload);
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
      showToast(`${label} updated.`);
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
      throw new Error(parsed.message);
    }
  };

  const handleUpdateUserRole = async (userId: string, role: AdminRole, email: string) => {
    try {
      await setUserRole(userId, role, email);
      setAdminRoles((prev) => ({ ...prev, [userId]: role }));
      setAdminRecords((prev) => {
        const idx = prev.findIndex((r) => r.userId === userId);
        const updated: AdminRecord = {
          userId,
          role,
          email,
          updatedAt: new Date().toISOString(),
        };
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = updated;
          return next;
        }
        return [...prev, updated];
      });
      showToast(`Role for ${email || userId} updated to ${role}.`);
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
      throw new Error(parsed.message);
    }
  };

  const handleDeleteAdminOnly = async (userId: string) => {
    try {
      await deleteAdminRecord(userId);
      setAdminRecords((prev) => prev.filter((r) => r.userId !== userId));
      setAdminRoles((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
      showToast('Role entry deleted.');
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
    }
  };

  const handleDelete = async (collection: CollectionName, id: string, label: string) => {
    if (!db) return;
    try {
      const cascaded = await deleteFirestoreDocument(collection, id, db);
      if (collection === 'users') {
        setAdminRecords((prev) => prev.filter((r) => r.userId !== id));
        setAdminRoles((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
      const suffix = cascaded > 0 ? ` (${cascaded} linked record(s) removed)` : '';
      showToast(`${label} deleted${suffix}.`);
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
    }
  };

  const handleImport = async (incoming: LumadDatabase) => {
    try {
      await importDatasetToFirestore(incoming, activeRole, true);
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
      const summary = await bulkImportVocabulary(entries, mode);
      const parts: string[] = [];
      if (summary.created > 0) parts.push(`${summary.created} added`);
      if (summary.updated > 0) parts.push(`${summary.updated} updated`);
      if (summary.skipped > 0) parts.push(`${summary.skipped} skipped`);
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
      await seedMissingFirestoreData(createSeedDatabase());
      showToast('Mansaka sample dataset written to Firestore.');
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
      throw new Error(parsed.message);
    } finally {
      setSeeding(false);
    }
  };

  const handleSeedStarterAchievements = async () => {
    try {
      const { added } = await seedStarterAchievements(createSeedDatabase().achievements);
      showToast(
        added > 0
          ? `Added ${added} starter achievement badge${added === 1 ? '' : 's'}.`
          : 'All starter achievement badges already exist.'
      );
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
      throw new Error(parsed.message);
    }
  };

  const meta = SECTION_META[activeSection];
  const sectionTitle =
    activeRole === 'educator' && activeSection === 'classrooms'
      ? 'My Classrooms'
      : activeRole === 'educator' && activeSection === 'user_progress'
        ? 'Student Progress'
        : meta.title;

  const sectionSubtitle =
    activeSection === 'overview' && isEducatorView
      ? 'Classroom cohorts, student mastery tracking, and read-only Mansaka curriculum reference.'
      : isEducatorView &&
          (activeSection === 'learning_units' ||
            activeSection === 'lessons' ||
            activeSection === 'learning_activities' ||
            activeSection === 'vocabulary')
        ? `Read-only classroom reference — ${meta.subtitle.toLowerCase()}`
        : meta.subtitle;

  const isEmptyDatabase =
    db !== null &&
    db.users.length === 0 &&
    db.learning_units.length === 0 &&
    db.lessons.length === 0 &&
    db.learning_activities.length === 0 &&
    db.vocabulary.length === 0 &&
    db.achievements.length === 0;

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

  if ((authReady || permissionBlocked) && !currentUser) {
    return (
      <SignInView
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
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
          db={db}
          resolvedRole={adminRole}
          activeRole={activeRole}
          onSwitchRolePreview={(role) => setPreviewRole(role === 'admin' ? null : 'educator')}
          onOpenPortability={() => setPortabilityOpen(true)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          userEmail={currentUser?.email}
          totalUsersCount={totalUnifiedUsersCount}
          onSignIn={handleGoogleSignIn}
          onSignOut={handleSignOut}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-cream-border bg-cream-surface/95 px-4 py-3.5 backdrop-blur-xs sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-cream-text2">
                <span>Lumad Lingua</span>
                <span aria-hidden="true">/</span>
                <span className="font-bold text-forest-500">{sectionTitle}</span>
              </div>
              <h1 className="mt-0.5 font-display text-xl font-bold text-cream-text truncate">
                {sectionTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={loading}
              className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-xs disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-forest-500 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Sync</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-8">
          <p className="mb-6 text-sm font-medium text-cream-text2">{sectionSubtitle}</p>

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
              <>
                {activeSection === 'overview' && (
                  <OverviewView db={db} adminRole={activeRole} onNavigate={handleNavigate} />
                )}

                {activeSection === 'classrooms' && (
                  <EducatorClassroomsView
                    classrooms={db.classrooms}
                    users={db.users}
                    units={db.learning_units}
                    lessons={db.lessons}
                    progressList={db.user_progress}
                    currentUserEmail={currentUser?.email}
                    currentUserUid={currentUser?.uid}
                    onCreate={(classroom: Classroom) =>
                      handleCreate('classrooms', classroom, 'Classroom')
                    }
                    onUpdate={(id, patch) =>
                      handleUpdate('classrooms', id, patch, 'Classroom')
                    }
                    onDelete={(id) => handleDelete('classrooms', id, 'Classroom')}
                    onInspectProgress={(userId) => handleNavigate('user_progress', userId)}
                  />
                )}

                {activeSection === 'users' && activeRole === 'admin' && (
                  <UsersView
                    users={db.users}
                    units={db.learning_units}
                    lessons={db.lessons}
                    userRoles={adminRoles}
                    adminRecords={adminRecords}
                    userProgress={db.user_progress}
                    adminSyncError={adminSyncError}
                    currentUserId={currentUser?.uid ?? null}
                    currentUserEmail={currentUser?.email ?? null}
                    onCreate={(user: LearnerUser) =>
                      handleCreate('users', user, 'User account')
                    }
                    onUpdate={(id, patch) =>
                      handleUpdate('users', id, patch, 'User account')
                    }
                    onUpdateRole={handleUpdateUserRole}
                    onDelete={(id) => handleDelete('users', id, 'User account')}
                    onDeleteAdminOnly={handleDeleteAdminOnly}
                    onInspectProgress={(userId) => handleNavigate('user_progress', userId)}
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
                    onDelete={(id) => handleDelete('learning_units', id, 'Learning unit')}
                    onOpenUnitLessons={(unitId) => handleNavigate('lessons', unitId)}
                    onDeleteAll={handleBulkDeleteUnits}
                    onImportUnits={handleBulkImportUnits}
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
                    onDelete={(id) => handleDelete('lessons', id, 'Lesson')}
                    onOpenLessonActivities={(lessonId) =>
                      handleNavigate('learning_activities', lessonId)
                    }
                    onImportFlashcards={handleBulkImportFlashcards}
                    onDeleteAll={handleBulkDeleteLessons}
                    onImportLessons={handleBulkImportLessons}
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
                    onDelete={(id) =>
                      handleDelete('learning_activities', id, 'Learning activity')
                    }
                    onBulkImport={handleBulkImportActivities}
                    onDeleteAll={handleBulkDeleteActivities}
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
                  />
                )}

                {activeSection === 'achievements' && activeRole === 'admin' && (
                  <AchievementsView
                    achievements={db.achievements}
                    users={db.users}
                    onCreate={(ach: Achievement) =>
                      handleCreate('achievements', ach, 'Achievement badge')
                    }
                    onUpdate={(id, patch) =>
                      handleUpdate('achievements', id, patch, 'Achievement badge')
                    }
                    onDelete={(id) => handleDelete('achievements', id, 'Achievement badge')}
                    onSeedStarterBadges={handleSeedStarterAchievements}
                  />
                )}

                {activeSection === 'user_progress' && (
                  <ProgressView
                    progressList={db.user_progress}
                    users={db.users}
                    lessons={db.lessons}
                    classrooms={db.classrooms}
                    initialUserId={progressFocusUserId}
                  />
                )}

                {activeSection === 'system_settings' && activeRole === 'admin' && (
                  <SettingsView settings={appSettings} onSave={handleSaveSettings} />
                )}

                {activeSection === 'sentiment_dashboard' && activeRole === 'admin' && (
                  <SentimentDashboardView
                    apifyEnabled={appSettings.apifyEnabled}
                    sentimentModel={appSettings.sentimentAnalysisModel}
                    onOpenSettings={() => handleNavigate('system_settings')}
                  />
                )}
              </>
            )
          )}
        </main>
      </div>

      {db && activeRole === 'admin' && (
        <DataPortabilityModal
          open={portabilityOpen}
          db={db}
          isEmptyDatabase={isEmptyDatabase}
          onClose={() => setPortabilityOpen(false)}
          onImport={handleImport}
          onResetSeed={handleResetSeed}
        />
      )}

      {toast && (
        <div
          className="fixed bottom-5 right-5 z-50 rounded-[16px] border border-gold-500/50 bg-forest-700 px-4 py-2.5 text-sm font-bold text-gold-50 shadow-[0_4px_0_0_#030A04]"
          role="status"
          aria-live="polite"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
