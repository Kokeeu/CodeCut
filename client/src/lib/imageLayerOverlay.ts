import { getExportEncodingSummary, type ExportConfig } from './exportSettings.ts';
import type { ClipImageLayer } from './imageLayers.ts';

export interface RenderedImageOverlay {
  blob: Blob;
  anchorX: number;
  anchorY: number;
}

const BASE_EXPORT_WIDTH = 1080;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen de la capa.'));
    img.src = src;
  });
}

export async function measureImageDimensions(
  src: string,
): Promise<{ width: number; height: number } | null> {
  try {
    const img = await loadImageElement(src);
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      return { width: img.naturalWidth, height: img.naturalHeight };
    }
    return null;
  } catch {
    return null;
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const safeR = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + safeR, y);
  ctx.arcTo(x + w, y, x + w, y + h, safeR);
  ctx.arcTo(x + w, y + h, x, y + h, safeR);
  ctx.arcTo(x, y + h, x, y, safeR);
  ctx.arcTo(x, y, x + w, y, safeR);
  ctx.closePath();
}

export async function renderImageLayerOverlayBlob(
  layer: ClipImageLayer,
  exportScale: number,
): Promise<RenderedImageOverlay | null> {
  if (typeof document === 'undefined' || !layer.src || layer.hidden) return null;
  const img = await loadImageElement(layer.src);
  const scale = Math.max(0.1, exportScale);
  const width = Math.max(4, Math.round(layer.width * scale));
  const height = Math.max(4, Math.round(layer.height * scale));
  const borderWidth = Math.max(0, Math.round((layer.borderWidth || 0) * scale));
  const radius = Math.max(0, (layer.borderRadius || 0) * scale);
  const shadowBlur = layer.shadowEnabled ? Math.max(0, (layer.shadowBlur || 0) * scale) : 0;
  const rotationRad = ((layer.rotation || 0) * Math.PI) / 180;
  const opacity = Math.max(0.05, Math.min(1, Number(layer.opacity) || 1));

  const halfTotalW = width / 2 + borderWidth;
  const halfTotalH = height / 2 + borderWidth;
  const absCos = Math.abs(Math.cos(rotationRad));
  const absSin = Math.abs(Math.sin(rotationRad));
  const bleed = Math.ceil(shadowBlur * 2.2 + 4);
  const rotHalfW = Math.ceil(halfTotalW * absCos + halfTotalH * absSin) + bleed;
  const rotHalfH = Math.ceil(halfTotalW * absSin + halfTotalH * absCos) + bleed;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(4, rotHalfW * 2);
  canvas.height = Math.max(4, rotHalfH * 2);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (rotationRad !== 0) ctx.rotate(rotationRad);

  if (layer.shadowEnabled && shadowBlur > 0) {
    ctx.save();
    ctx.shadowColor = layer.shadowColor || '#000000';
    ctx.shadowBlur = shadowBlur;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.round(4 * scale);
    ctx.fillStyle = borderWidth > 0 ? (layer.borderColor || '#ffffff') : 'rgba(0,0,0,1)';
    drawRoundedRectPath(ctx, -width / 2, -height / 2, width, height, radius);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  drawRoundedRectPath(ctx, -width / 2, -height / 2, width, height, radius);
  ctx.clip();
  ctx.drawImage(img, -width / 2, -height / 2, width, height);
  ctx.restore();

  if (borderWidth > 0) {
    ctx.save();
    ctx.strokeStyle = layer.borderColor || '#ffffff';
    ctx.lineWidth = borderWidth;
    drawRoundedRectPath(
      ctx,
      -width / 2 - borderWidth / 2,
      -height / 2 - borderWidth / 2,
      width + borderWidth,
      height + borderWidth,
      radius + borderWidth / 2,
    );
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) return null;
  return {
    blob,
    anchorX: 0.5,
    anchorY: 0.5,
  };
}

export async function renderClipImageOverlays(
  clips: Array<{ imageLayers?: ClipImageLayer[] }>,
  exportConfig: Partial<ExportConfig> | null | undefined,
): Promise<Array<Array<RenderedImageOverlay | null>>> {
  const { width } = getExportEncodingSummary(exportConfig || undefined);
  const scale = width / BASE_EXPORT_WIDTH;
  const result: Array<Array<RenderedImageOverlay | null>> = [];

  for (const clip of clips) {
    const layers = clip.imageLayers || [];
    const renderedClip: Array<RenderedImageOverlay | null> = [];
    for (const layer of layers) {
      if (layer.hidden || !layer.src) {
        renderedClip.push(null);
      } else {
        renderedClip.push(await renderImageLayerOverlayBlob(layer, scale));
      }
    }
    result.push(renderedClip);
  }
  return result;
}
