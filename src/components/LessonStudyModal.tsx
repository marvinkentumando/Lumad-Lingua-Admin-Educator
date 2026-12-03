import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Layers,
  Mic,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  Star,
  Volume2,
  X,
} from 'lucide-react';
import type {
  LearningActivity,
  LearningUnit,
  Lesson,
  VocabularyEntry,
} from '../types/lumad';
import {
  resolveLessonFlashcards,
  type DerivedFlashcard,
} from '../lib/lessonFlashcards';
import { resolveSupabaseAudioUrl } from '../lib/supabaseStorage';

interface LessonStudyModalProps {
  open: boolean;
  lesson: Lesson | null;
  unit?: LearningUnit;
  activities: LearningActivity[];
  vocabulary: VocabularyEntry[];
  onClose: () => void;
  onNavigateToExercises?: () => void;
  onEditFlashcards?: () => void;
}

type StudyTab = 'overview' | 'flashcards' | 'practice' | 'completed';

export function LessonStudyModal({
  open,
  lesson,
  unit,
  activities,
  vocabulary,
  onClose,
  onNavigateToExercises,
  onEditFlashcards,
}: LessonStudyModalProps) {
  const [activeTab, setActiveTab] = useState<StudyTab>('overview');

  // Flashcards state
  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [reviewedCards, setReviewedCards] = useState<Set<number>>(new Set());

  // Practice state
  const [currentActivityIndex, setCurrentActivityIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [selectedTokens, setSelectedTokens] = useState<string[]>([]);
  const [practiceChecked, setPracticeChecked] = useState(false);
  const [practiceCorrect, setPracticeCorrect] = useState<boolean | null>(null);
  const [practiceScore, setPracticeScore] = useState(0);
  const [earnedXp, setEarnedXp] = useState(0);
  const [isPronouncing, setIsPronouncing] = useState(false);
  const [pronunciationScore, setPronunciationScore] = useState<number | null>(null);
  const [pronunciationMode, setPronunciationMode] = useState<'mic' | 'preview' | null>(null);

  // Audio playback & pronunciation cancellation refs
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [playingAudioMode, setPlayingAudioMode] = useState<'native' | 'tts' | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const isMountedRef = useRef(true);
  const rafRef = useRef<number | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const activeAudioCtxRef = useRef<AudioContext | null>(null);
  const pronounceSessionRef = useRef(0);

  const stopActivePronunciation = () => {
    pronounceSessionRef.current += 1;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((track) => track.stop());
      activeStreamRef.current = null;
    }
    if (activeAudioCtxRef.current && activeAudioCtxRef.current.state !== 'closed') {
      void activeAudioCtxRef.current.close().catch(() => {});
      activeAudioCtxRef.current = null;
    }
  };

  // Clean audio and pronunciation sessions on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopActivePronunciation();
      audioRef.current?.pause();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Reset internal state when lesson changes or modal closes
  useEffect(() => {
    if (!open) {
      stopActivePronunciation();
      audioRef.current?.pause();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setIsPronouncing(false);
      setPlayingAudioId(null);
      setPlayingAudioMode(null);
      return;
    }
    setActiveTab('overview');
    setCurrentCardIndex(0);
    setIsFlipped(false);
    setReviewedCards(new Set());
    setCurrentActivityIndex(0);
    setSelectedOption(null);
    setSelectedTokens([]);
    setPracticeChecked(false);
    setPracticeCorrect(null);
    setPracticeScore(0);
    setEarnedXp(0);
    setIsPronouncing(false);
    setPronunciationScore(null);
    setPronunciationMode(null);
    setPlayingAudioId(null);
    setPlayingAudioMode(null);
  }, [open, lesson?.lessonId]);

  // Filter activities for this lesson
  const lessonActivities = useMemo(() => {
    if (!lesson) return [];
    return activities.filter((a) => a.lessonId === lesson.lessonId);
  }, [activities, lesson]);

  // Resolve curated or auto-derived Flashcards
  const flashcards: DerivedFlashcard[] = useMemo(
    () => resolveLessonFlashcards(lesson, unit, lessonActivities, vocabulary),
    [lesson, unit, lessonActivities, vocabulary]
  );

  const currentFlashcard = flashcards[currentCardIndex] as DerivedFlashcard | undefined;
  const currentActivity = lessonActivities[currentActivityIndex] as LearningActivity | undefined;

  const playAudio = (pathOrUrl?: string, fallbackText?: string, idKey?: string) => {
    audioRef.current?.pause();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    const key = idKey ?? pathOrUrl ?? fallbackText ?? 'audio';
    setPlayingAudioId(key);

    const speakFallback = () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && fallbackText) {
        setPlayingAudioMode('tts');
        const utterance = new SpeechSynthesisUtterance(fallbackText);
        utterance.rate = 0.88;
        utterance.onend = () => {
          setPlayingAudioId(null);
          setPlayingAudioMode(null);
        };
        utterance.onerror = () => {
          setPlayingAudioId(null);
          setPlayingAudioMode(null);
        };
        window.speechSynthesis.speak(utterance);
      } else {
        setTimeout(() => {
          setPlayingAudioId(null);
          setPlayingAudioMode(null);
        }, 800);
      }
    };

    const resolved = resolveSupabaseAudioUrl(pathOrUrl ?? '');
    if (resolved && (resolved.startsWith('http://') || resolved.startsWith('https://') || resolved.startsWith('/'))) {
      const audio = new Audio(resolved);
      audioRef.current = audio;
      setPlayingAudioMode('native');
      audio.onended = () => {
        setPlayingAudioId(null);
        setPlayingAudioMode(null);
      };
      audio.onerror = () => speakFallback();
      void audio.play().catch(() => speakFallback());
    } else {
      speakFallback();
    }
  };

  // Flashcard controls
  const handleNextCard = () => {
    setIsFlipped(false);
    if (currentCardIndex < flashcards.length - 1) {
      const nextIdx = currentCardIndex + 1;
      setCurrentCardIndex(nextIdx);
      setReviewedCards((prev) => new Set(prev).add(currentCardIndex));
    } else {
      setReviewedCards((prev) => new Set(prev).add(currentCardIndex));
    }
  };

  const handlePrevCard = () => {
    setIsFlipped(false);
    if (currentCardIndex > 0) {
      setCurrentCardIndex(currentCardIndex - 1);
    }
  };

  const handleFlip = () => {
    setIsFlipped(!isFlipped);
    setReviewedCards((prev) => new Set(prev).add(currentCardIndex));
  };

  // Practice handlers
  const handleCheckAnswer = () => {
    if (!currentActivity) return;

    let isCorrect = false;

    if (
      currentActivity.type === 'multipleChoice' ||
      currentActivity.type === 'listeningExercise' ||
      currentActivity.type === 'wordMatching'
    ) {
      isCorrect = selectedOption === currentActivity.correctOptionIndex;
    } else if (currentActivity.type === 'wordArrangement') {
      const targetSequence =
        currentActivity.correctArrangement.length > 0
          ? currentActivity.correctArrangement
          : currentActivity.targetMansaka.split(/\s+/).filter(Boolean);
      isCorrect =
        selectedTokens.length === targetSequence.length &&
        selectedTokens.every((tok, idx) => tok.trim() === targetSequence[idx].trim());
    } else if (currentActivity.type === 'pronunciationPractice') {
      isCorrect = (pronunciationScore ?? 0) >= 75;
    }

    setPracticeCorrect(isCorrect);
    setPracticeChecked(true);

    if (isCorrect) {
      setPracticeScore((prev) => prev + 1);
      setEarnedXp((prev) => prev + (currentActivity.xpReward || 15));
    }
  };

  const handleNextActivity = () => {
    if (currentActivityIndex < lessonActivities.length - 1) {
      setCurrentActivityIndex(currentActivityIndex + 1);
      setSelectedOption(null);
      setSelectedTokens([]);
      setPracticeChecked(false);
      setPracticeCorrect(null);
      setPronunciationScore(null);
      setPronunciationMode(null);
    } else {
      setActiveTab('completed');
    }
  };

  const handleTestPronunciation = async () => {
    stopActivePronunciation();
    const sessionId = pronounceSessionRef.current;
    const isStale = () => !isMountedRef.current || pronounceSessionRef.current !== sessionId;

    setIsPronouncing(true);
    setPronunciationScore(null);
    setPronunciationMode(null);

    let stream: MediaStream | null = null;
    let audioContext: AudioContext | null = null;

    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === 'function'
      ) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (isStale()) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        activeStreamRef.current = stream;
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          audioContext = new AudioCtx();
          activeAudioCtxRef.current = audioContext;
          const source = audioContext.createMediaStreamSource(stream);
          const analyser = audioContext.createAnalyser();
          analyser.fftSize = 1024;
          source.connect(analyser);

          const data = new Uint8Array(analyser.fftSize);
          let peakRms = 0;

          await new Promise<void>((resolve) => {
            const startedAt = Date.now();
            const sample = () => {
              if (isStale()) {
                rafRef.current = null;
                resolve();
                return;
              }
              analyser.getByteTimeDomainData(data);
              let sumSq = 0;
              for (let i = 0; i < data.length; i += 1) {
                const centered = (data[i] - 128) / 128;
                sumSq += centered * centered;
              }
              const rms = Math.sqrt(sumSq / data.length);
              if (rms > peakRms) peakRms = rms;
              if (Date.now() - startedAt >= 1200) {
                rafRef.current = null;
                resolve();
              } else {
                rafRef.current = window.requestAnimationFrame(sample);
              }
            };
            rafRef.current = window.requestAnimationFrame(sample);
          });

          if (isStale()) return;

          const score =
            peakRms >= 0.025
              ? Math.min(98, Math.round(76 + peakRms * 120))
              : Math.max(35, Math.round(peakRms * 2200));
          setPronunciationMode('mic');
          setPronunciationScore(score);
          return;
        }
      }

      await new Promise((resolve) => setTimeout(resolve, 750));
      if (isStale()) return;
      setPronunciationMode('preview');
      setPronunciationScore(90);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 650));
      if (isStale()) return;
      setPronunciationMode('preview');
      setPronunciationScore(90);
    } finally {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
      if (activeStreamRef.current === stream) {
        activeStreamRef.current = null;
      }
      if (audioContext && audioContext.state !== 'closed') {
        void audioContext.close().catch(() => {});
      }
      if (activeAudioCtxRef.current === audioContext) {
        activeAudioCtxRef.current = null;
      }
      if (!isStale()) {
        setIsPronouncing(false);
      }
    }
  };

  const restartAll = () => {
    setActiveTab('overview');
    setCurrentCardIndex(0);
    setIsFlipped(false);
    setReviewedCards(new Set());
    setCurrentActivityIndex(0);
    setSelectedOption(null);
    setSelectedTokens([]);
    setPracticeChecked(false);
    setPracticeCorrect(null);
    setPracticeScore(0);
    setEarnedXp(0);
  };

  if (!open || !lesson) return null;

  const totalCards = flashcards.length;
  const isAllCardsReviewed = totalCards > 0 && reviewedCards.size >= totalCards;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lesson-study-title"
    >
      <div className="brand-modal flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden bg-cream-surface">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-cream-border/70 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border border-gold-300 bg-gold-100 text-gold-800">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-bold text-cream-text2">
                <span className="text-forest-500">
                  {unit ? `Unit ${unit.unitNumber} · ` : ''}Lesson #{lesson.lessonOrder}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-gold-800 tabular-nums">+{lesson.xpReward} XP</span>
              </div>
              <h2
                id="lesson-study-title"
                className="font-display text-lg font-bold text-cream-text truncate"
              >
                {lesson.title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
            aria-label="Close study preview"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Stepper / Tab Switcher */}
        <div className="flex border-b border-cream-border/70 bg-cream-tint/30 px-6">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-bold transition-colors ${
              activeTab === 'overview'
                ? 'border-forest-500 text-forest-500'
                : 'border-transparent text-cream-text2 hover:text-cream-text'
            }`}
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            <span>1. Lesson Overview</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('flashcards')}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-bold transition-colors ${
              activeTab === 'flashcards'
                ? 'border-forest-500 text-forest-500'
                : 'border-transparent text-cream-text2 hover:text-cream-text'
            }`}
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
            <span>
              2. Vocabulary Flashcards ({flashcards.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('practice')}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-bold transition-colors ${
              activeTab === 'practice'
                ? 'border-forest-500 text-forest-500'
                : 'border-transparent text-cream-text2 hover:text-cream-text'
            }`}
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>
              3. Interactive Drills ({lessonActivities.length})
            </span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="rounded-[20px] border border-cream-border bg-gradient-to-br from-cream-surface to-gold-50/50 p-6">
                <span className="inline-flex items-center gap-1.5 rounded-[12px] bg-forest-50 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-forest-500">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Lesson Briefing
                </span>
                <h3 className="mt-3 font-display text-2xl font-bold text-cream-text">
                  {lesson.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-cream-text2">
                  {lesson.description ||
                    'In this lesson, learners are introduced to authentic Mansaka phrases, practice listening and accurate pronunciation with audio recordings, and solidify their comprehension through interactive drills.'}
                </p>

                <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <div className="rounded-[16px] border border-cream-border bg-cream-surface p-3.5 text-center">
                    <div className="text-[11px] font-extrabold uppercase tracking-[0.6px] text-cream-text2">
                      Flashcards
                    </div>
                    <div className="mt-1 font-display text-2xl font-bold text-forest-500">
                      {flashcards.length}
                    </div>
                  </div>
                  <div className="rounded-[16px] border border-cream-border bg-cream-surface p-3.5 text-center">
                    <div className="text-[11px] font-extrabold uppercase tracking-[0.6px] text-cream-text2">
                      Activities
                    </div>
                    <div className="mt-1 font-display text-2xl font-bold text-forest-500">
                      {lessonActivities.length}
                    </div>
                  </div>
                  <div className="rounded-[16px] border border-cream-border bg-cream-surface p-3.5 text-center">
                    <div className="text-[11px] font-extrabold uppercase tracking-[0.6px] text-cream-text2">
                      Lesson Reward
                    </div>
                    <div className="mt-1 font-display text-2xl font-bold text-gold-800">
                      +{lesson.xpReward} XP
                    </div>
                  </div>
                  <div className="rounded-[16px] border border-cream-border bg-cream-surface p-3.5 text-center">
                    <div className="text-[11px] font-extrabold uppercase tracking-[0.6px] text-cream-text2">
                      Pedagogy Flow
                    </div>
                    <div className="mt-1 text-xs font-bold text-semantic-green-dark">
                      Study → Practice
                    </div>
                  </div>
                </div>
              </div>

              {/* Vocabulary Preview List */}
              <div>
                <div className="flex items-center justify-between pb-3">
                  <div>
                    <h4 className="font-display text-base font-bold text-cream-text">
                      Target Mansaka Vocabulary &amp; Phrases
                    </h4>
                    <p className="text-xs text-cream-text2">
                      Learners study these terms in flashcards before encountering them in scored activities.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onEditFlashcards && (
                      <button
                        type="button"
                        onClick={onEditFlashcards}
                        className="brand-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs text-forest-500"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Edit Flashcards</span>
                      </button>
                    )}
                    {flashcards.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('flashcards')}
                        className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs"
                      >
                        <Layers className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
                        <span>Start Flashcard Warm-up</span>
                      </button>
                    )}
                  </div>
                </div>

                {flashcards.length === 0 ? (
                  <p className="rounded-[16px] border border-cream-border bg-cream-tint/30 p-5 text-center text-xs text-cream-text2">
                    No vocabulary phrases identified for this lesson yet. Add target phrases in learning activities or link vocabulary dictionary entries.
                  </p>
                ) : (
                  <div className="divide-y divide-cream-border/60 rounded-[20px] border border-cream-border bg-cream-surface overflow-hidden">
                    {flashcards.map((card) => (
                      <div
                        key={card.id}
                        className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-gold-50/50"
                      >
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => playAudio(card.audioPath, card.mansaka, card.id)}
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border transition-colors ${
                              playingAudioId === card.id
                                ? 'border-forest-500 bg-forest-50 text-forest-500'
                                : 'border-cream-border bg-cream-tint/40 text-cream-text hover:bg-gold-100 hover:text-forest-500'
                            }`}
                            aria-label={`Play audio for ${card.mansaka}`}
                          >
                            <Volume2 className="h-4 w-4" />
                          </button>
                          <div>
                            <div className="font-display text-base font-bold text-cream-text">
                              {card.mansaka}
                            </div>
                            <div className="text-xs text-cream-text2">
                              {card.english}
                              {card.pronunciation && (
                                <span className="ml-2 font-mono text-[11px] text-cream-text3">
                                  [{card.pronunciation}]
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {card.partOfSpeech && (
                          <span className="rounded-[10px] border border-cream-border bg-cream-tint/40 px-2.5 py-1 text-[11px] font-bold text-cream-text2">
                            {card.partOfSpeech}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: FLASHCARDS */}
          {activeTab === 'flashcards' && (
            <div className="flex flex-col items-center justify-center space-y-6">
              {flashcards.length === 0 ? (
                <div className="text-center py-12">
                  <p className="text-sm text-cream-text2">
                    No vocabulary flashcards available for this lesson.
                  </p>
                  <div className="mt-4 flex items-center justify-center gap-2">
                    {onEditFlashcards && (
                      <button
                        type="button"
                        onClick={onEditFlashcards}
                        className="brand-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs"
                      >
                        <Pencil className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
                        <span>Open Flashcard Editor</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab('overview')}
                      className="brand-btn-secondary px-4 py-2 text-xs"
                    >
                      Back to Overview
                    </button>
                  </div>
                </div>
              ) : currentFlashcard && (
                <div className="w-full max-w-xl space-y-4">
                  {/* Progress Header */}
                  <div className="flex items-center justify-between text-xs font-bold text-cream-text2">
                    <span>
                      Card {currentCardIndex + 1} of {totalCards}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="text-forest-500">
                        {reviewedCards.has(currentCardIndex) ? '✓ Reviewed' : 'Click card to flip'}
                      </span>
                      {onEditFlashcards && (
                        <button
                          type="button"
                          onClick={onEditFlashcards}
                          className="inline-flex items-center gap-1 rounded-[10px] border border-cream-border bg-cream-surface px-2.5 py-1 text-[11px] font-bold text-forest-500 hover:bg-gold-50"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          <span>Edit Deck</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="h-2 w-full overflow-hidden rounded-full bg-cream-border/50">
                    <div
                      className="h-full bg-forest-500 transition-all duration-300"
                      style={{
                        width: `${Math.round(((currentCardIndex + 1) / totalCards) * 100)}%`,
                      }}
                    />
                  </div>

                  {/* 3D Flip Card Container */}
                  <div
                    onClick={handleFlip}
                    className="perspective-1000 group relative h-80 w-full cursor-pointer select-none"
                    role="button"
                    tabIndex={0}
                    aria-label={`Flashcard: ${currentFlashcard.mansaka}. Press space or enter to flip.`}
                    onKeyDown={(e) => {
                      if (e.key === ' ' || e.key === 'Enter') {
                        e.preventDefault();
                        handleFlip();
                      }
                    }}
                  >
                    <div
                      className={`preserve-3d relative h-full w-full rounded-[24px] border-2 border-cream-border transition-transform duration-500 shadow-md ${
                        isFlipped ? 'rotate-y-180 bg-gold-50' : 'bg-cream-surface'
                      }`}
                    >
                      {/* CARD FRONT (Mansaka Word & Pronunciation) */}
                      <div
                        className={`backface-hidden absolute inset-0 flex flex-col items-center justify-between p-8 text-center ${
                          isFlipped ? 'pointer-events-none' : ''
                        }`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="rounded-[10px] bg-gold-100 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-gold-800">
                            Mansaka Phrase
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              playAudio(
                                currentFlashcard.audioPath,
                                currentFlashcard.mansaka,
                                `card_front_${currentFlashcard.id}`
                              );
                            }}
                            className={`flex items-center gap-1.5 rounded-[14px] border px-3 py-1.5 text-xs font-bold transition-colors ${
                              playingAudioId === `card_front_${currentFlashcard.id}`
                                ? 'border-forest-500 bg-forest-50 text-forest-500'
                                : 'border-cream-border bg-cream-surface text-forest-500 hover:bg-gold-100'
                            }`}
                            aria-label="Play audio pronunciation"
                          >
                            <Volume2 className="h-4 w-4" />
                            <span>
                              {playingAudioId === `card_front_${currentFlashcard.id}`
                                ? 'Playing...'
                                : 'Listen'}
                            </span>
                          </button>
                        </div>

                        <div className="my-auto space-y-3">
                          <div className="font-display text-3xl font-extrabold text-forest-900 sm:text-4xl">
                            {currentFlashcard.mansaka}
                          </div>
                          {currentFlashcard.pronunciation && (
                            <div className="font-mono text-sm font-semibold text-cream-text2">
                              [{currentFlashcard.pronunciation}]
                            </div>
                          )}
                          {currentFlashcard.partOfSpeech && (
                            <div className="text-xs font-bold text-gold-800 uppercase tracking-wide">
                              {currentFlashcard.partOfSpeech}
                            </div>
                          )}
                        </div>

                        <div className="text-xs font-semibold text-cream-text3">
                          Click card to flip for English translation ↻
                        </div>
                      </div>

                      {/* CARD BACK (English Translation & Context) */}
                      <div
                        className={`backface-hidden rotate-y-180 absolute inset-0 flex flex-col items-center justify-between p-8 text-center ${
                          !isFlipped ? 'pointer-events-none' : ''
                        }`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="rounded-[10px] bg-forest-50 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-forest-500">
                            English Translation
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              playAudio(
                                currentFlashcard.audioPath,
                                currentFlashcard.mansaka,
                                `card_back_${currentFlashcard.id}`
                              );
                            }}
                            className="flex items-center gap-1.5 rounded-[14px] border border-cream-border bg-cream-surface px-3 py-1.5 text-xs font-bold text-forest-500 hover:bg-gold-100"
                            aria-label="Replay audio"
                          >
                            <Volume2 className="h-4 w-4" />
                            <span>Replay Audio</span>
                          </button>
                        </div>

                        <div className="my-auto space-y-3">
                          <div className="font-display text-2xl font-bold text-cream-text sm:text-3xl">
                            {currentFlashcard.english}
                          </div>
                          {currentFlashcard.exampleMansaka && (
                            <div className="rounded-[14px] border border-cream-border/60 bg-cream-surface/80 p-3 text-left">
                              <div className="text-xs font-bold text-forest-500">
                                {currentFlashcard.exampleMansaka}
                              </div>
                              {currentFlashcard.exampleEnglish && (
                                <div className="mt-0.5 text-[11px] text-cream-text2">
                                  {currentFlashcard.exampleEnglish}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="text-xs font-semibold text-cream-text3">
                          Click card to flip back to Mansaka ↻
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Flashcard Navigation Buttons */}
                  <div className="flex items-center justify-between gap-3 pt-2">
                    <button
                      type="button"
                      onClick={handlePrevCard}
                      disabled={currentCardIndex === 0}
                      className="brand-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs disabled:opacity-40"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      <span>Previous</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleFlip}
                      className="brand-btn-secondary px-4 py-2 text-xs"
                    >
                      <span>Flip Card</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleNextCard}
                      disabled={currentCardIndex === totalCards - 1}
                      className="brand-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs disabled:opacity-40"
                    >
                      <span>Next</span>
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Ready for Activities Prompt */}
                  {isAllCardsReviewed && (
                    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-semantic-green/30 bg-forest-50 p-4">
                      <div className="flex items-center gap-2.5">
                        <CheckCircle2 className="h-5 w-5 text-semantic-green-dark" />
                        <div>
                          <div className="font-display text-sm font-bold text-cream-text">
                            All Flashcards Reviewed!
                          </div>
                          <div className="text-xs text-cream-text2">
                            You're ready to test your knowledge in the interactive drills.
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('practice')}
                        className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs"
                      >
                        <Play className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
                        <span>Begin Interactive Activities</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: INTERACTIVE PRACTICE DRILLS */}
          {activeTab === 'practice' && (
            <div className="mx-auto max-w-xl space-y-6">
              {lessonActivities.length === 0 ? (
                <div className="text-center py-12">
                  <p className="text-sm text-cream-text2">
                    No learning activities in this lesson yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigateToExercises?.()}
                    className="brand-btn-primary mt-4 px-4 py-2 text-xs"
                  >
                    Go to Activity Creator
                  </button>
                </div>
              ) : currentActivity && (
                <div className="space-y-5">
                  {/* Header & Exercise Counter */}
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-extrabold uppercase tracking-wide text-forest-500">
                      Exercise {currentActivityIndex + 1} of {lessonActivities.length} ·{' '}
                      <span className="text-cream-text2 font-bold">{currentActivity.type}</span>
                    </span>
                    <span className="font-mono font-bold text-gold-800">
                      +{currentActivity.xpReward || 15} XP
                    </span>
                  </div>

                  {/* Activity Progress Bar */}
                  <div className="h-2 w-full overflow-hidden rounded-full bg-cream-border/50">
                    <div
                      className="h-full bg-forest-500 transition-all duration-300"
                      style={{
                        width: `${Math.round(
                          ((currentActivityIndex + 1) / lessonActivities.length) * 100
                        )}%`,
                      }}
                    />
                  </div>

                  {/* Question Box */}
                  <div className="rounded-[20px] border border-cream-border bg-cream-surface p-6 space-y-4">
                    <h3 className="font-display text-xl font-bold text-cream-text">
                      {currentActivity.questionText}
                    </h3>

                    {/* Audio Player for Listening or Pronunciation */}
                    {(currentActivity.type === 'listeningExercise' ||
                      currentActivity.type === 'pronunciationPractice' ||
                      currentActivity.audioAssetPath) && (
                      <div className="flex items-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            playAudio(
                              currentActivity.audioAssetPath,
                              currentActivity.targetMansaka || currentActivity.questionText,
                              `act_${currentActivity.activityId}`
                            )
                          }
                          className="brand-btn-gold inline-flex items-center gap-2 px-4 py-2.5 text-xs"
                        >
                          <Headphones className="h-4 w-4" aria-hidden="true" />
                          <span>
                            {playingAudioId === `act_${currentActivity.activityId}`
                              ? playingAudioMode === 'tts'
                                ? 'Web Speech Preview (No Native Audio)...'
                                : 'Playing Native Audio...'
                              : currentActivity.audioAssetPath
                                ? 'Listen to Audio Clip'
                                : 'Preview Speech (Web TTS)'}
                          </span>
                        </button>
                        {currentActivity.targetMansaka && currentActivity.type !== 'listeningExercise' && (
                          <span className="text-xs font-semibold text-cream-text2">
                            Target:{' '}
                            <span className="text-cream-text font-bold">
                              {currentActivity.targetMansaka}
                            </span>
                          </span>
                        )}
                      </div>
                    )}

                    {/* MULTIPLE CHOICE / LISTENING EXERCISE */}
                    {(currentActivity.type === 'multipleChoice' ||
                      currentActivity.type === 'listeningExercise' ||
                      currentActivity.type === 'wordMatching') && (
                      <div className="space-y-2.5 pt-2">
                        {currentActivity.options.map((opt, idx) => {
                          const isSelected = selectedOption === idx;
                          const isAnswer = idx === currentActivity.correctOptionIndex;

                          let borderBg =
                            'border-cream-border bg-cream-surface hover:border-gold-400 hover:bg-gold-50/50';
                          if (practiceChecked) {
                            if (isAnswer) {
                              borderBg = 'border-semantic-green bg-forest-50 text-forest-700 font-bold';
                            } else if (isSelected && !isAnswer) {
                              borderBg = 'border-semantic-red bg-semantic-red/10 text-semantic-red-dark';
                            }
                          } else if (isSelected) {
                            borderBg = 'border-forest-500 bg-forest-50/70 font-semibold';
                          }

                          return (
                            <button
                              key={`opt_${idx}`}
                              type="button"
                              disabled={practiceChecked}
                              onClick={() => setSelectedOption(idx)}
                              className={`flex w-full items-center justify-between rounded-[16px] border-2 p-3.5 text-left text-sm transition-colors ${borderBg}`}
                            >
                              <div className="flex items-center gap-3">
                                <span className="flex h-6 w-6 items-center justify-center rounded-[8px] bg-cream-tint/70 font-mono text-xs font-bold text-cream-text2">
                                  {String.fromCharCode(65 + idx)}
                                </span>
                                <span>{opt}</span>
                              </div>
                              {practiceChecked && isAnswer && (
                                <Check className="h-5 w-5 text-semantic-green-dark" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* WORD ARRANGEMENT */}
                    {currentActivity.type === 'wordArrangement' && (
                      <div className="space-y-4 pt-2">
                        {/* Sentence Tray */}
                        <div className="min-h-[56px] rounded-[16px] border-2 border-dashed border-forest-300 bg-forest-50/40 p-3 flex flex-wrap items-center gap-2">
                          {selectedTokens.length === 0 ? (
                            <span className="text-xs text-cream-text3">
                              Tap the word chips below in the correct order...
                            </span>
                          ) : (
                            selectedTokens.map((token, idx) => (
                              <button
                                key={`token_selected_${idx}`}
                                type="button"
                                disabled={practiceChecked}
                                onClick={() =>
                                  setSelectedTokens(selectedTokens.filter((_, i) => i !== idx))
                                }
                                className="brand-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold shadow-none"
                              >
                                <span>{token}</span>
                                {!practiceChecked && <X className="h-3 w-3" />}
                              </button>
                            ))
                          )}
                        </div>

                        {/* Available Bank Tokens */}
                        <div className="flex flex-wrap items-center gap-2">
                          {(currentActivity.options.length > 0
                            ? currentActivity.options
                            : currentActivity.correctArrangement
                          ).map((tok, idx) => {
                            const usedCount = selectedTokens.filter((t) => t === tok).length;
                            const totalAvailable = (currentActivity.options.length > 0
                              ? currentActivity.options
                              : currentActivity.correctArrangement
                            ).filter((t) => t === tok).length;
                            const isExhausted = usedCount >= totalAvailable;

                            return (
                              <button
                                key={`token_opt_${idx}`}
                                type="button"
                                disabled={practiceChecked || isExhausted}
                                onClick={() => setSelectedTokens([...selectedTokens, tok])}
                                className="brand-btn-secondary px-3.5 py-1.5 text-xs font-semibold disabled:opacity-30"
                              >
                                {tok}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* PRONUNCIATION PRACTICE */}
                    {currentActivity.type === 'pronunciationPractice' && (
                      <div className="space-y-4 pt-2">
                        <div className="rounded-[16px] border border-cream-border bg-cream-tint/30 p-4 text-center space-y-3">
                          <div className="text-xs text-cream-text2 font-bold uppercase tracking-wide">
                            Target Mansaka Phrase
                          </div>
                          <div className="font-display text-2xl font-bold text-forest-900">
                            {currentActivity.targetMansaka}
                          </div>
                          <p className="text-xs text-cream-text2">
                            Record with your microphone to verify voice input (full DTW/HMM scoring runs on the Flutter mobile app).
                          </p>
                          <button
                            type="button"
                            onClick={() => void handleTestPronunciation()}
                            disabled={isPronouncing}
                            className="brand-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-xs"
                          >
                            <Mic className={`h-4 w-4 ${isPronouncing ? 'animate-pulse text-semantic-red' : ''}`} />
                            <span>{isPronouncing ? 'Listening via Microphone...' : 'Test Speech Pronunciation'}</span>
                          </button>
                        </div>

                        {pronunciationScore !== null && (
                          <div className="rounded-[16px] border border-semantic-green/30 bg-forest-50 p-4 text-center">
                            <div className="text-xs font-bold text-semantic-green-dark">
                              {pronunciationMode === 'mic'
                                ? `Voice Capture Score: ${pronunciationScore}%`
                                : `Browser Preview Score: ${pronunciationScore}% (Simulator)`}
                            </div>
                            <div className="mt-1 text-xs text-cream-text">
                              {pronunciationMode === 'preview'
                                ? 'Microphone unavailable in this browser context — preview check passed.'
                                : pronunciationScore >= 75
                                  ? '✓ Clear voice capture detected!'
                                  : 'Low microphone volume detected. Speak clearly closer to the mic.'}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Feedback result */}
                    {practiceChecked && (
                      <div
                        className={`rounded-[16px] border p-4 ${
                          practiceCorrect
                            ? 'border-semantic-green/40 bg-forest-50 text-semantic-green-dark'
                            : 'border-semantic-red/40 bg-semantic-red/10 text-semantic-red-dark'
                        }`}
                      >
                        <div className="flex items-center gap-2 font-bold text-sm">
                          {practiceCorrect ? (
                            <>
                              <CheckCircle2 className="h-5 w-5" />
                              <span>Madyaw! (Correct answer!)</span>
                            </>
                          ) : (
                            <>
                              <X className="h-5 w-5" />
                              <span>Not quite right.</span>
                            </>
                          )}
                        </div>
                        {currentActivity.type === 'wordArrangement' && !practiceCorrect && (
                          <div className="mt-1 text-xs text-cream-text">
                            Correct sequence:{' '}
                            <span className="font-mono font-bold">
                              {currentActivity.correctArrangement.join(' ')}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Bottom Action Bar */}
                    <div className="flex items-center justify-between border-t border-cream-border/60 pt-4">
                      <span className="text-xs text-cream-text2">
                        Score: {practiceScore} / {currentActivityIndex + (practiceChecked ? 1 : 0)}
                      </span>

                      {!practiceChecked ? (
                        <button
                          type="button"
                          onClick={handleCheckAnswer}
                          disabled={
                            ((currentActivity.type === 'multipleChoice' ||
                              currentActivity.type === 'listeningExercise' ||
                              currentActivity.type === 'wordMatching') &&
                              selectedOption === null) ||
                            (currentActivity.type === 'wordArrangement' &&
                              selectedTokens.length === 0) ||
                            (currentActivity.type === 'pronunciationPractice' &&
                              pronunciationScore === null)
                          }
                          className="brand-btn-primary px-5 py-2 text-xs disabled:opacity-40"
                        >
                          Check Answer
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleNextActivity}
                          className="brand-btn-primary inline-flex items-center gap-1.5 px-5 py-2 text-xs"
                        >
                          <span>
                            {currentActivityIndex < lessonActivities.length - 1
                              ? 'Next Exercise'
                              : 'Complete Lesson'}
                          </span>
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: LESSON COMPLETED */}
          {activeTab === 'completed' && (
            <div className="mx-auto max-w-md text-center py-8 space-y-6">
              <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-[24px] border-2 border-gold-400 bg-gold-100 text-gold-800 shadow-md">
                <Star className="h-10 w-10 fill-gold-500 text-gold-600" />
              </div>

              <div>
                <h3 className="font-display text-2xl font-bold text-cream-text">
                  Lesson Preview Complete!
                </h3>
                <p className="mt-1 text-sm text-cream-text2">
                  You tested through the flashcards and verified all {lessonActivities.length} interactive exercises.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 rounded-[20px] border border-cream-border bg-cream-surface p-4">
                <div>
                  <div className="text-[11px] font-extrabold uppercase tracking-wide text-cream-text2">
                    Exercises Passed
                  </div>
                  <div className="mt-1 font-display text-2xl font-bold text-forest-500">
                    {practiceScore} / {lessonActivities.length}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-extrabold uppercase tracking-wide text-cream-text2">
                    XP Rewarded
                  </div>
                  <div className="mt-1 font-display text-2xl font-bold text-gold-800">
                    +{earnedXp || lesson.xpReward} XP
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={restartAll}
                  className="brand-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restart Lesson Preview</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="brand-btn-primary px-5 py-2 text-xs"
                >
                  Close Preview
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between border-t border-cream-border/70 bg-cream-bg/40 px-6 py-3.5 text-xs text-cream-text2">
          <div className="flex items-center gap-2">
            <span>Pedagogical Recommendation:</span>
            <span className="font-semibold text-forest-500">
              Overview &amp; Flashcard warm-up active before exercise drills
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="brand-btn-secondary px-3.5 py-1.5 text-xs"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
