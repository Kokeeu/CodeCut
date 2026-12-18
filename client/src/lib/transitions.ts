export const XFADE_TYPES = [
  'fade',
  'fadeblack',
  'fadewhite',
  'wipeleft',
  'wiperight',
  'slideleft',
  'slideright',
  'circleopen',
  'circleclose',
] as const;

export type XfadeType = (typeof XFADE_TYPES)[number];

export interface TransitionSpec {
  type: string;
  durationSec: number;
}

export interface ClipTiming {
  id?: string;
  sourceStart?: unknown;
  sourceEnd?: unknown;
  speed?: unknown;
  [key: string]: unknown;
}

const XFADE_TYPE_SET = new Set<string>(XFADE_TYPES);

export function isXfadeType(type: unknown): boolean {
  return typeof type === 'string' && XFADE_TYPE_SET.has(type);
}

export function sanitizeTransition(transition?: { type?: unknown; durationSec?: unknown } | null): TransitionSpec {
  if (!transition || !transition.type || transition.type === 'none') {
    return { type: 'none', durationSec: 0 };
  }
  const type = isXfadeType(transition.type) ? (transition.type as string) : 'fade';
  const durationSec = Math.max(0, Number(transition.durationSec) || 0);
  return { type, durationSec };
}

export function clipOutputDuration(clip: ClipTiming | null | undefined): number {
  if (!clip) return 0;
  return Math.max(0, (Number(clip.sourceEnd) - Number(clip.sourceStart)) / (Number(clip.speed) || 1));
}

export function transitionDuration(
  transition: { type?: unknown; durationSec?: unknown } | null | undefined,
  clipA: ClipTiming,
  clipB: ClipTiming,
): number {
  const t = sanitizeTransition(transition);
  if (t.type === 'none') return 0;
  if (t.durationSec <= 0) return 0;
  const maxDur = Math.max(0, Math.min(clipOutputDuration(clipA), clipOutputDuration(clipB)) - 0.02);
  return Math.min(t.durationSec, maxDur);
}

export function resolveTransitionDurations(
  clips: ClipTiming[],
  transitions: ({ type?: unknown; durationSec?: unknown } | null | undefined)[] = [],
): number[] {
  const count = Math.max(0, (clips?.length || 0) - 1);
  if (count === 0) return [];
  const clipDurs = clips.map(clipOutputDuration);
  const durs = new Array<number>(count).fill(0);
  for (let i = 0; i < count; i += 1) {
    durs[i] = transitionDuration(transitions?.[i], clips[i], clips[i + 1]);
  }
  for (let pass = 0; pass < 2; pass += 1) {
    for (let c = 1; c < clips.length - 1; c += 1) {
      const sum = durs[c - 1] + durs[c];
      const budget = Math.max(0, clipDurs[c] - 0.04);
      if (sum > budget && sum > 0) {
        const factor = budget / sum;
        durs[c - 1] *= factor;
        durs[c] *= factor;
      }
    }
  }
  for (let i = 0; i < count; i += 1) {
    if (durs[i] < 0.04) durs[i] = 0;
  }
  return durs;
}

export function clipSelectSourceOffset(
  clips: ClipTiming[],
  transitions: ({ type?: unknown; durationSec?: unknown } | null | undefined)[],
  clipIndex: number,
): number {
  if (!clips || clipIndex <= 0 || clipIndex >= clips.length) return 0;
  const durs = resolveTransitionDurations(clips, transitions);
  const overlap = durs[clipIndex - 1] || 0;
  return overlap * (Number(clips[clipIndex].speed) || 1);
}

const SEAM_EPS = 1e-3;
const FRAME_SEC = 1 / 30;

export function clipAdvanceSourceOffset(
  clips: ClipTiming[],
  transitions: ({ type?: unknown; durationSec?: unknown } | null | undefined)[],
  clipIndex: number,
): number {
  const base = clipSelectSourceOffset(clips, transitions, clipIndex);
  // Un corte directo debe aprovechar el fotograma ya preparado en sourceStart.
  if (base === 0) return 0;
  const speed = Number(clips[clipIndex].speed) || 1;
  const sourceDur = Math.max(0, Number(clips[clipIndex].sourceEnd) - Number(clips[clipIndex].sourceStart));
  const extra = FRAME_SEC * speed;
  return Math.min(base + extra, Math.max(0, sourceDur - extra));
}

export function getPlaybackTiming(
  clips: ClipTiming[],
  transitions: ({ type?: unknown; durationSec?: unknown } | null | undefined)[] = [],
) {
  const starts: number[] = [];
  const durs = resolveTransitionDurations(clips, transitions);
  let cum = 0;
  for (let i = 0; i < clips.length; i++) {
    starts.push(cum);
    cum += clipOutputDuration(clips[i]);
    if (i < clips.length - 1) {
      cum -= durs[i] || 0;
    }
  }
  return { starts, transDurs: durs, total: cum };
}

export function getClipStarts(
  clips: ClipTiming[],
  transitions: ({ type?: unknown; durationSec?: unknown } | null | undefined)[] = [],
): number[] {
  return getPlaybackTiming(clips, transitions).starts;
}

export function getTotalDuration(
  clips: ClipTiming[],
  transitions: ({ type?: unknown; durationSec?: unknown } | null | undefined)[] = [],
): number {
  return getPlaybackTiming(clips, transitions).total;
}

export function getSnapPoints(
  clips: ClipTiming[],
  transitions: ({ type?: unknown; durationSec?: unknown } | null | undefined)[] = [],
): number[] {
  const { starts: points, total } = getPlaybackTiming(clips, transitions);
  if (!points.length || Math.abs(points[points.length - 1] - total) > 1e-4) {
    points.push(total);
  }
  return points;
}

export function globalTimeFromClipOffset(
  clips: ClipTiming[],
  transitions: ({ type?: unknown; durationSec?: unknown } | null | undefined)[],
  clipId: string | undefined,
  sourceOffset: number,
  timing = getPlaybackTiming(clips, transitions),
): number {
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx < 0) return 0;
  const speed = Number(clips[idx].speed) || 1;
  return timing.starts[idx] + Math.max(0, Number(sourceOffset) || 0) / speed;
}

export interface PlaybackIncoming {
  index: number;
  sourceOffset: number;
  outputOffset: number;
  progress: number;
  type: string;
  duration: number;
}

export interface PlaybackResolution {
  index: number;
  sourceOffset: number;
  outputOffset: number;
  incoming: PlaybackIncoming | null;
}

export function resolvePlayback(
  clips: ClipTiming[],
  transitions: ({ type?: unknown; durationSec?: unknown } | null | undefined)[],
  globalTime: number,
  timing = getPlaybackTiming(clips, transitions),
): PlaybackResolution {
  if (!clips.length) {
    return { index: -1, sourceOffset: 0, outputOffset: 0, incoming: null };
  }

  const { starts, transDurs, total } = timing;
  const g = Math.max(0, Math.min(Number(globalTime) || 0, Math.max(0, total - 1e-4)));

  for (let i = 0; i < clips.length; i++) {
    const start = starts[i];
    const dur = clipOutputDuration(clips[i]);
    const end = start + dur;
    const transDur = i < clips.length - 1 ? (transDurs[i] || 0) : 0;
    const overlapStart = end - transDur;
    const speed = Number(clips[i].speed) || 1;

    if (g < start) {
      return { index: i, sourceOffset: 0, outputOffset: 0, incoming: null };
    }

    const primaryEnd = i === clips.length - 1 ? end : end - SEAM_EPS;

    if (transDur > 0 && i < clips.length - 1 && g >= overlapStart && g < primaryEnd) {
      const next = clips[i + 1];
      const nextSpeed = Number(next.speed) || 1;
      return {
        index: i,
        sourceOffset: (g - start) * speed,
        outputOffset: g - start,
        incoming: {
          index: i + 1,
          sourceOffset: (g - starts[i + 1]) * nextSpeed,
          outputOffset: g - starts[i + 1],
          progress: (g - overlapStart) / transDur,
          type: sanitizeTransition(transitions[i]).type,
          duration: transDur,
        },
      };
    }

    if (g < overlapStart || (transDur <= 0 && g < primaryEnd) || i === clips.length - 1) {
      return {
        index: i,
        sourceOffset: Math.max(0, g - start) * speed,
        outputOffset: Math.max(0, g - start),
        incoming: null,
      };
    }
  }

  const last = clips.length - 1;
  const dur = clipOutputDuration(clips[last]);
  const speed = Number(clips[last].speed) || 1;
  return { index: last, sourceOffset: dur * speed, outputOffset: dur, incoming: null };
}

export interface PreviewTransitionStyles {
  incomingOnTop: boolean;
  outgoing: Record<string, number | string>;
  incoming: Record<string, number | string>;
  veil: { background: string; opacity: number } | null;
  audioOut: number;
  audioIn: number;
}

export function getPreviewTransitionStyles(type: string | undefined, progress: number): PreviewTransitionStyles {
  const p = Math.max(0, Math.min(1, Number(progress) || 0));
  switch (type) {
    case 'fadeblack':
      return {
        incomingOnTop: true,
        outgoing: { opacity: p < 0.5 ? 1 - p * 2 : 0 },
        incoming: { opacity: p < 0.5 ? 0 : (p - 0.5) * 2 },
        veil: { background: '#000', opacity: p < 0.5 ? p * 2 : (1 - p) * 2 },
        audioOut: 1 - p,
        audioIn: p,
      };
    case 'fadewhite':
      return {
        incomingOnTop: true,
        outgoing: { opacity: p < 0.5 ? 1 - p * 2 : 0 },
        incoming: { opacity: p < 0.5 ? 0 : (p - 0.5) * 2 },
        veil: { background: '#fff', opacity: p < 0.5 ? p * 2 : (1 - p) * 2 },
        audioOut: 1 - p,
        audioIn: p,
      };
    case 'wipeleft':
      return {
        incomingOnTop: true,
        outgoing: { opacity: 1 },
        incoming: { clipPath: `inset(0 0 0 ${(1 - p) * 100}%)` },
        veil: null,
        audioOut: 1 - p,
        audioIn: p,
      };
    case 'wiperight':
      return {
        incomingOnTop: true,
        outgoing: { opacity: 1 },
        incoming: { clipPath: `inset(0 ${(1 - p) * 100}% 0 0)` },
        veil: null,
        audioOut: 1 - p,
        audioIn: p,
      };
    case 'slideleft':
      return {
        incomingOnTop: true,
        outgoing: { transform: `translateX(${-p * 100}%)` },
        incoming: { transform: `translateX(${(1 - p) * 100}%)` },
        veil: null,
        audioOut: 1 - p,
        audioIn: p,
      };
    case 'slideright':
      return {
        incomingOnTop: true,
        outgoing: { transform: `translateX(${p * 100}%)` },
        incoming: { transform: `translateX(${-(1 - p) * 100}%)` },
        veil: null,
        audioOut: 1 - p,
        audioIn: p,
      };
    case 'circleopen':
      return {
        incomingOnTop: true,
        outgoing: { opacity: 1 },
        incoming: { clipPath: `circle(${Math.max(0, p) * 80}% at 50% 50%)` },
        veil: null,
        audioOut: 1 - p,
        audioIn: p,
      };
    case 'circleclose':
      return {
        incomingOnTop: false,
        outgoing: { clipPath: `circle(${Math.max(0, 1 - p) * 80}% at 50% 50%)` },
        incoming: { opacity: 1 },
        veil: null,
        audioOut: 1 - p,
        audioIn: p,
      };
    case 'fade':
    default:
      return {
        incomingOnTop: true,
        outgoing: { opacity: 1 - p },
        incoming: { opacity: p },
        veil: null,
        audioOut: 1 - p,
        audioIn: p,
      };
  }
}
