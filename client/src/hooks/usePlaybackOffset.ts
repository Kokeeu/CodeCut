import { useSyncExternalStore } from 'react';
import {
  getPlaybackClock,
  subscribePlaybackClock,
  type PlaybackClockState,
} from '../lib/playbackClock.ts';

const serverSnapshot: PlaybackClockState = { clipId: null, offset: 0 };

export default function usePlaybackOffset(clipId: string | null | undefined): number {
  const clock = useSyncExternalStore(subscribePlaybackClock, getPlaybackClock, () => serverSnapshot);
  return clock.clipId === clipId ? clock.offset : 0;
}
