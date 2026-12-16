import type { TextAnimationSpec } from './projectDefaults.ts';

export const MAX_IMAGE_LAYERS_PER_CLIP = 30;
export const MAX_IMAGE_LAYER_BYTES = 15 * 1024 * 1024;
export const DEFAULT_IMAGE_STAGE_WIDTH = 1080;
export const DEFAULT_IMAGE_STAGE_HEIGHT = 1920;

export interface ClipImageLayer {
  id: string;
  assetId: string;
  name: string;
  src: string;
  naturalWidth?: number;
  naturalHeight?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  borderRadius: number;
  borderWidth: number;
  borderColor: string;
  shadowEnabled: boolean;
  shadowBlur: number;
  shadowColor: string;
  startOffset?: number;
  endOffset?: number | null;
  animation?: TextAnimationSpec | null;
  outAnimation?: TextAnimationSpec | null;
  hidden?: boolean;
}

export interface ImageLayerStyleDefaults {
  rotation: number;
  opacity: number;
  borderRadius: number;
  borderWidth: number;
  borderColor: string;
  shadowEnabled: boolean;
  shadowBlur: number;
  shadowColor: string;
}

export const DEFAULT_IMAGE_LAYER_STYLE: ImageLayerStyleDefaults = {
  rotation: 0,
  opacity: 1,
  borderRadius: 0,
  borderWidth: 0,
  borderColor: '#ffffff',
  shadowEnabled: false,
  shadowBlur: 16,
  shadowColor: '#000000',
};

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function sanitizeImageLayer(
  raw: Partial<ClipImageLayer> | null | undefined,
  fallbackId: string,
): ClipImageLayer | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = typeof raw.src === 'string' ? raw.src.trim() : '';
  const assetId = typeof raw.assetId === 'string' && raw.assetId.trim() ? raw.assetId.trim() : fallbackId;
  const startOffset = raw.startOffset !== undefined ? clampFinite(raw.startOffset, 0, 86_400, 0) : 0;
  const endOffset = raw.endOffset === null
    ? null
    : raw.endOffset !== undefined
      ? Math.max(startOffset + 0.05, clampFinite(raw.endOffset, 0.05, 86_400, startOffset + 1))
      : undefined;

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : fallbackId,
    assetId,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Imagen',
    src,
    ...(typeof raw.naturalWidth === 'number' && raw.naturalWidth > 0 ? { naturalWidth: Math.round(raw.naturalWidth) } : {}),
    ...(typeof raw.naturalHeight === 'number' && raw.naturalHeight > 0 ? { naturalHeight: Math.round(raw.naturalHeight) } : {}),
    x: Number(clampFinite(raw.x, -2160, 3240, 540).toFixed(2)),
    y: Number(clampFinite(raw.y, -3840, 5760, 960).toFixed(2)),
    width: Math.round(clampFinite(raw.width, 24, 2160, 360)),
    height: Math.round(clampFinite(raw.height, 24, 3840, 360)),
    rotation: Math.round(clampFinite(raw.rotation, -180, 180, 0)),
    opacity: Number(clampFinite(raw.opacity, 0.05, 1, 1).toFixed(3)),
    borderRadius: Math.round(clampFinite(raw.borderRadius, 0, 540, 0)),
    borderWidth: Math.round(clampFinite(raw.borderWidth, 0, 40, 0)),
    borderColor: typeof raw.borderColor === 'string' && raw.borderColor.trim() ? raw.borderColor.trim() : '#ffffff',
    shadowEnabled: Boolean(raw.shadowEnabled),
    shadowBlur: Math.round(clampFinite(raw.shadowBlur, 0, 64, 16)),
    shadowColor: typeof raw.shadowColor === 'string' && raw.shadowColor.trim() ? raw.shadowColor.trim() : '#000000',
    startOffset,
    ...(endOffset !== undefined ? { endOffset } : {}),
    animation: raw.animation && typeof raw.animation === 'object' ? { ...raw.animation } : null,
    outAnimation: raw.outAnimation && typeof raw.outAnimation === 'object' ? { ...raw.outAnimation } : null,
    ...(raw.hidden ? { hidden: true } : {}),
  };
}

export function normalizeImageLayers(raw: unknown, idPrefix = 'img'): ClipImageLayer[] {
  if (!Array.isArray(raw)) return [];
  const out: ClipImageLayer[] = [];
  for (let i = 0; i < raw.length && out.length < MAX_IMAGE_LAYERS_PER_CLIP; i += 1) {
    const sanitized = sanitizeImageLayer(raw[i] as Partial<ClipImageLayer>, `${idPrefix}-${i + 1}`);
    if (sanitized) out.push(sanitized);
  }
  return out;
}

export function fitImageDimensions(
  naturalWidth: number,
  naturalHeight: number,
  targetMaxSide = 440,
): { width: number; height: number } {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight) || naturalWidth <= 0 || naturalHeight <= 0) {
    return { width: 360, height: 360 };
  }
  const scale = Math.min(targetMaxSide / naturalWidth, targetMaxSide / naturalHeight);
  return {
    width: Math.max(48, Math.round(naturalWidth * scale)),
    height: Math.max(48, Math.round(naturalHeight * scale)),
  };
}

export function alignImageLayersToTrim(
  layers: ClipImageLayer[] | undefined,
  oldDuration: number,
  newDuration: number,
): ClipImageLayer[] | undefined {
  if (!Array.isArray(layers) || layers.length === 0) return layers;
  const safeNew = Math.max(0.05, newDuration);
  return layers.map((layer) => {
    const reachedOldEnd = layer.endOffset == null || Number(layer.endOffset) >= oldDuration - 0.05;
    const nextEnd = reachedOldEnd
      ? safeNew
      : Math.min(safeNew, Math.max(0.05, Number(layer.endOffset) || safeNew));
    const maxStart = Math.max(0, nextEnd - 0.05);
    const nextStart = Math.max(0, Math.min(Number(layer.startOffset) || 0, maxStart));
    return {
      ...layer,
      startOffset: nextStart,
      endOffset: nextEnd,
    };
  });
}

export function sliceClipImageLayers(
  layers: ClipImageLayer[] | undefined,
  splitOffset: number,
  clipDuration: number,
  createId: () => string,
): { left: ClipImageLayer[]; right: ClipImageLayer[] } {
  if (!Array.isArray(layers) || layers.length === 0) {
    return { left: [], right: [] };
  }
  const left: ClipImageLayer[] = [];
  const right: ClipImageLayer[] = [];
  const rightDuration = Math.max(0.05, clipDuration - splitOffset);

  for (const layer of layers) {
    const start = Math.max(0, Number(layer.startOffset) || 0);
    const end = layer.endOffset != null ? Number(layer.endOffset) : clipDuration;
    if (start < splitOffset - 0.02) {
      left.push({
        ...layer,
        startOffset: start,
        endOffset: Math.min(end, splitOffset),
      });
    }
    if (end > splitOffset + 0.02) {
      right.push({
        ...layer,
        id: createId(),
        startOffset: Math.max(0, start - splitOffset),
        endOffset: Math.min(rightDuration, end - splitOffset),
      });
    }
  }
  return { left, right };
}
