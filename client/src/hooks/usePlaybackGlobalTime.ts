import { useMemo, useSyncExternalStore } from 'react';
import {
  getPlaybackClock,
  subscribePlaybackClock,
  type PlaybackClockState,
} from '../lib/playbackClock.ts';
import {
  getPlaybackTiming,
  globalTimeFromClipOffset,
  type ClipTiming,
  type TransitionSpec,
} from '../lib/transitions.ts';

const serverClock: PlaybackClockState = { clipId: null, offset: 0 };

export function usePlaybackClockSnapshot(): PlaybackClockState {
  return useSyncExternalStore(subscribePlaybackClock, getPlaybackClock, () => serverClock);
}

export default function usePlaybackGlobalTime(
  clips: ClipTiming[],
  transitions?: TransitionSpec[],
): number {
  const clock = usePlaybackClockSnapshot();
  const timing = useMemo(() => getPlaybackTiming(clips, transitions), [clips, transitions]);
  if (!clock.clipId) return 0;
  return globalTimeFromClipOffset(clips, transitions || [], clock.clipId, clock.offset, timing);
}
