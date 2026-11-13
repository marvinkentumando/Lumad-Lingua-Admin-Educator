import { useCallback, useEffect, useRef, useState } from 'react';
import { Menu, RefreshCw } from 'lucide-react';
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
import { api } from './lib/api';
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

export default function App() {
  const [db, setDb] = useState<LumadDatabase | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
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

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snapshot = await api.getSnapshot();
      setDb(snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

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
    await api.createItem(collection, payload);
    const snapshot = await api.getSnapshot();
    setDb(snapshot);
    showToast(`${label} created.`);
  };

  const handleUpdate = async <K extends CollectionName>(
    collection: K,
    id: string,
    patch: Partial<LumadDatabase[K][number]>,
    label: string
  ) => {
    await api.updateItem(collection, id, patch);
    const snapshot = await api.getSnapshot();
    setDb(snapshot);
    showToast(`${label} updated.`);
  };

  const handleDelete = async (collection: CollectionName, id: string, label: string) => {
    const result = await api.deleteItem(collection, id);
    const snapshot = await api.getSnapshot();
    setDb(snapshot);
    const suffix = result.cascaded > 0 ? ` (${result.cascaded} linked record(s) removed)` : '';
    showToast(`${label} deleted${suffix}.`);
  };

  const handleImport = async (incoming: LumadDatabase) => {
    const updated = await api.importSnapshot(incoming);
    setDb(updated);
    showToast('Dataset imported.');
  };

  const handleResetSeed = async () => {
    const updated = await api.resetSeed();
    setDb(updated);
    showToast('Sample Mansaka dataset restored.');
  };

  const meta = SECTION_META[activeSection];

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
            <button
              type="button"
              onClick={loadSnapshot}
              disabled={loading}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-8">
          <p className="mb-6 text-sm text-slate-600">{meta.subtitle}</p>

          {error && (
            <div
              className="mb-6 flex items-center justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              role="alert"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={loadSnapshot}
                className="whitespace-nowrap rounded-md border border-red-200 bg-white px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
              >
                Retry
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
                    onCreate={(user: LearnerUser) => handleCreate('users', user, 'Learner account')}
                    onUpdate={(id, patch) => handleUpdate('users', id, patch, 'Learner progress')}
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
