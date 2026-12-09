import { memo } from 'react';
import usePlaybackGlobalTime from '../hooks/usePlaybackGlobalTime.js';

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0';
  const minutes = Math.floor(seconds / 60);
  const wholeSeconds = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${minutes.toString().padStart(2, '0')}:${wholeSeconds.toString().padStart(2, '0')}.${tenths}`;
}

export default memo(function PlaybackTime({ clips, transitions, totalDuration }) {
  const currentOffset = usePlaybackGlobalTime(clips, transitions);
  return (
    <div className="hidden sm:flex items-baseline gap-1.5 font-mono tabular-nums whitespace-nowrap ml-1">
      <span className="text-[12px] font-semibold text-signal">{formatTime(currentOffset)}</span>
      <span className="text-[9px] text-neutral-700">/</span>
      <span className="text-[10px] text-neutral-500">{formatTime(totalDuration)}</span>
    </div>
  );
});
