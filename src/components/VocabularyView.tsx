import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Code,
  Download,
  Mic,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  formatAudioDuration,
  getAudioAssetFileName,
  normalizeVocabularyAudioRefs,
  syncVocabularyPrimaryAudio,
} from '../lib/audioHelpers';
import type { BulkVocabularyImportResult } from '../lib/firestoreService';
import type { VocabularyAudioReference, VocabularyEntry, VocabularyExample } from '../types/lumad';
import { ConfirmDialog } from './ConfirmDialog';
import { SlideOverDrawer } from './SlideOverDrawer';
import { VocabularyCsvImportModal } from './VocabularyCsvImportModal';
import { toCsvRow } from '../lib/csvExport';
import { AudioAssetSelect } from './AudioAssetSelect';
import { useAudioPlayback } from '../lib/useAudioPlayback';
import { useFocusTrap } from '../lib/useFocusTrap';

interface VocabularyViewProps {
  vocabulary: VocabularyEntry[];
  readOnly?: boolean;
  onCreate: (word: VocabularyEntry) => Promise<void>;
  onUpdate: (wordId: string, patch: Partial<VocabularyEntry>) => Promise<void>;
  onDelete: (wordId: string) => Promise<void>;
  onDeleteAll?: () => Promise<number>;
  onBulkImport: (
    entries: VocabularyEntry[],
    mode: 'skipExisting' | 'overwriteExisting'
  ) => Promise<BulkVocabularyImportResult>;
  onNotify?: (message: string) => void;
}

const PAGE_SIZE_OPTIONS = [10, 15, 25, 50, 100] as const;

function getVisiblePageNumbers(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const windowStart = Math.max(2, currentPage - 1);
  const windowEnd = Math.min(totalPages - 1, currentPage + 1);

  if (windowStart > 2) {
    pages.push('ellipsis');
  }
  for (let page = windowStart; page <= windowEnd; page += 1) {
    pages.push(page);
  }
  if (windowEnd < totalPages - 1) {
    pages.push('ellipsis');
  }
  pages.push(totalPages);
  return pages;
}

const PARTS_OF_SPEECH = ['Noun', 'Verb', 'Adjective', 'Adverb', 'Phrase', 'Interjection', 'Pronoun'];

function getVocabularyExamples(entry: VocabularyEntry): VocabularyExample[] {
  if (Array.isArray(entry.examples) && entry.examples.length > 0) {
    const nonEmpty = entry.examples.filter((ex) => ex.mansaka.trim() || ex.english.trim());
    if (nonEmpty.length > 0) return nonEmpty;
  }
  const m = entry.exampleSentenceMansaka.trim();
  const e = entry.exampleSentenceEnglish.trim();
  return m || e ? [{ mansaka: m, english: e }] : [];
}

export function VocabularyView({
  vocabulary,
  readOnly = false,
  onCreate,
  onUpdate,
  onDelete,
  onDeleteAll,
  onBulkImport,
  onNotify,
}: VocabularyViewProps) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [posFilter, setPosFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(15);
  const [sortBy, setSortBy] = useState<'headword' | 'english' | 'pos' | 'default'>('default');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editingWord, setEditingWord] = useState<VocabularyEntry | null>(null);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState('');
  const [deletingWord, setDeletingWord] = useState<VocabularyEntry | null>(null);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingAudioPath, setPendingAudioPath] = useState('');
  const { playingId: speakingKey, playAudio } = useAudioPlayback();

  const [flutterModalOpen, setFlutterModalOpen] = useState(false);
  const [copiedFlutter, setCopiedFlutter] = useState(false);
  const flutterModalRef = useRef<HTMLDivElement>(null);

  useFocusTrap({
    open: flutterModalOpen,
    containerRef: flutterModalRef,
    onEscape: () => setFlutterModalOpen(false),
  });

  useEffect(() => {
    if (!search.trim()) {
      setDebouncedSearch('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [search]);

  const flutterCode = useMemo(() => {
    if (!flutterModalOpen) return '';
    const entries = vocabulary.map((v) => {
      const examples = getVocabularyExamples(v);
      const examplesList = examples
        .map((ex) => `        '${(ex.mansaka || '').replace(/'/g, "\\'")}'`)
        .join(',\n');
      return `  VocabularyEntry(
    id: '${v.wordId}',
    mansaka: '${v.mansakaWord.replace(/'/g, "\\'")}',
    english: '${v.englishTranslation.replace(/'/g, "\\'")}',
    partOfSpeech: '${v.partOfSpeech}',
    examples: [
${examplesList}
    ],
    audioPath: '${v.audioUrl ?? v.audioRecordings?.[0]?.path ?? ''}',
  )`;
    }).join(',\n');

    return `// Generated by Lumad Lingua - Mansaka Dictionary Exporter
// Flutter / Dart Model and Repository Code

class VocabularyEntry {
  final String id;
  final String mansaka;
  final String english;
  final String partOfSpeech;
  final List<String> examples;
  final String audioPath;

  VocabularyEntry({
    required this.id,
    required this.mansaka,
    required this.english,
    required this.partOfSpeech,
    required this.examples,
    required this.audioPath,
  });

  factory VocabularyEntry.fromJson(Map<String, dynamic> json) {
    return VocabularyEntry(
      id: json['id'] ?? '',
      mansaka: json['mansaka'] ?? '',
      english: json['english'] ?? '',
      partOfSpeech: json['partOfSpeech'] ?? '',
      examples: List<String>.from(json['examples'] ?? []),
      audioPath: json['audioPath'] ?? '',
    );
  }
}

final List<VocabularyEntry> kMansakaDictionary = [
${entries}
];
`;
  }, [flutterModalOpen, vocabulary]);

  const handleCopyFlutter = async () => {
    try {
      await navigator.clipboard.writeText(flutterCode);
      setCopiedFlutter(true);
      setTimeout(() => setCopiedFlutter(false), 2500);
    } catch {
      // Ignore
    }
  };

  const handleDownloadFlutter = () => {
    const blob = new Blob([flutterCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mansaka_dictionary.dart';
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${vocabulary.length} dictionary entries as Dart code.`);
  };

  const handleExportCsv = () => {
    const lines: string[] = [
      'wordId,mansakaWord,englishTranslation,partOfSpeech,category,exampleSentenceMansaka,exampleSentenceEnglish,audioUrl,notes',
      ...vocabulary.map((v) => {
        const examples = getVocabularyExamples(v);
        const exMansaka = examples.map((ex) => ex.mansaka).join(' | ');
        const exEnglish = examples.map((ex) => ex.english).join(' | ');
        return toCsvRow([
          v.wordId,
          v.mansakaWord,
          v.englishTranslation,
          v.partOfSpeech,
          v.category ?? 'General',
          exMansaka || v.exampleSentenceMansaka,
          exEnglish || v.exampleSentenceEnglish,
          v.audioUrl ?? '',
          v.notes ?? '',
        ]);
      }),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mansaka_dictionary_export_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${vocabulary.length} dictionary entries to CSV.`);
  };

  const handleExportJson = () => {
    const jsonStr = JSON.stringify(vocabulary, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mansaka_dictionary_export_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${vocabulary.length} dictionary entries to JSON.`);
  };


  const [formState, setFormState] = useState<VocabularyEntry>({
    wordId: '',
    mansakaWord: '',
    englishTranslation: '',
    partOfSpeech: 'Noun',
    category: 'General',
    exampleSentenceMansaka: '',
    exampleSentenceEnglish: '',
    examples: [{ mansaka: '', english: '' }],
    audioUrl: '',
    audioRecordings: [],
    notes: '',
  });

  const isFormDirty = drawerOpen && JSON.stringify(formState) !== initialFormSnapshot;

  const basePartOfSpeechOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...PARTS_OF_SPEECH,
          ...vocabulary.map((v) => v.partOfSpeech).filter(Boolean),
        ])
      ),
    [vocabulary]
  );

  const partOfSpeechOptions = useMemo(() => {
    if (formState.partOfSpeech && !basePartOfSpeechOptions.includes(formState.partOfSpeech)) {
      return [...basePartOfSpeechOptions, formState.partOfSpeech];
    }
    return basePartOfSpeechOptions;
  }, [basePartOfSpeechOptions, formState.partOfSpeech]);

  const existingHeadwords = useMemo(
    () =>
      new Set(
        vocabulary.map((v) => v.mansakaWord.trim().toLowerCase()).filter(Boolean)
      ),
    [vocabulary]
  );

  const handleToggleSort = (field: 'headword' | 'english' | 'pos') => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir('asc');
    }
    setCurrentPage(1);
  };

  const filteredVocabulary = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const list = vocabulary.filter((v) => {
      if (posFilter !== 'all' && v.partOfSpeech !== posFilter) return false;
      if (!q) return true;
      const examples = getVocabularyExamples(v);
      return (
        v.mansakaWord.toLowerCase().includes(q) ||
        v.englishTranslation.toLowerCase().includes(q) ||
        (v.notes ?? '').toLowerCase().includes(q) ||
        v.exampleSentenceMansaka.toLowerCase().includes(q) ||
        v.exampleSentenceEnglish.toLowerCase().includes(q) ||
        examples.some(
          (ex) =>
            ex.mansaka.toLowerCase().includes(q) ||
            ex.english.toLowerCase().includes(q)
        ) ||
        v.wordId.toLowerCase().includes(q)
      );
    });

    if (sortBy === 'default') return list;
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const valA =
        sortBy === 'headword'
          ? a.mansakaWord
          : sortBy === 'english'
            ? a.englishTranslation
            : a.partOfSpeech;
      const valB =
        sortBy === 'headword'
          ? b.mansakaWord
          : sortBy === 'english'
            ? b.englishTranslation
            : b.partOfSpeech;
      return valA.localeCompare(valB) * mult;
    });
  }, [vocabulary, debouncedSearch, posFilter, sortBy, sortDir]);

  const totalItems = filteredVocabulary.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const startIndex = (safePage - 1) * pageSize;
  const paginatedVocabulary = useMemo(
    () => filteredVocabulary.slice(startIndex, startIndex + pageSize),
    [filteredVocabulary, startIndex, pageSize]
  );
  const visiblePages = useMemo(
    () => getVisiblePageNumbers(safePage, totalPages),
    [safePage, totalPages]
  );

  const openCreate = () => {
    setEditingWord(null);
    setFormError(null);
    setPendingAudioPath('');
    const existingIds = new Set(vocabulary.map((v) => v.wordId));
    let nextNum = vocabulary.length + 1;
    for (const v of vocabulary) {
      const m = /^word_(\d+)$/i.exec(v.wordId.trim());
      if (m) {
        const parsed = Number.parseInt(m[1], 10);
        if (Number.isFinite(parsed) && parsed >= nextNum) {
          nextNum = parsed + 1;
        }
      }
    }
    let nextWordId = `word_${String(nextNum).padStart(3, '0')}`;
    while (existingIds.has(nextWordId)) {
      nextNum += 1;
      nextWordId = `word_${String(nextNum).padStart(3, '0')}`;
    }
    const initial: VocabularyEntry = {
      wordId: nextWordId,
      mansakaWord: '',
      englishTranslation: '',
      partOfSpeech: 'Noun',
      category: 'General',
      exampleSentenceMansaka: '',
      exampleSentenceEnglish: '',
      examples: [{ mansaka: '', english: '' }],
      audioUrl: '',
      audioRecordings: [],
      notes: '',
    };
    setFormState(initial);
    setInitialFormSnapshot(JSON.stringify(initial));
    setDrawerOpen(true);
  };

  const openEdit = (entry: VocabularyEntry) => {
    setEditingWord(entry);
    setFormError(null);
    setPendingAudioPath('');
    const existingExamples = getVocabularyExamples(entry);
    const syncedAudio = syncVocabularyPrimaryAudio(
      normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl),
      entry.audioUrl
    );
    const initial: VocabularyEntry = {
      ...entry,
      examples:
        existingExamples.length > 0
          ? existingExamples.map((ex) => ({ ...ex }))
          : [{ mansaka: '', english: '' }],
      audioUrl: syncedAudio.audioUrl,
      audioRecordings: syncedAudio.audioRecordings,
      notes: entry.notes ?? '',
    };
    setFormState(initial);
    setInitialFormSnapshot(JSON.stringify(initial));
    setDrawerOpen(true);
  };

  const handlePlayAudio = (entry: VocabularyEntry, overridePath?: string) => {
    const rawTarget = (overridePath ?? entry.audioUrl).trim();
    const activeKey = `${entry.wordId}::${rawTarget}`;
    playAudio(rawTarget, entry.mansakaWord, activeKey);
  };

  const handlePreviewPath = (rawPath: string) => {
    const clean = rawPath.trim();
    if (!clean) return;
    playAudio(clean, '', `preview::${clean}`);
  };

  const handleAddRecordingToForm = (makePrimary = false) => {
    const clean = pendingAudioPath.trim();
    if (!clean) return;
    setFormState((prev) => {
      const existing = prev.audioRecordings ?? [];
      const alreadyExists = existing.some((ref) => ref.path === clean);
      const nextList: VocabularyAudioReference[] = alreadyExists
        ? existing.map((ref) => ({
            ...ref,
            isPrimary: makePrimary ? ref.path === clean : ref.isPrimary,
          }))
        : [
            ...existing.map((ref) => (makePrimary ? { ...ref, isPrimary: false } : ref)),
            { path: clean, isPrimary: makePrimary || existing.length === 0 },
          ];
      const synced = syncVocabularyPrimaryAudio(nextList);
      return {
        ...prev,
        audioUrl: synced.audioUrl,
        audioRecordings: synced.audioRecordings,
      };
    });
    setPendingAudioPath('');
  };

  const handleSetPrimaryFormRecording = (path: string) => {
    setFormState((prev) => {
      const nextList = (prev.audioRecordings ?? []).map((ref) => ({
        ...ref,
        isPrimary: ref.path === path,
      }));
      const synced = syncVocabularyPrimaryAudio(nextList, path);
      return {
        ...prev,
        audioUrl: synced.audioUrl,
        audioRecordings: synced.audioRecordings,
      };
    });
  };

  const handleRemoveFormRecording = (path: string) => {
    setFormState((prev) => {
      const filtered = (prev.audioRecordings ?? []).filter((ref) => ref.path !== path);
      const synced = syncVocabularyPrimaryAudio(filtered);
      return {
        ...prev,
        audioUrl: synced.audioUrl,
        audioRecordings: synced.audioRecordings,
      };
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanWordId = formState.wordId.trim();
    const cleanHeadword = formState.mansakaWord.trim();
    const cleanTranslation = formState.englishTranslation.trim();
    if (!cleanWordId || !cleanHeadword || !cleanTranslation) {
      setFormError('Word ID, headword, and translation are required.');
      return;
    }
    if (!editingWord) {
      const exactDuplicate = vocabulary.find(
        (v) =>
          v.mansakaWord.trim().toLowerCase() === cleanHeadword.toLowerCase() &&
          v.englishTranslation.trim().toLowerCase() === cleanTranslation.toLowerCase()
      );
      if (exactDuplicate) {
        setFormError(
          `Duplicate dictionary entry: "${exactDuplicate.mansakaWord}" → "${exactDuplicate.englishTranslation}" already exists (${exactDuplicate.wordId}).`
        );
        return;
      }
    }
    setSaving(true);
    setFormError(null);
    try {
      const cleanedExamples = (formState.examples ?? [])
        .map((ex) => ({
          mansaka: ex.mansaka.trim(),
          english: ex.english.trim(),
        }))
        .filter((ex) => ex.mansaka.length > 0 || ex.english.length > 0);

      const pendingClean = pendingAudioPath.trim();
      const baseRefs = [...(formState.audioRecordings ?? [])];
      if (pendingClean && !baseRefs.some((ref) => ref.path === pendingClean)) {
        baseRefs.push({ path: pendingClean, isPrimary: baseRefs.length === 0 });
      }
      const syncedAudio = syncVocabularyPrimaryAudio(baseRefs, formState.audioUrl);

      const payload: VocabularyEntry = {
        wordId: formState.wordId.trim(),
        mansakaWord: formState.mansakaWord.trim(),
        englishTranslation: formState.englishTranslation.trim(),
        partOfSpeech: formState.partOfSpeech.trim() || 'Noun',
        category: formState.category.trim() || 'General',
        exampleSentenceMansaka: cleanedExamples[0]?.mansaka ?? '',
        exampleSentenceEnglish: cleanedExamples[0]?.english ?? '',
        examples: cleanedExamples,
        audioUrl: syncedAudio.audioUrl,
        audioRecordings: syncedAudio.audioRecordings,
        notes: (formState.notes ?? '').trim(),
      };
      if (editingWord) {
        await onUpdate(editingWord.wordId, payload);
      } else {
        await onCreate(payload);
      }
      setDrawerOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save vocabulary entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingWord) return;
    setSaving(true);
    setDeleteError(null);
    try {
      await onDelete(deletingWord.wordId);
      setDeletingWord(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete dictionary entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteAll = async () => {
    if (!onDeleteAll) return;
    setSaving(true);
    setDeleteError(null);
    try {
      await onDeleteAll();
      setDeleteAllOpen(false);
      setCurrentPage(1);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete dictionary entries.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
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
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search Mansaka or English..."
              className="brand-input w-full py-2 pl-10 pr-3 text-sm"
              aria-label="Search vocabulary dictionary"
            />
          </div>

          <select
            value={posFilter}
            onChange={(e) => {
              setPosFilter(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Filter vocabulary by part of speech"
            className="brand-input px-3.5 py-2 text-sm font-medium"
          >
            <option value="all">All Parts of Speech</option>
            {partOfSpeechOptions.map((pos) => (
              <option key={pos} value={pos}>
                {pos}
              </option>
            ))}
          </select>
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {onDeleteAll && vocabulary.length > 0 && (
              <button
                type="button"
                onClick={() => setDeleteAllOpen(true)}
                className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 border-semantic-red/35 px-4 py-2 text-sm text-semantic-red-dark hover:bg-semantic-red/10"
                title="Delete all dictionary entries"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Delete All ({vocabulary.length})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setFlutterModalOpen(true)}
              className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap px-4 py-2 text-sm"
              title="Export Flutter Dart model & dictionary repository code"
            >
              <Code className="h-4 w-4 text-forest-500" aria-hidden="true" />
              <span>Export Flutter Code</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={vocabulary.length === 0}
              className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap px-3.5 py-2 text-sm disabled:opacity-50"
              title="Export dictionary as CSV"
            >
              <Download className="h-4 w-4 text-forest-500" aria-hidden="true" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              disabled={vocabulary.length === 0}
              className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap px-3.5 py-2 text-sm disabled:opacity-50"
              title="Export dictionary as JSON"
            >
              <Download className="h-4 w-4 text-forest-500" aria-hidden="true" />
              <span>Export JSON</span>
            </button>

            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap px-4 py-2 text-sm"
            >
              <Upload className="h-4 w-4 text-forest-500" aria-hidden="true" />
              <span>Import CSV</span>
            </button>

            <button
              type="button"
              onClick={openCreate}
              className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap px-4 py-2 text-sm"
            >
              <Plus className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>Add Word</span>
            </button>
          </div>
        )}
      </div>

      <div className="brand-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => handleToggleSort('headword')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Headword (Mansaka)</span>
                    <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => handleToggleSort('english')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Translation (English)</span>
                    <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => handleToggleSort('pos')}
                    className="inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.8px] hover:text-cream-text"
                  >
                    <span>Part of Speech</span>
                    <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-4 py-3">Example Usage</th>
                <th className="px-4 py-3">Audio</th>
                {!readOnly && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-border/60">
              {filteredVocabulary.length === 0 ? (
                <tr>
                  <td colSpan={readOnly ? 5 : 6} className="px-4 py-12 text-center text-sm text-cream-text2">
                    {vocabulary.length === 0 ? (
                      <div className="space-y-3">
                        <p>No dictionary entries added yet.</p>
                        {!readOnly && (
                          <div className="flex flex-wrap items-center justify-center gap-3">
                            <button
                              type="button"
                              onClick={openCreate}
                              className="brand-btn-primary px-4 py-2 text-sm"
                            >
                              Add First Dictionary Entry
                            </button>
                            <button
                              type="button"
                              onClick={() => setImportModalOpen(true)}
                              className="brand-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-sm"
                            >
                              <Upload className="h-4 w-4 text-forest-500" aria-hidden="true" />
                              <span>Import from CSV</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      'No dictionary entries match your search.'
                    )}
                  </td>
                </tr>
              ) : (
                paginatedVocabulary.map((entry) => {
                  const audioRefs = normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl);
                  const primaryPath = audioRefs[0]?.path ?? entry.audioUrl;
                  const primaryKey = `${entry.wordId}::${primaryPath}`;
                  const extraRefs = audioRefs.slice(1);
                  return (
                    <tr key={entry.wordId} className="transition-colors hover:bg-gold-50">
                      <td className="px-4 py-3 align-top">
                        <div className="font-display text-base font-semibold text-cream-text">
                          {entry.mansakaWord || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="font-semibold text-cream-text">
                          {entry.englishTranslation || '—'}
                        </div>
                        {entry.notes && (
                          <div className="mt-0.5 text-xs text-cream-text2 line-clamp-1">
                            {entry.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top text-xs text-cream-text2">
                        <span className="font-semibold text-cream-text">{entry.partOfSpeech}</span>
                      </td>
                      <td className="px-4 py-3 align-top text-xs">
                        {(() => {
                          const examples = getVocabularyExamples(entry);
                          if (examples.length === 0) {
                            return <div className="font-medium text-cream-text">—</div>;
                          }
                          if (examples.length === 1) {
                            return (
                              <>
                                <div className="font-medium text-cream-text">
                                  {examples[0].mansaka || '—'}
                                </div>
                                {examples[0].english && (
                                  <div className="mt-0.5 text-cream-text2">{examples[0].english}</div>
                                )}
                              </>
                            );
                          }
                          return (
                            <div className="space-y-2">
                              {examples.map((ex, idx) => (
                                <div
                                  key={`${entry.wordId}_ex_${idx}`}
                                  className="border-l-2 border-forest-300/70 pl-2.5"
                                >
                                  <div className="font-medium text-cream-text">
                                    <span className="mr-1 font-mono text-[10px] font-bold text-forest-600">
                                      {idx + 1}.
                                    </span>
                                    {ex.mansaka || '—'}
                                  </div>
                                  {ex.english && (
                                    <div className="mt-0.5 text-cream-text2">{ex.english}</div>
                                  )}
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3 align-top">
                        {audioRefs.length > 0 ? (
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handlePlayAudio(entry, primaryPath)}
                                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[12px] border px-3 py-1.5 text-xs font-bold transition-colors ${
                                  speakingKey === primaryKey
                                    ? 'border-forest-300 bg-forest-50 text-forest-500'
                                    : 'border-cream-border bg-cream-surface text-cream-text hover:bg-gold-50 hover:text-forest-500'
                                }`}
                                title={`Play primary audio: ${getAudioAssetFileName(primaryPath)}`}
                                aria-label={`Play primary audio for ${entry.mansakaWord}`}
                              >
                                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{speakingKey === primaryKey ? 'Playing...' : 'Play'}</span>
                              </button>

                              {extraRefs.map((ref, idx) => {
                                const refKey = `${entry.wordId}::${ref.path}`;
                                const labelTitle = [
                                  getAudioAssetFileName(ref.path),
                                  ref.speakerName ? `Speaker: ${ref.speakerName}` : '',
                                  ref.dialect ? `Dialect: ${ref.dialect}` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' • ');
                                return (
                                  <button
                                    key={ref.path}
                                    type="button"
                                    onClick={() => handlePlayAudio(entry, ref.path)}
                                    className={`inline-flex items-center gap-1 whitespace-nowrap rounded-[10px] border px-2 py-1 text-[11px] font-bold tabular-nums transition-colors ${
                                      speakingKey === refKey
                                        ? 'border-forest-400 bg-forest-50 text-forest-700'
                                        : 'border-cream-border bg-cream-tint/50 text-cream-text2 hover:bg-gold-50 hover:text-forest-700'
                                    }`}
                                    title={labelTitle}
                                    aria-label={`Play reference recording ${idx + 2} for ${entry.mansakaWord}`}
                                  >
                                    <Mic className="h-3 w-3" aria-hidden="true" />
                                    <span>#{idx + 2}</span>
                                  </button>
                                );
                              })}
                            </div>
                            {audioRefs.length > 1 && (
                              <div className="text-[11px] font-medium text-cream-text2 tabular-nums">
                                {audioRefs.length} linked recordings
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-bold text-terracotta">
                            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Audio Missing</span>
                          </span>
                        )}
                      </td>
                      {!readOnly && (
                        <td className="px-4 py-3 align-top text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(entry)}
                              className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
                              aria-label={`Edit ${entry.mansakaWord}`}
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingWord(entry)}
                              className="rounded-[12px] p-2 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark"
                              aria-label={`Delete ${entry.mansakaWord}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {totalItems > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-cream-border/70 bg-cream-tint/35 px-4 py-3 text-xs text-cream-text2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-medium tabular-nums">
                Showing{' '}
                <strong className="font-bold text-cream-text">{startIndex + 1}</strong>
                –
                <strong className="font-bold text-cream-text">
                  {Math.min(startIndex + pageSize, totalItems)}
                </strong>{' '}
                of <strong className="font-bold text-cream-text">{totalItems}</strong>{' '}
                {totalItems === 1 ? 'entry' : 'entries'}
              </span>

              <label className="inline-flex items-center gap-2">
                <span>Rows per page:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  aria-label="Dictionary rows per page"
                  className="brand-input px-2.5 py-1 text-xs font-semibold text-cream-text"
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center gap-1.5" role="navigation" aria-label="Dictionary pagination">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="inline-flex items-center gap-1 rounded-[10px] border border-cream-border bg-cream-surface px-2.5 py-1.5 font-semibold text-cream-text transition-colors hover:bg-gold-50 disabled:cursor-not-allowed disabled:opacity-45"
                aria-label="Previous page"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Prev</span>
              </button>

              <div className="hidden items-center gap-1 sm:flex">
                {visiblePages.map((item, idx) =>
                  item === 'ellipsis' ? (
                    <span
                      key={`ellipsis_${idx}`}
                      className="px-2 py-1 font-semibold text-cream-text3"
                      aria-hidden="true"
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setCurrentPage(item)}
                      aria-current={item === safePage ? 'page' : undefined}
                      className={`min-w-[32px] rounded-[10px] border px-2.5 py-1.5 text-center font-bold tabular-nums transition-colors ${
                        item === safePage
                          ? 'border-forest-600 bg-forest-600 text-white dark:border-gold-400 dark:bg-gold-500 dark:text-forest-900'
                          : 'border-cream-border bg-cream-surface text-cream-text hover:bg-gold-50'
                      }`}
                    >
                      {item}
                    </button>
                  )
                )}
              </div>

              <span className="px-2 font-semibold text-cream-text sm:hidden tabular-nums">
                Page {safePage} of {totalPages}
              </span>

              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="inline-flex items-center gap-1 rounded-[10px] border border-cream-border bg-cream-surface px-2.5 py-1.5 font-semibold text-cream-text transition-colors hover:bg-gold-50 disabled:cursor-not-allowed disabled:opacity-45"
                aria-label="Next page"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>

      <SlideOverDrawer
        open={drawerOpen}
        title={
          editingWord
            ? `Edit Dictionary Entry: ${editingWord.mansakaWord}`
            : 'Add Vocabulary Entry'
        }
        subtitle={editingWord ? `ID: ${editingWord.wordId}` : 'New Dictionary Entry'}
        copyId={editingWord?.wordId}
        hasUnsavedChanges={isFormDirty}
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="vocab-id" className="block text-xs font-bold text-cream-text">
                Document ID (wordId)
              </label>
              <input
                id="vocab-id"
                type="text"
                value={formState.wordId}
                disabled={Boolean(editingWord)}
                onChange={(e) => setFormState((prev) => ({ ...prev, wordId: e.target.value }))}
                className="brand-input mt-1.5 w-full px-3.5 py-2 font-mono text-sm disabled:bg-cream-tint/60 disabled:text-cream-text2"
                required
              />
            </div>

            <div>
              <label htmlFor="vocab-pos" className="block text-xs font-bold text-cream-text">
                Part of Speech (partOfSpeech)
              </label>
              <select
                id="vocab-pos"
                value={formState.partOfSpeech}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, partOfSpeech: e.target.value }))
                }
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
              >
                {partOfSpeechOptions.map((pos) => (
                  <option key={pos} value={pos}>
                    {pos}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="vocab-mansaka" className="block text-xs font-bold text-cream-text">
                Headword / Mansaka Word
              </label>
              <input
                id="vocab-mansaka"
                type="text"
                value={formState.mansakaWord}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, mansakaWord: e.target.value }))
                }
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
                required
              />
              {!editingWord &&
                formState.mansakaWord.trim().length > 0 &&
                existingHeadwords.has(formState.mansakaWord.trim().toLowerCase()) && (
                  <p className="mt-1 text-[11px] font-semibold text-gold-800">
                    Note: A dictionary entry for &ldquo;{formState.mansakaWord.trim()}&rdquo; already exists.
                  </p>
                )}
            </div>

            <div>
              <label htmlFor="vocab-english" className="block text-xs font-bold text-cream-text">
                Translation / English Meaning
              </label>
              <input
                id="vocab-english"
                type="text"
                value={formState.englishTranslation}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, englishTranslation: e.target.value }))
                }
                className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
                required
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="block text-xs font-bold text-cream-text">
                Reference Audio Recordings ({(formState.audioRecordings ?? []).length})
              </span>
              <span className="text-[11px] text-cream-text2">
                Primary plays by default in mobile lessons
              </span>
            </div>

            {(formState.audioRecordings ?? []).length > 0 && (
              <div className="space-y-2">
                {(formState.audioRecordings ?? []).map((ref, idx) => {
                  const isPlayingRef = speakingKey === `preview::${ref.path}`;
                  return (
                    <div
                      key={ref.path}
                      className={`rounded-[14px] border p-3 space-y-2 ${
                        ref.isPrimary
                          ? 'border-forest-300 bg-forest-50/40'
                          : 'border-cream-border bg-cream-tint/35'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[11px] font-extrabold uppercase tracking-[0.6px] text-forest-700">
                            {ref.isPrimary ? 'Primary' : `Reference #${idx + 1}`}
                          </span>
                          <span className="truncate font-mono text-xs text-cream-text" title={ref.path}>
                            {getAudioAssetFileName(ref.path)}
                          </span>
                          {typeof ref.durationSeconds === 'number' && (
                            <span className="text-[11px] font-medium text-cream-text2 tabular-nums">
                              ({formatAudioDuration(ref.durationSeconds)})
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handlePreviewPath(ref.path)}
                            className="inline-flex items-center gap-1 rounded-[10px] border border-cream-border bg-cream-surface px-2.5 py-1 text-[11px] font-bold text-forest-700 hover:bg-gold-50 whitespace-nowrap"
                          >
                            <Volume2 className="h-3 w-3" aria-hidden="true" />
                            <span>{isPlayingRef ? 'Playing...' : 'Play'}</span>
                          </button>
                          {!ref.isPrimary && (
                            <button
                              type="button"
                              onClick={() => handleSetPrimaryFormRecording(ref.path)}
                              className="inline-flex items-center gap-1 rounded-[10px] border border-forest-300 bg-cream-surface px-2.5 py-1 text-[11px] font-bold text-forest-700 hover:bg-forest-50 whitespace-nowrap"
                              title="Make this the primary pronunciation recording"
                            >
                              <Star className="h-3 w-3" aria-hidden="true" />
                              <span>Set Primary</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveFormRecording(ref.path)}
                            className="inline-flex items-center gap-1 rounded-[10px] px-2 py-1 text-[11px] font-bold text-semantic-red-dark hover:bg-semantic-red/10 whitespace-nowrap"
                            aria-label={`Remove recording ${getAudioAssetFileName(ref.path)}`}
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>

                      <div className="font-mono text-[11px] text-cream-text2 break-all">{ref.path}</div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={ref.speakerName ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setFormState((prev) => ({
                              ...prev,
                              audioRecordings: (prev.audioRecordings ?? []).map((item) =>
                                item.path === ref.path ? { ...item, speakerName: val } : item
                              ),
                            }));
                          }}
                          placeholder="Speaker name (optional)"
                          aria-label={`Speaker name for ${getAudioAssetFileName(ref.path)}`}
                          className="brand-input px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          value={ref.dialect ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setFormState((prev) => ({
                              ...prev,
                              audioRecordings: (prev.audioRecordings ?? []).map((item) =>
                                item.path === ref.path ? { ...item, dialect: val } : item
                              ),
                            }));
                          }}
                          placeholder="Dialect / variant (optional)"
                          aria-label={`Dialect for ${getAudioAssetFileName(ref.path)}`}
                          className="brand-input px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-2 rounded-[14px] border border-cream-border bg-cream-tint/25 p-3">
              <label htmlFor="vocab-audio" className="block text-xs font-bold text-cream-text">
                {(formState.audioRecordings ?? []).length === 0
                  ? 'Select or Upload Pronunciation Audio'
                  : 'Link Another Reference Recording'}
              </label>
              <AudioAssetSelect
                id="vocab-audio"
                value={pendingAudioPath}
                onChange={setPendingAudioPath}
                placeholder="audio/dataset/..."
              />
              {pendingAudioPath.trim() && (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleAddRecordingToForm(true)}
                    className="brand-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs whitespace-nowrap"
                  >
                    <Star className="h-3.5 w-3.5 text-gold-600" aria-hidden="true" />
                    <span>Set as Primary</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddRecordingToForm(false)}
                    className="brand-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
                    <span>Add Reference</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="block text-xs font-bold text-cream-text">
                Example Sentences ({(formState.examples ?? []).length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setFormState((prev) => ({
                    ...prev,
                    examples: [...(prev.examples ?? []), { mansaka: '', english: '' }],
                  }))
                }
                className="inline-flex items-center gap-1 rounded-[10px] border border-forest-300 bg-forest-50 px-2.5 py-1 text-xs font-bold text-forest-700 hover:bg-forest-100"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Example</span>
              </button>
            </div>

            <div className="space-y-3">
              {(formState.examples ?? [{ mansaka: '', english: '' }]).map((ex, idx) => {
                const list = formState.examples ?? [];
                return (
                  <div
                    key={`form_ex_${idx}`}
                    className="space-y-2.5 rounded-[14px] border border-cream-border bg-cream-tint/35 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-[0.6px] text-cream-text2">
                        Example #{idx + 1}
                      </span>
                      {list.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setFormState((prev) => ({
                              ...prev,
                              examples: (prev.examples ?? []).filter((_, i) => i !== idx),
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-[8px] px-2 py-0.5 text-[11px] font-bold text-semantic-red-dark hover:bg-semantic-red/10"
                          aria-label={`Remove example ${idx + 1}`}
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor={`vocab-ex-mansaka-${idx}`}
                        className="block text-[11px] font-bold text-cream-text2"
                      >
                        Mansaka Sentence
                      </label>
                      <textarea
                        id={`vocab-ex-mansaka-${idx}`}
                        rows={2}
                        value={ex.mansaka}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFormState((prev) => ({
                            ...prev,
                            examples: (prev.examples ?? []).map((item, i) =>
                              i === idx ? { ...item, mansaka: val } : item
                            ),
                          }));
                        }}
                        className="brand-input mt-1 w-full px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`vocab-ex-english-${idx}`}
                        className="block text-[11px] font-bold text-cream-text2"
                      >
                        English Translation
                      </label>
                      <textarea
                        id={`vocab-ex-english-${idx}`}
                        rows={2}
                        value={ex.english}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFormState((prev) => ({
                            ...prev,
                            examples: (prev.examples ?? []).map((item, i) =>
                              i === idx ? { ...item, english: val } : item
                            ),
                          }));
                        }}
                        className="brand-input mt-1 w-full px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="vocab-notes" className="block text-xs font-bold text-cream-text">
              Cultural &amp; Usage Notes
            </label>
            <textarea
              id="vocab-notes"
              rows={2}
              value={formState.notes ?? ''}
              onChange={(e) => setFormState((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder="Optional usage context, dialect note, or etymology..."
              className="brand-input mt-1.5 w-full px-3.5 py-2 text-sm"
            />
          </div>

          {editingWord?.extraFields && Object.keys(editingWord.extraFields).length > 0 && (
            <div className="rounded-[16px] border border-cream-border bg-cream-tint/45 p-3.5">
              <div className="text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                Additional Firestore Fields
              </div>
              <dl className="mt-2 space-y-1.5 text-xs">
                {Object.entries(editingWord.extraFields).map(([key, val]) => (
                  <div key={key} className="flex items-start justify-between gap-3">
                    <dt className="font-mono font-semibold text-forest-500">{key}</dt>
                    <dd className="text-right font-mono text-cream-text break-all">
                      {typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean'
                        ? String(val)
                        : JSON.stringify(val)}
                    </dd>
                  </div>
                ))}
              </dl>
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
              {saving ? 'Saving...' : editingWord ? 'Update Word' : 'Add Word'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(deletingWord)}
        title="Delete Dictionary Entry"
        description={
          deletingWord
            ? `Remove "${deletingWord.mansakaWord}" (${deletingWord.englishTranslation}) from the Mansaka-English dictionary?`
            : ''
        }
        error={deleteError}
        confirmLabel="Delete Word"
        isLoading={saving}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setDeletingWord(null);
          setDeleteError(null);
        }}
      />

      <ConfirmDialog
        open={deleteAllOpen}
        title="Delete All Dictionary Entries"
        description={`Permanently delete all ${vocabulary.length} word(s) from the Mansaka-English dictionary? This action cannot be undone.`}
        error={deleteError}
        confirmLabel="Delete All Words"
        isLoading={saving}
        onConfirm={handleConfirmDeleteAll}
        onCancel={() => {
          setDeleteAllOpen(false);
          setDeleteError(null);
        }}
      />

      <VocabularyCsvImportModal
        open={importModalOpen}
        existingVocabulary={vocabulary}
        onClose={() => setImportModalOpen(false)}
        onImport={onBulkImport}
      />

      {flutterModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="flutter-dart-export-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFlutterModalOpen(false);
          }}
        >
          <div
            ref={flutterModalRef}
            tabIndex={-1}
            className="brand-modal w-full max-w-3xl space-y-4 p-6 shadow-2xl bg-cream-surface outline-none"
          >
            <div className="flex items-start justify-between gap-4 border-b border-cream-border pb-3">
              <div>
                <h3
                  id="flutter-dart-export-title"
                  className="font-display text-base font-bold text-cream-text flex items-center gap-2"
                >
                  <Code className="h-5 w-5 text-forest-600 dark:text-gold-400" aria-hidden="true" />
                  <span>Export Flutter Code (Dart)</span>
                </h3>
                <p className="text-xs text-cream-text2">
                  Production-ready Dart model and repository data containing {vocabulary.length} Mansaka dictionary entries.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFlutterModalOpen(false)}
                aria-label="Close Flutter code export modal"
                className="rounded-full p-1.5 text-cream-text2 hover:bg-cream-tint hover:text-cream-text"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="relative">
              <pre className="max-h-96 overflow-auto rounded-[16px] border border-cream-border bg-forest-900 p-4 font-mono text-xs text-forest-100 select-all">
                {flutterCode}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-cream-border pt-4">
              <span className="text-xs font-semibold text-cream-text2">
                Ready to paste into your Flutter app (lib/models/vocabulary_entry.dart).
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleDownloadFlutter}
                  className="brand-btn-secondary whitespace-nowrap px-4 py-2 text-xs"
                >
                  Download .dart File
                </button>
                <button
                  type="button"
                  onClick={handleCopyFlutter}
                  className="brand-btn-primary whitespace-nowrap px-4 py-2 text-xs"
                >
                  {copiedFlutter ? 'Copied to Clipboard!' : 'Copy Code'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
