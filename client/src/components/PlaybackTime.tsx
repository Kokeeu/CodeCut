import { memo } from 'react';
import usePlaybackGlobalTime from '../hooks/usePlaybackGlobalTime.ts';
import type { ClipTiming, TransitionSpec } from '../lib/transitions.ts';

export interface PlaybackTimeProps {
  clips: ClipTiming[];
  transitions?: TransitionSpec[];
  totalDuration: number;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0';
  const minutes = Math.floor(seconds / 60);
  const wholeSeconds = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${minutes.toString().padStart(2, '0')}:${wholeSeconds.toString().padStart(2, '0')}.${tenths}`;
}

export default memo(function PlaybackTime({ clips, transitions, totalDuration }: PlaybackTimeProps) {
  const currentOffset = usePlaybackGlobalTime(clips, transitions);
  return (
    <div className="flex items-baseline gap-1 sm:gap-1.5 font-mono tabular-nums whitespace-nowrap ml-1">
      <span className="text-[11px] sm:text-[12px] font-semibold text-signal">{formatTime(currentOffset)}</span>
      <span className="hidden sm:inline text-[10px] text-ink-subtle">/</span>
      <span className="hidden sm:inline text-[10px] text-ink-muted">{formatTime(totalDuration)}</span>
    </div>
  );
});
