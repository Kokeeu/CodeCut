import { getTotalDuration } from './transitions.ts';
import type { ClipTiming, TransitionSpec } from './transitions.ts';

export const PX_PER_SEC = 26;
export const MIN_CLIP_WIDTH = 4;
export const TRANSITION_PICKER_WIDTH = 32;
export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 80;
export const FIT_MIN_ZOOM = 0.0001;
export const ZOOM_STEP = 0.1;
export const WHEEL_ZOOM_STEP = 0.2;

export function clampZoom(zoom: unknown): number {
  const value = Number(zoom);
  return Number.isFinite(value) ? Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value)) : 1;
}

export function stepZoomValue(zoom: number, delta: number, minimum = MIN_ZOOM) {
  const next = zoom > 10 || zoom < 1 ? zoom * (delta > 0 ? 1.5 : 1 / 1.5) : zoom + delta;
  return Math.max(minimum, Math.min(MAX_ZOOM, next));
}

export function formatZoom(zoom: number) {
  return zoom < 0.2 ? (zoom * 100).toFixed(zoom < 0.001 ? 2 : 1) + '%' : zoom.toFixed(1) + '×';
}

export function pinchZoom(start: number, ratio: number, minimum = MIN_ZOOM) {
  return Math.min(MAX_ZOOM, Math.max(Math.min(start, minimum), start * ratio));
}

export function zoomSliderValue(zoom: number, minimum = MIN_ZOOM) {
  return Math.log(Math.max(minimum, zoom) / minimum) / Math.log(MAX_ZOOM / minimum) * 100;
}

export function sliderZoom(value: number, minimum = MIN_ZOOM) {
  if (value >= 100) return MAX_ZOOM;
  return minimum * (MAX_ZOOM / minimum) ** (Math.max(0, value) / 100);
}

export function getWheelZoom(zoom: number, deltaY: number, deltaMode = 0, minimum = MIN_ZOOM): number {
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? 100 : 1;
  const delta = Math.max(-100, Math.min(100, deltaY * unit));
  if (zoom < MIN_ZOOM || zoom > 10 || (minimum < MIN_ZOOM && zoom < 1)) {
    return pinchZoom(zoom, 1.25 ** (-delta / 100), minimum);
  }
  const nextZoom = Number((clampZoom(zoom) - delta / 100 * WHEEL_ZOOM_STEP).toFixed(4));
  return Math.min(MAX_ZOOM, Math.max(minimum, nextZoom));
}

export function getZoomScrollLeft(
  scrollLeft: number,
  pointerX: number,
  zoom: number,
  nextZoom: number,
): number {
  return Math.max(0, (scrollLeft + pointerX) * getEffectivePxPerSec(nextZoom) / getEffectivePxPerSec(zoom) - pointerX);
}

export function getEffectivePxPerSec(zoom: number): number {
  return PX_PER_SEC * (zoom > 0 && zoom < MIN_ZOOM ? Math.max(FIT_MIN_ZOOM, zoom) : clampZoom(zoom));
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
  return Math.max(FIT_MIN_ZOOM, Math.min(MAX_ZOOM, raw));
}
