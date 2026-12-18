import { audioClipTimelineDuration, MIN_AUDIO_CLIP_DURATION, type AudioTrackClip } from './audioTracks.ts';
import { getClipStarts, clipOutputDuration, type TransitionSpec } from './transitions.ts';
import type { ProjectClip } from './projectDocument.ts';

export const TRACK_NAMES = { video: 'Video', text: 'Textos', image: 'Imágenes', audio: 'Audio' } as const;
export type TrackKind = keyof typeof TRACK_NAMES;
export const TRACK_KINDS = Object.keys(TRACK_NAMES) as TrackKind[];
export type TrackMode = 'open' | 'folded' | 'hidden';
export interface TimelinePrefs {
  magnet: boolean;
  locked: TrackKind[];
  modes: Record<TrackKind, TrackMode>;
  marks: number[];
  beats: number[];
}

export const EMPTY_TIMELINE_PREFS: TimelinePrefs = {
  magnet: true, locked: [], modes: { video: 'open', audio: 'open', text: 'open', image: 'open' },
  marks: [], beats: [],
};

export const MAX_MARKS = 4096;

export function sortedTimes(values: number[]) {
  return [...new Set(values.filter((t) => Number.isFinite(t) && t >= 0).map((t) => Math.round(t * 1000) / 1000))]
    .sort((a, b) => a - b);
}

export function sanitizeTimelinePrefs(prefs: Partial<TimelinePrefs>): TimelinePrefs {
  const modes = { ...EMPTY_TIMELINE_PREFS.modes };
  for (const key of TRACK_KINDS) {
    const mode = prefs.modes?.[key];
    if (mode === 'hidden' || mode === 'folded') modes[key] = mode;
  }
  return {
    modes, magnet: prefs.magnet !== false,
    locked: TRACK_KINDS.filter((key) => Array.isArray(prefs.locked) && prefs.locked.includes(key)),
    marks: Array.isArray(prefs.marks) ? sortedTimes(prefs.marks).slice(0, MAX_MARKS) : [],
    beats: Array.isArray(prefs.beats) ? sortedTimes(prefs.beats).slice(0, MAX_MARKS) : [],
  };
}

export function nearestTime(times: number[], time: number, radius: number): number | undefined {
  let left = 0;
  let right = times.length;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (times[mid] < time) left = mid + 1;
    else right = mid;
  }
  const before = times[left - 1] ?? -Infinity;
  const after = times[left] ?? Infinity;
  const best = time - before < after - time ? before : after;
  return Math.abs(best - time) <= radius ? best : undefined;
}

export function editPoints(clips: ProjectClip[], transitions: TransitionSpec[], audio: AudioTrackClip[], marks: number[]) {
  const starts = getClipStarts(clips, transitions);
  const points = [...marks, ...starts];
  clips.forEach((clip, index) => {
    const start = starts[index];
    const speed = clip.speed || 1;
    points.push(start + clipOutputDuration(clip));
    for (const item of [...(clip.texts ?? []), ...(clip.imageLayers ?? [])]) {
      if (item.hidden) continue;
      if (item.startOffset != null) points.push(start + item.startOffset / speed);
      if (item.endOffset != null) points.push(start + item.endOffset / speed);
    }
  });
  for (const item of audio) points.push(item.timelineStart, item.timelineStart + item.sourceEnd - item.sourceStart);
  return sortedTimes(points);
}

export type AudioRange = Pick<AudioTrackClip, 'timelineStart' | 'sourceStart' | 'sourceEnd'>;

export function trimTimelineAudio(clip: AudioRange, edge: 'start' | 'end', delta: number, total: number, fileDuration: number): AudioRange {
  const { timelineStart, sourceStart, sourceEnd } = clip;
  const visible = Math.max(0, Math.min(sourceEnd - sourceStart, total - timelineStart));
  const minimum = Math.min(visible, MIN_AUDIO_CLIP_DURATION);
  if (edge === 'start') {
    const change = Math.max(-timelineStart, -sourceStart, Math.min(delta, visible - minimum));
    return { timelineStart: timelineStart + change, sourceStart: sourceStart + change, sourceEnd };
  }
  const end = Math.min(fileDuration, sourceStart + total - timelineStart, sourceStart + visible + delta);
  return { timelineStart, sourceStart, sourceEnd: Math.max(sourceStart + minimum, end) };
}

export function audioRows(track: AudioTrackClip[], total: number, scale: number) {
  const ends: number[] = [];
  const items = [...track].sort((a, b) => a.timelineStart - b.timelineStart).flatMap((clip) => {
    const duration = audioClipTimelineDuration(clip, total);
    if (duration <= 0) return [];
    const left = clip.timelineStart * scale;
    const width = Math.max(2, duration * scale);
    const free = ends.findIndex((end) => end <= left + 0.001);
    const row = free < 0 ? ends.length : free;
    ends[row] = left + width;
    return [{ clip, duration, left, width, row }];
  });
  return { items, count: ends.length };
}

export interface RhythmSource {
  start: number;
  end: number;
  speed: number;
  position: number;
  loop: boolean;
}

// Detecta ataques con respecto al nivel local, sin asumir un tempo fijo.
export function detectRhythm(peaks: number[], duration: number, source: RhythmSource, total: number): number[] {
  if (duration <= 0 || peaks.length < 8 || source.end <= source.start || source.speed <= 0) return [];
  const step = duration / peaks.length;
  const first = Math.max(0, Math.floor(source.start / step));
  const last = Math.min(peaks.length, Math.ceil(source.end / step));
  const attacks: number[] = [];
  let baseline = 0;
  for (let i = first; i < last; i++) {
    const value = Math.max(0, peaks[i] - (peaks[i - 1] ?? 0));
    attacks.push(value);
    baseline += value;
  }
  baseline /= Math.max(1, attacks.length);
  const windowSize = Math.max(2, Math.round(0.35 / step));
  const hits: number[] = [];
  let strength = 0;
  for (let i = 0; i < attacks.length; i++) {
    const value = attacks[i];
    if (value <= Math.max(0.008, baseline * 1.4, attacks[i - 1] ?? 0) || value < (attacks[i + 1] ?? 0)) continue;
    const local = attacks.slice(Math.max(0, i - windowSize), i + windowSize + 1);
    if (value < local.reduce((sum, v) => sum + v, 0) * 1.6 / local.length) continue;
    const time = Math.max(0, ((first + i) * step - source.start) / source.speed);
    if (time - (hits[hits.length - 1] ?? -Infinity) < 0.2) {
      if (value > strength) hits[hits.length - 1] = time;
      else continue;
    } else hits.push(time);
    strength = value;
  }
  const period = (source.end - source.start) / source.speed;
  const result: number[] = [];
  if (!hits.length) return result;
  for (let at = source.position; at < total; at += period) {
    for (const hit of hits) {
      if (at + hit >= total || result.length >= MAX_MARKS) return sortedTimes(result);
      result.push(at + hit);
    }
    if (!source.loop) break;
  }
  return sortedTimes(result);
}
