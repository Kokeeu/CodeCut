let clock = { clipId: null, offset: 0 };
const listeners = new Set();

export function setPlaybackClock(clipId, offset) {
  const safeOffset = Math.max(0, Number(offset) || 0);
  if (clock.clipId === clipId && clock.offset === safeOffset) return;
  clock = { clipId: clipId || null, offset: safeOffset };
  listeners.forEach((listener) => listener());
}

export function getPlaybackClock() {
  return clock;
}

export function subscribePlaybackClock(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
