export interface PlaybackClockState {
  clipId: string | null;
  offset: number;
}

export type PlaybackClockListener = () => void;

let clock: PlaybackClockState = { clipId: null, offset: 0 };
const listeners = new Set<PlaybackClockListener>();

export function setPlaybackClock(clipId: string | null | undefined, offset: number): void {
  const safeOffset = Math.max(0, Number(offset) || 0);
  const normalizedClipId = clipId || null;
  if (clock.clipId === normalizedClipId && clock.offset === safeOffset) return;
  clock = { clipId: normalizedClipId, offset: safeOffset };
  listeners.forEach((listener) => listener());
}

export function getPlaybackClock(): PlaybackClockState {
  return clock;
}

export function subscribePlaybackClock(listener: PlaybackClockListener): () => boolean {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
