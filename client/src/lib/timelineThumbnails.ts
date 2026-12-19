import { backend } from './backend/index.ts';
import type { MediaCacheKeyInput } from './backend/adapter.ts';

function isMobileMemoryProfile(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) return true;
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return typeof deviceMemory === 'number' && deviceMemory > 0 && deviceMemory <= 4;
}

const IS_MOBILE_MEMORY = isMobileMemoryProfile();
const MAX_CACHE_ENTRIES = IS_MOBILE_MEMORY ? 120 : 450;
const TILE_TARGET_WIDTH = 116;
const MAX_TILES_PER_CLIP = IS_MOBILE_MEMORY ? 12 : 24;
const THUMB_OUT_WIDTH = IS_MOBILE_MEMORY ? 144 : 224;
const IDLE_RELEASE_MS = 3000;
const NATIVE_FALLBACK_SLOW_MS = 1200;

export interface TimelineTileSlot {
  index: number;
  timeSec: number;
  key: string;
}

export type TimelineFrameListener = (timeKey: string, dataUrl: string) => void;

interface PendingThumbnailJob {
  cacheKey: string;
  fileUrl: string;
  mediaId?: string | null;
  timeSec: number;
  timeKey: string;
  listeners: Set<TimelineFrameListener>;
}

const frameCache = new Map<string, string>();
const nativePreferredUrls = new Set<string>();
const pendingQueue: PendingThumbnailJob[] = [];
const inFlightByKey = new Map<string, PendingThumbnailJob>();
const mediaCacheKeysByUrl = new Map<string, MediaCacheKeyInput>();
const pendingPersistFramesByUrl = new Map<string, Record<string, string>>();
const persistTimersByUrl = new Map<string, ReturnType<typeof setTimeout>>();

let isProcessing = false;
let paused = false;
let workerVideo: HTMLVideoElement | null = null;
let workerUrl: string | null = null;
let workerCanvas: HTMLCanvasElement | null = null;
let workerCtx: CanvasRenderingContext2D | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function makeCacheKey(fileUrl: string, timeKey: string): string {
  return `${fileUrl}|${timeKey}`;
}

function setCachedFrame(key: string, dataUrl: string): void {
  if (frameCache.has(key)) frameCache.delete(key);
  frameCache.set(key, dataUrl);
  while (frameCache.size > MAX_CACHE_ENTRIES) {
    const oldest = frameCache.keys().next().value;
    if (oldest !== undefined) frameCache.delete(oldest);
    else break;
  }
}

function flushPendingMediaCache(fileUrl: string): void {
  const timer = persistTimersByUrl.get(fileUrl);
  if (timer) {
    clearTimeout(timer);
    persistTimersByUrl.delete(fileUrl);
  }
  const key = mediaCacheKeysByUrl.get(fileUrl);
  const batch = pendingPersistFramesByUrl.get(fileUrl);
  pendingPersistFramesByUrl.delete(fileUrl);
  if (!key || !batch || Object.keys(batch).length === 0) return;
  void backend.media.putMediaCache(key, { frames: batch }).catch(() => {});
}

function schedulePersistFrame(fileUrl: string, timeKey: string, dataUrl: string): void {
  if (!mediaCacheKeysByUrl.has(fileUrl)) return;
  const current = pendingPersistFramesByUrl.get(fileUrl) || {};
  current[timeKey] = dataUrl;
  pendingPersistFramesByUrl.set(fileUrl, current);
  const prevTimer = persistTimersByUrl.get(fileUrl);
  if (prevTimer) clearTimeout(prevTimer);
  persistTimersByUrl.set(fileUrl, setTimeout(() => {
    flushPendingMediaCache(fileUrl);
  }, 1200));
}

export function registerTimelineMediaCache(
  fileUrl: string | null | undefined,
  key: MediaCacheKeyInput | null | undefined,
  cachedFrames?: Record<string, string> | null,
): void {
  if (!fileUrl) return;
  if (key && Number.isFinite(key.size) && key.size > 0) {
    mediaCacheKeysByUrl.set(fileUrl, key);
  }
  if (cachedFrames && typeof cachedFrames === 'object') {
    for (const [timeKey, dataUrl] of Object.entries(cachedFrames)) {
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
        setCachedFrame(makeCacheKey(fileUrl, timeKey), dataUrl);
      }
    }
  }
}

export function invalidateFrameCache(fileUrl: string | null | undefined): void {
  if (!fileUrl) return;
  flushPendingMediaCache(fileUrl);
  mediaCacheKeysByUrl.delete(fileUrl);
  nativePreferredUrls.delete(fileUrl);
  const prefix = `${fileUrl}|`;
  for (const key of frameCache.keys()) {
    if (key.startsWith(prefix)) frameCache.delete(key);
  }
  for (let i = pendingQueue.length - 1; i >= 0; i -= 1) {
    if (pendingQueue[i]?.fileUrl === fileUrl) {
      inFlightByKey.delete(pendingQueue[i].cacheKey);
      pendingQueue.splice(i, 1);
    }
  }
  if (workerUrl === fileUrl) {
    releaseWorkerVideo();
  }
}

export function getCachedTimelineFrame(
  fileUrl: string | null | undefined,
  timeKey: string,
): string | null {
  if (!fileUrl) return null;
  const key = makeCacheKey(fileUrl, timeKey);
  const hit = frameCache.get(key);
  if (!hit) return null;
  frameCache.delete(key);
  frameCache.set(key, hit);
  return hit;
}

export function getClipTileSlots(
  width: number,
  sourceStart: number,
  sourceEnd: number,
  tileWidth = TILE_TARGET_WIDTH,
): TimelineTileSlot[] {
  const safeStart = Math.max(0, Number(sourceStart) || 0);
  const safeEnd = Math.max(safeStart + 0.05, Number(sourceEnd) || safeStart + 0.05);
  const span = safeEnd - safeStart;
  const safeWidth = Math.max(24, Number(width) || tileWidth);
  const count = Math.max(1, Math.min(MAX_TILES_PER_CLIP, Math.ceil(safeWidth / tileWidth)));
  const perTile = span / count;
  const quantStep = perTile >= 4 ? 1 : perTile >= 1.5 ? 0.5 : 0.25;
  const maxAllowed = Math.max(safeStart, safeEnd - 0.05);

  const slots: TimelineTileSlot[] = [];
  for (let i = 0; i < count; i += 1) {
    const raw = safeStart + ((i + 0.5) / count) * span;
    const quantized = Math.round(raw / quantStep) * quantStep;
    const timeSec = Math.max(safeStart, Math.min(maxAllowed, quantized));
    slots.push({
      index: i,
      timeSec,
      key: timeSec.toFixed(2),
    });
  }
  return slots;
}

function releaseWorkerVideo(): void {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  if (workerVideo) {
    try {
      workerVideo.pause();
      workerVideo.removeAttribute('src');
      workerVideo.load();
    } catch {
      // ignore cleanup failures
    }
    workerVideo = null;
    workerUrl = null;
  }
}

function scheduleIdleRelease(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!isProcessing && pendingQueue.length === 0) {
      releaseWorkerVideo();
    }
  }, IDLE_RELEASE_MS);
}

function waitForEvent(video: HTMLVideoElement, eventName: string, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener(eventName, finish);
      video.removeEventListener('error', finish);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    video.addEventListener(eventName, finish, { once: true });
    video.addEventListener('error', finish, { once: true });
  });
}

async function ensureWorkerVideo(fileUrl: string): Promise<HTMLVideoElement> {
  if (workerVideo && workerUrl === fileUrl && workerVideo.readyState >= 1) {
    return workerVideo;
  }
  releaseWorkerVideo();
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.preload = 'auto';
  if (!String(fileUrl).startsWith('blob:')) {
    video.crossOrigin = 'anonymous';
  }
  const ready = waitForEvent(video, 'loadedmetadata', 6000);
  video.src = fileUrl;
  await ready;
  workerVideo = video;
  workerUrl = fileUrl;
  return video;
}

async function captureFrame(fileUrl: string, timeSec: number): Promise<string | null> {
  const video = await ensureWorkerVideo(fileUrl);
  const vw = video.videoWidth || 0;
  const vh = video.videoHeight || 0;
  if (!vw || !vh) return null;

  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : timeSec;
  const minTarget = duration > 0.15 ? 0.05 : 0;
  const target = Math.max(minTarget, Math.min(timeSec, Math.max(minTarget, duration - 0.05)));

  if (Math.abs(video.currentTime - target) > 0.03 || video.readyState < 2) {
    const seekDone = waitForEvent(video, 'seeked', 2500);
    try {
      video.currentTime = target;
    } catch {
      return null;
    }
    await seekDone;
  }

  if (video.readyState < 2) {
    await waitForEvent(video, 'loadeddata', 1500);
  }

  if (video.readyState < 2) return null;

  if (!workerCanvas) {
    workerCanvas = document.createElement('canvas');
    workerCtx = workerCanvas.getContext('2d');
  }
  if (!workerCtx) return null;

  const outW = THUMB_OUT_WIDTH;
  const outH = Math.max(64, Math.round((vh / vw) * outW));
  if (workerCanvas.width !== outW || workerCanvas.height !== outH) {
    workerCanvas.width = outW;
    workerCanvas.height = outH;
  }

  try {
    workerCtx.drawImage(video, 0, 0, outW, outH);
    return workerCanvas.toDataURL('image/jpeg', 0.78);
  } catch {
    return null;
  }
}

function pickNextJobIndex(): number {
  if (pendingQueue.length === 0) return -1;
  if (workerUrl) {
    const sameFileIdx = pendingQueue.findIndex((job) => job.fileUrl === workerUrl);
    if (sameFileIdx >= 0) return sameFileIdx;
  }
  return 0;
}

async function captureFrameForJob(job: PendingThumbnailJob): Promise<string | null> {
  const nativeExtractor = job.mediaId ? backend.media.extractNativeThumbnail : undefined;
  if (nativeExtractor && job.mediaId && nativePreferredUrls.has(job.fileUrl)) {
    const nativeFrame = await nativeExtractor(job.mediaId, job.timeSec, THUMB_OUT_WIDTH);
    if (nativeFrame) return nativeFrame;
  }

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const browserFrame = await captureFrame(job.fileUrl, job.timeSec);
  const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;

  if (browserFrame) {
    if (nativeExtractor && elapsedMs >= NATIVE_FALLBACK_SLOW_MS) {
      nativePreferredUrls.add(job.fileUrl);
    }
    return browserFrame;
  }

  if (nativeExtractor && job.mediaId) {
    nativePreferredUrls.add(job.fileUrl);
    return nativeExtractor(job.mediaId, job.timeSec, THUMB_OUT_WIDTH);
  }
  return null;
}

export function pauseTimelineThumbnails(): () => void {
  paused = true;
  if (!isProcessing) releaseWorkerVideo();
  return () => {
    paused = false;
    if (pendingQueue.length) void drainQueue();
  };
}

async function drainQueue(): Promise<void> {
  if (isProcessing || paused) return;
  isProcessing = true;
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }

  try {
    while (!paused && pendingQueue.length > 0) {
      const idx = pickNextJobIndex();
      if (idx < 0) break;
      const job = pendingQueue.splice(idx, 1)[0];
      if (!job || job.listeners.size === 0) {
        if (job) inFlightByKey.delete(job.cacheKey);
        continue;
      }

      const existing = frameCache.get(job.cacheKey);
      const dataUrl = existing || await captureFrameForJob(job);
      inFlightByKey.delete(job.cacheKey);

      if (dataUrl) {
        if (!existing) {
          schedulePersistFrame(job.fileUrl, job.timeKey, dataUrl);
        }
        setCachedFrame(job.cacheKey, dataUrl);
        job.listeners.forEach((cb) => {
          try {
            cb(job.timeKey, dataUrl);
          } catch {
            // ignore listener failure
          }
        });
      }
    }
  } finally {
    isProcessing = false;
    if (paused) releaseWorkerVideo();
    else scheduleIdleRelease();
  }
}

export function requestTimelineFrame(
  fileUrl: string | null | undefined,
  timeSec: number,
  timeKey: string,
  onReady: TimelineFrameListener,
  mediaId?: string | null,
): () => void {
  if (!fileUrl) return () => {};
  const cacheKey = makeCacheKey(fileUrl, timeKey);
  const cached = getCachedTimelineFrame(fileUrl, timeKey);
  if (cached) {
    onReady(timeKey, cached);
    return () => {};
  }

  let job = inFlightByKey.get(cacheKey);
  if (!job) {
    job = {
      cacheKey,
      fileUrl,
      mediaId: mediaId || null,
      timeSec,
      timeKey,
      listeners: new Set(),
    };
    inFlightByKey.set(cacheKey, job);
    pendingQueue.push(job);
  } else if (mediaId && !job.mediaId) {
    job.mediaId = mediaId;
  }
  job.listeners.add(onReady);
  void drainQueue();

  return () => {
    if (!job) return;
    job.listeners.delete(onReady);
    if (job.listeners.size === 0) {
      const idx = pendingQueue.indexOf(job);
      if (idx >= 0) pendingQueue.splice(idx, 1);
      inFlightByKey.delete(cacheKey);
    }
  };
}
