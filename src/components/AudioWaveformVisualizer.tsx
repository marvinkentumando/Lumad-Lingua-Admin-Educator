import { useMemo } from 'react';
import { formatAudioDuration } from '../lib/audioHelpers';

interface AudioWaveformVisualizerProps {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  onSeek?: (time: number) => void;
  barCount?: number;
}

export function AudioWaveformVisualizer({
  isPlaying,
  currentTime,
  duration,
  onSeek,
  barCount = 28,
}: AudioWaveformVisualizerProps) {
  // Pre-generate pseudo-random normalized bar heights based on index to resemble natural voice formant peaks
  const barHeights = useMemo(() => {
    return Array.from({ length: barCount }, (_, i) => {
      const x = (i / (barCount - 1)) * Math.PI;
      const base = Math.sin(x) * 0.7 + 0.3;
      const variation = Math.sin(i * 1.8) * 0.2 + Math.cos(i * 3.1) * 0.15;
      return Math.max(0.2, Math.min(1, base + variation));
    });
  }, [barCount]);

  const progress = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
  const activeBarIndex = Math.floor(progress * barCount);

  const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onSeek || duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, clickX / rect.width));
    onSeek(ratio * duration);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!onSeek || duration <= 0) return;
    const step = Math.max(0.5, duration * 0.05);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSeek(Math.min(duration, currentTime + step));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSeek(Math.max(0, currentTime - step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSeek(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSeek(duration);
    }
  };

  return (
    <div className="flex flex-col gap-1.5 w-full max-w-md py-1">
      <div
        onClick={handleContainerClick}
        onKeyDown={handleKeyDown}
        className="group relative flex h-10 items-end gap-1 px-2.5 py-1.5 rounded-[12px] border border-cream-border bg-cream-tint/40 dark:bg-forest-900/60 cursor-pointer select-none transition-colors hover:border-gold-400/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500"
        role="progressbar"
        aria-label="Audio playback progress — use Left/Right arrows, Home, or End keys to seek"
        aria-valuenow={Math.round(progress * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        tabIndex={0}
      >
        {barHeights.map((h, idx) => {
          const isPassed = idx <= activeBarIndex;
          const isCurrent = idx === activeBarIndex && isPlaying;
          const heightPct = Math.round(h * 100);

          return (
            <div
              key={idx}
              style={{
                height: isCurrent ? `${Math.max(20, Math.min(100, heightPct * 1.2))}%` : `${heightPct}%`,
                transition: 'height 150ms ease, background-color 150ms ease',
              }}
              className={`flex-1 min-w-[2px] rounded-full transition-colors ${
                isPassed
                  ? isPlaying
                    ? 'bg-gold-500 animate-pulse shadow-[0_0_8px_rgba(255,194,0,0.6)]'
                    : 'bg-gold-600 dark:bg-gold-400'
                  : 'bg-forest-300/30 dark:bg-forest-600/40'
              }`}
            />
          );
        })}
      </div>

      <div className="flex items-center justify-between text-[10px] font-mono font-semibold px-1 tabular-nums">
        <span className="font-bold text-gold-800 dark:text-gold-400">{formatAudioDuration(currentTime)}</span>
        <span className="text-cream-text2">{formatAudioDuration(duration)}</span>
      </div>
    </div>
  );
}
