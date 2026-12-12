function parseErrorBody(body, fallback) {
  try {
    const parsed = JSON.parse(body);
    return parsed.error || fallback;
  } catch {
    return body || fallback;
  }
}

async function readError(response, fallback) {
  return parseErrorBody(await response.text(), fallback);
}

export function createExportJob(formData, signal, onUploadProgress) {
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
        const result = JSON.parse(xhr.responseText || '{}');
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

export async function cancelExportJob(jobId) {
  const response = await fetch(`/api/trim/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
  if (!response.ok && response.status !== 404) {
    throw new Error(await readError(response, `No se pudo cancelar (${response.status})`));
  }
}

export async function downloadExport(jobId) {
  const response = await fetch(`/api/trim/download/${encodeURIComponent(jobId)}`);
  if (!response.ok) {
    throw new Error(await readError(response, `La descarga falló (${response.status})`));
  }
  return response.blob();
}

export function triggerExportDownload(jobId, filename) {
  const anchor = document.createElement('a');
  anchor.href = `/api/trim/download/${encodeURIComponent(jobId)}`;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function subscribeToExport(jobId, onMessage, onConnectionError) {
  const eventSource = new EventSource(`/api/trim/progress/${encodeURIComponent(jobId)}`);
  eventSource.onmessage = (event) => {
    try {
      onMessage(JSON.parse(event.data));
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

export function saveExportBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
