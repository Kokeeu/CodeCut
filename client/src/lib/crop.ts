export interface Crop {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface CropPreset {
  id: string;
  label: string;
  crop: Crop;
}

export interface TransformLike {
  scale?: number;
  x?: number;
  y?: number;
}

export const DEFAULT_CROP: Crop = { top: 0, bottom: 0, left: 0, right: 0 };

export const CROP_MAX_SIDE = 45;
export const CROP_MAX_AXIS = 80;

export const CROP_PRESETS: CropPreset[] = [
  { id: 'none', label: 'Original', crop: { top: 0, bottom: 0, left: 0, right: 0 } },
  { id: 'cinema', label: 'Cine 21:9', crop: { top: 12.5, bottom: 12.5, left: 0, right: 0 } },
  { id: 'classic-4-3', label: '4:3', crop: { top: 0, bottom: 0, left: 12.5, right: 12.5 } },
];

function roundTenths(value: number): number {
  return Math.round(value * 10) / 10;
}

function clampSide(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return roundTenths(Math.min(CROP_MAX_SIDE, num));
}

function clampAxis(a: number, b: number): [number, number] {
  const sum = a + b;
  if (sum <= CROP_MAX_AXIS) return [a, b];
  const ratio = CROP_MAX_AXIS / sum;
  return [roundTenths(a * ratio), roundTenths(b * ratio)];
}

export function normalizeCrop(raw: unknown): Crop {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CROP };
  const source = raw as Partial<Record<keyof Crop, unknown>>;
  const [top, bottom] = clampAxis(clampSide(source.top), clampSide(source.bottom));
  const [left, right] = clampAxis(clampSide(source.left), clampSide(source.right));
  return { top, bottom, left, right };
}

export function hasCrop(raw: unknown): boolean {
  const c = normalizeCrop(raw);
  return c.top > 0 || c.bottom > 0 || c.left > 0 || c.right > 0;
}

export function cropsEqual(a: unknown, b: unknown): boolean {
  const na = normalizeCrop(a);
  const nb = normalizeCrop(b);
  return na.top === nb.top
    && na.bottom === nb.bottom
    && na.left === nb.left
    && na.right === nb.right;
}

interface CroppedMainLayoutArgs {
  crop: unknown;
  naturalWidth?: number;
  naturalHeight?: number;
  transform?: TransformLike | null;
  displayScale: number;
  outputWidth?: number;
  mainY?: number;
}

export function getCroppedMainLayout({
  crop,
  naturalWidth,
  naturalHeight,
  transform,
  displayScale,
  outputWidth = 1080,
  mainY = 360,
}: CroppedMainLayoutArgs): { wrapperStyle: Record<string, string>; videoStyle: Record<string, string> } | null {
  const c = normalizeCrop(crop);
  if (!hasCrop(c)) return null;

  const natW = Number.isFinite(naturalWidth) && (naturalWidth as number) > 0 ? (naturalWidth as number) : 1920;
  const natH = Number.isFinite(naturalHeight) && (naturalHeight as number) > 0 ? (naturalHeight as number) : 1080;
  const visWFrac = Math.max(0.2, 1 - (c.left + c.right) / 100);
  const visHFrac = Math.max(0.2, 1 - (c.top + c.bottom) / 100);
  const croppedAspect = (natW * visWFrac) / (natH * visHFrac);

  const scale = Math.max(0.1, Math.min(10, Number(transform?.scale) || 1));
  const tx = Number(transform?.x) || 0;
  const ty = Number(transform?.y) || 0;

  const mainW = outputWidth * scale * displayScale;
  const mainH = mainW / croppedAspect;
  const slotH = (outputWidth * 9 / 16) * displayScale;
  const centerOffsetY = Math.max(0, (slotH - mainH) / 2);

  return {
    wrapperStyle: {
      position: 'absolute',
      width: `${mainW}px`,
      height: `${mainH}px`,
      left: '50%',
      top: `${mainY * displayScale + centerOffsetY}px`,
      transform: `translateX(-50%) translate(${tx * displayScale}px, ${ty * displayScale}px)`,
      overflow: 'hidden',
      pointerEvents: 'none',
    },
    videoStyle: {
      position: 'absolute',
      width: `${100 / visWFrac}%`,
      height: `${100 / visHFrac}%`,
      maxWidth: 'none',
      left: `${-(c.left / visWFrac)}%`,
      top: `${-(c.top / visHFrac)}%`,
      objectFit: 'fill',
    },
  };
}

interface CroppedCoverStyleArgs {
  crop: unknown;
  naturalWidth?: number;
  naturalHeight?: number;
  transform?: TransformLike | null;
  displayScale: number;
  outputWidth?: number;
  outputHeight?: number;
}

export function getCroppedCoverStyle({
  crop,
  naturalWidth,
  naturalHeight,
  transform,
  displayScale,
  outputWidth = 1080,
  outputHeight = 1920,
}: CroppedCoverStyleArgs): Record<string, string> | null {
  const c = normalizeCrop(crop);
  if (!hasCrop(c)) return null;

  const natW = Number.isFinite(naturalWidth) && (naturalWidth as number) > 0 ? (naturalWidth as number) : 1920;
  const natH = Number.isFinite(naturalHeight) && (naturalHeight as number) > 0 ? (naturalHeight as number) : 1080;
  const visWFrac = Math.max(0.2, 1 - (c.left + c.right) / 100);
  const visHFrac = Math.max(0.2, 1 - (c.top + c.bottom) / 100);
  const cropW = natW * visWFrac;
  const cropH = natH * visHFrac;

  const scale = Math.max(0.1, Math.min(10, Number(transform?.scale) || 1));
  const tx = (Number(transform?.x) || 0) * displayScale;
  const ty = (Number(transform?.y) || 0) * displayScale;

  const cardW = outputWidth * displayScale;
  const cardH = outputHeight * displayScale;
  const s = Math.max(cardW / cropW, cardH / cropH) * scale;
  const cx = (c.left / 100 + visWFrac / 2) * natW;
  const cy = (c.top / 100 + visHFrac / 2) * natH;

  return {
    position: 'absolute',
    width: `${natW * s}px`,
    height: `${natH * s}px`,
    maxWidth: 'none',
    left: `${cardW / 2 - cx * s + tx}px`,
    top: `${cardH / 2 - cy * s + ty}px`,
    objectFit: 'fill',
  };
}
