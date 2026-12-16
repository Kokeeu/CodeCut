import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open as openDialog } from '@tauri-apps/plugin-dialog';

import type {
  BackendAdapter,
  ExportProgressUpdate,
  HealthInfo,
  MediaFileMeta,
  NativeDropHandlers,
  NativeMediaQuota,
  TauriExportPayload,
  Unsubscribe,
  YoutubeHealth,
  YoutubeJob,
  YoutubeProgressUpdate,
} from './adapter.ts';
import { commands, events } from './bindings.ts';
import { extractMediaMetadata, validateMediaFile } from '../mediaImport.ts';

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

const MAX_VIDEO_FILES = 10;
const MAX_RATING_OVERLAY_FILES = 60;
const MAX_TEXT_OVERLAY_FILES = 180;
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

function validateExportQuotas(payload: TauriExportPayload, rating: Uint8Array[], text: Uint8Array[]): void {
  if (payload.mediaIds.length > MAX_VIDEO_FILES) {
    throw new Error(`Hay demasiados archivos de video. El máximo es ${MAX_VIDEO_FILES}.`);
  }
  validateOverlayQuotas('de ranking', rating, MAX_RATING_OVERLAY_FILES);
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

function isTauriExportPayload(value: FormData | TauriExportPayload): value is TauriExportPayload {
  return !(value instanceof FormData) && Array.isArray((value as TauriExportPayload).mediaIds);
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

async function probeNativeMedia(mediaId: string): Promise<{ duration: number } | null> {
  const probe = await callCommand<Awaited<ReturnType<typeof commands.probeMedia>>>('probeMedia', mediaId).catch(() => null);
  return probe ? { duration: probe.duration || 0 } : null;
}

async function extractNativeWaveform(mediaId: string, numPeaks = 200): Promise<number[] | null> {
  return callCommand<number[]>('extractWaveform', mediaId, numPeaks).catch(() => null);
}

async function getNativeFingerprint(mediaId: string): Promise<{ size: number; mtimeMs?: number } | null> {
  const fingerprint = await callCommand<Awaited<ReturnType<typeof commands.mediaFingerprint>>>('mediaFingerprint', mediaId).catch(() => null);
  if (!fingerprint) return null;
  return { size: fingerprint.size, mtimeMs: fingerprint.mtimeMs ?? undefined };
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
        throw new Error(`La biblioteca ya contiene el máximo de ${MAX_VIDEO_FILES} archivos.`);
      }
      throw new Error(
        `Se encontraron ${candidatePaths.length} videos. Solo puedes añadir ${remainingSlots} video${remainingSlots === 1 ? '' : 's'} más. Selecciona menos archivos o una carpeta más pequeña.`,
      );
    }
  }

  const registered = await callCommand<NativeRegisteredMediaItem[]>('registerMediaPaths', candidatePaths);
  const metas: MediaFileMeta[] = [];
  for (const item of registered) {
    const [probe, waveform, fingerprint] = await Promise.all([
      probeNativeMedia(item.mediaId),
      extractNativeWaveform(item.mediaId, 200),
      getNativeFingerprint(item.mediaId),
    ]);
    metas.push({
      file: null,
      url: item.url,
      duration: probe?.duration || 0,
      thumbnail: null,
      waveform,
      filmstrip: null,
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
  payload: FormData | TauriExportPayload,
  signal: AbortSignal | null,
  onUploadProgress?: (fraction: number) => void,
): Promise<string> {
  if (!isTauriExportPayload(payload)) {
    throw new Error(IS_ANDROID
      ? 'Importa los videos desde el selector de la galería para exportarlos sin subir copias.'
      : 'En la app de escritorio importa los videos con el diálogo nativo o arrastrándolos a la ventana para exportar sin subirlos.');
  }
  if (signal?.aborted) throw createAbortError();

  const [ratingOverlays, textOverlays] = await Promise.all([
    Promise.all(payload.ratingOverlays.map(blobToRawBytes)),
    Promise.all(payload.textOverlays.map(blobToRawBytes)),
  ]);
  validateExportQuotas(payload, ratingOverlays, textOverlays);

  const totalOverlays = ratingOverlays.length + textOverlays.length;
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

      const uploadOverlay = async (kind: 'rating' | 'text', index: number, bytes: Uint8Array) => {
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
    blob: null,
    name,
    mediaId,
    url,
    sourcePath,
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : (typeof raw.mime_type === 'string' ? raw.mime_type : undefined),
    size: typeof raw.size === 'number' ? raw.size : undefined,
  };
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
    validateFile: (file) => validateMediaFile(file),
    extractMetadata: (file) => extractMediaMetadata(file),
    registerNativePaths: (paths, quota) => expandAndRegister(paths, quota),
    pickNativeMedia: async (quota) => {
      if (IS_ANDROID) {
        // En Android usar ACTION_OPEN_DOCUMENT (CodecutAndroidPlugin.pickVideo) para obtener permisos SAF persistibles.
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
  },
  export: {
    createJob: createExportJob,
    getJob: getExportJob,
    subscribe: subscribeToExport,
    cancel: async (jobId) => { await callCommand('cancelExport', jobId); },
    download: async () => {
      throw new Error(IS_ANDROID
        ? 'En Android el video se guarda directamente en Movies/Codecut.'
        : 'En la app de escritorio el video se guarda con «Guardar como…», sin descargarlo al navegador.');
    },
    triggerDownload: (jobId, filename) => {
      void callCommand<string | null>('saveExport', jobId, filename).catch(() => {});
    },
    saveExport: (jobId, filename) => callCommand<string | null>('saveExport', jobId, filename),
    saveBlob,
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
    saveProjectFile: (suggestedName, contents) => callCommand<string | null>('saveProjectFile', suggestedName, contents),
    openProjectFile: () => callCommand<Awaited<ReturnType<typeof commands.openProjectFile>>>('openProjectFile'),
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
  },
};
