import { DEFAULT_CROP, hasCrop, normalizeCrop } from './crop.ts';
import type { Crop } from './crop.ts';

const LUMA_PIXEL_LIMIT = 24;
const LUMA_MEAN_LIMIT = 18;
const DARK_RATIO_MIN = 0.96;
const MIN_BAR_PERCENT = 1.5;
const MAX_SCAN_RATIO = 0.42;
const EDGE_MARGIN_RATIO = 0.05;
const SAFETY_PAD_PERCENT = 0.4;

export type PixelData = Uint8ClampedArray | Uint8Array | number[];

export interface BlackBarDetectionResult {
  detected: boolean;
  crop: Crop;
}

export interface ClipBlackBarDetectionResult extends BlackBarDetectionResult {
  naturalWidth: number;
  naturalHeight: number;
}

export interface DetectClipBlackBarsOptions {
  sourceStart?: number;
  sourceEnd?: number | null;
  sampleCount?: number;
}

function pixelLuma(data: PixelData, idx: number): number {
  return 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
}

function isRowBlack(data: PixelData, width: number, y: number, xStart: number, xEnd: number): boolean {
  const count = xEnd - xStart;
  if (count <= 0) return false;
  let sum = 0;
  let dark = 0;
  const rowOffset = y * width * 4;
  for (let x = xStart; x < xEnd; x += 1) {
    const luma = pixelLuma(data, rowOffset + x * 4);
    sum += luma;
    if (luma <= LUMA_PIXEL_LIMIT) dark += 1;
  }
  return (dark / count) >= DARK_RATIO_MIN && (sum / count) <= LUMA_MEAN_LIMIT;
}

function isColBlack(data: PixelData, width: number, x: number, yStart: number, yEnd: number): boolean {
  const count = yEnd - yStart;
  if (count <= 0) return false;
  let sum = 0;
  let dark = 0;
  for (let y = yStart; y < yEnd; y += 1) {
    const luma = pixelLuma(data, (y * width + x) * 4);
    sum += luma;
    if (luma <= LUMA_PIXEL_LIMIT) dark += 1;
  }
  return (dark / count) >= DARK_RATIO_MIN && (sum / count) <= LUMA_MEAN_LIMIT;
}

function isMostlyBlackFrame(data: PixelData, width: number, height: number): boolean {
  const stepX = Math.max(1, Math.floor(width / 24));
  const stepY = Math.max(1, Math.floor(height / 24));
  let total = 0;
  let dark = 0;
  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      total += 1;
      if (pixelLuma(data, (y * width + x) * 4) <= LUMA_PIXEL_LIMIT) dark += 1;
    }
  }
  return total > 0 && (dark / total) > 0.92;
}

function measureFrameBars(data: PixelData, width: number, height: number): Crop {
  const maxY = Math.floor(height * MAX_SCAN_RATIO);
  const maxX = Math.floor(width * MAX_SCAN_RATIO);
  const xMargin = Math.floor(width * EDGE_MARGIN_RATIO);
  const yMargin = Math.floor(height * EDGE_MARGIN_RATIO);
  const xStart = xMargin;
  const xEnd = Math.max(xStart + 1, width - xMargin);
  const yStart = yMargin;
  const yEnd = Math.max(yStart + 1, height - yMargin);

  let top = 0;
  while (top < maxY && isRowBlack(data, width, top, xStart, xEnd)) top += 1;

  let bottom = 0;
  while (bottom < maxY && isRowBlack(data, width, height - 1 - bottom, xStart, xEnd)) bottom += 1;

  let left = 0;
  while (left < maxX && isColBlack(data, width, left, yStart, yEnd)) left += 1;

  let right = 0;
  while (right < maxX && isColBlack(data, width, width - 1 - right, yStart, yEnd)) right += 1;

  return { top, bottom, left, right };
}

function finalizeSide(pixels: number, dimension: number): number {
  if (!dimension || pixels <= 0) return 0;
  const pct = (pixels / dimension) * 100;
  if (pct < MIN_BAR_PERCENT) return 0;
  return Math.round((pct + SAFETY_PAD_PERCENT) * 2) / 2;
}

export function detectBlackBarsFromFrames(
  frames: Array<PixelData | null | undefined>,
  width: number,
  height: number,
): BlackBarDetectionResult {
  if (!Array.isArray(frames) || frames.length === 0 || width <= 0 || height <= 0) {
    return { detected: false, crop: { ...DEFAULT_CROP } };
  }

  const usable = frames.filter(
    (data): data is PixelData => Boolean(data && data.length >= width * height * 4 && !isMostlyBlackFrame(data, width, height)),
  );
  if (usable.length === 0) {
    return { detected: false, crop: { ...DEFAULT_CROP } };
  }

  const measurements = usable.map((data) => measureFrameBars(data, width, height));
  const minTop = Math.min(...measurements.map((m) => m.top));
  const minBottom = Math.min(...measurements.map((m) => m.bottom));
  const minLeft = Math.min(...measurements.map((m) => m.left));
  const minRight = Math.min(...measurements.map((m) => m.right));

  const crop = normalizeCrop({
    top: finalizeSide(minTop, height),
    bottom: finalizeSide(minBottom, height),
    left: finalizeSide(minLeft, width),
    right: finalizeSide(minRight, width),
  });

  return {
    detected: hasCrop(crop),
    crop,
  };
}

function waitForEvent(target: EventTarget, eventName: string, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      target.removeEventListener(eventName, onOk);
      target.removeEventListener('error', onErr);
      clearTimeout(timer);
    };
    const onOk = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onErr = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('No se pudo leer el video para detectar bordes.'));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Tiempo agotado al analizar fotogramas.'));
    }, timeoutMs);
    target.addEventListener(eventName, onOk, { once: true });
    target.addEventListener('error', onErr, { once: true });
  });
}

async function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  const safeTime = Math.max(0, Math.min(timeSec, Math.max(0, (video.duration || timeSec) - 0.05)));
  if (Math.abs(video.currentTime - safeTime) < 0.02 && video.readyState >= 2) return;
  const promise = waitForEvent(video, 'seeked');
  video.currentTime = safeTime;
  await promise;
}

export async function detectClipBlackBars(
  videoUrl: string | null | undefined,
  { sourceStart = 0, sourceEnd = null, sampleCount = 5 }: DetectClipBlackBarsOptions = {},
): Promise<ClipBlackBarDetectionResult> {
  if (!videoUrl) {
    return { detected: false, crop: { ...DEFAULT_CROP }, naturalWidth: 0, naturalHeight: 0 };
  }

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.preload = 'auto';
  if (!String(videoUrl).startsWith('blob:')) {
    video.crossOrigin = 'anonymous';
  }

  try {
    const metaReady = waitForEvent(video, 'loadedmetadata', 6000);
    video.src = videoUrl;
    await metaReady;

    const naturalWidth = video.videoWidth || 0;
    const naturalHeight = video.videoHeight || 0;
    if (!naturalWidth || !naturalHeight) {
      return { detected: false, crop: { ...DEFAULT_CROP }, naturalWidth, naturalHeight };
    }

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const start = Math.max(0, Number(sourceStart) || 0);
    const end = typeof sourceEnd === 'number' && Number.isFinite(sourceEnd) && sourceEnd > start
      ? Math.min(sourceEnd, duration || sourceEnd)
      : duration;
    const span = Math.max(0, end - start);

    const scale = Math.min(1, 320 / Math.max(naturalWidth, naturalHeight));
    const sampleW = Math.max(32, Math.round(naturalWidth * scale));
    const sampleH = Math.max(32, Math.round(naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return { detected: false, crop: { ...DEFAULT_CROP }, naturalWidth, naturalHeight };
    }

    const fractions = sampleCount <= 1
      ? [0.5]
      : Array.from({ length: sampleCount }, (_, i) => 0.12 + (0.76 * i) / (sampleCount - 1));

    const frames: Uint8ClampedArray[] = [];
    for (const frac of fractions) {
      const targetTime = span > 0.1 ? start + span * frac : start;
      try {
        await seekVideo(video, targetTime);
        ctx.drawImage(video, 0, 0, sampleW, sampleH);
        frames.push(ctx.getImageData(0, 0, sampleW, sampleH).data);
      } catch {
        // Skip frames that fail to seek cleanly.
      }
    }

    const result = detectBlackBarsFromFrames(frames, sampleW, sampleH);
    return { ...result, naturalWidth, naturalHeight };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}
