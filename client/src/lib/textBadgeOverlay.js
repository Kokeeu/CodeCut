import { getExportEncodingSummary } from './exportSettings.js';
import { FONT_CSS } from './fonts.js';

const BASE_EXPORT_WIDTH = 1080;
const LINE_HEIGHT_RATIO = 1.2;
const NON_OVERLAY_ANIMATIONS = new Set(['typewriter', 'karaoke']);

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

export function isBadgeOverlayCandidate(text) {
  if (!text || !text.bgEnabled) return false;
  if (!String(text.text || '').trim()) return false;
  const animType = text.animation?.type;
  if (animType && NON_OVERLAY_ANIMATIONS.has(animType)) return false;
  return true;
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
  const content = String(text.text || '');
  const lines = content.split(/\r?\n/);
  const fontSize = Math.max(12, Math.min(400, Number(text.size) || 60)) * scale;
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  const fontFamily = FONT_CSS[text.font] || FONT_CSS.inter;
  const fontSpec = `700 ${fontSize}px ${fontFamily}`;
  const align = text.align || 'left';
  const padding = Math.max(0, Number(text.bgPadding ?? 12)) * scale;
  const radius = Math.max(0, Number(text.bgRadius ?? 8)) * scale;
  const strokeActive = Boolean(text.strokeEnabled && Number(text.strokeWidth) > 0);
  const strokeWidth = strokeActive ? Number(text.strokeWidth || 2) * 2 * scale : 0;
  const rotationDeg = Number(text.rotation) || 0;

  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');
  if (!measureCtx) return null;
  measureCtx.font = fontSpec;

  let maxLineWidth = 0;
  for (const line of lines) {
    const w = measureCtx.measureText(line).width;
    if (w > maxLineWidth) maxLineWidth = w;
  }
  const refMetrics = measureCtx.measureText('ÁÉÍÓÚgjpqy');
  const hasFontMetrics = Number.isFinite(refMetrics.fontBoundingBoxAscent)
    && Number.isFinite(refMetrics.fontBoundingBoxDescent)
    && (refMetrics.fontBoundingBoxAscent + refMetrics.fontBoundingBoxDescent) > 0;

  const boxWidth = Math.max(2, Math.ceil(maxLineWidth + padding * 2));
  const boxHeight = Math.max(2, Math.ceil(lines.length * lineHeight + padding * 2));
  const originX = boxWidth * computeBadgeAnchorFraction(align);
  const originY = 0;
  const extraBleed = Math.ceil(strokeWidth / 2) + 2;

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

  ctx.fillStyle = hexToRgba(text.bgColor || '#000000', text.bgOpacity ?? 0.7);
  drawRoundedRect(ctx, 0, 0, boxWidth, boxHeight, radius);
  ctx.fill();

  ctx.font = fontSpec;
  ctx.textAlign = align;
  const textX = align === 'center'
    ? boxWidth / 2
    : align === 'right'
      ? boxWidth - padding
      : padding;

  const fontAscent = hasFontMetrics ? refMetrics.fontBoundingBoxAscent : 0;
  const fontHeight = hasFontMetrics
    ? refMetrics.fontBoundingBoxAscent + refMetrics.fontBoundingBoxDescent
    : fontSize;
  const halfLeading = (lineHeight - fontHeight) / 2;
  ctx.textBaseline = hasFontMetrics ? 'alphabetic' : 'middle';

  lines.forEach((line, index) => {
    const textY = hasFontMetrics
      ? padding + index * lineHeight + halfLeading + fontAscent
      : padding + (index + 0.5) * lineHeight;
    if (strokeActive) {
      ctx.lineWidth = strokeWidth;
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.strokeStyle = text.strokeColor || '#000000';
      ctx.strokeText(line, textX, textY);
    }
    ctx.fillStyle = text.color || '#ffffff';
    ctx.fillText(line, textX, textY);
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
      (clip?.texts || []).map((text) => (text.hidden ? null : renderTextBadgeOverlay(text, scaleFactor)))
    ))
  );
}
