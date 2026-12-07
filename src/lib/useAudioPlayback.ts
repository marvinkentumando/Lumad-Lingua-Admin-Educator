import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveSupabaseAudioUrl } from './supabaseStorage';

export interface UseAudioPlaybackReturn {
  playingId: string | null;
  playAudio: (audioPath: string | undefined | null, fallbackText: string, itemKey: string) => void;
  stopAudio: () => void;
}

/**
 * Shared HTML5 <audio> + Web Speech API fallback player hook.
 * Ensures single-stream playback, automatic cleanup on unmount, and consistent behavior.
 */
export function useAudioPlayback(onMissingAudio?: (fallbackText: string) => void): UseAudioPlaybackReturn {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setPlayingId(null);
  }, []);

  useEffect(() => stopAudio, [stopAudio]);

  const speakFallback = useCallback(
    (text: string, itemKey: string) => {
      const clean = text.trim();
      if (!clean) {
        setPlayingId(null);
        return;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.rate = 0.88;
        utterance.onend = () => setPlayingId((prev) => (prev === itemKey ? null : prev));
        utterance.onerror = () => setPlayingId((prev) => (prev === itemKey ? null : prev));
        setPlayingId(itemKey);
        window.speechSynthesis.speak(utterance);
        return;
      }
      onMissingAudio?.(clean);
      setPlayingId(null);
    },
    [onMissingAudio]
  );

  const playAudio = useCallback(
    (audioPath: string | undefined | null, fallbackText: string, itemKey: string) => {
      if (playingId === itemKey) {
        stopAudio();
        return;
      }
      stopAudio();

      const resolved = audioPath ? resolveSupabaseAudioUrl(audioPath) : '';
      if (resolved) {
        const audio = new Audio(resolved);
        audioRef.current = audio;
        setPlayingId(itemKey);
        audio.onended = () => {
          setPlayingId((prev) => (prev === itemKey ? null : prev));
          if (audioRef.current === audio) audioRef.current = null;
        };
        audio.onerror = () => {
          if (audioRef.current === audio) audioRef.current = null;
          speakFallback(fallbackText, itemKey);
        };
        void audio.play().catch(() => {
          if (audioRef.current === audio) audioRef.current = null;
          speakFallback(fallbackText, itemKey);
        });
        return;
      }

      speakFallback(fallbackText, itemKey);
    },
    [playingId, speakFallback, stopAudio]
  );

  return { playingId, playAudio, stopAudio };
}
