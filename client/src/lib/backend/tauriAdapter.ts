import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open as openDialog } from '@tauri-apps/plugin-dialog';

import type {
  AppPrefKey,
  BackendAdapter,
  ExportProgressUpdate,
  HealthInfo,
  MediaCacheEntry,
  MediaCacheKeyInput,
  MediaCachePatch,
  MediaFileMeta,
  NativeDropHandlers,
  NativeMediaQuota,
  PickedImageAsset,
  ProjectFilePayload,
  ProjectStorageKind,
  ProjectSummary,
  RecordExternalProjectInput,
  RelinkedFolderMatch,
  SaveLibraryProjectInput,
  TauriExportPayload,
  Unsubscribe,
  YoutubeHealth,
  YoutubeJob,
  YoutubeProgressUpdate,
} from './adapter.ts';
import { MAX_AUDIO_TRACK_CLIPS } from '../audioTracks.ts';
import { commands, events } from './bindings.ts';
import { MAX_MEDIA_FILES } from '../mediaImport.ts';

const MAX_EXPORT_MEDIA_FILES = MAX_MEDIA_FILES + MAX_AUDIO_TRACK_CLIPS;
const AUDIO_EXT_RE = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i;

function asError(error: unknown): Error {
  if (error instanceof Error) return error;
  return new Error(typeof error === 'string' ? error : 'La operación nativa falló.');
}

// Rust usa ErrorHandlingMode::Throw: los comandos resuelven el valor o lanzan.
// El desempaquetado { status } solo actúa si un binding futuro usa Return.
function unwrapSpectaResult<T>(value: T): T {
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (record.status === 'error' && 'error' in record) throw asError(record.error);
    if (record.status === 'ok' && 'data' in record) return record.data as T;
  }
  return value;
}

type AnyCommand = (...args: never[]) => Promise<unknown>;
type EventBinding = { listen: (handler: (event: unknown) => void) => Promise<() => void> };

function pickCommand(...names: string[]): AnyCommand {
  const table = commands as unknown as Record<string, AnyCommand>;
  for (const name of names) {
    if (typeof table[name] === 'function') return table[name];
  }
  throw new Error('El comando nativo no está disponible. Actualiza la aplicación.');
}

function pickEvent(...names: string[]): EventBinding {
  const table = events as unknown as Record<string, EventBinding | undefined>;
  for (const name of names) {
    const entry = table[name];
    if (entry && typeof entry.listen === 'function') return entry;
  }
  throw new Error('El canal de eventos nativo no está disponible. Actualiza la aplicación.');
}

async function callCommand<T>(names: string | string[], ...args: unknown[]): Promise<T> {
  const fn = pickCommand(...(Array.isArray(names) ? names : [names]));
  return unwrapSpectaResult(await (fn as (...a: unknown[]) => Promise<T>)(...args));
}

async function callOptionalCommand<T>(
  spectaName: string,
  tauriCmd: string,
  invokeArgs: Record<string, unknown>,
  argList: unknown[],
): Promise<T> {
  const table = commands as unknown as Record<string, AnyCommand | undefined>;
  const bound = table[spectaName];
  if (typeof bound === 'function') {
    return unwrapSpectaResult(await (bound as (...a: unknown[]) => Promise<T>)(...argList));
  }
  return unwrapSpectaResult(await invoke<T>(tauriCmd, invokeArgs));
}

function isAndroidTauriRuntime(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

const IS_ANDROID = isAndroidTauriRuntime();

type NativeRegisteredMediaItem = Awaited<ReturnType<typeof commands.registerMediaPaths>>[number];

async function fetchHealth(): Promise<HealthInfo> {
  const data = await callCommand<Awaited<ReturnType<typeof commands.getHealth>>>('getHealth');
  return {
    ok: Boolean(data.ok),
    ffmpegAvailable: Boolean(data.ffmpegAvailable),
    gpuEncoder: data.gpuEncoder || null,
    platform: data.platform,
  };
}

async function blobToRawBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    let chunk = '';
    for (let i = 0; i < slice.length; i += 1) {
      chunk += String.fromCharCode(slice[i]);
    }
    binary += chunk;
  }
  return btoa(binary);
}

const MAX_RATING_OVERLAY_FILES = 120;
const MAX_IMAGE_OVERLAY_FILES = 360;
const MAX_TEXT_OVERLAY_FILES = 360;
const MAX_OVERLAY_FILE_BYTES = 20 * 1024 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function validateOverlayQuotas(kind: string, overlays: Uint8Array[], maxCount: number): void {
  if (overlays.length > maxCount) {
    throw new Error(`Hay demasiados overlays ${kind}. El máximo es ${maxCount}.`);
  }
  overlays.forEach((bytes, index) => {
    if (bytes.byteLength > MAX_OVERLAY_FILE_BYTES) {
      throw new Error(`El overlay ${kind} ${index + 1} supera el tamaño máximo permitido.`);
    }
    if (bytes.byteLength < PNG_SIGNATURE.length || PNG_SIGNATURE.some((byte, i) => bytes[i] !== byte)) {
      throw new Error(`El overlay ${kind} ${index + 1} no es un PNG válido.`);
    }
  });
}

function validateExportQuotas(
  payload: TauriExportPayload,
  rating: Uint8Array[],
  image: Uint8Array[],
  text: Uint8Array[],
): void {
  if (payload.mediaIds.length > MAX_EXPORT_MEDIA_FILES) {
    throw new Error(`Hay demasiados archivos multimedia. El máximo es ${MAX_EXPORT_MEDIA_FILES}.`);
  }
  validateOverlayQuotas('de ranking', rating, MAX_RATING_OVERLAY_FILES);
  validateOverlayQuotas('de imagen', image, MAX_IMAGE_OVERLAY_FILES);
  validateOverlayQuotas('de texto', text, MAX_TEXT_OVERLAY_FILES);
}

function normalizeEvent<T extends Record<string, unknown>>(event: unknown): T {
  const outer = (event && typeof event === 'object' ? event : {}) as Record<string, unknown>;
  const payload = (outer.payload && typeof outer.payload === 'object' ? outer.payload : outer) as Record<string, unknown>;
  return payload as T;
}

function eventJobId(payload: Record<string, unknown>): string {
  return String(payload.jobId ?? payload.job_id ?? '');
}

function basenameOf(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function createAbortError(): Error {
  const err = new Error('Export cancelled');
  err.name = 'AbortError';
  return err;
}

async function probeNativeMedia(
  mediaId: string,
): Promise<{ duration: number; hasAudio?: boolean; width?: number; height?: number } | null> {
  const probe = await callCommand<Awaited<ReturnType<typeof commands.probeMedia>>>('probeMedia', mediaId).catch(() => null);
  return probe
    ? {
        duration: probe.duration || 0,
        hasAudio: Boolean(probe.hasAudio),
        width: probe.width || 0,
        height: probe.height || 0,
      }
    : null;
}

async function extractNativeWaveform(mediaId: string, numPeaks = 200): Promise<number[] | null> {
  return callCommand<number[]>('extractWaveform', mediaId, numPeaks).catch(() => null);
}

async function getNativeFingerprint(mediaId: string): Promise<{ size: number; mtimeMs?: number } | null> {
  const fingerprint = await callCommand<Awaited<ReturnType<typeof commands.mediaFingerprint>>>('mediaFingerprint', mediaId).catch(() => null);
  if (!fingerprint) return null;
  return { size: fingerprint.size, mtimeMs: fingerprint.mtimeMs ?? undefined };
}

function normalizeCacheKey(key: MediaCacheKeyInput) {
  return {
    name: key.name ?? null,
    sourcePath: key.sourcePath ?? null,
    sourceUri: key.sourceUri ?? null,
    size: key.size,
    mtimeMs: key.mtimeMs ?? null,
  };
}

async function getMediaCache(key: MediaCacheKeyInput): Promise<MediaCacheEntry | null> {
  if (!key || !Number.isFinite(key.size) || key.size <= 0) return null;
  const payload = normalizeCacheKey(key);
  const raw = await callOptionalCommand<MediaCacheEntry | null>(
    'getMediaCache',
    'get_media_cache',
    { key: payload },
    [payload],
  ).catch(() => null);
  if (!raw || typeof raw !== 'object') return null;
  return raw;
}

async function putMediaCache(key: MediaCacheKeyInput, patch: MediaCachePatch): Promise<void> {
  if (!key || !Number.isFinite(key.size) || key.size <= 0) return;
  const keyPayload = normalizeCacheKey(key);
  const patchPayload = {
    duration: patch.duration ?? null,
    thumbnail: patch.thumbnail ?? null,
    waveform: patch.waveform ?? null,
    frames: patch.frames ?? {},
  };
  await callOptionalCommand<null>(
    'putMediaCache',
    'put_media_cache',
    { key: keyPayload, patch: patchPayload },
    [keyPayload, patchPayload],
  ).catch(() => {});
}

async function expandAndRegister(paths: string[], quota?: NativeMediaQuota): Promise<MediaFileMeta[]> {
  if (!paths || paths.length === 0) return [];
  const candidatePaths: string[] = [];
  let sawDirectory = false;

  for (const path of paths) {
    let folderVideos: string[] | null = null;
    if (!IS_ANDROID && !path.startsWith('content://')) {
      try {
        folderVideos = await callCommand<string[]>('scanFolderVideos', path);
      } catch {
        folderVideos = null;
      }
    }
    if (folderVideos !== null) {
      sawDirectory = true;
      candidatePaths.push(...folderVideos);
    } else {
      candidatePaths.push(path);
    }
  }

  if (candidatePaths.length === 0) {
    if (sawDirectory) {
      throw new Error('No se encontraron videos en la carpeta seleccionada.');
    }
    return [];
  }

  const remainingSlots = quota?.remainingSlots;
  const pendingNames = quota?.pendingNames;
  if (typeof remainingSlots === 'number') {
    const newAdditionsCount = pendingNames && pendingNames.size > 0
      ? candidatePaths.filter((item) => !pendingNames.has(basenameOf(item))).length
      : candidatePaths.length;
    if (newAdditionsCount > remainingSlots) {
      if (remainingSlots <= 0) {
        throw new Error(`La biblioteca ya contiene el máximo de ${MAX_MEDIA_FILES} archivos.`);
      }
      throw new Error(
        `Se encontraron ${candidatePaths.length} videos. Solo puedes añadir ${remainingSlots} video${remainingSlots === 1 ? '' : 's'} más. Selecciona menos archivos o una carpeta más pequeña.`,
      );
    }
  }

  const registered = await callCommand<NativeRegisteredMediaItem[]>('registerMediaPaths', candidatePaths);
  const metas: MediaFileMeta[] = [];
  for (const item of registered) {
    const fingerprint = await getNativeFingerprint(item.mediaId);
    const cacheKey: MediaCacheKeyInput | null = fingerprint
      ? {
          name: item.name,
          sourcePath: item.sourcePath,
          sourceUri: item.sourceUri ?? undefined,
          size: fingerprint.size,
          mtimeMs: fingerprint.mtimeMs,
        }
      : null;
    const cached = cacheKey ? await getMediaCache(cacheKey) : null;
    const hasCachedDuration = typeof cached?.duration === 'number' && cached.duration > 0;
    const hasCachedWaveform = Array.isArray(cached?.waveform) && cached.waveform.length > 0;

    const isLikelyAudio = AUDIO_EXT_RE.test(item.name || item.sourcePath || '');
    const [probe, waveform] = await Promise.all([
      hasCachedDuration
        ? Promise.resolve<{ duration: number; hasAudio?: boolean; width?: number; height?: number }>({
            duration: cached?.duration as number,
            ...(isLikelyAudio ? { hasAudio: true, width: 0, height: 0 } : {}),
          })
        : probeNativeMedia(item.mediaId),
      hasCachedWaveform
        ? Promise.resolve(cached?.waveform as number[])
        : extractNativeWaveform(item.mediaId, 200),
    ]);
    const duration = probe?.duration || 0;
    const isAudioOnly = isLikelyAudio || ((probe?.width ?? 0) === 0 && (probe?.height ?? 0) === 0 && Boolean(probe?.hasAudio));
    if (cacheKey && ((!hasCachedDuration && duration > 0) || (!hasCachedWaveform && waveform && waveform.length > 0))) {
      void putMediaCache(cacheKey, {
        ...(!hasCachedDuration && duration > 0 ? { duration } : {}),
        ...(!hasCachedWaveform && waveform && waveform.length > 0 ? { waveform } : {}),
      });
    }
    metas.push({
      url: item.url,
      duration,
      thumbnail: cached?.thumbnail || null,
      waveform,
      ...(cached?.frames && Object.keys(cached.frames).length > 0 ? { cachedFrames: cached.frames } : {}),
      mediaType: isAudioOnly ? 'audio' : 'video',
      hasAudio: probe?.hasAudio ?? true,
      name: item.name,
      mediaId: item.mediaId,
      sourcePath: item.sourcePath,
      sourceUri: item.sourceUri ?? undefined,
      mediaFingerprint: fingerprint ?? undefined,
    });
  }
  return metas;
}

async function createExportJob(
  payload: TauriExportPayload,
  signal: AbortSignal | null,
  onUploadProgress?: (fraction: number) => void,
): Promise<string> {
  if (signal?.aborted) throw createAbortError();

  const [ratingOverlays, imageOverlays, textOverlays] = await Promise.all([
    Promise.all(payload.ratingOverlays.map(blobToRawBytes)),
    Promise.all((payload.imageOverlays || []).map(blobToRawBytes)),
    Promise.all(payload.textOverlays.map(blobToRawBytes)),
  ]);
  validateExportQuotas(payload, ratingOverlays, imageOverlays, textOverlays);

  const totalOverlays = ratingOverlays.length + imageOverlays.length + textOverlays.length;
  let stagingId: string | null = null;

  try {
    if (totalOverlays > 0) {
      const staging = await callCommand<{ stagingId: string }>('beginExportStaging');
      const resolvedStagingId = (staging as unknown as Record<string, unknown>).stagingId
        ?? (staging as unknown as Record<string, unknown>).staging_id;
      if (typeof resolvedStagingId !== 'string' || !resolvedStagingId) {
        throw new Error('No se pudo preparar la sesión temporal de exportación.');
      }
      stagingId = resolvedStagingId;
      let uploaded = 0;

      const uploadOverlay = async (kind: 'rating' | 'image' | 'text', index: number, bytes: Uint8Array) => {
        if (signal?.aborted) throw createAbortError();
        if (IS_ANDROID) {
          // Android WebView no expone cuerpos POST al custom protocol IPC y cae a postMessage JSON.
          await invoke('upload_export_overlay', {
            stagingId: resolvedStagingId,
            kind,
            index,
            dataBase64: uint8ArrayToBase64(bytes),
          });
        } else {
          await invoke('upload_export_overlay', bytes, {
            headers: {
              'x-staging-id': resolvedStagingId,
              'x-overlay-kind': kind,
              'x-overlay-index': String(index),
            },
          });
        }
        uploaded += 1;
        onUploadProgress?.(uploaded / totalOverlays);
      };

      for (let index = 0; index < ratingOverlays.length; index += 1) {
        await uploadOverlay('rating', index, ratingOverlays[index]);
      }
      for (let index = 0; index < imageOverlays.length; index += 1) {
        await uploadOverlay('image', index, imageOverlays[index]);
      }
      for (let index = 0; index < textOverlays.length; index += 1) {
        await uploadOverlay('text', index, textOverlays[index]);
      }
    } else {
      onUploadProgress?.(1);
    }

    if (signal?.aborted) throw createAbortError();

    const started = await callCommand<{ jobId: string }>(['startExportCommand', 'startExport'], {
      mediaIds: payload.mediaIds,
      clips: payload.clips,
      audioTrack: payload.audioTrack,
      transitions: payload.transitions,
      meta: payload.meta,
      exportConfig: payload.exportConfig,
      stagingId,
    });
    const jobId = (started as unknown as Record<string, unknown>).jobId
      ?? (started as unknown as Record<string, unknown>).job_id;
    if (typeof jobId !== 'string' || !jobId) {
      throw new Error('La aplicación no devolvió un identificador de exportación.');
    }
    if (signal) {
      const onAbort = () => { void callCommand('cancelExport', jobId).catch(() => {}); };
      if (signal.aborted) {
        onAbort();
        throw createAbortError();
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    return jobId;
  } catch (error) {
    if (stagingId) {
      void callCommand('cancelExportStaging', stagingId).catch(() => {});
    }
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw asError(error);
  }
}

async function getExportJob(jobId: string): Promise<ExportProgressUpdate | null> {
  const record = await callCommand<Record<string, unknown> | null>('getExportJob', jobId);
  if (!record) return null;
  return {
    status: typeof record.status === 'string' ? record.status : undefined,
    progress: typeof record.progress === 'number' ? record.progress : undefined,
    error: typeof record.error === 'string' ? record.error : undefined,
  };
}

async function getYoutubeJob(jobId: string): Promise<YoutubeProgressUpdate | null> {
  const record = await callCommand<Record<string, unknown> | null>('getYoutubeJob', jobId);
  if (!record) return null;
  return {
    status: typeof record.status === 'string' ? record.status : undefined,
    progress: typeof record.progress === 'number' ? record.progress : undefined,
    title: typeof record.title === 'string' ? record.title : null,
    error: typeof record.error === 'string' ? record.error : undefined,
  };
}

function subscribeToExport(
  jobId: string,
  onMessage: (update: ExportProgressUpdate) => void,
  onConnectionError: (error: Error) => void,
): Unsubscribe {
  let unlisten: (() => void) | null = null;
  let closed = false;
  let listenFn: EventBinding['listen'];
  try {
    listenFn = pickEvent('exportProgress', 'exportProgressEvent').listen;
  } catch (error) {
    onConnectionError(asError(error));
    return () => {};
  }
  listenFn((event: unknown) => {
    const payload = normalizeEvent<Record<string, unknown>>(event);
    if (eventJobId(payload) !== jobId) return;
    onMessage({
      status: typeof payload.status === 'string' ? payload.status : undefined,
      progress: typeof payload.progress === 'number' ? payload.progress : undefined,
      error: typeof payload.error === 'string' ? payload.error : undefined,
    });
  }).then((fn) => {
    if (closed) { fn(); return; }
    unlisten = fn;
    void getExportJob(jobId).then((record) => {
      if (!closed && record) onMessage(record);
    }).catch(() => {});
  }).catch((error) => onConnectionError(asError(error)));
  return () => {
    closed = true;
    unlisten?.();
  };
}

function subscribeToYoutube(
  jobId: string,
  onMessage: (update: YoutubeProgressUpdate) => void,
  onConnectionError: (error: Error) => void,
): Unsubscribe {
  let unlisten: (() => void) | null = null;
  let closed = false;
  let listenFn: EventBinding['listen'];
  try {
    listenFn = pickEvent('youtubeProgress', 'youtubeProgressEvent').listen;
  } catch (error) {
    onConnectionError(asError(error));
    return () => {};
  }
  listenFn((event: unknown) => {
    const payload = normalizeEvent<Record<string, unknown>>(event);
    if (eventJobId(payload) !== jobId) return;
    onMessage({
      status: typeof payload.status === 'string' ? payload.status : undefined,
      progress: typeof payload.progress === 'number' ? payload.progress : undefined,
      title: typeof payload.title === 'string' ? payload.title : null,
      error: typeof payload.error === 'string' ? payload.error : undefined,
    });
  }).then((fn) => {
    if (closed) { fn(); return; }
    unlisten = fn;
    void getYoutubeJob(jobId).then((record) => {
      if (!closed && record) onMessage(record);
    }).catch(() => {});
  }).catch((error) => onConnectionError(asError(error)));
  return () => {
    closed = true;
    unlisten?.();
  };
}

async function fetchYoutubeFile(jobId: string, signal?: AbortSignal) {
  if (signal?.aborted) {
    const err = new Error('Download cancelled');
    err.name = 'AbortError';
    throw err;
  }
  const raw = await callCommand<Record<string, unknown> | null>('getYoutubeOutput', jobId);
  if (!raw) throw new Error('El archivo de YouTube todavía no está listo.');
  const name = String(raw.name ?? 'youtube-video.mp4');
  const mediaId = typeof raw.mediaId === 'string' ? raw.mediaId : (typeof raw.media_id === 'string' ? raw.media_id : undefined);
  const url = typeof raw.url === 'string' ? raw.url : undefined;
  const sourcePath = typeof raw.sourcePath === 'string' ? raw.sourcePath : (typeof raw.source_path === 'string' ? raw.source_path : (typeof raw.path === 'string' ? raw.path : undefined));
  return {
    name,
    mediaId,
    url,
    sourcePath,
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : (typeof raw.mime_type === 'string' ? raw.mime_type : undefined),
    size: typeof raw.size === 'number' ? raw.size : undefined,
  };
}

async function extractNativeThumbnail(
  mediaId: string,
  timeSec: number,
  width = 224,
): Promise<string | null> {
  try {
    const dataUrl = await callCommand<string | null>('extractThumbnail', mediaId, timeSec, width);
    return typeof dataUrl === 'string' && dataUrl.startsWith('data:image/') ? dataUrl : null;
  } catch {
    return null;
  }
}

export const tauriBackend: BackendAdapter = {
  capabilities: {
    transport: 'tauri',
    platform: IS_ANDROID ? 'android' : 'desktop',
    youtubeEnabled: !IS_ANDROID,
    folderImportEnabled: !IS_ANDROID,
    dragDropEnabled: !IS_ANDROID,
    keyboardShortcutsEnabled: !IS_ANDROID,
  },
  health: fetchHealth,
  media: {
    registerNativePaths: (paths, quota) => expandAndRegister(paths, quota),
    pickNativeMedia: async (quota) => {
      if (IS_ANDROID) {
        // En Android usar ACTION_OPEN_DOCUMENT (SiwoCutAndroidPlugin.pickVideo) para obtener permisos SAF persistibles.
        const uris = await callCommand<string[]>('pickNativeMedia');
        if (!Array.isArray(uris) || uris.length === 0) return [];
        return expandAndRegister(uris, quota);
      }
      const selected = await openDialog({
        multiple: true,
        directory: false,
        filters: [{ name: 'Videos', extensions: ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'avi', 'mpg', 'mpeg', 'ogv', '3gp', 'mts', 'm2ts'] }],
      });
      if (!selected) return [];
      const paths = Array.isArray(selected) ? selected : [selected];
      return expandAndRegister(paths, quota);
    },
    pickNativeAudio: async (quota) => {
      if (IS_ANDROID) {
        const uris = await callOptionalCommand<string[]>(
          'pickNativeAudio',
          'pick_native_audio',
          {},
          [],
        );
        if (!Array.isArray(uris) || uris.length === 0) return [];
        return expandAndRegister(uris, quota);
      }
      const selected = await openDialog({
        multiple: true,
        directory: false,
        filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus'] }],
      });
      if (!selected) return [];
      const paths = Array.isArray(selected) ? selected : [selected];
      return expandAndRegister(paths, quota);
    },
    pickNativeImages: async () => {
      const list = await callOptionalCommand<Array<Record<string, unknown>>>(
        'pickNativeImages',
        'pick_native_images',
        {},
        [],
      );
      if (!Array.isArray(list)) return [];
      return list
        .filter((item) => item && typeof item.dataUrl === 'string')
        .map((item): PickedImageAsset => ({
          name: typeof item.name === 'string' && item.name ? item.name : 'imagen.png',
          dataUrl: String(item.dataUrl),
          size: typeof item.size === 'number' ? item.size : 0,
        }));
    },
    ...(IS_ANDROID ? {} : {
      pickNativeFolder: async (quota: NativeMediaQuota | undefined) => {
        const selected = await openDialog({
          directory: true,
          multiple: false,
        });
        if (!selected || Array.isArray(selected)) return [];
        return expandAndRegister([selected], quota);
      },
      onNativeDrop: async (handlers: NativeDropHandlers) => {
        let busy = false;
        const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
          if (event.payload.type !== 'drop' || busy) return;
          const paths = [...event.payload.paths].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
          if (paths.length === 0) return;
          busy = true;
          handlers.onStart?.();
          const quota = handlers.getQuota?.();
          void expandAndRegister(paths, quota)
            .then((metas) => {
              handlers.onFiles(metas);
            })
            .catch((error) => {
              handlers.onError?.(asError(error));
            })
            .finally(() => {
              busy = false;
              handlers.onEnd?.();
            });
        });
        return () => unlisten();
      },
    }),
    probeNativeMedia,
    extractNativeWaveform,
    ...(IS_ANDROID ? {} : { extractNativeThumbnail }),
    getNativeFingerprint,
    releaseNativeMedia: async (mediaId) => { await callCommand('releaseMedia', mediaId); },
    getMediaCache,
    putMediaCache,
  },
  export: {
    createJob: createExportJob,
    getJob: getExportJob,
    subscribe: subscribeToExport,
    cancel: async (jobId) => { await callCommand('cancelExport', jobId); },
    saveExport: (jobId, filename) => callCommand<string | null>('saveExport', jobId, filename),
  },
  youtube: {
    health: async (): Promise<YoutubeHealth> => {
      if (IS_ANDROID) {
        return {
          available: false,
          version: null,
          error: 'La importación desde YouTube solo está disponible en escritorio.',
          warning: null,
        };
      }
      const data = await callCommand<Awaited<ReturnType<typeof commands.youtubeHealth>>>('youtubeHealth');
      return {
        available: Boolean(data.available),
        version: data.version || null,
        error: data.error || null,
        warning: data.warning || null,
      };
    },
    startImport: async (urls, maxHeight): Promise<{ jobs: YoutubeJob[] }> => {
      if (IS_ANDROID) {
        throw new Error('La importación desde YouTube solo está disponible en escritorio.');
      }
      const jobs = await callCommand<Awaited<ReturnType<typeof commands.startYoutubeImport>>>('startYoutubeImport', urls, maxHeight);
      return {
        jobs: jobs.map((job: { id: string; sourceUrl: string; status: string }) => ({ id: job.id, sourceUrl: job.sourceUrl, status: job.status })),
      };
    },
    subscribe: subscribeToYoutube,
    fetchFile: fetchYoutubeFile,
    cancel: async (jobId) => { await callCommand('cancelYoutubeImport', jobId); },
  },
  project: {
    onCloseRequested: async (onClose) => {
      const unlisten = await listen('siwocut-close-requested', onClose);
      try {
        await emit('siwocut-close-guard', true);
      } catch (error) {
        unlisten();
        throw error;
      }
      return () => {
        void emit('siwocut-close-guard', false).finally(unlisten);
      };
    },
    confirmClose: () => emit('siwocut-close-confirmed'),
    saveProjectFile: (suggestedName, contents) => callCommand<string | null>('saveProjectFile', suggestedName, contents),
    writeProjectPath: async (path, contents) => {
      await callOptionalCommand<null>('writeProjectPath', 'write_project_path', { path, contents }, [path, contents]);
    },
    openProjectFile: async () => {
      const opened = await callCommand<{ name: string; contents: string; path?: string | null } | null>('openProjectFile');
      if (!opened) return null;
      return {
        name: opened.name,
        contents: opened.contents,
        ...(opened.path ? { path: opened.path } : {}),
      };
    },
    openProjectAtPath: async (path) => {
      const opened = await callOptionalCommand<{ name: string; contents: string; path?: string | null }>(
        'openProjectAtPath',
        'open_project_at_path',
        { path },
        [path],
      );
      return {
        name: opened.name,
        contents: opened.contents,
        ...(opened.path ? { path: opened.path } : {}),
      };
    },
    takePendingOpenProject: async () => {
      const pending = await callOptionalCommand<{ name: string; contents: string; path?: string | null } | null>(
        'takePendingOpenProject',
        'take_pending_open_project',
        {},
        [],
      ).catch(() => null);
      if (!pending) return null;
      return {
        name: pending.name,
        contents: pending.contents,
        ...(pending.path ? { path: pending.path } : {}),
      } satisfies ProjectFilePayload;
    },
    onOpenProjectRequested: (onOpen) => {
      let unlisten: (() => void) | null = null;
      let closed = false;
      const startListening = () => {
        try {
          return pickEvent('openProjectRequested').listen((event: unknown) => {
            const payload = normalizeEvent<{ path?: string }>(event);
            if (typeof payload.path === 'string' && payload.path) onOpen(payload.path);
          });
        } catch {
          return listen<{ path?: string }>('open-project-requested', (event) => {
            if (typeof event.payload?.path === 'string' && event.payload.path) {
              onOpen(event.payload.path);
            }
          });
        }
      };
      startListening()
        .then((fn) => {
          if (closed) fn();
          else unlisten = fn;
        })
        .catch(() => {});
      return () => {
        closed = true;
        unlisten?.();
      };
    },
    listProjects: () => callOptionalCommand<ProjectSummary[]>('listProjects', 'list_projects', {}, []),
    loadLibraryProject: (projectId) => callOptionalCommand<string>(
      'loadLibraryProject',
      'load_library_project',
      { projectId },
      [projectId],
    ),
    saveLibraryProject: (input: SaveLibraryProjectInput) => callOptionalCommand<ProjectSummary>(
      'saveLibraryProject',
      'save_library_project',
      { input },
      [input],
    ),
    recordExternalProject: (input: RecordExternalProjectInput) => callOptionalCommand<ProjectSummary>(
      'recordExternalProject',
      'record_external_project',
      { input },
      [input],
    ),
    deleteLibraryProject: (projectId: string, kind: ProjectStorageKind) => callOptionalCommand<boolean>(
      'deleteLibraryProject',
      'delete_library_project',
      { projectId, kind },
      [projectId, kind],
    ),
    duplicateLibraryProject: (projectId: string, newId: string, newName: string) => callOptionalCommand<ProjectSummary>(
      'duplicateLibraryProject',
      'duplicate_library_project',
      { projectId, newId, newName },
      [projectId, newId, newName],
    ),
    renameLibraryProject: (projectId: string, newName: string) => callOptionalCommand<ProjectSummary | null>(
      'renameLibraryProject',
      'rename_library_project',
      { projectId, newName },
      [projectId, newName],
    ),
    saveProjectCover: async (projectId: string, dataUrl: string) => {
      await callOptionalCommand<null>('saveProjectCover', 'save_project_cover', { projectId, dataUrl }, [projectId, dataUrl]);
    },
    saveProjectAsset: async (projectId: string, assetId: string, dataUrl: string) => {
      await callOptionalCommand<null>(
        'saveProjectAsset',
        'save_project_asset',
        { projectId, assetId, dataUrl },
        [projectId, assetId, dataUrl],
      );
    },
    loadProjectAsset: (projectId: string, assetId: string) => callOptionalCommand<string | null>(
      'loadProjectAsset',
      'load_project_asset',
      { projectId, assetId },
      [projectId, assetId],
    ),
    saveProjectAutosave: async (projectId: string, contents: string) => {
      await callOptionalCommand<null>(
        'saveProjectAutosave',
        'save_project_autosave',
        { projectId, contents },
        [projectId, contents],
      );
    },
    loadProjectAutosave: (projectId: string) => callOptionalCommand<string | null>(
      'loadProjectAutosave',
      'load_project_autosave',
      { projectId },
      [projectId],
    ),
    clearProjectAutosave: async (projectId: string) => {
      await callOptionalCommand<null>(
        'clearProjectAutosave',
        'clear_project_autosave',
        { projectId },
        [projectId],
      );
    },
    saveAutosave: async (contents) => { await callCommand('saveAutosave', contents); },
    loadAutosave: () => callCommand<string | null>('loadAutosave'),
    clearAutosave: async () => { await callCommand('clearAutosave'); },
    checkMissingMedia: async (entries) => {
      const missing = await callCommand<Awaited<ReturnType<typeof commands.checkMissingMedia>>>('checkMissingMedia', entries.map((entry) => ({
        name: entry.name,
        sourcePath: entry.sourcePath ?? null,
        sourceUri: entry.sourceUri ?? null,
      })));
      return missing;
    },
    relinkMediaFile: async (fileName) => {
      const registered = await callCommand<NativeRegisteredMediaItem | null>('relinkMediaFile', fileName);
      if (!registered) return null;
      return {
        mediaId: registered.mediaId,
        url: registered.url,
        name: registered.name,
        sourcePath: registered.sourcePath,
        sourceUri: registered.sourceUri ?? undefined,
      };
    },
    ...(IS_ANDROID ? {} : {
      relinkMediaFolder: async (entries) => {
        const payload = entries.map((entry) => ({
          fileId: entry.fileId,
          name: entry.name,
          expectedSize: entry.expectedSize ?? null,
        }));
        const matches = await callOptionalCommand<Array<{
          fileId: string;
          media: NativeRegisteredMediaItem;
        }>>('relinkMediaFolder', 'relink_media_folder', { missingEntries: payload }, [payload]);
        return matches.map((item) => ({
          fileId: item.fileId,
          media: {
            mediaId: item.media.mediaId,
            url: item.media.url,
            name: item.media.name,
            sourcePath: item.media.sourcePath,
            sourceUri: item.media.sourceUri ?? undefined,
          },
        })) satisfies RelinkedFolderMatch[];
      },
    }),
  },
  prefs: {
    readPref: (key: AppPrefKey) => callOptionalCommand<string | null>('readAppPref', 'read_app_pref', { key }, [key]),
    writePref: async (key: AppPrefKey, contents: string) => {
      await callOptionalCommand<null>('writeAppPref', 'write_app_pref', { key, contents }, [key, contents]);
    },
  },
};
