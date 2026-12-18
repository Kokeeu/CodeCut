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
    <div role="timer" aria-label="Tiempo actual y duración total" className="flex items-baseline gap-0.5 min-[360px]:gap-1 md:ml-1 font-mono text-[11px] min-[360px]:text-xs tabular-nums whitespace-nowrap overflow-hidden">
      <span className="font-semibold text-signal">{formatTime(currentOffset)}</span>
      <span className="text-ink-subtle">/</span>
      <span className="text-ink-muted md:text-[11px]">{formatTime(totalDuration)}</span>
    </div>
  );
});
