import { getExportEncodingSummary } from './exportSettings.js';
import { FONT_CSS } from './fonts.js';

const BASE_EXPORT_WIDTH = 1080;
const DEFAULT_LINE_HEIGHT = 1.2;
const NON_OVERLAY_ANIMATIONS = new Set(['typewriter', 'karaoke']);
const OVERLAY_ONLY_ANIMATIONS = new Set(['pop', 'zoom-out', 'slide-right']);

let sharedMeasureCtx = null;
function getMeasureCtx() {
  if (typeof document === 'undefined') return null;
  if (!sharedMeasureCtx) {
    const canvas = document.createElement('canvas');
    sharedMeasureCtx = canvas.getContext('2d');
  }
  return sharedMeasureCtx;
}

function hexToRgba(hex, alpha) {
  const raw = String(hex || '#000000').trim().replace(/^#/, '');
  const valid = /^[0-9a-fA-F]{6}$/.test(raw) ? raw : '000000';
  const r = parseInt(valid.slice(0, 2), 16);
  const g = parseInt(valid.slice(2, 4), 16);
  const b = parseInt(valid.slice(4, 6), 16);
  const a = Math.max(0, Math.min(1, Number.isFinite(Number(alpha)) ? Number(alpha) : 0.7));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function measureLineWidth(ctx, line, letterSpacingPx) {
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

export function resolveAutoFitFontSize(text, rawContent) {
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
  const fontFamily = FONT_CSS[text.font] || FONT_CSS.inter;
  const letterSpacing = Number(text.letterSpacing) || 0;
  const measureLongest = (size) => {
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

function drawLineWithSpacing(ctx, line, anchorX, y, align, letterSpacingPx, mode) {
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

export function wrapTextLines(ctx, rawText, maxWidthPx, letterSpacingPx = 0) {
  const paragraphs = String(rawText || '').split(/\r?\n/);
  if (!maxWidthPx || maxWidthPx <= 0) return paragraphs;
  const result = [];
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

export function estimateTextBoxHeight(text) {
  if (!text) return 0;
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
    const fontFamily = FONT_CSS[text.font] || FONT_CSS.inter;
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

export function isBadgeOverlayCandidate(text) {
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

export function computeBadgeAnchorFraction(align) {
  if (align === 'center') return 0.5;
  if (align === 'right') return 1;
  return 0;
}

function computeRotatedBounds(width, height, originX, originY, angleRad) {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const corners = [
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

export async function renderTextBadgeOverlay(text, scaleFactor = 1) {
  if (!isBadgeOverlayCandidate(text)) return null;
  if (typeof document === 'undefined') return null;

  const scale = Math.max(0.5, Math.min(4, Number(scaleFactor) || 1));
  const rawContent = String(text.text || '');
  const content = text.uppercase ? rawContent.toUpperCase() : rawContent;
  const fittedBaseSize = resolveAutoFitFontSize(text, rawContent);
  const fontSize = fittedBaseSize * scale;
  const fontWeight = Number(text.fontWeight) || 700;
  const lineHeightRatio = Math.max(0.8, Math.min(2.5, Number(text.lineHeight) || DEFAULT_LINE_HEIGHT));
  const lineHeight = fontSize * lineHeightRatio;
  const letterSpacingPx = (Number(text.letterSpacing) || 0) * scale;
  const fontFamily = FONT_CSS[text.font] || FONT_CSS.inter;
  const fontSpec = `${fontWeight} ${fontSize}px ${fontFamily}`;
  const align = text.align || 'left';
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

  let fillStyle = text.color || '#ffffff';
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

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;

  return {
    blob,
    anchorX: Number((pivotX / canvasWidth).toFixed(6)),
    anchorY: Number((pivotY / canvasHeight).toFixed(6)),
  };
}

export function measureKaraokeTextWidth(text) {
  if (!text || typeof document === 'undefined') return null;
  const raw = String(text.text || '');
  const content = text.uppercase ? raw.toUpperCase() : raw;
  if (!content.trim()) return null;
  const fontSize = resolveAutoFitFontSize(text, raw);
  const fontWeight = Number(text.fontWeight) || 700;
  const fontFamily = FONT_CSS[text.font] || FONT_CSS.inter;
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

export async function renderClipTextBadgeOverlays(clips, exportConfig) {
  if (!Array.isArray(clips) || clips.length === 0) return [];
  const summary = getExportEncodingSummary(exportConfig);
  const scaleFactor = (summary.width || BASE_EXPORT_WIDTH) / BASE_EXPORT_WIDTH;

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Continue with fallback fonts if browser font readiness rejects.
    }
  }

  return Promise.all(
    clips.map((clip) => Promise.all(
      (clip?.texts || []).map((text) => {
        if (text.hidden) return null;
        if (text.animation?.type === 'karaoke') {
          const karaokeBaseWidth = measureKaraokeTextWidth(text);
          return karaokeBaseWidth ? { karaokeBaseWidth } : null;
        }
        return renderTextBadgeOverlay(text, scaleFactor);
      })
    ))
  );
}
