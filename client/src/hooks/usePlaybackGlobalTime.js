import { useSyncExternalStore } from 'react';
import { getPlaybackClock, subscribePlaybackClock } from '../lib/playbackClock.js';
import { globalTimeFromClipOffset } from '../lib/transitions.js';

const serverClock = { clipId: null, offset: 0 };

export function usePlaybackClockSnapshot() {
  return useSyncExternalStore(subscribePlaybackClock, getPlaybackClock, () => serverClock);
}

export default function usePlaybackGlobalTime(clips, transitions) {
  const clock = usePlaybackClockSnapshot();
  if (!clock.clipId) return 0;
  return globalTimeFromClipOffset(clips, transitions || [], clock.clipId, clock.offset);
}
