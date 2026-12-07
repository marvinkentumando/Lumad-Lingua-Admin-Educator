import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Layers,
  Pencil,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  LearningActivity,
  LearningUnit,
  Lesson,
  LessonFlashcard,
  VocabularyEntry,
} from '../types/lumad';
import { buildLessonFlashcardsCsvTemplate, parseFlashcardsCsv } from '../lib/csvFlashcards';
import { deriveAutoFlashcards } from '../lib/lessonFlashcards';
import { resolveSupabaseAudioUrl } from '../lib/supabaseStorage';
import { AudioAssetSelect } from './AudioAssetSelect';

interface LessonFlashcardsModalProps {
  open: boolean;
  lesson: Lesson | null;
  unit?: LearningUnit;
  activities: LearningActivity[];
  vocabulary: VocabularyEntry[];
  onClose: () => void;
  onSave: (lessonId: string, flashcards: LessonFlashcard[]) => Promise<void>;
  onNotify?: (message: string) => void;
}

const PARTS_OF_SPEECH = [
  '',
  'Noun',
  'Verb',
  'Adjective',
  'Adverb',
  'Phrase',
  'Interjection',
  'Pronoun',
];

function createEmptyCard(): LessonFlashcard {
  return {
    id: `fc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    mansaka: '',
    english: '',
    pronunciation: '',
    partOfSpeech: '',
    exampleMansaka: '',
    exampleEnglish: '',
    audioPath: '',
  };
}

export function LessonFlashcardsModal({
  open,
  lesson,
  unit,
  activities,
  vocabulary,
  onClose,
  onSave,
  onNotify,
}: LessonFlashcardsModalProps) {
  const [cards, setCards] = useState<LessonFlashcard[]>([]);
  const [rightTab, setRightTab] = useState<'editor' | 'dictionary' | 'import' | 'preview'>('editor');
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewFlipped, setPreviewFlipped] = useState(false);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [draft, setDraft] = useState<LessonFlashcard>(createEmptyCard);
  const [dictSearch, setDictSearch] = useState('');
  const [importCsvText, setImportCsvText] = useState('');
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [importDragging, setImportDragging] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [dictLimit, setDictLimit] = useState(60);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const initializedLessonIdRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      audioRef.current?.pause();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (!open || !lesson) {
      initializedLessonIdRef.current = null;
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      audioRef.current?.pause();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setPlayingId(null);
      return;
    }
    if (initializedLessonIdRef.current === lesson.lessonId) {
      return;
    }
    initializedLessonIdRef.current = lesson.lessonId;
    setCards(
      Array.isArray(lesson.flashcards)
        ? lesson.flashcards.map((c) => ({ ...c }))
        : []
    );
    setEditingCardId(null);
    setDraft(createEmptyCard());
    setRightTab('editor');
    setPreviewIndex(0);
    setPreviewFlipped(false);
    setDictSearch('');
    setDictLimit(60);
    setImportCsvText('');
    setImportFileName(null);
    setImportStatus(null);
    setFormError(null);
    setSaveError(null);
  }, [open, lesson]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, saving, onClose]);

  const lessonActivities = useMemo(() => {
    if (!lesson) return [];
    return activities.filter((a) => a.lessonId === lesson.lessonId);
  }, [activities, lesson]);

  const autoDetectedCards = useMemo(() => {
    if (!lesson) return [];
    return deriveAutoFlashcards(lesson, unit, lessonActivities, vocabulary);
  }, [lesson, unit, lessonActivities, vocabulary]);

  const filteredDictionary = useMemo(() => {
    const q = dictSearch.trim().toLowerCase();
    if (!q) return vocabulary;
    return vocabulary.filter(
      (v) =>
        v.mansakaWord.toLowerCase().includes(q) ||
        v.englishTranslation.toLowerCase().includes(q) ||
        (v.pronunciation ?? '').toLowerCase().includes(q)
    );
  }, [vocabulary, dictSearch]);

  const linkedVocabIds = useMemo(() => {
    const set = new Set<string>();
    for (const c of cards) {
      if (c.vocabularyWordId) set.add(c.vocabularyWordId);
    }
    return set;
  }, [cards]);

  const normalizedMansakaSet = useMemo(
    () => new Set(cards.map((c) => c.mansaka.trim().toLowerCase()).filter(Boolean)),
    [cards]
  );

  const parsedImportCsv = useMemo(() => {
    if (!lesson || !importCsvText.trim()) return null;
    return parseFlashcardsCsv(importCsvText, [lesson], {
      defaultLessonId: lesson.lessonId,
      requireLessonColumn: false,
      vocabulary,
    });
  }, [importCsvText, lesson, vocabulary]);

  if (!open || !lesson) return null;

  const playCardAudio = (audioPath?: string, fallbackText?: string, key?: string) => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    audioRef.current?.pause();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    const activeKey = key ?? audioPath ?? fallbackText ?? 'audio';
    setPlayingId(activeKey);

    const speakFallback = () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && fallbackText) {
        const utterance = new SpeechSynthesisUtterance(fallbackText);
        utterance.rate = 0.88;
        utterance.onend = () => setPlayingId(null);
        utterance.onerror = () => setPlayingId(null);
        window.speechSynthesis.speak(utterance);
      } else {
        fallbackTimerRef.current = window.setTimeout(() => {
          fallbackTimerRef.current = null;
          setPlayingId(null);
        }, 600);
      }
    };

    const resolved = resolveSupabaseAudioUrl(audioPath ?? '');
    if (resolved && (resolved.startsWith('http://') || resolved.startsWith('https://'))) {
      const audio = new Audio(resolved);
      audioRef.current = audio;
      audio.onended = () => setPlayingId(null);
      audio.onerror = () => speakFallback();
      void audio.play().catch(() => speakFallback());
    } else {
      speakFallback();
    }
  };

  const handleStartNewCard = () => {
    setEditingCardId(null);
    setDraft(createEmptyCard());
    setFormError(null);
    setRightTab('editor');
  };

  const handleStartEditCard = (card: LessonFlashcard) => {
    setEditingCardId(card.id);
    setDraft({
      id: card.id,
      mansaka: card.mansaka,
      english: card.english,
      pronunciation: card.pronunciation ?? '',
      partOfSpeech: card.partOfSpeech ?? '',
      exampleMansaka: card.exampleMansaka ?? '',
      exampleEnglish: card.exampleEnglish ?? '',
      audioPath: card.audioPath ?? '',
      vocabularyWordId: card.vocabularyWordId,
    });
    setFormError(null);
    setRightTab('editor');
  };

  const handleMoveCard = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= cards.length) return;
    const next = [...cards];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setCards(next);
  };

  const handleRemoveCard = (id: string) => {
    setCards((prev) => prev.filter((c) => c.id !== id));
    if (editingCardId === id) {
      setEditingCardId(null);
      setDraft(createEmptyCard());
    }
  };

  const handleSubmitCard = (e: FormEvent) => {
    e.preventDefault();
    const mansaka = draft.mansaka.trim();
    const english = draft.english.trim();

    if (!mansaka || !english) {
      setFormError('Mansaka phrase and English translation are required.');
      return;
    }

    const cleaned: LessonFlashcard = {
      id: editingCardId ?? draft.id,
      mansaka,
      english,
      ...(draft.pronunciation?.trim() ? { pronunciation: draft.pronunciation.trim() } : {}),
      ...(draft.partOfSpeech?.trim() ? { partOfSpeech: draft.partOfSpeech.trim() } : {}),
      ...(draft.exampleMansaka?.trim() ? { exampleMansaka: draft.exampleMansaka.trim() } : {}),
      ...(draft.exampleEnglish?.trim() ? { exampleEnglish: draft.exampleEnglish.trim() } : {}),
      ...(draft.audioPath?.trim() ? { audioPath: draft.audioPath.trim() } : {}),
      ...(draft.vocabularyWordId ? { vocabularyWordId: draft.vocabularyWordId } : {}),
    };

    if (editingCardId) {
      setCards((prev) => prev.map((c) => (c.id === editingCardId ? cleaned : c)));
    } else {
      setCards((prev) => [...prev, cleaned]);
    }

    setEditingCardId(null);
    setDraft(createEmptyCard());
    setFormError(null);
  };

  const handleAddFromDictionary = (entry: VocabularyEntry) => {
    const card: LessonFlashcard = {
      id: `fc_dict_${entry.wordId}_${Date.now().toString(36)}`,
      mansaka: entry.mansakaWord,
      english: entry.englishTranslation,
      ...(entry.pronunciation?.trim() ? { pronunciation: entry.pronunciation.trim() } : {}),
      ...(entry.partOfSpeech?.trim() ? { partOfSpeech: entry.partOfSpeech.trim() } : {}),
      ...(entry.exampleSentenceMansaka?.trim()
        ? { exampleMansaka: entry.exampleSentenceMansaka.trim() }
        : {}),
      ...(entry.exampleSentenceEnglish?.trim()
        ? { exampleEnglish: entry.exampleSentenceEnglish.trim() }
        : {}),
      ...(entry.audioUrl?.trim() ? { audioPath: entry.audioUrl.trim() } : {}),
      vocabularyWordId: entry.wordId,
    };
    setCards((prev) => [...prev, card]);
  };

  const handleImportAutoDetected = () => {
    const additions: LessonFlashcard[] = [];
    for (const auto of autoDetectedCards) {
      const norm = auto.mansaka.trim().toLowerCase();
      if (!normalizedMansakaSet.has(norm)) {
        additions.push({
          id: `fc_${Date.now().toString(36)}_${additions.length}_${Math.random().toString(36).slice(2, 5)}`,
          mansaka: auto.mansaka,
          english: auto.english,
          ...(auto.pronunciation ? { pronunciation: auto.pronunciation } : {}),
          ...(auto.partOfSpeech ? { partOfSpeech: auto.partOfSpeech } : {}),
          ...(auto.exampleMansaka ? { exampleMansaka: auto.exampleMansaka } : {}),
          ...(auto.exampleEnglish ? { exampleEnglish: auto.exampleEnglish } : {}),
          ...(auto.audioPath ? { audioPath: auto.audioPath } : {}),
          ...(auto.vocabularyWordId ? { vocabularyWordId: auto.vocabularyWordId } : {}),
        });
      }
    }
    if (additions.length > 0) {
      setCards((prev) => [...prev, ...additions]);
    }
  };

  const handleDownloadLessonTemplate = () => {
    const template = buildLessonFlashcardsCsvTemplate(lesson.lessonId);
    const blob = new Blob([template], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${lesson.lessonId}-flashcards-template.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    onNotify?.(`Downloaded flashcard template CSV for "${lesson.title}".`);
  };

  const handleLoadCsvFile = async (file: File) => {
    setImportStatus(null);
    try {
      const text = await file.text();
      if (!text.trim()) {
        setImportFileName(null);
        setImportCsvText('');
        setImportStatus('The selected CSV file is empty.');
        return;
      }
      setImportFileName(file.name);
      setImportCsvText(text);
    } catch (err) {
      setImportStatus(err instanceof Error ? err.message : 'Unable to read CSV file.');
    }
  };

  const handleImportFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await handleLoadCsvFile(file);
  };

  const handleImportDrop = async (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setImportDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await handleLoadCsvFile(file);
  };

  const handleApplyCsvToDeck = (mode: 'append' | 'replace') => {
    if (!parsedImportCsv || parsedImportCsv.validRows.length === 0) return;

    const incoming = parsedImportCsv.validRows.map((r) => r.card);
    if (mode === 'replace') {
      const seen = new Set<string>();
      const nextCards: LessonFlashcard[] = [];
      for (const card of incoming) {
        const norm = card.mansaka.trim().toLowerCase();
        if (norm && seen.has(norm)) continue;
        if (norm) seen.add(norm);
        nextCards.push(card);
      }
      setCards(nextCards);
      setImportStatus(
        `Replaced deck with ${nextCards.length} flashcard${nextCards.length === 1 ? '' : 's'}. Click Save Flashcards to commit.`
      );
      setImportCsvText('');
      setImportFileName(null);
      return;
    }

    const existingMansaka = new Set(cards.map((c) => c.mansaka.trim().toLowerCase()).filter(Boolean));
    const existingIds = new Set(cards.map((c) => c.id));
    const additions: LessonFlashcard[] = [];
    let skipped = 0;

    for (const card of incoming) {
      const norm = card.mansaka.trim().toLowerCase();
      if (norm && existingMansaka.has(norm)) {
        skipped += 1;
        continue;
      }
      let nextId = card.id;
      let suffix = 2;
      while (existingIds.has(nextId)) {
        nextId = `${card.id}_${suffix}`;
        suffix += 1;
      }
      existingIds.add(nextId);
      if (norm) existingMansaka.add(norm);
      additions.push({ ...card, id: nextId });
    }

    if (additions.length > 0) {
      setCards((prev) => [...prev, ...additions]);
    }
    setImportStatus(
      `Added ${additions.length} flashcard${additions.length === 1 ? '' : 's'} to deck${
        skipped > 0 ? ` (${skipped} duplicate skipped)` : ''
      }. Click Save Flashcards to commit.`
    );
    setImportCsvText('');
    setImportFileName(null);
  };

  const handleSaveDeck = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(lesson.lessonId, cards);
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save lesson flashcards.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lesson-flashcards-editor-title"
    >
      <div className="brand-modal flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden bg-cream-surface">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-cream-border/70 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border border-gold-300 bg-gold-100 text-gold-800">
              <Layers className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-forest-500">
                {unit ? `Unit ${unit.unitNumber} · ` : ''}
                Lesson #{lesson.lessonOrder} · {cards.length} flashcard{cards.length === 1 ? '' : 's'} in deck
              </div>
              <h2
                id="lesson-flashcards-editor-title"
                className="font-display text-lg font-bold text-cream-text truncate"
              >
                Flashcard Editor — {lesson.title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-40"
            aria-label="Close flashcard editor"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body Split Layout */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Column: Current Lesson Flashcard Deck */}
            <div className="space-y-4 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-bold text-cream-text">
                    Lesson Flashcard Deck ({cards.length})
                  </h3>
                  <p className="text-xs text-cream-text2">
                    Ordered cards displayed to learners before exercises.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {autoDetectedCards.length > 0 && (
                    <button
                      type="button"
                      onClick={handleImportAutoDetected}
                      className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs text-forest-500"
                      title="Add flashcards auto-detected from lesson activities and dictionary"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-gold-700" aria-hidden="true" />
                      <span>Auto-Detect ({autoDetectedCards.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleStartNewCard}
                    className="brand-btn-primary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
                    <span>New Card</span>
                  </button>
                </div>
              </div>

              {cards.length === 0 ? (
                <div className="rounded-[20px] border-2 border-dashed border-cream-border bg-cream-tint/30 p-6 text-center space-y-3">
                  <p className="text-sm font-semibold text-cream-text">
                    No custom flashcards curated for this lesson yet.
                  </p>
                  <p className="text-xs leading-relaxed text-cream-text2">
                    Add custom cards on the right, pick entries from the Mansaka Dictionary, or click{' '}
                    <span className="font-bold text-forest-500">Auto-Detect</span> to prefill cards
                    from existing lesson activities.
                    {autoDetectedCards.length > 0 &&
                      ` (Until custom cards are saved, Study & Play automatically displays ${autoDetectedCards.length} auto-detected cards.)`}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-cream-border/60 rounded-[20px] border border-cream-border bg-cream-surface overflow-hidden">
                  {cards.map((card, idx) => {
                    const isBeingEdited = editingCardId === card.id;
                    return (
                      <div
                        key={card.id}
                        className={`flex items-start justify-between gap-3 p-3.5 transition-colors ${
                          isBeingEdited ? 'bg-gold-100/70' : 'hover:bg-gold-50/50'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <span className="mt-0.5 font-mono text-xs font-bold text-cream-text3 tabular-nums">
                            #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              playCardAudio(card.audioPath, card.mansaka, `deck_${card.id}`)
                            }
                            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border transition-colors ${
                              playingId === `deck_${card.id}`
                                ? 'border-forest-500 bg-forest-50 text-forest-500'
                                : 'border-cream-border bg-cream-surface text-cream-text2 hover:bg-gold-100 hover:text-forest-500'
                            }`}
                            title="Play card audio"
                            aria-label={`Play audio for ${card.mansaka}`}
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-display text-sm font-bold text-cream-text">
                                {card.mansaka}
                              </span>
                              {card.partOfSpeech && (
                                <span className="rounded-[8px] border border-cream-border bg-cream-tint/60 px-1.5 py-0.5 text-[10px] font-bold text-cream-text2">
                                  {card.partOfSpeech}
                                </span>
                              )}
                              {card.vocabularyWordId && (
                                <span className="rounded-[8px] bg-forest-50 px-1.5 py-0.5 text-[10px] font-bold text-forest-500">
                                  Dictionary
                                </span>
                              )}
                            </div>
                            <div className="text-xs font-medium text-cream-text2">
                              {card.english}
                            </div>
                            {card.pronunciation && (
                              <div className="mt-0.5 font-mono text-[11px] text-cream-text3">
                                [{card.pronunciation}]
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleMoveCard(idx, -1)}
                            disabled={idx === 0}
                            className="rounded-[10px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-30"
                            aria-label={`Move ${card.mansaka} up`}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveCard(idx, 1)}
                            disabled={idx === cards.length - 1}
                            className="rounded-[10px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-30"
                            aria-label={`Move ${card.mansaka} down`}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartEditCard(card)}
                            className="rounded-[10px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
                            aria-label={`Edit ${card.mansaka}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveCard(card.id)}
                            className="rounded-[10px] p-1.5 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark"
                            aria-label={`Remove ${card.mansaka}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Column: Card Editor Form & Dictionary Picker */}
            <div className="lg:col-span-6">
              <div className="rounded-[20px] border border-cream-border bg-cream-bg/60 overflow-hidden">
                <div className="flex border-b border-cream-border/70 bg-cream-tint/40">
                  <button
                    type="button"
                    onClick={() => setRightTab('editor')}
                    className={`flex-1 flex items-center justify-center gap-1.5 border-b-2 px-2.5 py-3 text-xs font-bold transition-colors whitespace-nowrap ${
                      rightTab === 'editor'
                        ? 'border-forest-500 bg-cream-surface text-forest-500 dark:border-gold-400 dark:text-gold-400'
                        : 'border-transparent text-cream-text2 hover:text-cream-text'
                    }`}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{editingCardId ? 'Edit Card' : 'Add Custom'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab('dictionary')}
                    className={`flex-1 flex items-center justify-center gap-1.5 border-b-2 px-2.5 py-3 text-xs font-bold transition-colors whitespace-nowrap ${
                      rightTab === 'dictionary'
                        ? 'border-forest-500 bg-cream-surface text-forest-500 dark:border-gold-400 dark:text-gold-400'
                        : 'border-transparent text-cream-text2 hover:text-cream-text'
                    }`}
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Dictionary ({vocabulary.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab('import')}
                    className={`flex-1 flex items-center justify-center gap-1.5 border-b-2 px-2.5 py-3 text-xs font-bold transition-colors whitespace-nowrap ${
                      rightTab === 'import'
                        ? 'border-forest-500 bg-cream-surface text-forest-500 dark:border-gold-400 dark:text-gold-400'
                        : 'border-transparent text-cream-text2 hover:text-cream-text'
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewIndex(0);
                      setPreviewFlipped(false);
                      setRightTab('preview');
                    }}
                    className={`flex-1 flex items-center justify-center gap-1.5 border-b-2 px-2.5 py-3 text-xs font-bold transition-colors whitespace-nowrap ${
                      rightTab === 'preview'
                        ? 'border-forest-500 bg-cream-surface text-forest-500 dark:border-gold-400 dark:text-gold-400'
                        : 'border-transparent text-cream-text2 hover:text-cream-text'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Preview</span>
                  </button>
                </div>

                {rightTab === 'editor' ? (
                  <form onSubmit={handleSubmitCard} className="space-y-3.5 p-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="fc-mansaka"
                          className="block text-xs font-bold text-cream-text"
                        >
                          Mansaka Word / Phrase *
                        </label>
                        <input
                          id="fc-mansaka"
                          type="text"
                          value={draft.mansaka}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, mansaka: e.target.value }))
                          }
                          placeholder="e.g., Maayad na allaw"
                          className="brand-input mt-1 w-full px-3 py-1.5 text-sm"
                          required
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="fc-english"
                          className="block text-xs font-bold text-cream-text"
                        >
                          English Translation *
                        </label>
                        <input
                          id="fc-english"
                          type="text"
                          value={draft.english}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, english: e.target.value }))
                          }
                          placeholder="e.g., Good day"
                          className="brand-input mt-1 w-full px-3 py-1.5 text-sm"
                          required
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="fc-pron"
                          className="block text-xs font-bold text-cream-text"
                        >
                          Pronunciation Guide
                        </label>
                        <input
                          id="fc-pron"
                          type="text"
                          value={draft.pronunciation ?? ''}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, pronunciation: e.target.value }))
                          }
                          placeholder="e.g., ma-a-yad na al-law"
                          className="brand-input mt-1 w-full px-3 py-1.5 font-mono text-xs"
                        />
                      </div>

                      <div>
                        <label htmlFor="fc-pos" className="block text-xs font-bold text-cream-text">
                          Part of Speech
                        </label>
                        <select
                          id="fc-pos"
                          value={draft.partOfSpeech ?? ''}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, partOfSpeech: e.target.value }))
                          }
                          className="brand-input mt-1 w-full px-3 py-1.5 text-xs font-medium"
                        >
                          <option value="">None / Unspecified</option>
                          {PARTS_OF_SPEECH.filter(Boolean).map((pos) => (
                            <option key={pos} value={pos}>
                              {pos}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="fc-audio" className="block text-xs font-bold text-cream-text">
                        Audio Asset Path (Supabase)
                      </label>
                      <div className="mt-1">
                        <AudioAssetSelect
                          id="fc-audio"
                          value={draft.audioPath ?? ''}
                          onChange={(val) => setDraft((prev) => ({ ...prev, audioPath: val }))}
                          placeholder="audio/dataset/..."
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="fc-ex-mansaka"
                          className="block text-xs font-bold text-cream-text"
                        >
                          Example Sentence (Mansaka)
                        </label>
                        <input
                          id="fc-ex-mansaka"
                          type="text"
                          value={draft.exampleMansaka ?? ''}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, exampleMansaka: e.target.value }))
                          }
                          placeholder="Optional context sentence..."
                          className="brand-input mt-1 w-full px-3 py-1.5 text-xs"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="fc-ex-english"
                          className="block text-xs font-bold text-cream-text"
                        >
                          Example Sentence (English)
                        </label>
                        <input
                          id="fc-ex-english"
                          type="text"
                          value={draft.exampleEnglish ?? ''}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, exampleEnglish: e.target.value }))
                          }
                          placeholder="Optional English translation..."
                          className="brand-input mt-1 w-full px-3 py-1.5 text-xs"
                        />
                      </div>
                    </div>

                    {formError && (
                      <p
                        className="rounded-[12px] border border-semantic-red/30 bg-semantic-red/10 px-3 py-2 text-xs font-medium text-semantic-red-dark"
                        role="alert"
                      >
                        {formError}
                      </p>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      {editingCardId && (
                        <button
                          type="button"
                          onClick={handleStartNewCard}
                          className="brand-btn-secondary px-3.5 py-1.5 text-xs"
                        >
                          Cancel Edit
                        </button>
                      )}
                      <button
                        type="submit"
                        className="brand-btn-gold inline-flex items-center gap-1.5 px-4 py-1.5 text-xs text-forest-900"
                      >
                        {editingCardId ? (
                          <>
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Update Card</span>
                          </>
                        ) : (
                          <>
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Add Card to Deck</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                ) : rightTab === 'dictionary' ? (
                  <div className="space-y-3 p-4">
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cream-text3"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={dictSearch}
                        onChange={(e) => {
                          setDictSearch(e.target.value);
                          setDictLimit(60);
                        }}
                        placeholder="Search Mansaka or English dictionary..."
                        className="brand-input w-full py-1.5 pl-9 pr-3 text-xs"
                        aria-label="Search dictionary entries to add as flashcards"
                      />
                    </div>

                    <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
                      {filteredDictionary.length === 0 ? (
                        <p className="py-8 text-center text-xs text-cream-text2">
                          No matching dictionary entries found.
                        </p>
                      ) : (
                        <>
                          {filteredDictionary.slice(0, dictLimit).map((entry) => {
                            const alreadyAdded =
                              linkedVocabIds.has(entry.wordId) ||
                              normalizedMansakaSet.has(entry.mansakaWord.trim().toLowerCase());
                            return (
                              <div
                                key={entry.wordId}
                                className="flex items-center justify-between gap-2 rounded-[14px] border border-cream-border bg-cream-surface px-3 py-2"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="font-display text-sm font-bold text-cream-text truncate">
                                    {entry.mansakaWord}
                                  </div>
                                  <div className="text-xs text-cream-text2 truncate">
                                    {entry.englishTranslation}
                                    {entry.partOfSpeech ? ` · ${entry.partOfSpeech}` : ''}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  disabled={alreadyAdded}
                                  onClick={() => handleAddFromDictionary(entry)}
                                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-[12px] px-3 py-1.5 text-xs font-bold transition-colors ${
                                    alreadyAdded
                                      ? 'bg-forest-50 text-forest-500 opacity-75'
                                      : 'brand-btn-secondary text-forest-500'
                                  }`}
                                >
                                  {alreadyAdded ? (
                                    <>
                                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Added</span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Add</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            );
                          })}
                          {filteredDictionary.length > dictLimit && (
                            <div className="pt-2 text-center">
                              <button
                                type="button"
                                onClick={() => setDictLimit((prev) => prev + 60)}
                                className="brand-btn-secondary px-3 py-1.5 text-xs font-bold text-forest-700"
                              >
                                Show 60 more ({filteredDictionary.length - dictLimit} remaining)
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3.5 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-cream-border bg-cream-surface p-3">
                      <div className="text-xs text-cream-text2">
                        Required columns:{' '}
                        <span className="font-mono font-bold text-forest-500">mansaka</span>,{' '}
                        <span className="font-mono font-bold text-forest-500">english</span>.
                        Optional: pronunciation, partOfSpeech, audioPath.
                      </div>
                      <button
                        type="button"
                        onClick={handleDownloadLessonTemplate}
                        className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Template CSV</span>
                      </button>
                    </div>

                    <label
                      onDragOver={(e) => {
                        e.preventDefault();
                        setImportDragging(true);
                      }}
                      onDragLeave={() => setImportDragging(false)}
                      onDrop={handleImportDrop}
                      className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[16px] border-2 border-dashed px-4 py-5 text-center transition-colors ${
                        importDragging
                          ? 'border-forest-500 bg-forest-50/70'
                          : 'border-cream-border bg-cream-surface hover:border-forest-300 hover:bg-gold-50/50'
                      }`}
                    >
                      <Upload className="h-5 w-5 text-gold-800" aria-hidden="true" />
                      <div className="text-xs font-bold text-cream-text">
                        {importFileName ? importFileName : 'Drop a .csv file or click to browse'}
                      </div>
                      <div className="text-[11px] text-cream-text2">
                        Dictionary audio &amp; pronunciation auto-link when omitted
                      </div>
                      <input
                        type="file"
                        accept=".csv,text/csv"
                        onChange={handleImportFileChange}
                        className="sr-only"
                      />
                    </label>

                    <div>
                      <label
                        htmlFor="fc-csv-paste"
                        className="block text-xs font-bold text-cream-text"
                      >
                        Or Paste CSV Rows
                      </label>
                      <textarea
                        id="fc-csv-paste"
                        rows={4}
                        value={importCsvText}
                        onChange={(e) => {
                          setImportStatus(null);
                          setImportCsvText(e.target.value);
                        }}
                        placeholder={'mansaka,english,pronunciation,partOfSpeech\nSaramat,Thank you,sa-ra-mat,Interjection'}
                        className="brand-input mt-1 w-full px-3 py-2 font-mono text-xs"
                      />
                    </div>

                    {parsedImportCsv && parsedImportCsv.missingRequiredColumns.length > 0 && (
                      <div
                        className="flex items-start gap-2 rounded-[12px] border border-semantic-red/30 bg-semantic-red/10 px-3 py-2 text-xs text-semantic-red-dark"
                        role="alert"
                      >
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          Missing required columns:{' '}
                          <span className="font-mono font-bold">
                            {parsedImportCsv.missingRequiredColumns.join(', ')}
                          </span>
                        </span>
                      </div>
                    )}

                    {parsedImportCsv && parsedImportCsv.missingRequiredColumns.length === 0 && (
                      <div className="space-y-2 rounded-[14px] border border-cream-border bg-cream-surface p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-cream-text">
                            Ready to load: {parsedImportCsv.validRows.length} valid card
                            {parsedImportCsv.validRows.length === 1 ? '' : 's'}
                            {parsedImportCsv.invalidCount > 0 && (
                              <span className="ml-2 text-semantic-red-dark">
                                ({parsedImportCsv.invalidCount} invalid skipped)
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={parsedImportCsv.validRows.length === 0}
                            onClick={() => handleApplyCsvToDeck('append')}
                            className="brand-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
                            <span>Append New Cards</span>
                          </button>
                          <button
                            type="button"
                            disabled={parsedImportCsv.validRows.length === 0}
                            onClick={() => handleApplyCsvToDeck('replace')}
                            className="brand-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs text-cream-text disabled:opacity-40"
                          >
                            <span>Replace Current Deck</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {importStatus && (
                      <div className="rounded-[12px] border border-semantic-green/35 bg-forest-50 px-3 py-2 text-xs font-semibold text-semantic-green-dark">
                        {importStatus}
                      </div>
                    )}
                  </div>
                )}

                {rightTab === 'preview' && (() => {
                  const activeDeck = cards.length > 0 ? cards : autoDetectedCards;
                  const safeIdx =
                    activeDeck.length > 0
                      ? Math.min(previewIndex, activeDeck.length - 1)
                      : 0;
                  const currentCard = activeDeck[safeIdx];

                  return (
                    <div className="p-4 space-y-4">
                      {activeDeck.length === 0 ? (
                        <div className="rounded-[16px] border border-cream-border bg-cream-surface p-8 text-center text-xs text-cream-text2">
                          Add flashcards or use Auto-Detect on the left to preview the interactive flip deck.
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-between text-xs text-cream-text2">
                            <span className="font-bold">
                              {cards.length > 0 ? 'Custom Deck' : 'Auto-Detected Preview'} · Card{' '}
                              <span className="font-mono text-cream-text">
                                {safeIdx + 1}/{activeDeck.length}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => setPreviewFlipped((f) => !f)}
                              className="inline-flex items-center gap-1 font-bold text-forest-600 dark:text-gold-400 hover:underline"
                            >
                              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{previewFlipped ? 'Show Mansaka Front' : 'Flip to English'}</span>
                            </button>
                          </div>

                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => setPreviewFlipped((f) => !f)}
                            onKeyDown={(e) => {
                              if (e.key === ' ' || e.key === 'Enter') {
                                e.preventDefault();
                                setPreviewFlipped((f) => !f);
                              }
                            }}
                            aria-label="Flip flashcard preview"
                            className={`flex min-h-[210px] cursor-pointer flex-col items-center justify-center rounded-[20px] border-2 p-6 text-center transition-all select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 ${
                              previewFlipped
                                ? 'border-gold-400 bg-gold-50/70 dark:bg-gold-500/15'
                                : 'border-cream-border bg-cream-surface hover:border-gold-400/70'
                            }`}
                          >
                            {!previewFlipped ? (
                              <div className="space-y-2.5">
                                <span className="inline-block rounded-[8px] border border-cream-border bg-cream-tint/60 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-cream-text2">
                                  Mansaka Front · Click to flip
                                </span>
                                <div className="font-display text-2xl font-bold text-cream-text">
                                  {currentCard.mansaka}
                                </div>
                                {currentCard.pronunciation && (
                                  <div className="font-mono text-xs text-forest-600 dark:text-gold-400">
                                    [{currentCard.pronunciation}]
                                  </div>
                                )}
                                {currentCard.partOfSpeech && (
                                  <div className="text-[11px] font-semibold text-cream-text2">
                                    {currentCard.partOfSpeech}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-2.5">
                                <span className="inline-block rounded-[8px] border border-gold-400/50 bg-gold-100/80 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-gold-900 dark:bg-gold-500/20 dark:text-gold-300">
                                  English Meaning
                                </span>
                                <div className="font-display text-2xl font-bold text-cream-text">
                                  {currentCard.english}
                                </div>
                                {currentCard.exampleMansaka && (
                                  <div className="mt-2 rounded-[12px] border border-cream-border bg-cream-surface/90 px-3 py-2 text-xs">
                                    <div className="font-semibold text-cream-text">
                                      &ldquo;{currentCard.exampleMansaka}&rdquo;
                                    </div>
                                    {currentCard.exampleEnglish && (
                                      <div className="mt-0.5 text-cream-text2">
                                        {currentCard.exampleEnglish}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewFlipped(false);
                                setPreviewIndex(
                                  (safeIdx - 1 + activeDeck.length) % activeDeck.length
                                );
                              }}
                              disabled={activeDeck.length <= 1}
                              className="brand-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs disabled:opacity-40"
                            >
                              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Prev</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                playCardAudio(
                                  currentCard.audioPath,
                                  currentCard.mansaka,
                                  `preview_${currentCard.id}`
                                )
                              }
                              className="brand-btn-gold inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs text-forest-900"
                            >
                              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {playingId === `preview_${currentCard.id}`
                                  ? 'Playing...'
                                  : 'Listen'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setPreviewFlipped(false);
                                setPreviewIndex((safeIdx + 1) % activeDeck.length);
                              }}
                              disabled={activeDeck.length <= 1}
                              className="brand-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs disabled:opacity-40"
                            >
                              <span>Next</span>
                              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>

          {saveError && (
            <p
              className="mt-4 rounded-[16px] border border-semantic-red/30 bg-semantic-red/10 px-4 py-3 text-sm font-medium text-semantic-red-dark"
              role="alert"
            >
              {saveError}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-cream-border/70 bg-cream-bg/40 px-6 py-4">
          <div className="flex items-center gap-3 text-xs text-cream-text2">
            <span>
              {cards.length > 0
                ? `${cards.length} curated flashcard${cards.length === 1 ? '' : 's'} ready to save.`
                : 'Empty custom deck — Study & Play will fall back to auto-detected cards.'}
            </span>
            {cards.length > 0 && (
              <button
                type="button"
                onClick={() => setCards([])}
                disabled={saving}
                className="font-bold text-semantic-red-dark hover:underline disabled:opacity-40"
              >
                Clear Deck
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="brand-btn-secondary px-4 py-2 text-sm disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveDeck}
              disabled={saving}
              className="brand-btn-primary px-5 py-2 text-sm disabled:opacity-50"
            >
              {saving ? 'Saving Flashcards...' : 'Save Flashcards'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
