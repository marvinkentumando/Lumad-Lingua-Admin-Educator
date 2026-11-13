import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { Database, LogIn, Menu, RefreshCw } from 'lucide-react';
import { AchievementsView } from './components/AchievementsView';
import { ActivitiesView } from './components/ActivitiesView';
import { DataPortabilityModal } from './components/DataPortabilityModal';
import { LessonsView } from './components/LessonsView';
import { OverviewView } from './components/OverviewView';
import { ProgressView } from './components/ProgressView';
import { Sidebar } from './components/Sidebar';
import { UnitsView } from './components/UnitsView';
import { UsersView } from './components/UsersView';
import { VocabularyView } from './components/VocabularyView';
import { auth, firebaseConfig, googleProvider, testFirestoreConnection } from './lib/firebase';
import {
  createFirestoreDocument,
  deleteFirestoreDocument,
  fetchLumadSnapshot,
  importDatasetToFirestore,
  seedMissingFirestoreData,
  subscribeToLumadDatabase,
  updateFirestoreDocument,
} from './lib/firestoreService';
import { createSeedDatabase } from './shared/seedData';
import type {
  Achievement,
  CollectionName,
  LearnerUser,
  LearningActivity,
  LearningUnit,
  Lesson,
  LumadDatabase,
  NavSection,
  VocabularyEntry,
} from './types/lumad';

const SECTION_META: Record<NavSection, { title: string; subtitle: string }> = {
  overview: {
    title: 'Overview',
    subtitle: 'Mansaka curriculum hierarchy, dictionary coverage, and learner telemetry.',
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
    title: 'Learner Accounts',
    subtitle: 'Inspect learner statistics, update progress placement, or remove accounts.',
  },
  user_progress: {
    title: 'Progress & Mastery',
    subtitle: 'Read completed lesson histories, star ratings, and mastery telemetry.',
  },
};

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

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [db, setDb] = useState<LumadDatabase | null>(null);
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
    testFirestoreConnection();
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    if (!authReady) return;
    setLoading(true);
    setError(null);
    setPermissionBlocked(false);

    const unsubscribe = subscribeToLumadDatabase(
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

    return () => unsubscribe();
  }, [authReady, currentUser]);

  const handleRefresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snapshot = await fetchLumadSnapshot();
      setDb(snapshot);
      setPermissionBlocked(false);
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleGoogleSignIn = async () => {
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Signed in to Firebase.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const handleSignOut = async () => {
    setDb(null);
    await signOut(auth);
    showToast('Signed out.');
  };

  const handleNavigate = (section: NavSection, filterId?: string) => {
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
      showToast(`${label} saved to Firestore.`);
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

  const handleDelete = async (collection: CollectionName, id: string, label: string) => {
    if (!db) return;
    try {
      const cascaded = await deleteFirestoreDocument(collection, id, db);
      const suffix = cascaded > 0 ? ` (${cascaded} linked record(s) removed)` : '';
      showToast(`${label} deleted${suffix}.`);
    } catch (err) {
      const parsed = parseErrorMessage(err);
      setError(parsed.message);
    }
  };

  const handleImport = async (incoming: LumadDatabase) => {
    try {
      await importDatasetToFirestore(incoming, true);
      showToast('Dataset imported to Firestore.');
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

  const meta = SECTION_META[activeSection];
  const isEmptyDatabase =
    db !== null &&
    db.users.length === 0 &&
    db.learning_units.length === 0 &&
    db.lessons.length === 0 &&
    db.learning_activities.length === 0 &&
    db.vocabulary.length === 0 &&
    db.achievements.length === 0;

  if (permissionBlocked && !currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-7">
          <div className="flex items-center gap-3">
            <svg
              viewBox="0 0 32 32"
              className="h-9 w-9 shrink-0 text-emerald-700"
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
              <path d="M16 11L20.5 16L16 21L11.5 16L16 11Z" fill="currentColor" />
            </svg>
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900">Lumad Lingua Admin</h1>
              <p className="font-mono text-xs text-slate-500">
                Project: {firebaseConfig.projectId}
              </p>
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Firestore access on <span className="font-mono text-slate-800">{firebaseConfig.projectId}</span>{' '}
            requires an authenticated session. Sign in with Google to manage learners, curriculum units,
            dictionary entries, and telemetry.
          </p>

          {error && (
            <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            <span>Sign in with Google</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {db && (
        <Sidebar
          activeSection={activeSection}
          onSelectSection={(sec) => handleNavigate(sec)}
          db={db}
          onOpenPortability={() => setPortabilityOpen(true)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          userEmail={currentUser?.email}
          onSignIn={handleGoogleSignIn}
          onSignOut={handleSignOut}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Lumad Lingua</span>
                <span aria-hidden="true">/</span>
                <span className="font-medium text-slate-800">{meta.title}</span>
                {activeSection !== 'overview' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-400">{activeSection}</span>
                  </>
                )}
              </div>
              <h1 className="mt-0.5 text-lg font-semibold text-slate-900 truncate">{meta.title}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden font-mono text-xs text-slate-400 sm:inline">
              {firebaseConfig.projectId}
            </span>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={loading}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Sync</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-8">
          <p className="mb-6 text-sm text-slate-600">{meta.subtitle}</p>

          {error && (
            <div
              className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              role="alert"
            >
              <span>{error}</span>
              <div className="flex items-center gap-2">
                {!currentUser && (
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    className="whitespace-nowrap rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                  >
                    Sign in with Google
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRefresh}
                  className="whitespace-nowrap rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                >
                  Retry
                </button>
              </div>
            </div>
          )}

          {isEmptyDatabase && !error && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Firestore project &ldquo;{firebaseConfig.projectId}&rdquo; has no Lumad Lingua documents yet
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Start adding units, dictionary words, and learners manually, or seed the sample Mansaka curriculum.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleResetSeed().catch(() => {})}
                disabled={seeding}
                className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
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
                  <div
                    key={i}
                    className="h-28 animate-pulse rounded-lg border border-slate-200 bg-white"
                  />
                ))}
              </div>
              <div className="h-80 animate-pulse rounded-lg border border-slate-200 bg-white" />
            </div>
          ) : (
            db && (
              <>
                {activeSection === 'overview' && (
                  <OverviewView db={db} onNavigate={handleNavigate} />
                )}

                {activeSection === 'users' && (
                  <UsersView
                    users={db.users}
                    units={db.learning_units}
                    lessons={db.lessons}
                    onCreate={(user: LearnerUser) =>
                      handleCreate('users', user, 'Learner account')
                    }
                    onUpdate={(id, patch) =>
                      handleUpdate('users', id, patch, 'Learner progress')
                    }
                    onDelete={(id) => handleDelete('users', id, 'Learner account')}
                    onInspectProgress={(userId) => handleNavigate('user_progress', userId)}
                  />
                )}

                {activeSection === 'learning_units' && (
                  <UnitsView
                    units={db.learning_units}
                    lessons={db.lessons}
                    activities={db.learning_activities}
                    onCreate={(unit: LearningUnit) =>
                      handleCreate('learning_units', unit, 'Learning unit')
                    }
                    onUpdate={(id, patch) =>
                      handleUpdate('learning_units', id, patch, 'Learning unit')
                    }
                    onDelete={(id) => handleDelete('learning_units', id, 'Learning unit')}
                    onOpenUnitLessons={(unitId) => handleNavigate('lessons', unitId)}
                  />
                )}

                {activeSection === 'lessons' && (
                  <LessonsView
                    lessons={db.lessons}
                    units={db.learning_units}
                    activities={db.learning_activities}
                    initialUnitFilter={unitFilterForLessons}
                    onCreate={(lesson: Lesson) => handleCreate('lessons', lesson, 'Lesson')}
                    onUpdate={(id, patch) => handleUpdate('lessons', id, patch, 'Lesson')}
                    onDelete={(id) => handleDelete('lessons', id, 'Lesson')}
                    onOpenLessonActivities={(lessonId) =>
                      handleNavigate('learning_activities', lessonId)
                    }
                  />
                )}

                {activeSection === 'learning_activities' && (
                  <ActivitiesView
                    activities={db.learning_activities}
                    lessons={db.lessons}
                    units={db.learning_units}
                    initialLessonFilter={lessonFilterForActivities}
                    onCreate={(activity: LearningActivity) =>
                      handleCreate('learning_activities', activity, 'Learning activity')
                    }
                    onUpdate={(id, patch) =>
                      handleUpdate('learning_activities', id, patch, 'Learning activity')
                    }
                    onDelete={(id) =>
                      handleDelete('learning_activities', id, 'Learning activity')
                    }
                  />
                )}

                {activeSection === 'vocabulary' && (
                  <VocabularyView
                    vocabulary={db.vocabulary}
                    onCreate={(word: VocabularyEntry) =>
                      handleCreate('vocabulary', word, 'Vocabulary entry')
                    }
                    onUpdate={(id, patch) =>
                      handleUpdate('vocabulary', id, patch, 'Vocabulary entry')
                    }
                    onDelete={(id) => handleDelete('vocabulary', id, 'Vocabulary entry')}
                  />
                )}

                {activeSection === 'achievements' && (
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
                  />
                )}

                {activeSection === 'user_progress' && (
                  <ProgressView
                    progressList={db.user_progress}
                    users={db.users}
                    lessons={db.lessons}
                    initialUserId={progressFocusUserId}
                  />
                )}
              </>
            )
          )}
        </main>
      </div>

      {db && (
        <DataPortabilityModal
          open={portabilityOpen}
          db={db}
          onClose={() => setPortabilityOpen(false)}
          onImport={handleImport}
          onResetSeed={handleResetSeed}
        />
      )}

      {toast && (
        <div
          className="fixed bottom-5 right-5 z-50 rounded-md border border-emerald-200 bg-emerald-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm"
          role="status"
          aria-live="polite"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
