import { getTotalDuration } from './transitions.ts';
import type { ClipTiming, TransitionSpec } from './transitions.ts';

export const PX_PER_SEC = 26;
export const MIN_CLIP_WIDTH = 4;
export const TRANSITION_PICKER_WIDTH = 32;
export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 10;
export const ZOOM_STEP = 0.1;
export const WHEEL_ZOOM_STEP = 0.2;

export function clampZoom(zoom: unknown): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(zoom) || 1));
}

export function getWheelZoom(zoom: number, deltaY: number, deltaMode = 0): number {
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? 100 : 1;
  const delta = Math.max(-100, Math.min(100, deltaY * unit));
  const nextZoom = Number((clampZoom(zoom) - delta / 100 * WHEEL_ZOOM_STEP).toFixed(4));
  return clampZoom(Math.max(MIN_ZOOM, nextZoom));
}

export function getZoomScrollLeft(
  scrollLeft: number,
  pointerX: number,
  zoom: number,
  nextZoom: number,
): number {
  return Math.max(0, (scrollLeft + pointerX) * clampZoom(nextZoom) / clampZoom(zoom) - pointerX);
}

export function getEffectivePxPerSec(zoom: number): number {
  return PX_PER_SEC * clampZoom(zoom);
}

export function getTimelineWidth(totalDuration: number, zoom: number): number {
  return Math.max(0, totalDuration) * getEffectivePxPerSec(zoom);
}

export function getTrackWidth(
  clips: ClipTiming[] | null | undefined,
  transitions: Array<Partial<TransitionSpec> | null | undefined> | null | undefined,
  zoom: number,
): number {
  return getTotalDuration(clips || [], transitions || []) * getEffectivePxPerSec(zoom);
}

export function getPlayheadLeft(
  _clips: ClipTiming[] | null | undefined,
  _transitions: Array<Partial<TransitionSpec> | null | undefined> | null | undefined,
  currentGlobalTime: number,
  zoom: number,
): number {
  return Math.max(0, Number(currentGlobalTime) || 0) * getEffectivePxPerSec(zoom);
}

export function getTimeFromPlayheadLeft(left: number, zoom: number): number {
  return Math.max(0, Number(left) || 0) / getEffectivePxPerSec(zoom);
}

export function getFitZoom(totalDuration: number, viewportWidth: number, padding = 32): number {
  if (
    !Number.isFinite(totalDuration)
    || totalDuration <= 0
    || !Number.isFinite(viewportWidth)
    || viewportWidth <= padding
  ) {
    return 1;
  }
  const available = Math.max(80, viewportWidth - padding);
  const raw = available / (totalDuration * PX_PER_SEC);
  return clampZoom(Math.round(raw * 20) / 20);
}
