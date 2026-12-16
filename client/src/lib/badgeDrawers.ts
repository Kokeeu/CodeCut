import { FONT_CSS } from './fonts.ts';
import {
  DEFAULT_THEME_ID,
  TEMPLATE_THEMES,
  getTemplateTheme,
  inferThemeBadgeStyle,
  type ActiveTemplateTheme,
  type TemplateTheme,
  type ThemeBadgeStyle,
  type ThemeCjkStyle,
} from './templateThemes.ts';

export type BadgeStyleValue = 'auto' | 'classic' | ThemeBadgeStyle;

export interface BadgeStyleOption<T extends string = string> {
  value: T;
  label: string;
}

export interface BadgeTextLike {
  text?: string;
  uppercase?: boolean;
  size?: number;
  font?: string;
  fontWeight?: number;
  color?: string;
  align?: string;
  bgEnabled?: boolean;
  bgColor?: string;
  bgOpacity?: number;
  bgPadding?: number;
  bgPaddingX?: number | null;
  bgPaddingY?: number | null;
  bgRadius?: number;
  bgBorderWidth?: number;
  bgBorderColor?: string;
  bgAccentBar?: boolean;
  bgAccentColor?: string | null;
  letterSpacing?: number;
  lineHeight?: number;
  maxWidth?: number;
  autoFit?: boolean;
  rotation?: number;
  badgeStyle?: string | null;
  badgeSubtitle?: string;
  badgeSubtitlePosition?: string;
  themeRole?: string;
  dataKey?: string;
  animation?: { type?: string; duration?: number } | null;
  [key: string]: unknown;
}

export type BadgeThemeInput = string | TemplateTheme | null | undefined;

export interface RotatedBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface ResolvedBadgeFonts {
  mainFontId: string;
  subtitleFontId: string;
  cjkMode: ThemeCjkStyle;
  mainWeight: number;
  subtitleWeight: number;
  mainFontFamily: string;
  subtitleFontFamily: string;
}

export interface ResolvedBadgePalette {
  bg: string;
  primary: string;
  secondary: string;
  text: string;
  stroke: string;
  subtitleColor: string;
  subtitleStroke: string;
}

export interface ResolvedBadgeConfig {
  style: ThemeBadgeStyle;
  theme: ActiveTemplateTheme | null;
  fonts: ResolvedBadgeFonts;
  palette: ResolvedBadgePalette;
  align: CanvasTextAlign;
  bgOpacity: number;
  lines: string[];
  fittedSize: number;
  fontSpec: string;
  letterSpacing: number;
  lineHeight: number;
  refMetrics: TextMetrics | null;
  hasTriangles: boolean;
  triangleSlot: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
  boxWidth: number;
  boxHeight: number;
  bleedLeft: number;
  bleedRight: number;
  bleedTop: number;
  bleedBottom: number;
  canvasLogicalW: number;
  canvasLogicalH: number;
  originX: number;
  pivotX: number;
  pivotY: number;
  subtitle: string;
  subtitlePosition: 'top' | 'bottom';
  subSize: number;
  subTracking: number;
  subFontSpec: string;
  subTextWidth: number;
  subHeight: number;
  subGap: number;
}

export interface DrawStyledBadgeOptions {
  theme?: BadgeThemeInput;
  themeId?: string | null;
  scale?: number;
  includeRotation?: boolean;
}

export interface DrawnStyledBadge {
  canvas: HTMLCanvasElement;
  style: ThemeBadgeStyle;
  boxWidth: number;
  boxHeight: number;
  bleedLeft: number;
  bleedRight: number;
  bleedTop: number;
  bleedBottom: number;
  pivotX: number;
  pivotY: number;
  canvasWidth: number;
  canvasHeight: number;
  logicalWidth: number;
  logicalHeight: number;
  anchorX: number;
  anchorY: number;
}

const DEFAULT_LINE_HEIGHT = 1.2;
const NON_BADGE_ANIMATIONS = new Set(['typewriter', 'karaoke']);
const PROCEDURAL_BADGE_STYLES = new Set<string>(['editorial', 'doodle', 'manga', 'cyber']);
const SINGLE_WEIGHT_FONTS = new Set(['anton', 'bangers', 'bebasneue', 'pacifico', 'permanentmarker']);
const SERIF_FONTS = new Set(['playfair', 'cinzel']);
const TEMPLATE_DARK_SURFACES = new Set(['#000000', '#050a1c', '#060b15', '#080e1c', '#0a0a0a', '#0b080c', '#0b1020', '#0c0a09', '#0f0720', '#140808', '#1a0b24']);
const COMPACT_KICKER_RE = /^(AHORA SUENA|NOW PLAYING|EN VIVO|LIVE|NUEVO|NEW|PLAYING)$/i;

function isProceduralBadgeStyle(value: unknown): value is ThemeBadgeStyle {
  return typeof value === 'string' && PROCEDURAL_BADGE_STYLES.has(value);
}

export const BADGE_STYLE_OPTIONS: BadgeStyleOption<BadgeStyleValue>[] = [
  { value: 'auto', label: 'Según tema' },
  { value: 'classic', label: 'Clásico' },
  { value: 'editorial', label: 'Editorial' },
  { value: 'doodle', label: 'Doodle' },
  { value: 'manga', label: 'Manga' },
  { value: 'cyber', label: 'Cyber' },
];

export const THEME_BADGE_STYLE_OPTIONS: BadgeStyleOption<ThemeBadgeStyle>[] = [
  { value: 'editorial', label: 'Editorial' },
  { value: 'doodle', label: 'Doodle' },
  { value: 'manga', label: 'Manga' },
  { value: 'cyber', label: 'Cyber' },
];

let sharedMeasureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedMeasureCtx) {
    const canvas = document.createElement('canvas');
    sharedMeasureCtx = canvas.getContext('2d');
  }
  return sharedMeasureCtx;
}

const halftoneCache = new Map<string, HTMLCanvasElement>();
const MAX_HALFTONE_CACHE = 32;

function normalizeHex(hex: unknown, fallback: string): string;
function normalizeHex(hex: unknown, fallback?: null): string | null;
function normalizeHex(hex: unknown, fallback: string | null = null): string | null {
  const raw = String(hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return fallback;
  return `#${raw.toLowerCase()}`;
}

function hexToRgb(hex: unknown): { r: number; g: number; b: number } {
  const safe = normalizeHex(hex, '#000000').slice(1);
  return {
    r: parseInt(safe.slice(0, 2), 16),
    g: parseInt(safe.slice(2, 4), 16),
    b: parseInt(safe.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  return `#${[clampByte(r), clampByte(g), clampByte(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function mixHex(hexA: string, hexB: string, weightB = 0.5): string {
  const w = Math.max(0, Math.min(1, Number(weightB) || 0));
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex(
    a.r * (1 - w) + b.r * w,
    a.g * (1 - w) + b.g * w,
    a.b * (1 - w) + b.b * w
  );
}

export function hexToRgba(hex: unknown, alpha: unknown = 1): string {
  const { r, g, b } = hexToRgb(hex);
  const a = Math.max(0, Math.min(1, Number.isFinite(Number(alpha)) ? Number(alpha) : 0.7));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function isLightHex(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  return (r * 299 + g * 587 + b * 114) / 1000 > 152;
}

function isVeryDarkHex(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  return (r * 299 + g * 587 + b * 114) / 1000 < 48;
}

function isNeutralHex(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  return Math.max(r, g, b) - Math.min(r, g, b) < 28;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function pickContrastingInk(bgHex: string, darkCandidate = '#111827', lightCandidate = '#ffffff'): string {
  const dark = normalizeHex(darkCandidate, '#111827');
  const light = normalizeHex(lightCandidate, '#ffffff');
  return contrastRatio(dark, bgHex) >= contrastRatio(light, bgHex) ? dark : light;
}

function withCjkFallback(fontCss: string, cjkMode: ThemeCjkStyle = 'sans'): string {
  const base = String(fontCss || FONT_CSS.inter);
  const cjk = cjkMode === 'serif'
    ? '"Noto Serif JP", "Yu Mincho", "Hiragino Mincho ProN"'
    : '"Noto Sans JP", "Yu Gothic UI", "Hiragino Sans"';
  if (/,\s*(sans-serif|serif|monospace|cursive)\s*$/i.test(base)) {
    return base.replace(/,\s*(sans-serif|serif|monospace|cursive)\s*$/i, `, ${cjk}, $1`);
  }
  return `${base}, ${cjk}, sans-serif`;
}

export function computeBadgeAnchorFraction(align?: string): number {
  if (align === 'center') return 0.5;
  if (align === 'right') return 1;
  return 0;
}

export function computeRotatedBounds(
  width: number,
  height: number,
  originX: number,
  originY: number,
  angleRad: number,
): RotatedBounds {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const corners: Array<[number, number]> = [
    [-originX, -originY],
    [width - originX, -originY],
    [width - originX, height - originY],
    [-originX, height - originY],
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [cx, cy] of corners) {
    const rx = cx * cos - cy * sin;
    const ry = cx * sin + cy * cos;
    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (ry < minY) minY = ry;
    if (ry > maxY) maxY = ry;
  }
  return { minX, maxX, minY, maxY };
}

export function measureLineWidth(
  ctx: CanvasRenderingContext2D,
  line: string,
  letterSpacingPx: number,
): number {
  if (!line) return 0;
  if (!letterSpacingPx) return ctx.measureText(line).width;
  const chars = Array.from(line);
  let total = 0;
  for (let i = 0; i < chars.length; i += 1) {
    total += ctx.measureText(chars[i]).width;
    if (i < chars.length - 1) total += letterSpacingPx;
  }
  return Math.max(0, total);
}

export function drawLineWithSpacing(
  ctx: CanvasRenderingContext2D,
  line: string,
  anchorX: number,
  y: number,
  align: CanvasTextAlign,
  letterSpacingPx: number,
  mode: 'fill' | 'stroke',
): void {
  if (!line) return;
  if (!letterSpacingPx) {
    ctx.textAlign = align;
    if (mode === 'stroke') ctx.strokeText(line, anchorX, y);
    else ctx.fillText(line, anchorX, y);
    return;
  }
  const totalWidth = measureLineWidth(ctx, line, letterSpacingPx);
  let cursorX = align === 'center'
    ? anchorX - totalWidth / 2
    : align === 'right'
      ? anchorX - totalWidth
      : anchorX;
  ctx.textAlign = 'left';
  for (const ch of Array.from(line)) {
    if (mode === 'stroke') ctx.strokeText(ch, cursorX, y);
    else ctx.fillText(ch, cursorX, y);
    cursorX += ctx.measureText(ch).width + letterSpacingPx;
  }
}

export function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  rawText: unknown,
  maxWidthPx: number,
  letterSpacingPx = 0,
): string[] {
  const paragraphs = String(rawText || '').split(/\r?\n/);
  if (!maxWidthPx || maxWidthPx <= 0) return paragraphs;
  const result: string[] = [];
  for (const paragraph of paragraphs) {
    if (!paragraph) {
      result.push('');
      continue;
    }
    const words = paragraph.split(/(\s+)/);
    let current = '';
    for (const token of words) {
      if (!token) continue;
      const candidate = current + token;
      if (current && measureLineWidth(ctx, candidate.trimEnd(), letterSpacingPx) > maxWidthPx) {
        result.push(current.trimEnd());
        current = token.trimStart();
      } else {
        current = candidate;
      }
    }
    if (current || paragraphs.length === 1) result.push(current.trimEnd());
  }
  return result.length > 0 ? result : [''];
}

function resolveThemeObject(themeOrId: BadgeThemeInput): ActiveTemplateTheme | null {
  if (!themeOrId) return null;
  if (typeof themeOrId === 'string') {
    if (themeOrId === DEFAULT_THEME_ID) return null;
    return getTemplateTheme(themeOrId);
  }
  if (typeof themeOrId === 'object' && !themeOrId.isDefault) return themeOrId;
  return null;
}

export function resolveEffectiveBadgeStyle(
  text: BadgeTextLike | null | undefined,
  themeOrId: BadgeThemeInput = null,
): ThemeBadgeStyle | null {
  if (!text || !text.bgEnabled) return null;
  const animType = text.animation?.type;
  if (animType && NON_BADGE_ANIMATIONS.has(animType)) return null;
  const requested = text.badgeStyle;
  if (!requested || requested === 'classic') return null;
  if (isProceduralBadgeStyle(requested)) return requested;
  if (requested === 'auto') {
    const theme = resolveThemeObject(themeOrId);
    if (theme) return inferThemeBadgeStyle(theme);
    return TEMPLATE_THEMES[0]?.style?.badgeStyle || 'doodle';
  }
  return null;
}

export function resolveBadgeFonts(
  text: BadgeTextLike | null | undefined,
  themeOrId: BadgeThemeInput = null,
  effectiveStyle: ThemeBadgeStyle = 'doodle',
): ResolvedBadgeFonts {
  const theme = resolveThemeObject(themeOrId);
  const defaultTheme = TEMPLATE_THEMES[0];
  const mainFontId = text?.font || theme?.fonts?.badge || 'spacegrotesk';
  const subtitleFontId = theme?.fonts?.badgeSubtitle
    || (effectiveStyle === 'manga'
      ? 'oswald'
      : effectiveStyle === 'doodle'
        ? 'poppins'
        : defaultTheme?.fonts?.badgeSubtitle || 'jetbrainsmono');
  const cjkMode: ThemeCjkStyle = theme?.fonts?.cjk || (SERIF_FONTS.has(mainFontId) ? 'serif' : 'sans');
  const rawWeight = Number(text?.fontWeight) || 700;
  const mainWeight = SINGLE_WEIGHT_FONTS.has(mainFontId) ? 400 : rawWeight;
  const subtitleWeight = SINGLE_WEIGHT_FONTS.has(subtitleFontId) ? 400 : 700;

  return {
    mainFontId,
    subtitleFontId,
    cjkMode,
    mainWeight,
    subtitleWeight,
    mainFontFamily: withCjkFallback(FONT_CSS[mainFontId] || FONT_CSS.inter, cjkMode),
    subtitleFontFamily: withCjkFallback(FONT_CSS[subtitleFontId] || FONT_CSS.jetbrainsmono, cjkMode),
  };
}

function extractTextAccent(text: BadgeTextLike | null | undefined): string {
  const accentColor = normalizeHex(text?.bgAccentColor);
  if (accentColor) return accentColor;
  const borderColor = normalizeHex(text?.bgBorderColor);
  if (borderColor && Number(text?.bgBorderWidth) > 0) return borderColor;
  const bgColor = normalizeHex(text?.bgColor);
  if (bgColor && !isVeryDarkHex(bgColor) && !isNeutralHex(bgColor)) return bgColor;
  const textColor = normalizeHex(text?.color);
  if (textColor && !isVeryDarkHex(textColor) && !isNeutralHex(textColor)) return textColor;
  if (borderColor && borderColor !== '#22d3ee') return borderColor;
  if (bgColor && !isVeryDarkHex(bgColor)) return bgColor;
  return borderColor || '#22d3ee';
}

export function resolveBadgePalette(
  text: BadgeTextLike | null | undefined,
  themeOrId: BadgeThemeInput = null,
  effectiveStyle: ThemeBadgeStyle = 'doodle',
): ResolvedBadgePalette {
  const theme = resolveThemeObject(themeOrId);
  const textBg = normalizeHex(text?.bgColor);
  const textColor = normalizeHex(text?.color);
  const textBorder = normalizeHex(text?.bgBorderColor);
  const textAccent = normalizeHex(text?.bgAccentColor);

  if (theme) {
    const c = theme.colors;
    const themeAccent = normalizeHex(c.accent, '#22d3ee');
    const themeSecondary = normalizeHex(c.secondary, themeAccent);
    const themeSurface = normalizeHex(c.surface, '#080e1c');
    const themeStroke = normalizeHex(c.stroke, '#111827');
    const themeBorder = normalizeHex(c.border, themeAccent);
    const themePrimaryText = normalizeHex(c.primary, '#ffffff');
    const themeAccentInk = normalizeHex(c.accentInk, pickContrastingInk(themeAccent));
    const themeMuted = normalizeHex(c.muted, '#e2e8f0');

    const knownBgs = new Set([themeAccent, themeSurface, '#000000']);
    const knownTexts = new Set([themeAccentInk, themeMuted, themeAccent, themePrimaryText, '#ffffff']);
    const knownBorders = new Set([themeBorder, themeAccent, '#22d3ee']);

    const manualBg = textBg && !knownBgs.has(textBg) ? textBg : null;
    const manualText = textColor && !knownTexts.has(textColor) ? textColor : null;
    const manualBorder = textBorder && !knownBorders.has(textBorder) ? textBorder : null;
    const manualAccent = textAccent;

    const primary = manualAccent ?? manualBorder ?? themeAccent;
    let secondary = themeSecondary;
    if (secondary === primary) {
      secondary = mixHex(primary, '#ffffff', 0.52);
    }

    if (effectiveStyle === 'doodle') {
      const bg = manualBg
        ?? (theme.style?.lightSurface
          ? themeSurface
          : mixHex('#fffdf9', primary, text?.themeRole === 'pill-dark' ? 0.2 : 0.14));
      const darkInk = isLightHex(themeStroke) ? '#14111c' : themeStroke;
      const stroke = isLightHex(bg) ? darkInk : '#09090b';
      const ink = manualText && contrastRatio(manualText, bg) >= 2.8
        ? manualText
        : pickContrastingInk(bg, darkInk, '#ffffff');
      const tailColor = isVeryDarkHex(primary) ? mixHex(primary, '#ffffff', 0.35) : primary;
      const tapeColor = isLightHex(secondary) ? secondary : mixHex(secondary, '#ffffff', 0.45);
      return {
        bg,
        primary: tailColor,
        secondary: tapeColor,
        text: ink,
        stroke,
        subtitleColor: '#ffffff',
        subtitleStroke: '#0b0a14',
      };
    }

    if (effectiveStyle === 'editorial') {
      const bg = manualBg ?? themeSurface;
      const ink = manualText && contrastRatio(manualText, bg) >= 2.8
        ? manualText
        : pickContrastingInk(bg, '#111827', themePrimaryText);
      const stroke = isLightHex(bg) ? '#111827' : themePrimaryText;
      const accentBar = contrastRatio(primary, bg) >= 1.6 ? primary : stroke;
      return {
        bg,
        primary: accentBar,
        secondary,
        text: ink,
        stroke,
        subtitleColor: '#ffffff',
        subtitleStroke: '#09090b',
      };
    }

    if (effectiveStyle === 'manga') {
      const isPillAccent = text?.themeRole === 'pill-accent';
      const isHighContrastInk = theme.id === 'manga-ink';
      const bg = manualBg
        ?? (isPillAccent
          ? themeAccent
          : isHighContrastInk
            ? '#fffdf8'
            : themeSurface);
      const stroke = '#0a0a0a';
      const ink = manualText && contrastRatio(manualText, bg) >= 2.8
        ? manualText
        : pickContrastingInk(bg, '#0a0a0a', '#ffffff');
      return {
        bg,
        primary,
        secondary,
        text: ink,
        stroke,
        subtitleColor: pickContrastingInk(primary, '#0a0a0a', '#ffffff'),
        subtitleStroke: '#0a0a0a',
      };
    }

    // cyber
    const bg = manualBg
      ?? (isLightHex(themeSurface) ? '#080e1c' : themeSurface);
    const preferredCyberInk = text?.themeRole === 'pill-accent'
      ? '#ffffff'
      : (contrastRatio(primary, bg) >= 4.2 ? primary : '#f8fafc');
    const ink = manualText && contrastRatio(manualText, bg) >= 2.8
      ? manualText
      : pickContrastingInk(bg, '#080e1c', preferredCyberInk);
    return {
      bg,
      primary,
      secondary,
      text: ink,
      stroke: primary,
      subtitleColor: contrastRatio(primary, '#080e1c') >= 3.5 ? primary : '#f8fafc',
      subtitleStroke: '#050a1c',
    };
  }

  // Original theme (default): derive colors from the text's own properties.
  const extractedAccent = extractTextAccent(text);
  const softSecondary = mixHex(extractedAccent, '#ffffff', 0.56);

  if (effectiveStyle === 'doodle') {
    const customSurface = textBg
      && textBg !== extractedAccent
      && !TEMPLATE_DARK_SURFACES.has(textBg)
      ? textBg
      : null;
    const bg = customSurface ?? mixHex('#fffdf9', extractedAccent, 0.15);
    const stroke = '#141521';
    const ink = textColor && customSurface && contrastRatio(textColor, bg) >= 2.8
      ? textColor
      : pickContrastingInk(bg, '#141521', '#ffffff');
    return {
      bg,
      primary: extractedAccent,
      secondary: softSecondary,
      text: ink,
      stroke,
      subtitleColor: '#ffffff',
      subtitleStroke: '#0b0a14',
    };
  }

  if (effectiveStyle === 'editorial') {
    const bg = textBg || '#060b15';
    const ink = textColor && contrastRatio(textColor, bg) >= 2.8
      ? textColor
      : pickContrastingInk(bg, '#111827', '#ffffff');
    const stroke = isLightHex(bg) ? '#111827' : '#ffffff';
    return {
      bg,
      primary: extractedAccent,
      secondary: softSecondary,
      text: ink,
      stroke,
      subtitleColor: '#ffffff',
      subtitleStroke: '#09090b',
    };
  }

  if (effectiveStyle === 'manga') {
    const bg = textBg || '#fffdf8';
    const stroke = '#0a0a0a';
    const ink = textColor && contrastRatio(textColor, bg) >= 2.8
      ? textColor
      : pickContrastingInk(bg, '#0a0a0a', '#ffffff');
    return {
      bg,
      primary: extractedAccent,
      secondary: softSecondary,
      text: ink,
      stroke,
      subtitleColor: pickContrastingInk(extractedAccent, '#0a0a0a', '#ffffff'),
      subtitleStroke: '#0a0a0a',
    };
  }

  // cyber (Original)
  const bg = textBg && !isLightHex(textBg) ? textBg : '#060b15';
  const ink = textColor && contrastRatio(textColor, bg) >= 2.8
    ? textColor
    : pickContrastingInk(bg, '#060b15', '#ffffff');
  return {
    bg,
    primary: extractedAccent,
    secondary: softSecondary,
    text: ink,
    stroke: extractedAccent,
    subtitleColor: contrastRatio(extractedAccent, '#060b15') >= 3.5 ? extractedAccent : '#ffffff',
    subtitleStroke: '#060b15',
  };
}

function shouldUseCompactTriangles(text: BadgeTextLike | null | undefined, baseContent: string): boolean {
  const trimmed = baseContent.trim();
  if (!trimmed || trimmed.includes('\n')) return false;
  if (/[【】[\]▸◂]/.test(trimmed)) return false;
  if (text?.dataKey === 'kicker' || COMPACT_KICKER_RE.test(trimmed)) return true;
  return false;
}

function shouldWrapJapaneseBrackets(baseContent: string): boolean {
  const trimmed = baseContent.trim();
  if (!trimmed || trimmed.includes('\n')) return false;
  if (/[【】[\]▸◂]/.test(trimmed)) return false;
  return true;
}

function fitBadgeFontSize(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  baseSize: number,
  fontWeight: number,
  fontFamily: string,
  letterSpacing: number,
  safeMaxW: number,
): number {
  if (!safeMaxW || safeMaxW <= 0) return baseSize;
  const measureLongest = (size: number): number => {
    ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
    let maxW = 0;
    for (const line of lines) {
      const w = measureLineWidth(ctx, line, letterSpacing);
      if (w > maxW) maxW = w;
    }
    return maxW;
  };
  const longest = measureLongest(baseSize);
  if (longest <= safeMaxW || longest <= 0) return baseSize;
  const minSize = Math.max(14, Math.round(baseSize * 0.45));
  let fitted = Math.max(minSize, Math.floor(baseSize * (safeMaxW / longest)));
  while (fitted > minSize && measureLongest(fitted) > safeMaxW) {
    fitted -= 1;
  }
  return fitted;
}

export function resolveBadgeConfig(
  text: BadgeTextLike | null | undefined,
  themeOrId: BadgeThemeInput = null,
): ResolvedBadgeConfig | null {
  if (!text) return null;
  const style = resolveEffectiveBadgeStyle(text, themeOrId);
  if (!style) return null;
  const theme = resolveThemeObject(themeOrId);
  const fonts = resolveBadgeFonts(text, theme, style);
  const palette = resolveBadgePalette(text, theme, style);
  const rawContent = String(text.text || '');
  const baseContent = text.uppercase ? rawContent.toUpperCase() : rawContent;
  const subtitle = String(text.badgeSubtitle || '').trim();
  const subtitlePosition: 'top' | 'bottom' = text.badgeSubtitlePosition === 'top' ? 'top' : 'bottom';
  const align: CanvasTextAlign = text.align === 'center' || text.align === 'right' ? text.align : 'left';
  const bgOpacity = Math.max(0, Math.min(1, Number.isFinite(Number(text.bgOpacity)) ? Number(text.bgOpacity) : 0.92));

  const useCompactTriangles = style === 'doodle' && shouldUseCompactTriangles(text, baseContent);
  const canUseBrackets = (style === 'editorial' || (style === 'doodle' && !useCompactTriangles))
    && shouldWrapJapaneseBrackets(baseContent);

  const rawLetterSpacing = Number(text.letterSpacing) || 0;
  const letterSpacing = style === 'editorial'
    ? Math.max(2.5, rawLetterSpacing)
    : style === 'cyber'
      ? Math.max(2, rawLetterSpacing)
      : style === 'manga'
        ? Math.max(1.5, rawLetterSpacing)
        : rawLetterSpacing;

  const baseSize = Math.max(12, Math.min(400, Number(text.size) || 28));
  const lineHeightRatio = Math.max(0.85, Math.min(2.5, Number(text.lineHeight) || DEFAULT_LINE_HEIGHT));
  const basePadX = Math.max(8, Number(text.bgPaddingX ?? text.bgPadding ?? 16));
  const basePadY = Math.max(6, Number(text.bgPaddingY ?? text.bgPadding ?? 9));

  const padLeft = style === 'editorial'
    ? basePadX + 10
    : style === 'doodle'
      ? basePadX + 10
      : style === 'manga'
        ? basePadX + 12
        : basePadX + 12;
  const padRight = style === 'editorial'
    ? basePadX + 6
    : style === 'doodle'
      ? basePadX + 10
      : style === 'manga'
        ? basePadX + 12
        : basePadX + 12;
  const padTop = style === 'doodle' ? basePadY + 3 : basePadY;
  const padBottom = style === 'doodle' ? basePadY + 3 : basePadY;

  const approxBleedX = style === 'doodle' ? 56 : style === 'cyber' ? 28 : style === 'manga' ? 32 : 18;
  const requestedMaxW = Number(text.maxWidth) > 0 ? Math.max(120, Number(text.maxWidth)) : 0;

  const ctx = getMeasureCtx();
  let decoratedText = canUseBrackets ? `【 ${baseContent.trim()} 】` : baseContent;
  let fittedSize = baseSize;
  const triangleBudget = useCompactTriangles ? baseSize * 1.4 : 0;
  const canvasSafeMaxW = Math.max(180, 1040 - padLeft - padRight - approxBleedX * 2 - triangleBudget);

  if (ctx && text.autoFit) {
    const targetMaxW = requestedMaxW > 0 ? requestedMaxW : 940;
    const safeMaxW = Math.min(targetMaxW * 0.98, canvasSafeMaxW);
    fittedSize = fitBadgeFontSize(
      ctx,
      decoratedText.split(/\r?\n/),
      baseSize,
      fonts.mainWeight,
      fonts.mainFontFamily,
      letterSpacing,
      safeMaxW
    );
  }

  const fontSpec = `${fonts.mainWeight} ${fittedSize}px ${fonts.mainFontFamily}`;
  let lines = decoratedText.split(/\r?\n/);
  if (ctx) {
    ctx.font = fontSpec;
    if (requestedMaxW > 0) {
      const wrapLimit = Math.min(requestedMaxW, canvasSafeMaxW);
      lines = wrapTextLines(ctx, decoratedText, wrapLimit, letterSpacing);
      if (canUseBrackets && lines.length > 1) {
        decoratedText = baseContent;
        lines = wrapTextLines(ctx, baseContent, wrapLimit, letterSpacing);
      }
    }
  }

  let maxLineWidth = 0;
  let refMetrics: TextMetrics | null = null;
  if (ctx) {
    ctx.font = fontSpec;
    for (const line of lines) {
      const w = measureLineWidth(ctx, line, letterSpacing);
      if (w > maxLineWidth) maxLineWidth = w;
    }
    refMetrics = ctx.measureText('ÁÉÍÓÚgjpqy【】');
  } else {
    maxLineWidth = Math.max(40, decoratedText.length * fittedSize * 0.62);
  }

  const hasTriangles = useCompactTriangles && lines.length === 1;
  const triangleSlot = hasTriangles ? Math.round(fittedSize * 0.72) : 0;
  const lineHeight = fittedSize * lineHeightRatio;
  const contentWidth = Math.max(maxLineWidth, 2);

  const boxWidth = Math.max(56, Math.ceil(contentWidth + padLeft + padRight + triangleSlot * 2));
  const boxHeight = Math.max(26, Math.ceil(lines.length * lineHeight + padTop + padBottom));

  const subSize = style === 'doodle'
    ? Math.max(13, Math.round(fittedSize * 0.52))
    : style === 'editorial'
      ? Math.max(12, Math.round(fittedSize * 0.46))
      : Math.max(12, Math.round(fittedSize * 0.44));
  const subTracking = style === 'editorial' || style === 'cyber' ? 2.2 : 1.2;
  const subFontSpec = `${fonts.subtitleWeight} ${subSize}px ${fonts.subtitleFontFamily}`;
  let subTextWidth = 0;
  if (subtitle && ctx) {
    ctx.font = subFontSpec;
    subTextWidth = measureLineWidth(ctx, subtitle, subTracking);
  } else if (subtitle) {
    subTextWidth = subtitle.length * subSize * 0.72;
  }

  const subHeight = subtitle ? Math.ceil(subSize * 1.38) : 0;
  const subExtraWidth = subtitle
    ? (style === 'manga' ? 22 : style === 'cyber' ? 28 : style === 'editorial' ? 36 : 8)
    : 0;
  const subGap = style === 'manga' ? 5 : style === 'cyber' ? 7 : style === 'doodle' ? 9 : 8;
  const subOverflowX = subtitle
    ? Math.max(0, Math.ceil((subTextWidth + subExtraWidth - boxWidth) / 2) + 12)
    : 0;

  let bleedLeft = 18;
  let bleedRight = 18;
  let bleedTop = 16;
  let bleedBottom = 16;

  if (style === 'editorial') {
    bleedLeft = Math.max(18, subOverflowX);
    bleedRight = Math.max(18, subOverflowX);
    bleedTop = 16 + (subtitle && subtitlePosition === 'top' ? subHeight + subGap : 0);
    bleedBottom = 16 + (subtitle && subtitlePosition === 'bottom' ? subHeight + subGap : 0);
  } else if (style === 'doodle') {
    const tailW = Math.max(24, Math.min(36, Math.round(boxHeight * 0.56)));
    bleedLeft = Math.max(tailW + 24, subOverflowX);
    bleedRight = Math.max(tailW + 24, subOverflowX);
    bleedTop = 26 + (subtitle && subtitlePosition === 'top' ? subHeight + subGap : 0);
    bleedBottom = 22 + (subtitle && subtitlePosition === 'bottom' ? subHeight + subGap : 0);
  } else if (style === 'manga') {
    const skew = Math.min(12, Math.max(6, Math.round(boxHeight * 0.16)));
    bleedLeft = Math.max(22 + skew, subOverflowX);
    bleedRight = Math.max(24 + skew, subOverflowX);
    bleedTop = 18 + (subtitle && subtitlePosition === 'top' ? subHeight + subGap + 8 : 0);
    bleedBottom = 20 + (subtitle && subtitlePosition === 'bottom' ? subHeight + subGap + 8 : 0);
  } else if (style === 'cyber') {
    bleedLeft = Math.max(28, subOverflowX);
    bleedRight = Math.max(28, subOverflowX);
    bleedTop = 16 + (subtitle && subtitlePosition === 'top' ? subHeight + subGap + 6 : 0);
    bleedBottom = 16 + (subtitle && subtitlePosition === 'bottom' ? subHeight + subGap + 6 : 0);
  }

  const canvasLogicalW = Math.ceil(boxWidth + bleedLeft + bleedRight);
  const canvasLogicalH = Math.ceil(boxHeight + bleedTop + bleedBottom);
  const originX = boxWidth * computeBadgeAnchorFraction(align);
  const pivotX = bleedLeft + originX;
  const pivotY = bleedTop;

  return {
    style,
    theme,
    fonts,
    palette,
    align,
    bgOpacity,
    lines,
    fittedSize,
    fontSpec,
    letterSpacing,
    lineHeight,
    refMetrics,
    hasTriangles,
    triangleSlot,
    padLeft,
    padRight,
    padTop,
    padBottom,
    boxWidth,
    boxHeight,
    bleedLeft,
    bleedRight,
    bleedTop,
    bleedBottom,
    canvasLogicalW,
    canvasLogicalH,
    originX,
    pivotX,
    pivotY,
    subtitle,
    subtitlePosition,
    subSize,
    subTracking,
    subFontSpec,
    subTextWidth,
    subHeight,
    subGap,
  };
}

function getHalftonePattern(
  ctx: CanvasRenderingContext2D,
  color: string,
  alpha = 0.16,
): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  const key = `${color}|${alpha}`;
  let tile = halftoneCache.get(key);
  if (!tile) {
    tile = document.createElement('canvas');
    tile.width = 10;
    tile.height = 10;
    const tctx = tile.getContext('2d');
    if (tctx) {
      tctx.fillStyle = hexToRgba(color, alpha);
      tctx.beginPath();
      tctx.arc(2.5, 2.5, 1.45, 0, Math.PI * 2);
      tctx.arc(7.5, 7.5, 1.45, 0, Math.PI * 2);
      tctx.fill();
    }
    if (halftoneCache.size >= MAX_HALFTONE_CACHE) {
      const oldest = halftoneCache.keys().next().value;
      if (oldest !== undefined) halftoneCache.delete(oldest);
    }
    halftoneCache.set(key, tile);
  }
  return ctx.createPattern(tile, 'repeat');
}

function drawOrganicRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  wave = 2.2,
): void {
  const midX = x + w / 2;
  const midY = y + h / 2;
  const sideBow = Math.min(1.6, h * 0.03);
  ctx.beginPath();
  ctx.moveTo(x, y + 1.5);
  ctx.quadraticCurveTo(midX, y - wave, x + w, y + 1.5);
  ctx.quadraticCurveTo(x + w + sideBow, midY, x + w, y + h - 1.5);
  ctx.quadraticCurveTo(midX, y + h - wave - 0.5, x, y + h - 1.5);
  ctx.quadraticCurveTo(x - sideBow, midY, x, y + 1.5);
  ctx.closePath();
}

function drawWashiTape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  length: number,
  thickness: number,
  angleRad: number,
  fillColor: string,
  strokeColor: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  const hw = length / 2;
  const hh = thickness / 2;
  const jag = 2.2;
  ctx.beginPath();
  ctx.moveTo(-hw, -hh);
  ctx.lineTo(hw, -hh);
  ctx.lineTo(hw - jag, -hh / 3);
  ctx.lineTo(hw + 0.6, hh / 3);
  ctx.lineTo(hw - jag * 0.7, hh);
  ctx.lineTo(-hw, hh);
  ctx.lineTo(-hw + jag, hh / 3);
  ctx.lineTo(-hw - 0.6, -hh / 3);
  ctx.closePath();

  ctx.fillStyle = hexToRgba(fillColor, 0.94);
  ctx.fill();

  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 1.4;
  for (let dx = -hw - hh; dx < hw + hh; dx += 6) {
    ctx.beginPath();
    ctx.moveTo(dx, -hh - 2);
    ctx.lineTo(dx + hh * 1.2, hh + 2);
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1.75;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawSparkle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  fillColor: string,
  strokeColor: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  const inner = r * 0.26;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(inner * 0.5, -inner * 0.5, r, 0);
  ctx.quadraticCurveTo(inner * 0.5, inner * 0.5, 0, r);
  ctx.quadraticCurveTo(-inner * 0.5, inner * 0.5, -r, 0);
  ctx.quadraticCurveTo(-inner * 0.5, -inner * 0.5, 0, -r);
  ctx.closePath();
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawHollowStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  fillColor: string,
  strokeColor: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  const innerR = outerR * 0.44;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const rad = i % 2 === 0 ? outerR : innerR;
    const px = Math.cos(angle) * rad;
    const py = Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawTinyCross(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  arm: number,
  strokeColor: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-arm, 0);
  ctx.lineTo(arm, 0);
  ctx.moveTo(0, -arm);
  ctx.lineTo(0, arm);
  ctx.stroke();

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-arm, 0);
  ctx.lineTo(arm, 0);
  ctx.moveTo(0, -arm);
  ctx.lineTo(0, arm);
  ctx.stroke();
  ctx.restore();
}

function drawMusicNote(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  fillColor: string,
  haloColor: string,
  doubled = false,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  const drawShape = () => {
    if (doubled) {
      ctx.beginPath();
      ctx.ellipse(-5.5, 4.5, 3.2, 2.3, -0.35, 0, Math.PI * 2);
      ctx.ellipse(5, 2.8, 3.2, 2.3, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-2.7, 4);
      ctx.lineTo(-2.7, -6.5);
      ctx.lineTo(7.8, -8.5);
      ctx.lineTo(7.8, 2.3);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-2.7, -5.2);
      ctx.lineTo(7.8, -7.2);
      ctx.lineWidth = 2.6;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.ellipse(-1.5, 4.5, 3.2, 2.3, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(1.3, 4);
      ctx.lineTo(1.3, -7);
      ctx.quadraticCurveTo(6.5, -5.5, 6, -1);
      ctx.stroke();
    }
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Thin bright halo so musical notes stay crisp on dark video frames.
  ctx.fillStyle = haloColor;
  ctx.strokeStyle = haloColor;
  ctx.lineWidth = 4.2;
  drawShape();

  ctx.fillStyle = fillColor;
  ctx.strokeStyle = fillColor;
  ctx.lineWidth = 1.9;
  drawShape();
  ctx.restore();
}

function drawChamferedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  chamfer: number,
): void {
  const c = Math.max(0, Math.min(chamfer, w / 3, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

function drawSkewedPanelPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  skew: number,
): void {
  const half = skew / 2;
  const cut = Math.min(8, h * 0.16);
  ctx.beginPath();
  ctx.moveTo(x + half, y);
  ctx.lineTo(x + w + half - cut, y);
  ctx.lineTo(x + w + half, y + cut);
  ctx.lineTo(x + w - half, y + h);
  ctx.lineTo(x - half + cut, y + h);
  ctx.lineTo(x - half, y + h - cut);
  ctx.closePath();
}

function drawMainTextLines(
  ctx: CanvasRenderingContext2D,
  cfg: ResolvedBadgeConfig,
  bx: number,
  by: number,
  extraOffsetY = 0,
): void {
  const {
    lines,
    align,
    fontSpec,
    letterSpacing,
    lineHeight,
    refMetrics,
    fittedSize,
    padLeft,
    padRight,
    padTop,
    boxWidth,
    palette,
    hasTriangles,
    triangleSlot,
  } = cfg;

  ctx.save();
  ctx.font = fontSpec;
  const hasFontMetrics = refMetrics
    && Number.isFinite(refMetrics.fontBoundingBoxAscent)
    && Number.isFinite(refMetrics.fontBoundingBoxDescent)
    && (refMetrics.fontBoundingBoxAscent + refMetrics.fontBoundingBoxDescent) > 0;
  const fontAscent = hasFontMetrics ? refMetrics.fontBoundingBoxAscent : 0;
  const fontHeight = hasFontMetrics
    ? refMetrics.fontBoundingBoxAscent + refMetrics.fontBoundingBoxDescent
    : fittedSize;
  const halfLeading = (lineHeight - fontHeight) / 2;
  ctx.textBaseline = hasFontMetrics ? 'alphabetic' : 'middle';

  const innerLeft = bx + padLeft + triangleSlot;
  const innerRight = bx + boxWidth - padRight - triangleSlot;
  const textX = align === 'center'
    ? (innerLeft + innerRight) / 2
    : align === 'right'
      ? innerRight
      : innerLeft;

  ctx.fillStyle = palette.text;
  lines.forEach((line, index) => {
    const textY = hasFontMetrics
      ? by + padTop + index * lineHeight + halfLeading + fontAscent + extraOffsetY
      : by + padTop + (index + 0.5) * lineHeight + extraOffsetY;
    drawLineWithSpacing(ctx, line, textX, textY, align, letterSpacing, 'fill');

    if (hasTriangles && index === 0) {
      const lineW = measureLineWidth(ctx, line, letterSpacing);
      const lineLeft = align === 'center'
        ? textX - lineW / 2
        : align === 'right'
          ? textX - lineW
          : textX;
      const lineRight = lineLeft + lineW;
      const midY = by + padTop + lineHeight / 2 + extraOffsetY;
      const triH = Math.max(5, fittedSize * 0.36);
      const triW = Math.max(5, fittedSize * 0.34);
      const triGap = Math.max(6, fittedSize * 0.28);

      ctx.fillStyle = palette.text;
      // Left ▸ pointing right
      ctx.beginPath();
      ctx.moveTo(lineLeft - triGap - triW, midY - triH / 2);
      ctx.lineTo(lineLeft - triGap, midY);
      ctx.lineTo(lineLeft - triGap - triW, midY + triH / 2);
      ctx.closePath();
      ctx.fill();

      // Right ◂ pointing left
      ctx.beginPath();
      ctx.moveTo(lineRight + triGap + triW, midY - triH / 2);
      ctx.lineTo(lineRight + triGap, midY);
      ctx.lineTo(lineRight + triGap + triW, midY + triH / 2);
      ctx.closePath();
      ctx.fill();
    }
  });
  ctx.restore();
}

function drawOutlinedSubtitle(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  fontSpec: string,
  tracking: number,
  fillColor: string,
  strokeColor: string,
  strokeWidth = 3,
): void {
  ctx.save();
  ctx.font = fontSpec;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.lineWidth = strokeWidth;
  ctx.strokeStyle = strokeColor;
  drawLineWithSpacing(ctx, text, cx, cy, 'center', tracking, 'stroke');
  ctx.fillStyle = fillColor;
  drawLineWithSpacing(ctx, text, cx, cy, 'center', tracking, 'fill');
  ctx.restore();
}

function drawEditorialBadge(ctx: CanvasRenderingContext2D, cfg: ResolvedBadgeConfig): void {
  const {
    bleedLeft: bx,
    bleedTop: by,
    boxWidth: w,
    boxHeight: h,
    palette,
    bgOpacity,
    subtitle,
    subtitlePosition,
    subFontSpec,
    subTracking,
    subTextWidth,
    subHeight,
    subGap,
  } = cfg;

  // Main sharp plate
  ctx.save();
  ctx.fillStyle = hexToRgba(palette.bg, bgOpacity);
  ctx.fillRect(bx, by, w, h);

  // Inner hairline frame
  ctx.strokeStyle = hexToRgba(palette.stroke, 0.24);
  ctx.lineWidth = 1;
  ctx.strokeRect(bx + 5.5, by + 5.5, Math.max(2, w - 11), Math.max(2, h - 11));

  // Left vertical accent bar
  const barW = 5;
  ctx.fillStyle = palette.primary;
  ctx.fillRect(bx, by, barW, h);

  // Subtle top/right/bottom hairline edge
  ctx.strokeStyle = hexToRgba(palette.primary, 0.45);
  ctx.lineWidth = 1;
  ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, h - 1);

  // Four exterior print crop marks (┌ ┐ └ ┘)
  const gap = 5;
  const arm = 10;
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'square';
  ctx.beginPath();
  // Top-left
  ctx.moveTo(bx - gap, by - gap + arm);
  ctx.lineTo(bx - gap, by - gap);
  ctx.lineTo(bx - gap + arm, by - gap);
  // Top-right
  ctx.moveTo(bx + w + gap - arm, by - gap);
  ctx.lineTo(bx + w + gap, by - gap);
  ctx.lineTo(bx + w + gap, by - gap + arm);
  // Bottom-left
  ctx.moveTo(bx - gap, by + h + gap - arm);
  ctx.lineTo(bx - gap, by + h + gap);
  ctx.lineTo(bx - gap + arm, by + h + gap);
  // Bottom-right
  ctx.moveTo(bx + w + gap - arm, by + h + gap);
  ctx.lineTo(bx + w + gap, by + h + gap);
  ctx.lineTo(bx + w + gap, by + h + gap - arm);
  ctx.stroke();
  ctx.restore();

  drawMainTextLines(ctx, cfg, bx, by);

  if (subtitle) {
    const cx = bx + w / 2;
    const cy = subtitlePosition === 'top'
      ? by - subGap - subHeight / 2
      : by + h + subGap + subHeight / 2;
    const ruleLen = 12;
    const halfText = subTextWidth / 2;
    ctx.save();
    ctx.strokeStyle = hexToRgba(palette.primary, 0.85);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - halfText - 8 - ruleLen, cy);
    ctx.lineTo(cx - halfText - 8, cy);
    ctx.moveTo(cx + halfText + 8, cy);
    ctx.lineTo(cx + halfText + 8 + ruleLen, cy);
    ctx.stroke();
    ctx.restore();

    drawOutlinedSubtitle(ctx, subtitle, cx, cy, subFontSpec, subTracking, palette.subtitleColor, palette.subtitleStroke, 2.8);
  }
}

function drawDoodleBadge(ctx: CanvasRenderingContext2D, cfg: ResolvedBadgeConfig): void {
  const {
    bleedLeft: bx,
    bleedTop: by,
    boxWidth: w,
    boxHeight: h,
    palette,
    bgOpacity,
    hasTriangles,
    subtitle,
    subtitlePosition,
    subFontSpec,
    subTracking,
    subHeight,
    subGap,
  } = cfg;

  const tailW = Math.max(24, Math.min(36, Math.round(h * 0.56)));
  const tailDrop = Math.max(5, Math.round(h * 0.14));
  const tailTop = by + tailDrop;
  const tailH = Math.max(20, Math.round(h * 0.84));
  const tailBottom = tailTop + tailH;
  const notch = tailW * 0.36;
  const foldW = Math.min(16, Math.max(10, Math.round(tailW * 0.44)));

  // 1. Swallowtail ribbon tails behind the main banner
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Left tail
  ctx.beginPath();
  ctx.moveTo(bx + foldW, tailTop);
  ctx.quadraticCurveTo(bx - tailW * 0.4, tailTop + 1.5, bx - tailW, tailTop + 2);
  ctx.lineTo(bx - tailW + notch, tailTop + tailH * 0.52);
  ctx.lineTo(bx - tailW - 1, tailBottom);
  ctx.quadraticCurveTo(bx - tailW * 0.4, tailBottom - 1.5, bx + foldW, tailBottom - 1);
  ctx.closePath();
  ctx.fillStyle = hexToRgba(palette.primary, bgOpacity);
  ctx.fill();
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Right tail
  ctx.beginPath();
  ctx.moveTo(bx + w - foldW, tailTop);
  ctx.quadraticCurveTo(bx + w + tailW * 0.4, tailTop + 1.5, bx + w + tailW, tailTop + 2);
  ctx.lineTo(bx + w + tailW - notch, tailTop + tailH * 0.52);
  ctx.lineTo(bx + w + tailW + 1, tailBottom);
  ctx.quadraticCurveTo(bx + w + tailW * 0.4, tailBottom - 1.5, bx + w - foldW, tailBottom - 1);
  ctx.closePath();
  ctx.fillStyle = hexToRgba(palette.primary, bgOpacity);
  ctx.fill();
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Dark fold triangles under lower corners
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.beginPath();
  ctx.moveTo(bx, by + h - 1);
  ctx.lineTo(bx + foldW, by + h - 1);
  ctx.lineTo(bx + foldW, tailBottom - 1);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(bx + w, by + h - 1);
  ctx.lineTo(bx + w - foldW, by + h - 1);
  ctx.lineTo(bx + w - foldW, tailBottom - 1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Subtle hand-drawn diagonal hatching lines inside both tails
  ctx.strokeStyle = hexToRgba(palette.stroke, 0.42);
  ctx.lineWidth = 1.25;
  for (let i = 0; i < 4; i += 1) {
    const ly = tailTop + 7 + i * Math.max(4, (tailH - 14) / 3);
    ctx.beginPath();
    ctx.moveTo(bx - 10, ly - 2);
    ctx.lineTo(bx - 2, ly + 3);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(bx + w + 10, ly - 2);
    ctx.lineTo(bx + w + 2, ly + 3);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Hard offset drop shadow (no blur)
  const wave = Math.min(3, Math.max(1.6, h * 0.04));
  ctx.save();
  drawOrganicRectPath(ctx, bx + 4, by + 4, w, h, wave);
  ctx.fillStyle = hexToRgba(palette.stroke, 0.9);
  ctx.fill();
  ctx.restore();

  // 3. Main organic hand-drawn body
  ctx.save();
  drawOrganicRectPath(ctx, bx, by, w, h, wave);
  ctx.fillStyle = hexToRgba(palette.bg, bgOpacity);
  ctx.fill();
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();

  // 4. Washi tape strips on corners
  const tapeLen = Math.max(24, Math.min(34, Math.round(h * 0.56)));
  const tapeThick = Math.max(9.5, Math.min(12.5, Math.round(h * 0.22)));
  drawWashiTape(ctx, bx + 6, by + 3, tapeLen, tapeThick, -0.58, palette.secondary, palette.stroke);
  if (hasTriangles) {
    drawWashiTape(ctx, bx + w - 6, by + 3, tapeLen, tapeThick, 0.58, palette.secondary, palette.stroke);
  } else {
    drawWashiTape(ctx, bx + w - 6, by + h - 3, tapeLen, tapeThick, -0.58, palette.secondary, palette.stroke);
  }

  // 5. Micro-ornaments calculated from real box width (sparkles, hollow star, vector musical notes)
  const noteColor = palette.stroke;
  const noteHalo = '#ffffff';
  const topSubBusy = Boolean(subtitle && subtitlePosition === 'top');
  const bottomSubBusy = Boolean(subtitle && subtitlePosition === 'bottom');
  const topSideRoom = topSubBusy ? (w - cfg.subTextWidth) / 2 : w;

  drawSparkle(ctx, bx - tailW * 0.72, by - 4, 7.5, '#ffffff', palette.stroke);
  drawHollowStar(ctx, bx + w + tailW * 0.72, by - 3, 6.5, '#ffffff', palette.stroke);
  if (w >= 170) {
    if (!topSubBusy) {
      const noteX = bx + w - Math.min(48, w * 0.14);
      drawMusicNote(ctx, noteX, by - 13, 0.85, noteColor, noteHalo, true);
      if (w >= 260) {
        drawMusicNote(ctx, noteX + 18, by - 15, 0.74, noteColor, noteHalo, false);
      }
    } else if (topSideRoom > 36) {
      const noteX = bx + Math.min(26, topSideRoom * 0.45);
      drawMusicNote(ctx, noteX, by - 13, 0.82, noteColor, noteHalo, true);
    } else if (!bottomSubBusy) {
      drawMusicNote(ctx, bx + w - 26, by + h + 13, 0.78, noteColor, noteHalo, true);
    }
  } else if (!topSubBusy) {
    drawMusicNote(ctx, bx - tailW * 0.55, by - 14, 0.76, noteColor, noteHalo, false);
  }
  if (!bottomSubBusy) {
    drawSparkle(ctx, bx + w * 0.12, by + h + 12, 4.8, palette.secondary, palette.stroke);
  } else {
    drawTinyCross(ctx, bx + w + tailW * 0.9, by + 12, 3.6, palette.stroke);
  }

  // 6. Main typography
  drawMainTextLines(ctx, cfg, bx, by, -wave * 0.35);

  // 7. Optional subtitle with crisp outline for readability over any video background
  if (subtitle) {
    const cx = bx + w / 2;
    const cy = subtitlePosition === 'top'
      ? by - subGap - subHeight / 2
      : by + h + 4 + subGap + subHeight / 2;
    drawOutlinedSubtitle(ctx, subtitle, cx, cy, subFontSpec, subTracking, palette.subtitleColor, palette.subtitleStroke, 3.2);
  }
}

function drawMangaBadge(ctx: CanvasRenderingContext2D, cfg: ResolvedBadgeConfig): void {
  const {
    bleedLeft: bx,
    bleedTop: by,
    boxWidth: w,
    boxHeight: h,
    palette,
    bgOpacity,
    subtitle,
    subtitlePosition,
    subFontSpec,
    subTracking,
    subTextWidth,
    subHeight,
    subGap,
  } = cfg;

  const skew = Math.min(12, Math.max(6, Math.round(h * 0.16)));

  // 1. Hard displaced shadow (+6, +6)
  ctx.save();
  drawSkewedPanelPath(ctx, bx + 6, by + 6, w, h, skew);
  const shadowColor = isVeryDarkHex(palette.bg) ? palette.primary : palette.stroke;
  ctx.fillStyle = shadowColor;
  ctx.fill();
  ctx.restore();

  // 2. Main skewed panel fill
  ctx.save();
  drawSkewedPanelPath(ctx, bx, by, w, h, skew);
  ctx.fillStyle = hexToRgba(palette.bg, bgOpacity);
  ctx.fill();

  // 3. Clipped halftone dot bands on sides & bottom edge
  ctx.save();
  ctx.clip();
  const dotColor = contrastRatio(palette.primary, palette.bg) >= 1.5 ? palette.primary : palette.stroke;
  const pattern = getHalftonePattern(ctx, dotColor, isLightHex(palette.bg) ? 0.18 : 0.22);
  if (pattern) {
    ctx.fillStyle = pattern;
    const sideBand = Math.max(24, Math.round(w * 0.2));
    ctx.fillRect(bx - skew, by, sideBand + skew, h);
    ctx.fillRect(bx + w - sideBand, by, sideBand + skew, h);
    ctx.fillRect(bx - skew, by + h * 0.68, w + skew * 2, h * 0.34);
  }
  ctx.restore();

  // 4. Inner accent double line + thick comic ink border
  if (contrastRatio(palette.primary, palette.bg) >= 1.4) {
    ctx.save();
    drawSkewedPanelPath(ctx, bx + 4.5, by + 4.5, Math.max(10, w - 9), Math.max(10, h - 9), Math.max(2, skew - 1));
    ctx.strokeStyle = hexToRgba(palette.primary, 0.72);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  drawSkewedPanelPath(ctx, bx, by, w, h, skew);
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = 3.5;
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 4;
  ctx.stroke();

  // 5. Exterior kinetic slashes (//)
  const drawSlashes = (sx: number, sy: number): void => {
    ctx.save();
    ctx.lineCap = 'square';
    // Dark outline behind slashes
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(sx, sy + 10);
    ctx.lineTo(sx + 5, sy);
    ctx.moveTo(sx + 7, sy + 10);
    ctx.lineTo(sx + 12, sy);
    ctx.stroke();

    ctx.strokeStyle = palette.primary;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(sx, sy + 10);
    ctx.lineTo(sx + 5, sy);
    ctx.moveTo(sx + 7, sy + 10);
    ctx.lineTo(sx + 12, sy);
    ctx.stroke();
    ctx.restore();
  };
  drawSlashes(bx - skew / 2 - 14, by - 10);
  drawSlashes(bx + w + skew / 2 + 2, by + h + 1);
  ctx.restore();

  drawMainTextLines(ctx, cfg, bx, by);

  // 6. Optional inverted angular manga tag pill
  if (subtitle) {
    const pillPadX = 12;
    const pillH = subHeight + 6;
    const pillW = Math.ceil(subTextWidth + pillPadX * 2);
    const pillX = bx + (w - pillW) / 2;
    const pillY = subtitlePosition === 'top'
      ? by - subGap - pillH
      : by + h + subGap + 2;
    const pillSkew = 5;

    ctx.save();
    drawSkewedPanelPath(ctx, pillX + 3, pillY + 3, pillW, pillH, pillSkew);
    ctx.fillStyle = palette.stroke;
    ctx.fill();

    drawSkewedPanelPath(ctx, pillX, pillY, pillW, pillH, pillSkew);
    ctx.fillStyle = palette.primary;
    ctx.fill();
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.font = subFontSpec;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.subtitleColor;
    drawLineWithSpacing(ctx, subtitle, pillX + pillW / 2, pillY + pillH / 2 + 0.5, 'center', subTracking, 'fill');
    ctx.restore();
  }
}

function drawCyberBadge(ctx: CanvasRenderingContext2D, cfg: ResolvedBadgeConfig): void {
  const {
    bleedLeft: bx,
    bleedTop: by,
    boxWidth: w,
    boxHeight: h,
    palette,
    bgOpacity,
    subtitle,
    subtitlePosition,
    subFontSpec,
    subTracking,
    subTextWidth,
    subHeight,
    subGap,
  } = cfg;

  const chamfer = Math.min(14, Math.max(7, Math.round(h * 0.28)));

  // 1. Solid dark chamfered HUD silhouette
  ctx.save();
  drawChamferedRectPath(ctx, bx, by, w, h, chamfer);
  ctx.fillStyle = hexToRgba(palette.bg, bgOpacity);
  ctx.fill();

  // Subtle internal dashed technical lines
  ctx.save();
  ctx.strokeStyle = hexToRgba(palette.primary, 0.32);
  ctx.lineWidth = 1;
  ctx.setLineDash([8, 5]);
  ctx.beginPath();
  ctx.moveTo(bx + chamfer + 6, by + 4.5);
  ctx.lineTo(bx + w - 8, by + 4.5);
  ctx.moveTo(bx + 8, by + h - 4.5);
  ctx.lineTo(bx + w - chamfer - 6, by + h - 4.5);
  ctx.stroke();
  ctx.restore();

  // 2. Main crisp HUD border
  drawChamferedRectPath(ctx, bx, by, w, h, chamfer);
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'miter';
  ctx.stroke();

  // 3. Highlighted diagonal bevel segments (top-left primary, bottom-right secondary)
  ctx.lineCap = 'square';
  ctx.lineWidth = 3.6;
  ctx.strokeStyle = palette.primary;
  ctx.beginPath();
  ctx.moveTo(bx, by + chamfer);
  ctx.lineTo(bx + chamfer, by);
  ctx.lineTo(bx + chamfer + 14, by);
  ctx.stroke();

  ctx.strokeStyle = palette.secondary;
  ctx.beginPath();
  ctx.moveTo(bx + w - chamfer - 14, by + h);
  ctx.lineTo(bx + w - chamfer, by + h);
  ctx.lineTo(bx + w, by + h - chamfer);
  ctx.stroke();

  // Tiny corner HUD micro-squares inside bottom-left
  ctx.fillStyle = palette.secondary;
  ctx.fillRect(bx + 5, by + h - 8, 3, 3);
  ctx.fillStyle = hexToRgba(palette.primary, 0.7);
  ctx.fillRect(bx + 10, by + h - 8, 3, 3);

  // Exterior left & right HUD ticks (— ▮  /  ▮ —)
  const midY = by + h / 2;
  ctx.fillStyle = palette.secondary;
  ctx.fillRect(bx - 10, midY - 5, 4, 10);
  ctx.fillRect(bx + w + 6, midY - 5, 4, 10);

  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx - 22, midY);
  ctx.lineTo(bx - 13, midY);
  ctx.moveTo(bx + w + 13, midY);
  ctx.lineTo(bx + w + 22, midY);
  ctx.stroke();
  ctx.restore();

  drawMainTextLines(ctx, cfg, bx, by);

  // 4. Optional micro-HUD subtitle tag
  if (subtitle) {
    const tagPadX = 12;
    const tagH = subHeight + 4;
    const tagW = Math.ceil(subTextWidth + tagPadX * 2 + 10);
    const tagX = bx + (w - tagW) / 2;
    const tagY = subtitlePosition === 'top'
      ? by - subGap - tagH
      : by + h + subGap;
    const tagChamfer = Math.min(5, tagH * 0.3);

    ctx.save();
    drawChamferedRectPath(ctx, tagX, tagY, tagW, tagH, tagChamfer);
    ctx.fillStyle = hexToRgba(palette.bg, 0.92);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(palette.primary, 0.65);
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Small leading status bar
    ctx.fillStyle = palette.secondary;
    ctx.fillRect(tagX + 7, tagY + tagH / 2 - 3, 3, 6);

    ctx.font = subFontSpec;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.subtitleColor;
    drawLineWithSpacing(ctx, subtitle, tagX + tagW / 2 + 3, tagY + tagH / 2 + 0.5, 'center', subTracking, 'fill');
    ctx.restore();
  }
}

export function drawStyledBadgeToCanvas(
  text: BadgeTextLike | null | undefined,
  options: DrawStyledBadgeOptions = {},
): DrawnStyledBadge | null {
  if (typeof document === 'undefined') return null;
  const themeOrId = options.theme ?? options.themeId ?? null;
  const cfg = resolveBadgeConfig(text, themeOrId);
  if (!cfg) return null;

  const scale = Math.max(0.5, Math.min(4, Number(options.scale) || 1));
  const includeRotation = Boolean(options.includeRotation);
  const rotationDeg = includeRotation ? (Number(text?.rotation) || 0) : 0;
  const angleRad = (rotationDeg * Math.PI) / 180;

  let outLogicalW = cfg.canvasLogicalW;
  let outLogicalH = cfg.canvasLogicalH;
  let outPivotX = cfg.pivotX;
  let outPivotY = cfg.pivotY;

  if (angleRad !== 0) {
    const bounds = computeRotatedBounds(cfg.canvasLogicalW, cfg.canvasLogicalH, cfg.pivotX, cfg.pivotY, angleRad);
    outLogicalW = Math.ceil(bounds.maxX - bounds.minX) + 4;
    outLogicalH = Math.ceil(bounds.maxY - bounds.minY) + 4;
    outPivotX = -bounds.minX + 2;
    outPivotY = -bounds.minY + 2;
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.ceil(outLogicalW * scale));
  canvas.height = Math.max(2, Math.ceil(outLogicalH * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.scale(scale, scale);
  if (angleRad !== 0) {
    ctx.translate(outPivotX, outPivotY);
    ctx.rotate(angleRad);
    ctx.translate(-cfg.pivotX, -cfg.pivotY);
  }

  if (cfg.style === 'editorial') drawEditorialBadge(ctx, cfg);
  else if (cfg.style === 'doodle') drawDoodleBadge(ctx, cfg);
  else if (cfg.style === 'manga') drawMangaBadge(ctx, cfg);
  else if (cfg.style === 'cyber') drawCyberBadge(ctx, cfg);

  ctx.restore();

  const actualLogicalW = canvas.width / scale;
  const actualLogicalH = canvas.height / scale;
  const anchorX = Number(((outPivotX * scale) / canvas.width).toFixed(6));
  const anchorY = Number(((outPivotY * scale) / canvas.height).toFixed(6));

  return {
    canvas,
    style: cfg.style,
    boxWidth: cfg.boxWidth,
    boxHeight: cfg.boxHeight,
    bleedLeft: cfg.bleedLeft,
    bleedRight: cfg.bleedRight,
    bleedTop: cfg.bleedTop,
    bleedBottom: cfg.bleedBottom,
    pivotX: outPivotX,
    pivotY: outPivotY,
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
    logicalWidth: actualLogicalW,
    logicalHeight: actualLogicalH,
    anchorX,
    anchorY,
  };
}
