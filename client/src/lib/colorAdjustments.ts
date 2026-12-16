export type ClipColorPresetId = 'original' | 'vivid' | 'cinema' | 'cool' | 'warm' | 'bw';

export interface ClipColor {
  brightness: number;
  contrast: number;
  saturation: number;
  vignette: number;
  preset?: ClipColorPresetId;
}

export interface ClipColorPresetDef {
  id: ClipColorPresetId;
  label: string;
  values: Omit<ClipColor, 'preset'>;
}

export const DEFAULT_CLIP_COLOR: ClipColor = {
  brightness: 0,
  contrast: 1,
  saturation: 1,
  vignette: 0,
  preset: 'original',
};

export const CLIP_COLOR_PRESETS: ClipColorPresetDef[] = [
  {
    id: 'original',
    label: 'Original',
    values: { brightness: 0, contrast: 1, saturation: 1, vignette: 0 },
  },
  {
    id: 'vivid',
    label: 'Vívido',
    values: { brightness: 0.04, contrast: 1.16, saturation: 1.35, vignette: 0.1 },
  },
  {
    id: 'cinema',
    label: 'Cine',
    values: { brightness: -0.04, contrast: 1.18, saturation: 0.85, vignette: 0.45 },
  },
  {
    id: 'cool',
    label: 'Frío',
    values: { brightness: -0.03, contrast: 1.12, saturation: 0.78, vignette: 0.22 },
  },
  {
    id: 'warm',
    label: 'Cálido',
    values: { brightness: 0.05, contrast: 1.08, saturation: 1.24, vignette: 0.25 },
  },
  {
    id: 'bw',
    label: 'B/N',
    values: { brightness: 0.02, contrast: 1.22, saturation: 0, vignette: 0.35 },
  },
];

const VALID_PRESETS = new Set<string>(CLIP_COLOR_PRESETS.map((p) => p.id));

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num * 100) / 100));
}

export function normalizeClipColor(raw: Partial<ClipColor> | Record<string, unknown> | null | undefined): ClipColor {
  const obj = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const rawPreset = typeof obj.preset === 'string' && VALID_PRESETS.has(obj.preset)
    ? (obj.preset as ClipColorPresetId)
    : undefined;
  return {
    brightness: clampFinite(obj.brightness, -0.5, 0.5, DEFAULT_CLIP_COLOR.brightness),
    contrast: clampFinite(obj.contrast, 0.5, 1.5, DEFAULT_CLIP_COLOR.contrast),
    saturation: clampFinite(obj.saturation, 0, 2, DEFAULT_CLIP_COLOR.saturation),
    vignette: clampFinite(obj.vignette, 0, 1, DEFAULT_CLIP_COLOR.vignette),
    ...(rawPreset ? { preset: rawPreset } : {}),
  };
}

export function hasClipColorAdjustment(raw: Partial<ClipColor> | Record<string, unknown> | null | undefined): boolean {
  const c = normalizeClipColor(raw);
  return Math.abs(c.brightness) > 0.001
    || Math.abs(c.contrast - 1) > 0.001
    || Math.abs(c.saturation - 1) > 0.001
    || c.vignette > 0.001;
}

export function getPreviewColorFilter(raw: Partial<ClipColor> | Record<string, unknown> | null | undefined): string | undefined {
  const c = normalizeClipColor(raw);
  if (
    Math.abs(c.brightness) <= 0.001
    && Math.abs(c.contrast - 1) <= 0.001
    && Math.abs(c.saturation - 1) <= 0.001
  ) {
    return undefined;
  }
  const cssBrightness = Math.max(0.2, 1 + c.brightness);
  return `brightness(${cssBrightness.toFixed(2)}) contrast(${c.contrast.toFixed(2)}) saturate(${c.saturation.toFixed(2)})`;
}

export function getPreviewVignetteBackground(vignetteRaw: unknown): string | undefined {
  const vignette = clampFinite(vignetteRaw, 0, 1, 0);
  if (vignette <= 0.001) return undefined;
  const innerStop = Math.round(64 - vignette * 24);
  const midAlpha = (vignette * 0.28).toFixed(3);
  const edgeAlpha = (vignette * 0.84).toFixed(3);
  return `radial-gradient(ellipse at center, rgba(0,0,0,0) ${innerStop}%, rgba(0,0,0,${midAlpha}) ${Math.min(92, innerStop + 22)}%, rgba(0,0,0,${edgeAlpha}) 100%)`;
}

export type BackgroundMode = 'blur' | 'solid' | 'gradient' | 'cover';

export interface BackgroundSpec {
  mode: BackgroundMode;
  color: string;
  gradientFrom: string;
  gradientTo: string;
  gradientAngle: number;
}

export const DEFAULT_BACKGROUND: BackgroundSpec = {
  mode: 'blur',
  color: '#000000',
  gradientFrom: '#0f172a',
  gradientTo: '#1e293b',
  gradientAngle: 180,
};

function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed.toLowerCase()}`;
  return fallback;
}

export function normalizeBackgroundSpec(
  raw: Partial<BackgroundSpec> | Record<string, unknown> | null | undefined,
  legacyBlurEnabled?: boolean,
): BackgroundSpec {
  const obj = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const rawMode = obj.mode;
  let mode: BackgroundMode = DEFAULT_BACKGROUND.mode;
  if (rawMode === 'blur' || rawMode === 'solid' || rawMode === 'gradient' || rawMode === 'cover') {
    mode = rawMode;
  } else if (legacyBlurEnabled === false) {
    mode = 'solid';
  }
  const angleNum = Number(obj.gradientAngle);
  const gradientAngle = Number.isFinite(angleNum)
    ? ((Math.round(angleNum) % 360) + 360) % 360
    : DEFAULT_BACKGROUND.gradientAngle;
  return {
    mode,
    color: sanitizeHexColor(obj.color, DEFAULT_BACKGROUND.color),
    gradientFrom: sanitizeHexColor(obj.gradientFrom, DEFAULT_BACKGROUND.gradientFrom),
    gradientTo: sanitizeHexColor(obj.gradientTo, DEFAULT_BACKGROUND.gradientTo),
    gradientAngle,
  };
}

export function resolveProjectBackground(
  meta: { blurEnabled?: boolean; background?: Partial<BackgroundSpec> | Record<string, unknown> | null } | null | undefined,
): BackgroundSpec {
  return normalizeBackgroundSpec(meta?.background, meta?.blurEnabled);
}

export function getPreviewBackgroundCss(bg: BackgroundSpec): string {
  if (bg.mode === 'gradient') {
    return `linear-gradient(${bg.gradientAngle}deg, ${bg.gradientFrom}, ${bg.gradientTo})`;
  }
  return bg.color;
}
