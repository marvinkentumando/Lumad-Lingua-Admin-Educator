import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import type { LearningActivity } from '../types/lumad';
import { useAudioPlayback } from '../lib/useAudioPlayback';
import { useFocusTrap } from '../lib/useFocusTrap';

interface ActivityPreviewModalProps {
  activity: LearningActivity | null;
  lessonTitle?: string;
  unitNumber?: number;
  onClose: () => void;
}

export function ActivityPreviewModal({
  activity,
  lessonTitle,
  unitNumber,
  onClose,
}: ActivityPreviewModalProps) {
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [arrangedTokens, setArrangedTokens] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const { playingId, playAudio, stopAudio } = useAudioPlayback();
  const audioPlaying = Boolean(activity && playingId === `preview_${activity.activityId}`);

  useFocusTrap({
    open: Boolean(activity),
    containerRef: modalRef,
    onEscape: onClose,
  });

  // Initialize interactive tokens if word arrangement
  const availableTokens = useMemo(() => {
    if (!activity || activity.type !== 'wordArrangement') return [];
    const tokens = [...activity.correctArrangement];
    return tokens.sort(() => 0.5 - Math.random());
  }, [activity]);

  const [poolTokens, setPoolTokens] = useState<string[]>([]);

  useEffect(() => {
    stopAudio();
    if (activity?.type === 'wordArrangement') {
      setPoolTokens(availableTokens);
      setArrangedTokens([]);
    } else {
      setSelectedOption(null);
    }
    setSubmitted(false);
  }, [activity, availableTokens, stopAudio]);

  if (!activity) return null;

  const isMultipleChoice =
    activity.type === 'multipleChoice' ||
    activity.type === 'listeningExercise' ||
    activity.type === 'wordMatching';

  const handlePlayAudio = () => {
    playAudio(
      activity.audioAssetPath,
      activity.targetMansaka || activity.questionText,
      `preview_${activity.activityId}`
    );
  };

  const handleAddToken = (token: string, idx: number) => {
    if (submitted) return;
    setArrangedTokens((prev) => [...prev, token]);
    setPoolTokens((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleRemoveToken = (token: string, idx: number) => {
    if (submitted) return;
    setArrangedTokens((prev) => prev.filter((_, i) => i !== idx));
    setPoolTokens((prev) => [...prev, token]);
  };

  const handleReset = () => {
    setSelectedOption(null);
    setSubmitted(false);
    if (activity.type === 'wordArrangement') {
      setPoolTokens(availableTokens);
      setArrangedTokens([]);
    }
  };

  const isArrangementCorrect =
    arrangedTokens.length === activity.correctArrangement.length &&
    arrangedTokens.every((t, i) => t === activity.correctArrangement[i]);

  const isChoiceCorrect = selectedOption === activity.correctOptionIndex;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-forest-900/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="brand-modal relative w-full max-w-lg border border-gold-400/40 bg-cream-surface p-6 shadow-2xl outline-none"
      >
        <div className="flex items-start justify-between gap-4 border-b border-cream-border pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-forest-600">
              <span className="capitalize">{activity.type.replace(/([A-Z])/g, ' $1')}</span>
              {unitNumber !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Unit {unitNumber}</span>
                </>
              )}
              {lessonTitle && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[200px]">{lessonTitle}</span>
                </>
              )}
            </div>
            <h2 id="preview-modal-title" className="font-display text-lg font-bold text-cream-text mt-1">
              Interactive Activity Preview
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[10px] p-1.5 text-cream-text2 hover:bg-gold-50 hover:text-cream-text"
            aria-label="Close activity preview"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="rounded-[16px] border border-cream-border bg-cream-tint/30 p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-cream-text2 mb-1.5">
              <span>Question Prompt</span>
              <span className="font-mono font-bold text-gold-800 dark:text-gold-400 tabular-nums">+{activity.xpReward} XP</span>
            </div>
            <p className="font-display text-base font-bold text-cream-text">
              {activity.questionText}
            </p>

            {activity.targetMansaka && (
              <div className="mt-2.5 inline-flex items-center gap-2 rounded-[10px] border border-gold-400/60 bg-gold-500/15 px-3 py-1.5 text-xs font-bold text-gold-900 dark:text-gold-200">
                <span className="text-gold-800 dark:text-gold-400">Target:</span>
                <span className="text-sm font-extrabold text-cream-text">{activity.targetMansaka}</span>
              </div>
            )}

            {activity.audioAssetPath && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={handlePlayAudio}
                  className="brand-btn-secondary inline-flex items-center gap-2 px-3 py-1.5 text-xs font-bold"
                >
                  <Volume2 className={`h-4 w-4 text-forest-600 dark:text-gold-400 ${audioPlaying ? 'animate-bounce' : ''}`} aria-hidden="true" />
                  <span>{audioPlaying ? 'Stop Audio' : 'Listen to Audio'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Multiple Choice / Listening Options */}
          {isMultipleChoice && (
            <div className="space-y-2">
              <span className="text-xs font-bold text-cream-text2">Select an answer:</span>
              <div className="grid grid-cols-1 gap-2">
                {activity.options.map((option, idx) => {
                  const isSelected = selectedOption === idx;
                  const isCorrect = idx === activity.correctOptionIndex;
                  let btnStyle = 'border-cream-border bg-cream-surface text-cream-text hover:bg-gold-50';
                  if (submitted) {
                    if (isCorrect) {
                      btnStyle = 'border-semantic-green bg-semantic-green/10 text-semantic-green-dark font-bold';
                    } else if (isSelected) {
                      btnStyle = 'border-semantic-red bg-semantic-red/10 text-semantic-red-dark font-bold';
                    }
                  } else if (isSelected) {
                    btnStyle = 'border-gold-500 bg-gold-500/15 text-gold-900 dark:text-gold-200 font-bold';
                  }

                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => !submitted && setSelectedOption(idx)}
                      className={`flex items-center justify-between rounded-[14px] border p-3.5 text-left text-sm transition-colors ${btnStyle}`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="font-mono text-xs text-cream-text3">{idx + 1}.</span>
                        <span>{option}</span>
                      </span>
                      {submitted && isCorrect && <CheckCircle2 className="h-4 w-4 text-semantic-green-dark" aria-hidden="true" />}
                      {submitted && isSelected && !isCorrect && <XCircle className="h-4 w-4 text-semantic-red-dark" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Word Arrangement */}
          {activity.type === 'wordArrangement' && (
            <div className="space-y-3">
              <div>
                <span className="text-xs font-bold text-cream-text2">Construct the phrase:</span>
                <div className="mt-1.5 min-h-[50px] flex flex-wrap items-center gap-2 rounded-[14px] border-2 border-dashed border-cream-border p-2.5 bg-cream-surface">
                  {arrangedTokens.length === 0 ? (
                    <span className="text-xs text-cream-text3 italic">Tap words below to arrange</span>
                  ) : (
                    arrangedTokens.map((t, idx) => (
                      <button
                        key={`${t}-${idx}`}
                        type="button"
                        onClick={() => handleRemoveToken(t, idx)}
                        className="select-none rounded-[10px] bg-forest-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs dark:bg-gold-500 dark:text-forest-900"
                      >
                        {t}
                      </button>
                    ))
                  )}
                </div>
              </div>

              <div>
                <span className="text-xs font-bold text-cream-text2">Word Pool:</span>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {poolTokens.map((t, idx) => (
                    <button
                      key={`${t}-${idx}`}
                      type="button"
                      onClick={() => handleAddToken(t, idx)}
                      className="select-none rounded-[10px] border border-cream-border bg-cream-surface px-3 py-1.5 text-xs font-bold text-cream-text hover:bg-gold-50 shadow-xs"
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Pronunciation Practice */}
          {activity.type === 'pronunciationPractice' && (
            <div className="rounded-[14px] border border-gold-300/60 bg-gold-50/60 p-4 text-center">
              <Sparkles className="mx-auto h-6 w-6 text-gold-600" />
              <p className="mt-1.5 font-display text-sm font-bold text-cream-text">
                Learner Pronunciation Target
              </p>
              <p className="text-xs text-cream-text2 mt-1">
                Learner records their voice and evaluates Mansaka phonetics against reference audio.
              </p>
            </div>
          )}

          {/* Feedback Display */}
          {submitted && (
            <div
              className={`flex items-center gap-2 rounded-[14px] p-3 text-xs font-bold ${
                (isMultipleChoice && isChoiceCorrect) ||
                (activity.type === 'wordArrangement' && isArrangementCorrect)
                  ? 'border border-semantic-green/35 bg-semantic-green/10 text-semantic-green-dark'
                  : 'border border-semantic-red/35 bg-semantic-red/10 text-semantic-red-dark'
              }`}
            >
              {(isMultipleChoice && isChoiceCorrect) ||
              (activity.type === 'wordArrangement' && isArrangementCorrect) ? (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Correct! All answers match the curriculum specification.</span>
                </>
              ) : (
                <>
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>Incorrect. Check the required target answer and try again.</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer Controls */}
        <div className="mt-6 flex items-center justify-between border-t border-cream-border pt-4">
          <button
            type="button"
            onClick={handleReset}
            className="brand-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
          >
            <RotateCcw className="h-3.5 w-3.5 text-cream-text2" />
            <span>Reset Test</span>
          </button>

          <div className="flex items-center gap-2">
            {!submitted && (isMultipleChoice || activity.type === 'wordArrangement') && (
              <button
                type="button"
                onClick={() => setSubmitted(true)}
                disabled={
                  (isMultipleChoice && selectedOption === null) ||
                  (activity.type === 'wordArrangement' && arrangedTokens.length === 0)
                }
                className="brand-btn-primary px-4 py-2 text-xs font-bold disabled:opacity-40"
              >
                Check Answer
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="brand-btn-secondary px-3.5 py-2 text-xs font-bold"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
