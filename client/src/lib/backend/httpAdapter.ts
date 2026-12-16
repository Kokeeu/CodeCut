import type {
  BackendAdapter,
  ExportProgressUpdate,
  GpuEncoderInfo,
  HealthInfo,
  TauriExportPayload,
  Unsubscribe,
  YoutubeHealth,
  YoutubeJob,
  YoutubeProgressUpdate,
} from './adapter.ts';
import { extractMediaMetadata, validateMediaFile } from '../mediaImport.ts';
import { filenameFromResponse } from '../youtubeImport.ts';

function parseErrorBody(body: string, fallback: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: string };
    return parsed.error || fallback;
  } catch {
    return body || fallback;
  }
}

async function readError(response: Response, fallback: string): Promise<string> {
  return parseErrorBody(await response.text(), fallback);
}

function createExportJob(payload: FormData | TauriExportPayload, signal: AbortSignal | null, onUploadProgress?: (fraction: number) => void): Promise<string> {
  if (!(payload instanceof FormData)) {
    return Promise.reject(new Error('En el navegador la exportación necesita los archivos como FormData.'));
  }
  const formData = payload;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/trim');
    xhr.responseType = 'text';

    const onAbort = () => xhr.abort();
    if (signal) {
      if (signal.aborted) {
        const err = new Error('Export cancelled');
        err.name = 'AbortError';
        reject(err);
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
    };

    if (onUploadProgress && xhr.upload) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onUploadProgress(Math.max(0, Math.min(1, event.loaded / event.total)));
        }
      };
    }

    xhr.onload = () => {
      cleanup();
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(parseErrorBody(xhr.responseText, `La solicitud falló (${xhr.status})`)));
        return;
      }
      try {
        const result = JSON.parse(xhr.responseText || '{}') as { jobId?: string };
        if (!result.jobId) {
          reject(new Error('El servidor no devolvió un identificador de exportación.'));
          return;
        }
        resolve(result.jobId);
      } catch {
        reject(new Error('El servidor devolvió una respuesta no válida.'));
      }
    };

    xhr.onerror = () => {
      cleanup();
      reject(new Error('No se pudo conectar con el servidor para subir los archivos.'));
    };

    xhr.onabort = () => {
      cleanup();
      const err = new Error('Export cancelled');
      err.name = 'AbortError';
      reject(err);
    };

    xhr.send(formData);
  });
}

async function cancelExportJob(jobId: string): Promise<void> {
  const response = await fetch(`/api/trim/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
  if (!response.ok && response.status !== 404) {
    throw new Error(await readError(response, `No se pudo cancelar (${response.status})`));
  }
}

async function downloadExport(jobId: string): Promise<Blob> {
  const response = await fetch(`/api/trim/download/${encodeURIComponent(jobId)}`);
  if (!response.ok) {
    throw new Error(await readError(response, `La descarga falló (${response.status})`));
  }
  return response.blob();
}

function triggerExportDownload(jobId: string, filename: string): void {
  const anchor = document.createElement('a');
  anchor.href = `/api/trim/download/${encodeURIComponent(jobId)}`;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function subscribeToExport(
  jobId: string,
  onMessage: (update: ExportProgressUpdate) => void,
  onConnectionError: (error: Error) => void,
): Unsubscribe {
  const eventSource = new EventSource(`/api/trim/progress/${encodeURIComponent(jobId)}`);
  eventSource.onmessage = (event) => {
    try {
      onMessage(JSON.parse(event.data) as ExportProgressUpdate);
    } catch {
      onConnectionError(new Error('El servidor envió una actualización de progreso no válida.'));
    }
  };
  eventSource.onerror = () => {
    if (eventSource.readyState !== EventSource.CLOSED) {
      onConnectionError(new Error('Se perdió la conexión'));
    }
  };
  return () => eventSource.close();
}

function saveExportBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function fetchHealth(): Promise<HealthInfo> {
  const response = await fetch('/api/health');
  if (!response.ok) {
    throw new Error(await readError(response, `La solicitud falló (${response.status})`));
  }
  const data = await response.json() as { ok?: boolean; ffmpegAvailable?: boolean; gpuEncoder?: GpuEncoderInfo | null };
  return {
    ok: Boolean(data.ok),
    ffmpegAvailable: Boolean(data.ffmpegAvailable),
    gpuEncoder: data.gpuEncoder || null,
  };
}

async function fetchYoutubeHealth(): Promise<YoutubeHealth> {
  const response = await fetch('/api/youtube/health');
  const data = await response.json().catch(() => null) as { available?: boolean; version?: string | null; error?: string | null; warning?: string | null } | null;
  // Un 503 con error válido es el estado «yt-dlp no disponible», no un fallo de contacto.
  if (!data || (!response.ok && !(typeof data.error === 'string' && data.error))) {
    throw new Error('No se pudo contactar al servidor.');
  }
  return {
    available: Boolean(data.available),
    version: data.version || null,
    error: data.error || null,
    warning: data.warning || null,
  };
}

async function startYoutubeImport(urls: string[], maxHeight: number): Promise<{ jobs: YoutubeJob[] }> {
  const response = await fetch('/api/youtube/imports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ urls, maxHeight }),
  });
  const data = await response.json().catch(() => ({})) as { jobs?: YoutubeJob[]; error?: string };
  if (!response.ok) throw new Error(data.error || `No se pudo iniciar la importación (${response.status}).`);
  return { jobs: data.jobs || [] };
}

function subscribeToYoutubeJob(
  jobId: string,
  onMessage: (update: YoutubeProgressUpdate) => void,
  onConnectionError: (error: Error) => void,
): Unsubscribe {
  const eventSource = new EventSource(`/api/youtube/imports/${encodeURIComponent(jobId)}/progress`);
  eventSource.onmessage = (event) => {
    try {
      onMessage(JSON.parse(event.data) as YoutubeProgressUpdate);
    } catch {
      onConnectionError(new Error('El servidor envió una actualización inválida.'));
    }
  };
  eventSource.onerror = () => {
    if (eventSource.readyState !== EventSource.CLOSED) {
      onConnectionError(new Error('Se perdió la conexión con el servidor.'));
    }
  };
  return () => eventSource.close();
}

async function fetchYoutubeFile(jobId: string, signal?: AbortSignal): Promise<{ blob: Blob; name: string }> {
  const response = await fetch(`/api/youtube/imports/${encodeURIComponent(jobId)}/file`, { signal });
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(data.error || `No se pudo transferir el archivo (${response.status}).`);
  }
  const name = filenameFromResponse(response);
  const blob = await response.blob();
  return { blob, name };
}

async function cancelYoutubeImport(jobId: string): Promise<void> {
  await fetch(`/api/youtube/imports/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
}

export const httpBackend: BackendAdapter = {
  capabilities: {
    transport: 'http',
    platform: 'web',
    youtubeEnabled: true,
    folderImportEnabled: true,
    dragDropEnabled: true,
    keyboardShortcutsEnabled: true,
  },
  health: fetchHealth,
  media: {
    validateFile: (file) => validateMediaFile(file),
    extractMetadata: (file) => extractMediaMetadata(file),
  },
  export: {
    createJob: createExportJob,
    subscribe: subscribeToExport,
    cancel: cancelExportJob,
    download: downloadExport,
    triggerDownload: triggerExportDownload,
    saveBlob: saveExportBlob,
  },
  youtube: {
    health: fetchYoutubeHealth,
    startImport: startYoutubeImport,
    subscribe: subscribeToYoutubeJob,
    fetchFile: fetchYoutubeFile,
    cancel: cancelYoutubeImport,
  },
};
