import { getExportEncodingSummary } from './exportSettings.ts';
import { FONT_CSS } from './fonts.ts';
import {
  computeBadgeAnchorFraction,
  computeRotatedBounds,
  drawLineWithSpacing,
  drawStyledBadgeToCanvas,
  hexToRgba,
  measureLineWidth,
  resolveBadgeConfig,
  resolveEffectiveBadgeStyle,
  wrapTextLines,
  type BadgeTextLike,
  type BadgeThemeInput,
} from './badgeDrawers.ts';
import type { ThemeBadgeStyle } from './templateThemes.ts';

export { computeBadgeAnchorFraction, wrapTextLines };

export interface OverlayTextLike extends BadgeTextLike {
  hidden?: boolean;
  strokeEnabled?: boolean;
  strokeColor?: string;
  strokeWidth?: number;
  shadowEnabled?: boolean;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  gradientEnabled?: boolean;
  gradientColor?: string;
  outAnimation?: { type?: string; duration?: number } | null;
}

export interface StyledBadgePreviewOptions {
  theme?: BadgeThemeInput;
  themeId?: string | null;
  scale?: number;
  fontsTick?: number;
}

export interface StyledBadgePreviewEntry {
  dataUrl: string;
  style: ThemeBadgeStyle;
  boxWidth: number;
  boxHeight: number;
  bleedLeft: number;
  bleedRight: number;
  bleedTop: number;
  bleedBottom: number;
  offsetX: number;
  offsetY: number;
  canvasWidth: number;
  canvasHeight: number;
  logicalWidth: number;
  logicalHeight: number;
  anchorX: number;
  anchorY: number;
}

export interface RenderedTextBadgeOverlay {
  blob: Blob;
  anchorX: number;
  anchorY: number;
}

export type ClipTextOverlayResult = RenderedTextBadgeOverlay | { karaokeBaseWidth: number };

const BASE_EXPORT_WIDTH = 1080;
const DEFAULT_LINE_HEIGHT = 1.2;
const NON_OVERLAY_ANIMATIONS = new Set(['typewriter', 'karaoke']);
const OVERLAY_ONLY_ANIMATIONS = new Set(['pop', 'zoom-out', 'slide-right']);
const DESKTOP_PREVIEW_CACHE_MAX = 120;
const DESKTOP_PREVIEW_CACHE_MAX_BYTES = 48 * 1024 * 1024;
const MOBILE_PREVIEW_CACHE_MAX = 32;
const MOBILE_PREVIEW_CACHE_MAX_BYTES = 8 * 1024 * 1024;
const MOBILE_PREVIEW_MAX_SCALE = 1.5;

export interface PreviewCacheLimits {
  isMobile: boolean;
  maxEntries: number;
  maxBytes: number;
  maxScale: number;
}

function detectMobileMemoryProfile(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) return true;
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (typeof deviceMemory === 'number' && deviceMemory > 0 && deviceMemory <= 4) return true;
  return false;
}

export function getStyledBadgePreviewCacheLimits(): PreviewCacheLimits {
  const isMobile = detectMobileMemoryProfile();
  return isMobile
    ? {
        isMobile: true,
        maxEntries: MOBILE_PREVIEW_CACHE_MAX,
        maxBytes: MOBILE_PREVIEW_CACHE_MAX_BYTES,
        maxScale: MOBILE_PREVIEW_MAX_SCALE,
      }
    : {
        isMobile: false,
        maxEntries: DESKTOP_PREVIEW_CACHE_MAX,
        maxBytes: DESKTOP_PREVIEW_CACHE_MAX_BYTES,
        maxScale: 4,
      };
}

interface CachedPreviewRecord {
  entry: StyledBadgePreviewEntry;
  approxBytes: number;
}

const styledBadgePreviewCache = new Map<string, CachedPreviewRecord>();
let styledBadgePreviewCacheBytes = 0;

export function clearStyledBadgePreviewCache(): void {
  styledBadgePreviewCache.clear();
  styledBadgePreviewCacheBytes = 0;
}

function releaseCanvasMemory(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

let sharedMeasureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedMeasureCtx) {
    const canvas = document.createElement('canvas');
    sharedMeasureCtx = canvas.getContext('2d');
  }
  return sharedMeasureCtx;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

export function resolveAutoFitFontSize(
  text: OverlayTextLike | null | undefined,
  rawContent: unknown,
): number {
  const baseSize = Math.max(12, Math.min(400, Number(text?.size) || 60));
  if (!text?.autoFit) return baseSize;
  const targetMaxW = Number(text.maxWidth) > 0 ? Math.max(120, Number(text.maxWidth)) : 940;
  // Leave a 2% margin so subpixel DOM hinting at preview scale never triggers an accidental extra wrap.
  const safeMaxW = targetMaxW * 0.98;
  const ctx = getMeasureCtx();
  if (!ctx) return baseSize;
  const content = text.uppercase ? String(rawContent || '').toUpperCase() : String(rawContent || '');
  const lines = content.split(/\r?\n/);
  const weight = Number(text.fontWeight) || 700;
  const fontFamily = (text.font ? FONT_CSS[text.font] : undefined) || FONT_CSS.inter;
  const letterSpacing = Number(text.letterSpacing) || 0;
  const measureLongest = (size: number): number => {
    ctx.font = `${weight} ${size}px ${fontFamily}`;
    let maxW = 0;
    for (const line of lines) {
      const w = measureLineWidth(ctx, line, letterSpacing);
      if (w > maxW) maxW = w;
    }
    return maxW;
  };
  const longest = measureLongest(baseSize);
  if (longest <= safeMaxW || longest <= 0) return baseSize;
  const minSize = Math.max(16, Math.round(baseSize * 0.45));
  let fitted = Math.max(minSize, Math.floor(baseSize * (safeMaxW / longest)));
  while (fitted > minSize && measureLongest(fitted) > safeMaxW) {
    fitted -= 1;
  }
  return fitted;
}

export function isStyledBadgeText(
  text: OverlayTextLike | null | undefined,
  themeOrId: BadgeThemeInput = null,
): boolean {
  if (!text) return false;
  if (!String(text.text || '').trim()) return false;
  return Boolean(resolveEffectiveBadgeStyle(text, themeOrId));
}

function buildStyledPreviewCacheKey(
  text: OverlayTextLike,
  themeOrId: BadgeThemeInput,
  scale: number,
  fontsTick: number,
): string {
  const themeSig = themeOrId && typeof themeOrId === 'object'
    ? `${themeOrId.id || ''}:${themeOrId.style?.badgeStyle || ''}:${themeOrId.colors?.accent || ''}:${themeOrId.colors?.surface || ''}`
    : String(themeOrId || 'default');
  return [
    text.text || '',
    text.uppercase ? 1 : 0,
    Number(text.size) || 28,
    text.font || '',
    Number(text.fontWeight) || 700,
    text.color || '',
    text.align || 'left',
    text.bgColor || '',
    text.bgOpacity ?? 0.7,
    text.bgPadding ?? 12,
    text.bgPaddingX ?? '',
    text.bgPaddingY ?? '',
    text.bgBorderWidth ?? 0,
    text.bgBorderColor || '',
    text.bgAccentBar ? 1 : 0,
    text.bgAccentColor || '',
    text.letterSpacing ?? 0,
    text.lineHeight ?? 1.2,
    text.maxWidth ?? 0,
    text.autoFit ? 1 : 0,
    text.badgeStyle || '',
    text.badgeSubtitle || '',
    text.badgeSubtitlePosition || 'bottom',
    text.themeRole || '',
    text.dataKey || '',
    themeSig,
    Number(scale).toFixed(2),
    fontsTick || 0,
  ].join('\u001f');
}

export function renderStyledBadgePreview(
  text: OverlayTextLike | null | undefined,
  options: StyledBadgePreviewOptions = {},
): StyledBadgePreviewEntry | null {
  const themeOrId = options.theme ?? options.themeId ?? null;
  if (!text || !isStyledBadgeText(text, themeOrId)) return null;
  if (typeof document === 'undefined') return null;

  const limits = getStyledBadgePreviewCacheLimits();
  const scale = Math.max(0.5, Math.min(limits.maxScale, Number(options.scale) || 2));
  const fontsTick = Number(options.fontsTick) || 0;
  const key = buildStyledPreviewCacheKey(text, themeOrId, scale, fontsTick);

  const cached = styledBadgePreviewCache.get(key);
  if (cached) {
    styledBadgePreviewCache.delete(key);
    styledBadgePreviewCache.set(key, cached);
    return cached.entry;
  }

  const rendered = drawStyledBadgeToCanvas(text, {
    theme: options.theme,
    themeId: options.themeId,
    scale,
    includeRotation: false,
  });
  if (!rendered) return null;

  let dataUrl = '';
  try {
    dataUrl = rendered.canvas.toDataURL('image/png');
  } catch {
    releaseCanvasMemory(rendered.canvas);
    return null;
  }
  releaseCanvasMemory(rendered.canvas);

  const entry: StyledBadgePreviewEntry = {
    dataUrl,
    style: rendered.style,
    boxWidth: rendered.boxWidth,
    boxHeight: rendered.boxHeight,
    bleedLeft: rendered.bleedLeft,
    bleedRight: rendered.bleedRight,
    bleedTop: rendered.bleedTop,
    bleedBottom: rendered.bleedBottom,
    offsetX: rendered.bleedLeft,
    offsetY: rendered.bleedTop,
    canvasWidth: rendered.canvasWidth,
    canvasHeight: rendered.canvasHeight,
    logicalWidth: rendered.logicalWidth,
    logicalHeight: rendered.logicalHeight,
    anchorX: rendered.anchorX,
    anchorY: rendered.anchorY,
  };

  const approxBytes = dataUrl.length * 2;
  styledBadgePreviewCache.set(key, { entry, approxBytes });
  styledBadgePreviewCacheBytes += approxBytes;

  while (
    styledBadgePreviewCache.size > limits.maxEntries
    || (styledBadgePreviewCache.size > 1 && styledBadgePreviewCacheBytes > limits.maxBytes)
  ) {
    const oldestKey = styledBadgePreviewCache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = styledBadgePreviewCache.get(oldestKey);
    styledBadgePreviewCache.delete(oldestKey);
    if (evicted) {
      styledBadgePreviewCacheBytes = Math.max(0, styledBadgePreviewCacheBytes - evicted.approxBytes);
    }
  }
  return entry;
}

export function estimateTextBoxHeight(
  text: OverlayTextLike | null | undefined,
  themeId: BadgeThemeInput = null,
): number {
  if (!text) return 0;
  if (isStyledBadgeText(text, themeId)) {
    const cfg = resolveBadgeConfig(text, themeId);
    if (cfg) {
      const bottomExtra = cfg.subtitle && cfg.subtitlePosition === 'bottom'
        ? cfg.subHeight + cfg.subGap + (cfg.style === 'manga' ? 10 : 6)
        : 0;
      const shadowExtra = cfg.style === 'doodle' || cfg.style === 'manga' ? 6 : 0;
      return Math.ceil(cfg.boxHeight + bottomExtra + shadowExtra);
    }
  }
  const rawContent = String(text.text || '');
  const content = text.uppercase ? rawContent.toUpperCase() : rawContent;
  const fittedSize = resolveAutoFitFontSize(text, rawContent);
  const lineHeightRatio = Math.max(0.8, Math.min(2.5, Number(text.lineHeight) || DEFAULT_LINE_HEIGHT));
  const lineHeight = fittedSize * lineHeightRatio;
  const maxWidthPx = Number(text.maxWidth) > 0 ? Math.max(40, Number(text.maxWidth)) : 0;
  const letterSpacingPx = Number(text.letterSpacing) || 0;
  const ctx = getMeasureCtx();
  let lineCount = Math.max(1, content.split(/\r?\n/).length);
  if (ctx && maxWidthPx > 0) {
    const fontWeight = Number(text.fontWeight) || 700;
    const fontFamily = (text.font ? FONT_CSS[text.font] : undefined) || FONT_CSS.inter;
    ctx.font = `${fontWeight} ${fittedSize}px ${fontFamily}`;
    lineCount = Math.max(1, wrapTextLines(ctx, content, maxWidthPx, letterSpacingPx).length);
  }
  const hasBg = Boolean(text.bgEnabled);
  const padY = hasBg ? Math.max(0, Number(text.bgPaddingY ?? text.bgPadding ?? 12)) : 0;
  const bgBorderWidth = hasBg ? Math.max(0, Math.min(8, Number(text.bgBorderWidth) || 0)) : 0;
  const strokeExtra = text.strokeEnabled && Number(text.strokeWidth) > 0
    ? Math.min(12, Number(text.strokeWidth) * 2)
    : 0;
  return Math.ceil(lineCount * lineHeight + padY * 2 + bgBorderWidth * 2 + strokeExtra);
}

export function isBadgeOverlayCandidate(text: OverlayTextLike | null | undefined): boolean {
  if (!text) return false;
  const content = String(text.text || '');
  if (!content.trim()) return false;
  const animType = text.animation?.type;
  if (animType && NON_OVERLAY_ANIMATIONS.has(animType)) return false;
  if (animType && OVERLAY_ONLY_ANIMATIONS.has(animType)) return true;
  if (text.bgEnabled) return true;
  if (Math.abs(Number(text.rotation) || 0) > 0.01) return true;
  if (text.shadowEnabled) return true;
  if (text.uppercase) return true;
  if (text.gradientEnabled) return true;
  if (text.autoFit) return true;
  if (Number(text.fontWeight) && Number(text.fontWeight) !== 700) return true;
  if (Number(text.bgBorderWidth) > 0 || text.bgAccentBar) return true;
  if (Math.abs(Number(text.letterSpacing) || 0) > 0.01) return true;
  if (Math.abs((Number(text.lineHeight) || DEFAULT_LINE_HEIGHT) - DEFAULT_LINE_HEIGHT) > 0.01) return true;
  if (Number(text.maxWidth) > 0) return true;
  if (text.strokeEnabled && (animType === 'scale-in' || animType === 'bounce' || animType === 'pop' || animType === 'zoom-out')) return true;
  if (content.includes('\n') && (text.align === 'center' || text.align === 'right')) return true;
  if (text.outAnimation?.type) return true;
  return false;
}

export async function renderTextBadgeOverlay(
  text: OverlayTextLike | null | undefined,
  scaleFactor = 1,
  options: { theme?: BadgeThemeInput; themeId?: string | null } = {},
): Promise<RenderedTextBadgeOverlay | null> {
  if (!text || !isBadgeOverlayCandidate(text)) return null;
  if (typeof document === 'undefined') return null;

  const themeOrId = options?.theme ?? options?.themeId ?? null;
  if (isStyledBadgeText(text, themeOrId)) {
    const rendered = drawStyledBadgeToCanvas(text, {
      theme: options?.theme,
      themeId: options?.themeId,
      scale: scaleFactor,
      includeRotation: true,
    });
    if (!rendered) return null;
    const blob = await new Promise<Blob | null>((resolve) => rendered.canvas.toBlob(resolve, 'image/png'));
    releaseCanvasMemory(rendered.canvas);
    if (!blob) return null;
    return {
      blob,
      anchorX: rendered.anchorX,
      anchorY: rendered.anchorY,
    };
  }

  const scale = Math.max(0.5, Math.min(4, Number(scaleFactor) || 1));
  const rawContent = String(text.text || '');
  const content = text.uppercase ? rawContent.toUpperCase() : rawContent;
  const fittedBaseSize = resolveAutoFitFontSize(text, rawContent);
  const fontSize = fittedBaseSize * scale;
  const fontWeight = Number(text.fontWeight) || 700;
  const lineHeightRatio = Math.max(0.8, Math.min(2.5, Number(text.lineHeight) || DEFAULT_LINE_HEIGHT));
  const lineHeight = fontSize * lineHeightRatio;
  const letterSpacingPx = (Number(text.letterSpacing) || 0) * scale;
  const fontFamily = (text.font ? FONT_CSS[text.font] : undefined) || FONT_CSS.inter;
  const fontSpec = `${fontWeight} ${fontSize}px ${fontFamily}`;
  const align: CanvasTextAlign = text.align === 'center' || text.align === 'right' ? text.align : 'left';
  const hasBg = Boolean(text.bgEnabled);
  const hasAccentBar = hasBg && Boolean(text.bgAccentBar);
  const accentBarW = hasAccentBar ? Math.max(4, Math.round(6 * scale)) : 0;
  const padX = hasBg ? Math.max(0, Number(text.bgPaddingX ?? text.bgPadding ?? 12)) * scale : 0;
  const padLeft = padX + (hasAccentBar ? accentBarW + 6 * scale : 0);
  const padRight = padX;
  const padY = hasBg ? Math.max(0, Number(text.bgPaddingY ?? text.bgPadding ?? 12)) * scale : 0;
  const radius = hasBg ? Math.max(0, Number(text.bgRadius ?? 8)) * scale : 0;
  const bgBorderWidth = hasBg ? Math.max(0, Math.min(8, Number(text.bgBorderWidth) || 0)) * scale : 0;
  const strokeActive = Boolean(text.strokeEnabled && Number(text.strokeWidth) > 0);
  const strokeWidth = strokeActive ? Number(text.strokeWidth || 2) * 2 * scale : 0;
  const customShadow = Boolean(text.shadowEnabled);
  const defaultShadow = !hasBg && !strokeActive && !customShadow;
  const shadowBlurPx = customShadow
    ? Math.max(0, Number(text.shadowBlur ?? 12)) * scale
    : defaultShadow
      ? 8 * scale
      : 0;
  const shadowOffsetX = customShadow ? (Number(text.shadowOffsetX) || 0) * scale : 0;
  const shadowOffsetY = customShadow
    ? (Number.isFinite(Number(text.shadowOffsetY)) ? Number(text.shadowOffsetY) : 3) * scale
    : defaultShadow
      ? 2 * scale
      : 0;
  const rotationDeg = Number(text.rotation) || 0;
  const maxWidthPx = Number(text.maxWidth) > 0
    ? Math.max(40, Number(text.maxWidth)) * scale
    : 0;

  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');
  if (!measureCtx) return null;
  measureCtx.font = fontSpec;

  const lines = wrapTextLines(measureCtx, content, maxWidthPx, letterSpacingPx);
  let maxLineWidth = 0;
  for (const line of lines) {
    const w = measureLineWidth(measureCtx, line, letterSpacingPx);
    if (w > maxLineWidth) maxLineWidth = w;
  }
  const refMetrics = measureCtx.measureText('ÁÉÍÓÚgjpqy');
  const hasFontMetrics = Number.isFinite(refMetrics.fontBoundingBoxAscent)
    && Number.isFinite(refMetrics.fontBoundingBoxDescent)
    && (refMetrics.fontBoundingBoxAscent + refMetrics.fontBoundingBoxDescent) > 0;

  const contentWidth = maxWidthPx > 0 ? Math.min(maxWidthPx, Math.max(maxLineWidth, 2)) : maxLineWidth;
  const boxWidth = Math.max(2, Math.ceil(contentWidth + padLeft + padRight));
  const boxHeight = Math.max(2, Math.ceil(lines.length * lineHeight + padY * 2));
  const originX = boxWidth * computeBadgeAnchorFraction(align);
  const originY = 0;
  const extraBleed = Math.ceil(
    Math.max(
      strokeWidth / 2,
      bgBorderWidth,
      shadowBlurPx + Math.max(Math.abs(shadowOffsetX), Math.abs(shadowOffsetY))
    )
  ) + 6;

  const angleRad = (rotationDeg * Math.PI) / 180;
  const bounds = computeRotatedBounds(boxWidth, boxHeight, originX, originY, angleRad);
  const canvasWidth = Math.max(2, Math.ceil(bounds.maxX - bounds.minX) + extraBleed * 2);
  const canvasHeight = Math.max(2, Math.ceil(bounds.maxY - bounds.minY) + extraBleed * 2);
  const pivotX = -bounds.minX + extraBleed;
  const pivotY = -bounds.minY + extraBleed;

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.translate(pivotX, pivotY);
  if (angleRad !== 0) ctx.rotate(angleRad);
  ctx.translate(-originX, -originY);

  if (hasBg) {
    ctx.fillStyle = hexToRgba(text.bgColor || '#000000', text.bgOpacity ?? 0.7);
    drawRoundedRect(ctx, 0, 0, boxWidth, boxHeight, radius);
    ctx.fill();

    if (hasAccentBar) {
      ctx.save();
      drawRoundedRect(ctx, 0, 0, boxWidth, boxHeight, radius);
      ctx.clip();
      ctx.fillStyle = text.bgAccentColor || text.bgBorderColor || '#22d3ee';
      ctx.fillRect(0, 0, accentBarW, boxHeight);
      ctx.restore();
    }

    if (bgBorderWidth > 0) {
      ctx.save();
      ctx.strokeStyle = text.bgBorderColor || '#22d3ee';
      ctx.lineWidth = bgBorderWidth;
      drawRoundedRect(ctx, bgBorderWidth / 2, bgBorderWidth / 2, boxWidth - bgBorderWidth, boxHeight - bgBorderWidth, Math.max(0, radius - bgBorderWidth / 2));
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.font = fontSpec;
  const textX = align === 'center'
    ? padLeft + (boxWidth - padLeft - padRight) / 2
    : align === 'right'
      ? boxWidth - padRight
      : padLeft;

  const fontAscent = hasFontMetrics ? refMetrics.fontBoundingBoxAscent : 0;
  const fontHeight = hasFontMetrics
    ? refMetrics.fontBoundingBoxAscent + refMetrics.fontBoundingBoxDescent
    : fontSize;
  const halfLeading = (lineHeight - fontHeight) / 2;
  ctx.textBaseline = hasFontMetrics ? 'alphabetic' : 'middle';

  let fillStyle: string | CanvasGradient = text.color || '#ffffff';
  if (text.gradientEnabled && text.gradientColor) {
    const grad = ctx.createLinearGradient(0, padY, boxWidth, boxHeight - padY);
    grad.addColorStop(0, text.color || '#ffffff');
    grad.addColorStop(1, text.gradientColor);
    fillStyle = grad;
  }

  lines.forEach((line, index) => {
    const textY = hasFontMetrics
      ? padY + index * lineHeight + halfLeading + fontAscent
      : padY + (index + 0.5) * lineHeight;
    if (customShadow || defaultShadow) {
      ctx.save();
      ctx.shadowColor = customShadow ? (text.shadowColor || '#000000') : 'rgba(0, 0, 0, 0.7)';
      ctx.shadowBlur = shadowBlurPx;
      ctx.shadowOffsetX = shadowOffsetX;
      ctx.shadowOffsetY = shadowOffsetY;
      if (strokeActive) {
        ctx.lineWidth = strokeWidth;
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.strokeStyle = text.strokeColor || '#000000';
        drawLineWithSpacing(ctx, line, textX, textY, align, letterSpacingPx, 'stroke');
      }
      ctx.fillStyle = fillStyle;
      drawLineWithSpacing(ctx, line, textX, textY, align, letterSpacingPx, 'fill');
      ctx.restore();
    } else {
      if (strokeActive) {
        ctx.lineWidth = strokeWidth;
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.strokeStyle = text.strokeColor || '#000000';
        drawLineWithSpacing(ctx, line, textX, textY, align, letterSpacingPx, 'stroke');
      }
      ctx.fillStyle = fillStyle;
      drawLineWithSpacing(ctx, line, textX, textY, align, letterSpacingPx, 'fill');
    }
  });

  ctx.restore();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  releaseCanvasMemory(canvas);
  if (!blob) return null;

  return {
    blob,
    anchorX: Number((pivotX / canvasWidth).toFixed(6)),
    anchorY: Number((pivotY / canvasHeight).toFixed(6)),
  };
}

export function measureKaraokeTextWidth(text: OverlayTextLike | null | undefined): number | null {
  if (!text || typeof document === 'undefined') return null;
  const raw = String(text.text || '');
  const content = text.uppercase ? raw.toUpperCase() : raw;
  if (!content.trim()) return null;
  const fontSize = resolveAutoFitFontSize(text, raw);
  const fontWeight = Number(text.fontWeight) || 700;
  const fontFamily = (text.font ? FONT_CSS[text.font] : undefined) || FONT_CSS.inter;
  const ctx = getMeasureCtx();
  if (!ctx) return null;
  ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
  const lines = content.split(/\r?\n/);
  let maxW = 0;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    if (w > maxW) maxW = w;
  }
  return Math.round(maxW);
}

export async function renderClipTextBadgeOverlays(
  clips: Array<{ texts?: OverlayTextLike[] } | null | undefined> | null | undefined,
  exportConfig?: Parameters<typeof getExportEncodingSummary>[0],
  meta: { themeId?: string | null } | null = null,
): Promise<Array<Array<ClipTextOverlayResult | null>>> {
  if (!Array.isArray(clips) || clips.length === 0) return [];
  const summary = getExportEncodingSummary(exportConfig);
  const scaleFactor = (summary.width || BASE_EXPORT_WIDTH) / BASE_EXPORT_WIDTH;
  const themeId = meta?.themeId || null;

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Continue with fallback fonts if browser font readiness rejects.
    }
  }

  const rendered = new Map<string, Promise<RenderedTextBadgeOverlay | null>>();
  const renderOne = (text: OverlayTextLike): Promise<ClipTextOverlayResult | null> | ClipTextOverlayResult | null => {
    if (text.hidden) return null;
    if (text.animation?.type === 'karaoke') {
      const karaokeBaseWidth = measureKaraokeTextWidth(text);
      return karaokeBaseWidth ? { karaokeBaseWidth } : null;
    }
    if (!isBadgeOverlayCandidate(text)) return null;
    // La posición y el intervalo se aplican en FFmpeg, fuera del PNG.
    const { id, x, y, startOffset, endOffset, ...appearance } = text;
    const key = JSON.stringify(appearance);
    const cached = rendered.get(key);
    if (cached) return cached;
    const overlay = renderTextBadgeOverlay(text, scaleFactor, { themeId });
    rendered.set(key, overlay);
    return overlay;
  };

  if (detectMobileMemoryProfile()) {
    const results: Array<Array<ClipTextOverlayResult | null>> = [];
    for (const clip of clips) {
      const clipResults: Array<ClipTextOverlayResult | null> = [];
      for (const text of clip?.texts || []) {
        clipResults.push(await renderOne(text));
      }
      results.push(clipResults);
    }
    return results;
  }

  return Promise.all(
    clips.map((clip) => Promise.all((clip?.texts || []).map(renderOne)))
  );
}
