import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookA,
  BookOpen,
  Compass,
  GraduationCap,
  Layers,
  ListChecks,
  Search,
  User,
  X,
} from 'lucide-react';
import type { AdminRole, LumadDatabase, NavSection } from '../types/lumad';

interface SearchResultItem {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  badge?: string;
  section: NavSection;
  filterId?: string;
  icon: typeof Layers;
}

interface GlobalSearchModalProps {
  open: boolean;
  db: LumadDatabase;
  activeRole: AdminRole;
  onClose: () => void;
  onNavigate: (section: NavSection, filterId?: string) => void;
}

const ADMIN_SECTION_SHORTCUTS: Array<{ section: NavSection; title: string; subtitle: string }> = [
  { section: 'overview', title: 'Overview', subtitle: 'Curriculum & learner overview' },
  { section: 'analytics_dashboard', title: 'Analytics & Mastery', subtitle: 'Mastery rates, quiz scores & speaking' },
  { section: 'learning_units', title: 'Learning Units', subtitle: 'Manage curriculum units & unlock states' },
  { section: 'lessons', title: 'Lessons', subtitle: 'Manage unit lessons & flashcards' },
  { section: 'learning_activities', title: 'Learning Activities', subtitle: 'Exercises & pronunciation drills' },
  { section: 'vocabulary', title: 'Mansaka Dictionary', subtitle: 'Mansaka vocabulary & audio links' },
  { section: 'audio_recordings', title: 'Audio Recordings', subtitle: 'Supabase native-speaker audio library' },
  { section: 'classrooms', title: 'Classrooms & Cohorts', subtitle: 'Student rosters & join codes' },
  { section: 'users', title: 'User Management', subtitle: 'Accounts, roles & provisioning' },
  { section: 'system_settings', title: 'System Settings', subtitle: 'Pronunciation, sentiment & Apify' },
  { section: 'pronunciation_evaluation', title: 'Pronunciation Model Evaluation', subtitle: 'Compare DTW+HMM, DTW, HMM & native calibration' },
  { section: 'sentiment_dashboard', title: 'Sentiment Analytics', subtitle: 'Sentiment metrics, simulator & benchmarks' },
  { section: 'sentiment_logs', title: 'Sentiment Logs & Feed', subtitle: 'Real-time telemetry stream, keywords & Apify feed' },
  { section: 'audit_logs', title: 'Audit Log', subtitle: 'System changes & security trail' },
];

const EDUCATOR_SECTION_SHORTCUTS: Array<{ section: NavSection; title: string; subtitle: string }> = [
  { section: 'overview', title: 'Overview', subtitle: 'Classroom cohorts & curriculum reference' },
  { section: 'analytics_dashboard', title: 'Analytics & Mastery', subtitle: 'Student mastery & quiz metrics' },
  { section: 'classrooms', title: 'My Classrooms', subtitle: 'Manage rosters, join codes & reports' },
  { section: 'learners', title: 'My Learners', subtitle: 'Enrolled students & progress' },
  { section: 'learning_units', title: 'Learning Units', subtitle: 'Mansaka curriculum units reference' },
  { section: 'lessons', title: 'Lessons', subtitle: 'Lesson decks & Study & Play' },
  { section: 'learning_activities', title: 'Learning Activities', subtitle: 'Lesson exercises reference' },
  { section: 'vocabulary', title: 'Mansaka Dictionary', subtitle: 'Vocabulary & pronunciation reference' },
  { section: 'audio_recordings', title: 'Audio Recordings', subtitle: 'Listen to native-speaker recordings' },
];

export function GlobalSearchModal({
  open,
  db,
  activeRole,
  onClose,
  onNavigate,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const shortcuts =
      activeRole === 'admin' ? ADMIN_SECTION_SHORTCUTS : EDUCATOR_SECTION_SHORTCUTS;

    if (!q) {
      return shortcuts.slice(0, 8).map((item) => ({
        id: `sec_${item.section}`,
        group: 'Quick Navigation',
        title: item.title,
        subtitle: item.subtitle,
        section: item.section,
        icon: Compass,
      }));
    }

    const items: SearchResultItem[] = [];

    for (const sec of shortcuts) {
      if (sec.title.toLowerCase().includes(q) || sec.subtitle.toLowerCase().includes(q)) {
        items.push({
          id: `sec_${sec.section}`,
          group: 'Sections',
          title: sec.title,
          subtitle: sec.subtitle,
          section: sec.section,
          icon: Compass,
        });
      }
    }

    for (const unit of db.learning_units) {
      if (
        unit.title.toLowerCase().includes(q) ||
        unit.category.toLowerCase().includes(q) ||
        unit.unitId.toLowerCase().includes(q)
      ) {
        items.push({
          id: `unit_${unit.unitId}`,
          group: 'Learning Units',
          title: `Unit ${unit.unitNumber}: ${unit.title}`,
          subtitle: unit.category || unit.description,
          badge: unit.isUnlocked ? 'Unlocked' : 'Locked',
          section: 'lessons',
          filterId: unit.unitId,
          icon: Layers,
        });
      }
    }

    const unitMap = new Map(db.learning_units.map((u) => [u.unitId, u]));
    for (const lesson of db.lessons) {
      if (
        lesson.title.toLowerCase().includes(q) ||
        lesson.description.toLowerCase().includes(q) ||
        lesson.lessonId.toLowerCase().includes(q)
      ) {
        const parent = unitMap.get(lesson.unitId);
        items.push({
          id: `lesson_${lesson.lessonId}`,
          group: 'Lessons',
          title: lesson.title,
          subtitle: `${parent ? `Unit ${parent.unitNumber} · ` : ''}Lesson #${lesson.lessonOrder}`,
          badge: `${lesson.flashcards?.length ?? 0} cards`,
          section: 'learning_activities',
          filterId: lesson.lessonId,
          icon: BookOpen,
        });
      }
    }

    for (const act of db.learning_activities) {
      if (
        act.questionText.toLowerCase().includes(q) ||
        act.targetMansaka.toLowerCase().includes(q) ||
        act.activityId.toLowerCase().includes(q)
      ) {
        items.push({
          id: `act_${act.activityId}`,
          group: 'Activities',
          title: act.questionText,
          subtitle: act.targetMansaka ? `Target: ${act.targetMansaka}` : act.type,
          badge: act.type,
          section: 'learning_activities',
          filterId: act.lessonId,
          icon: ListChecks,
        });
      }
      if (items.length > 40) break;
    }

    for (const word of db.vocabulary) {
      if (
        word.mansakaWord.toLowerCase().includes(q) ||
        word.englishTranslation.toLowerCase().includes(q) ||
        word.category.toLowerCase().includes(q)
      ) {
        items.push({
          id: `vocab_${word.wordId}`,
          group: 'Dictionary',
          title: word.mansakaWord,
          subtitle: `${word.englishTranslation}${word.partOfSpeech ? ` · ${word.partOfSpeech}` : ''}`,
          badge: word.category,
          section: 'vocabulary',
          icon: BookA,
        });
      }
      if (items.length > 55) break;
    }

    for (const cls of db.classrooms) {
      if (
        cls.name.toLowerCase().includes(q) ||
        cls.joinCode.toLowerCase().includes(q) ||
        cls.schoolOrCenter.toLowerCase().includes(q)
      ) {
        items.push({
          id: `cls_${cls.classId}`,
          group: 'Classrooms',
          title: cls.name,
          subtitle: `${cls.schoolOrCenter || 'Learning Center'} · Code: ${cls.joinCode}`,
          badge: `${cls.studentIds.length} students`,
          section: 'classrooms',
          icon: GraduationCap,
        });
      }
    }

    for (const user of db.users) {
      if (
        user.name.toLowerCase().includes(q) ||
        user.email.toLowerCase().includes(q) ||
        user.userId.toLowerCase().includes(q)
      ) {
        items.push({
          id: `user_${user.userId}`,
          group: 'Learners & Users',
          title: user.name || user.email,
          subtitle: `${user.email} · Lvl ${user.level} · ${user.totalXp.toLocaleString()} XP`,
          section: 'analytics_dashboard',
          filterId: user.userId,
          icon: User,
        });
      }
      if (items.length > 65) break;
    }

    return items.slice(0, 24);
  }, [query, db, activeRole]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          results.length > 0 ? (prev - 1 + results.length) % results.length : 0
        );
      } else if (e.key === 'Enter' && results[activeIndex]) {
        e.preventDefault();
        const selected = results[activeIndex];
        onNavigate(selected.section, selected.filterId);
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, results, activeIndex, onNavigate, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-forest-900/65 p-4 pt-16 sm:pt-24 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Global quick search"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="brand-modal w-full max-w-2xl overflow-hidden bg-cream-surface shadow-2xl">
        <div className="flex items-center gap-3 border-b border-cream-border px-4 py-3.5">
          <Search className="h-5 w-5 shrink-0 text-gold-800 dark:text-gold-400" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to units, lessons, Mansaka words, classrooms, or learners..."
            aria-label="Search across Lumad Lingua"
            className="flex-1 bg-transparent text-sm font-semibold text-cream-text placeholder:text-cream-text3 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-[10px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
            aria-label="Close global search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-cream-text2">
              No matching sections, curriculum items, words, classrooms, or learners for &ldquo;
              {query}&rdquo;.
            </div>
          ) : (
            <div className="space-y-1">
              {results.map((item, idx) => {
                const Icon = item.icon;
                const isSelected = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onNavigate(item.section, item.filterId);
                      onClose();
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-[14px] px-3.5 py-2.5 text-left transition-colors ${
                      isSelected
                        ? 'bg-gold-100/90 text-cream-text dark:bg-gold-500/20'
                        : 'hover:bg-cream-tint/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border ${
                          isSelected
                            ? 'border-gold-400 bg-gold-500 text-forest-900'
                            : 'border-cream-border bg-cream-tint/60 text-forest-600 dark:text-gold-400'
                        }`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-display text-sm font-bold text-cream-text">
                            {item.title}
                          </span>
                          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-cream-text3">
                            {item.group}
                          </span>
                        </div>
                        <p className="truncate text-xs text-cream-text2">{item.subtitle}</p>
                      </div>
                    </div>
                    {item.badge && (
                      <span className="shrink-0 rounded-[8px] border border-cream-border bg-cream-surface px-2 py-0.5 font-mono text-[11px] font-bold text-forest-600 dark:text-gold-400">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-cream-border bg-cream-tint/40 px-4 py-2 text-[11px] font-medium text-cream-text2">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-cream-border bg-cream-surface px-1.5 py-0.5 font-mono text-[10px] font-bold text-cream-text">
                ↑↓
              </kbd>{' '}
              Navigate
            </span>
            <span>
              <kbd className="rounded border border-cream-border bg-cream-surface px-1.5 py-0.5 font-mono text-[10px] font-bold text-cream-text">
                Enter
              </kbd>{' '}
              Open
            </span>
            <span>
              <kbd className="rounded border border-cream-border bg-cream-surface px-1.5 py-0.5 font-mono text-[10px] font-bold text-cream-text">
                Esc
              </kbd>{' '}
              Close
            </span>
          </div>
          <span>{results.length} result{results.length === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>
  );
}
