import { resolvePlayback, resolveTransitionDurations, clipOutputDuration, type TransitionSpec } from './transitions.ts';
import type { ProjectClip } from './projectDocument.ts';

export const MAX_AUDIO_TRACK_CLIPS = 20;
export const DEFAULT_DUCKING_AMOUNT = 0.25;
export const MIN_AUDIO_CLIP_DURATION = 0.1;

export interface AudioTrackClip {
  id: string;
  fileId: string;
  timelineStart: number;
  sourceStart: number;
  sourceEnd: number;
  volume: number;
  mute: boolean;
  fadeIn: number;
  fadeOut: number;
  loopEnabled: boolean;
  duckingEnabled: boolean;
  duckingAmount: number;
}

export interface TimelineInterval {
  start: number;
  end: number;
}

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function sanitizeAudioTrackClip(
  raw: Partial<AudioTrackClip> | null | undefined,
  fallbackId: string,
): AudioTrackClip | null {
  if (!raw || typeof raw !== 'object') return null;
  const fileId = typeof raw.fileId === 'string' && raw.fileId.trim() ? raw.fileId.trim() : '';
  if (!fileId) return null;
  const sourceStart = clampFinite(raw.sourceStart, 0, 86_400, 0);
  const sourceEnd = clampFinite(raw.sourceEnd, sourceStart + MIN_AUDIO_CLIP_DURATION, 86_400, sourceStart + MIN_AUDIO_CLIP_DURATION);
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : fallbackId,
    fileId,
    timelineStart: Number(clampFinite(raw.timelineStart, 0, 86_400, 0).toFixed(3)),
    sourceStart: Number(sourceStart.toFixed(3)),
    sourceEnd: Number(sourceEnd.toFixed(3)),
    volume: Number(clampFinite(raw.volume, 0, 2, 1).toFixed(3)),
    mute: Boolean(raw.mute),
    fadeIn: Number(clampFinite(raw.fadeIn, 0, 30, 0).toFixed(2)),
    fadeOut: Number(clampFinite(raw.fadeOut, 0, 30, 0).toFixed(2)),
    loopEnabled: Boolean(raw.loopEnabled),
    duckingEnabled: Boolean(raw.duckingEnabled),
    duckingAmount: Number(clampFinite(raw.duckingAmount, 0.05, 1, DEFAULT_DUCKING_AMOUNT).toFixed(3)),
  };
}

export function normalizeAudioTrack(raw: unknown, idPrefix = 'aud'): AudioTrackClip[] {
  if (!Array.isArray(raw)) return [];
  const result: AudioTrackClip[] = [];
  for (let i = 0; i < raw.length && result.length < MAX_AUDIO_TRACK_CLIPS; i += 1) {
    const sanitized = sanitizeAudioTrackClip(raw[i] as Partial<AudioTrackClip>, `${idPrefix}-${i + 1}`);
    if (sanitized) result.push(sanitized);
  }
  return result;
}

export function audioClipSourceDuration(clip: Pick<AudioTrackClip, 'sourceStart' | 'sourceEnd'>): number {
  return Math.max(0, (clip.sourceEnd || 0) - (clip.sourceStart || 0));
}

export function audioClipTimelineDuration(
  clip: AudioTrackClip,
  totalTimelineDuration: number,
): number {
  const srcDur = audioClipSourceDuration(clip);
  if (srcDur <= 0) return 0;
  const remaining = Math.max(0, totalTimelineDuration - Math.max(0, clip.timelineStart));
  if (remaining <= 0) return 0;
  return clip.loopEnabled ? remaining : Math.min(srcDur, remaining);
}

/**
 * Intervalos en tiempo global donde la pista de video principal tiene audio activo.
 * Coincide 1:1 con `compute_timeline_audible_intervals` en `crates/codecut-core/src/pipeline/audio_graph.rs`.
 */
export function computeTimelineAudibleIntervals(
  clips: ProjectClip[],
  transitions: TransitionSpec[],
): TimelineInterval[] {
  if (!clips.length) return [];
  const transDurs = resolveTransitionDurations(clips, transitions);
  const raw: TimelineInterval[] = [];
  let cursor = 0;

  for (let i = 0; i < clips.length; i += 1) {
    const clip = clips[i];
    const dur = clipOutputDuration(clip);
    const start = Math.max(0, cursor);
    const end = Math.max(start, start + dur);
    const vol = Number(clip.audio?.volume ?? 1);
    const hasAudioStream = (clip as { hasAudio?: boolean }).hasAudio !== false;
    if (hasAudioStream && !clip.audio?.mute && vol > 0.005 && dur > 0.02) {
      raw.push({ start, end });
    }
    const overlap = i < transDurs.length ? (transDurs[i] || 0) : 0;
    cursor = Math.max(0, end - overlap);
  }

  const merged: TimelineInterval[] = [];
  for (const item of raw) {
    const last = merged[merged.length - 1];
    if (last && last.end + 0.02 >= item.start) {
      last.end = Math.max(last.end, item.end);
    } else {
      merged.push({ ...item });
    }
  }
  return merged;
}

export function isTimeInsideIntervals(timeSec: number, intervals: TimelineInterval[]): boolean {
  for (const item of intervals) {
    if (timeSec >= item.start && timeSec <= item.end) return true;
  }
  return false;
}

export interface AudioClipPlaybackSample {
  active: boolean;
  sourceTime: number;
  gain: number;
}

export function sampleAudioClipPlayback(
  clip: AudioTrackClip,
  globalTime: number,
  totalTimelineDuration: number,
  audibleIntervals: TimelineInterval[],
): AudioClipPlaybackSample {
  if (clip.mute) {
    return { active: false, sourceTime: clip.sourceStart, gain: 0 };
  }
  const srcDur = audioClipSourceDuration(clip);
  if (srcDur <= 0.02) {
    return { active: false, sourceTime: clip.sourceStart, gain: 0 };
  }
  const effectiveDur = audioClipTimelineDuration(clip, totalTimelineDuration);
  if (effectiveDur <= 0.02) {
    return { active: false, sourceTime: clip.sourceStart, gain: 0 };
  }
  const relTime = globalTime - clip.timelineStart;
  if (relTime < -0.001 || relTime >= effectiveDur - 0.005) {
    return { active: false, sourceTime: clip.sourceStart, gain: 0 };
  }
  const safeRel = Math.max(0, relTime);
  const loopOffset = clip.loopEnabled ? (safeRel % srcDur) : Math.min(safeRel, srcDur);
  const sourceTime = clip.sourceStart + loopOffset;

  let gain = clampFinite(clip.volume, 0, 2, 1);
  const fadeIn = Math.min(clampFinite(clip.fadeIn, 0, 30, 0), effectiveDur / 2);
  const fadeOut = Math.min(clampFinite(clip.fadeOut, 0, 30, 0), effectiveDur / 2);
  if (fadeIn > 0.01 && safeRel < fadeIn) {
    gain *= Math.max(0, Math.min(1, safeRel / fadeIn));
  }
  if (fadeOut > 0.01 && safeRel > effectiveDur - fadeOut) {
    gain *= Math.max(0, Math.min(1, (effectiveDur - safeRel) / fadeOut));
  }
  if (clip.duckingEnabled && isTimeInsideIntervals(globalTime, audibleIntervals)) {
    gain *= clampFinite(clip.duckingAmount, 0.05, 1, DEFAULT_DUCKING_AMOUNT);
  }
  return {
    active: true,
    sourceTime,
    gain: Math.max(0, Math.min(2, gain)),
  };
}

export function isMainAudioPlayingAt(
  clips: ProjectClip[],
  transitions: TransitionSpec[],
  globalTime: number,
): boolean {
  const playback = resolvePlayback(clips, transitions, globalTime);
  const clip = clips[playback.index];
  if (!clip) return false;
  return !clip.audio?.mute && (clip.audio?.volume ?? 1) > 0.005;
}
