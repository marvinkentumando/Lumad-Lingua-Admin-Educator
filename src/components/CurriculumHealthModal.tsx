import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Info,
  RefreshCw,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import type { LessonFlashcard, LumadDatabase, NavSection } from '../types/lumad';
import {
  analyzeCurriculumHealth,
  type CurriculumHealthIssue,
} from '../lib/curriculumHealth';
import { fetchSupabaseAudioInventory } from '../lib/supabaseClient';
import {
  bulkUpdateActivityAudioPaths,
  bulkUpdateLessonFlashcardAudioPaths,
} from '../lib/firestoreService';
import { useFocusTrap } from '../lib/useFocusTrap';

interface CurriculumHealthModalProps {
  open: boolean;
  db: LumadDatabase;
  onClose: () => void;
  onNavigate: (section: NavSection, filterId?: string) => void;
  onNotify?: (message: string) => void;
}

type CategoryFilter =
  | 'all'
  | CurriculumHealthIssue['category'];

export function CurriculumHealthModal({
  open,
  db,
  onClose,
  onNavigate,
  onNotify,
}: CurriculumHealthModalProps) {
  const [checkingStorage, setCheckingStorage] = useState(false);
  const [storagePaths, setStoragePaths] = useState<Set<string> | null>(null);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [repairing, setRepairing] = useState(false);

  const handleAutoRepairBrokenAudio = async () => {
    if (!storagePaths) return;
    setRepairing(true);
    try {
      const activityUpdates: Array<{ activityId: string; audioAssetPath: string }> = [];
      for (const act of db.learning_activities) {
        const trimmed = act.audioAssetPath.trim();
        if (
          trimmed &&
          !trimmed.startsWith('http://') &&
          !trimmed.startsWith('https://') &&
          !storagePaths.has(trimmed)
        ) {
          activityUpdates.push({ activityId: act.activityId, audioAssetPath: '' });
        }
      }

      const lessonUpdates: Array<{ lessonId: string; flashcards: LessonFlashcard[] }> = [];
      for (const lesson of db.lessons) {
        let modified = false;
        const newFlashcards = (lesson.flashcards ?? []).map((fc) => {
          const path = (fc.audioPath ?? '').trim();
          if (
            path &&
            !path.startsWith('http://') &&
            !path.startsWith('https://') &&
            !storagePaths.has(path)
          ) {
            modified = true;
            return { ...fc, audioPath: '' };
          }
          return fc;
        });
        if (modified) {
          lessonUpdates.push({ lessonId: lesson.lessonId, flashcards: newFlashcards });
        }
      }

      if (activityUpdates.length === 0 && lessonUpdates.length === 0) {
        onNotify?.('No broken audio paths found to repair.');
        setRepairing(false);
        return;
      }

      if (activityUpdates.length > 0) {
        await bulkUpdateActivityAudioPaths(activityUpdates);
      }
      if (lessonUpdates.length > 0) {
        await bulkUpdateLessonFlashcardAudioPaths(lessonUpdates);
      }

      const count = activityUpdates.length + lessonUpdates.length;
      onNotify?.(`Repaired ${count} broken audio references across curriculum.`);
      await runStorageCheck(true);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Failed to repair broken audio links.');
    } finally {
      setRepairing(false);
    }
  };

  const runStorageCheck = async (forceRefresh = false) => {
    setCheckingStorage(true);
    setStorageNotice(null);
    try {
      const items = await fetchSupabaseAudioInventory(forceRefresh);
      setStoragePaths(new Set(items.map((item) => item.assetPath)));
    } catch (err) {
      setStoragePaths(null);
      setStorageNotice(
        err instanceof Error
          ? `Could not verify Supabase audio storage: ${err.message}`
          : 'Could not verify Supabase audio storage.'
      );
    } finally {
      setCheckingStorage(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setCategoryFilter('all');
    void runStorageCheck(false);
  }, [open]);

  const modalRef = useRef<HTMLDivElement>(null);

  useFocusTrap({
    open,
    containerRef: modalRef,
    onEscape: () => {
      if (!repairing) onClose();
    },
  });

  const report = useMemo(
    () => analyzeCurriculumHealth(db, storagePaths),
    [db, storagePaths]
  );

  const visibleIssues = useMemo(() => {
    if (categoryFilter === 'all') return report.issues;
    return report.issues.filter((i) => i.category === categoryFilter);
  }, [report.issues, categoryFilter]);

  if (!open) return null;

  const errorCount = report.issues.filter((i) => i.severity === 'error').length;
  const warningCount = report.issues.filter((i) => i.severity === 'warning').length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="curriculum-health-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !repairing) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="brand-modal flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden bg-cream-surface outline-none"
      >
        <div className="flex items-start justify-between gap-4 border-b border-cream-border/70 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border border-gold-400/50 bg-gold-50 text-gold-800 dark:bg-gold-500/20 dark:text-gold-400">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="curriculum-health-title"
                className="font-display text-lg font-bold text-cream-text"
              >
                Curriculum Health &amp; Media Audit
              </h2>
              <p className="text-xs text-cream-text2">
                Checks empty units, lessons without activities/flashcards, missing dictionary audio, and broken Supabase links.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
            aria-label="Close curriculum health audit"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Summary Pills */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'Broken Audio', value: report.counts.brokenAudioLinks, cat: 'broken_audio_link' as const },
              { label: 'Empty Lessons', value: report.counts.emptyLessons, cat: 'empty_lesson' as const },
              { label: 'Act. No Audio', value: report.counts.activityMissingAudio, cat: 'activity_missing_audio' as const },
              { label: 'Empty Units', value: report.counts.emptyUnits, cat: 'empty_unit' as const },
              { label: 'Vocab No Audio', value: report.counts.vocabMissingAudio, cat: 'vocab_missing_audio' as const },
              { label: 'No Flashcards', value: report.counts.missingFlashcards, cat: 'missing_flashcards' as const },
            ].map((stat) => {
              const active = categoryFilter === stat.cat;
              return (
                <button
                  key={stat.cat}
                  type="button"
                  onClick={() =>
                    setCategoryFilter((prev) => (prev === stat.cat ? 'all' : stat.cat))
                  }
                  className={`rounded-[14px] border px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'border-gold-500 bg-gold-50 dark:bg-gold-500/20'
                      : 'border-cream-border bg-cream-tint/35 hover:bg-gold-50/50'
                  }`}
                >
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-cream-text2">
                    {stat.label}
                  </div>
                  <div
                    className={`mt-0.5 font-display text-xl font-bold tabular-nums ${
                      stat.value > 0
                        ? 'text-gold-800 dark:text-gold-400'
                        : 'text-semantic-green-dark'
                    }`}
                  >
                    {stat.value}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-cream-border bg-cream-tint/30 px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-cream-text2">
              {report.issues.length === 0 ? (
                <span className="inline-flex items-center gap-1.5 font-bold text-semantic-green-dark">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>All curriculum &amp; audio checks passed!</span>
                </span>
              ) : (
                <span>
                  <strong className="text-cream-text">{errorCount}</strong> critical ·{' '}
                  <strong className="text-cream-text">{warningCount}</strong> warnings ·{' '}
                  <strong className="text-cream-text">{report.issues.length}</strong> total findings
                </span>
              )}
              {categoryFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setCategoryFilter('all')}
                  className="font-bold text-forest-600 dark:text-gold-400 hover:underline"
                >
                  Show all
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {report.counts.brokenAudioLinks > 0 && (
                <button
                  type="button"
                  onClick={handleAutoRepairBrokenAudio}
                  disabled={repairing || checkingStorage}
                  className="brand-btn-primary bg-terracotta hover:bg-terracotta-dark border-terracotta inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                  title="Unlink non-existent audio files from activities and flashcards"
                >
                  <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{repairing ? 'Repairing...' : `Auto-Repair Broken Audio (${report.counts.brokenAudioLinks})`}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void runStorageCheck(true)}
                disabled={checkingStorage || repairing}
                className="brand-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${checkingStorage ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{checkingStorage ? 'Checking Audio Storage...' : 'Re-check Storage'}</span>
              </button>
            </div>
          </div>

          {storageNotice && (
            <div className="rounded-[14px] border border-gold-400/50 bg-gold-50 px-4 py-2.5 text-xs text-gold-900">
              {storageNotice}
            </div>
          )}

          {visibleIssues.length === 0 ? (
            <div className="rounded-[18px] border border-cream-border bg-cream-tint/30 p-8 text-center text-sm text-cream-text2">
              No findings in this category.
            </div>
          ) : (
            <div className="divide-y divide-cream-border/60 rounded-[18px] border border-cream-border bg-cream-surface overflow-hidden">
              {visibleIssues.slice(0, 120).map((issue) => (
                <div
                  key={issue.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-gold-50/50"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {issue.severity === 'error' ? (
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-semantic-red-dark"
                        aria-hidden="true"
                      />
                    ) : issue.severity === 'warning' ? (
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-gold-800 dark:text-gold-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <Info
                        className="mt-0.5 h-4 w-4 shrink-0 text-forest-600 dark:text-gold-400"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-cream-text">{issue.title}</div>
                      <div className="mt-0.5 text-cream-text2 break-all">{issue.detail}</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onNavigate(issue.targetSection, issue.filterId);
                      onClose();
                    }}
                    className="brand-btn-secondary inline-flex items-center gap-1 whitespace-nowrap px-3 py-1.5 text-xs"
                  >
                    <span>Fix</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              ))}
              {visibleIssues.length > 120 && (
                <div className="px-4 py-2.5 text-center text-xs text-cream-text2">
                  Showing first 120 of {visibleIssues.length} findings. Filter by category above to inspect specific issues.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end border-t border-cream-border/70 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="brand-btn-primary px-4 py-2 text-xs"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
