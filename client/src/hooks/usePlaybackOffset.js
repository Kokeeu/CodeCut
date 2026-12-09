import { useSyncExternalStore } from 'react';
import { getPlaybackClock, subscribePlaybackClock } from '../lib/playbackClock.js';

const serverSnapshot = { clipId: null, offset: 0 };

export default function usePlaybackOffset(clipId) {
  const clock = useSyncExternalStore(subscribePlaybackClock, getPlaybackClock, () => serverSnapshot);
  return clock.clipId === clipId ? clock.offset : 0;
}
