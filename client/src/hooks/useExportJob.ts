import { useCallback, useEffect, useReducer, useRef } from 'react';
import { backend } from '../lib/backend/index.ts';
import type { TauriExportPayload, Unsubscribe } from '../lib/backend/adapter.ts';
import { exportJobReducer, INITIAL_EXPORT_STATE, type ExportJobState } from '../lib/exportJobState.ts';

export interface ExportJobConfigLike {
  resolution: number | string;
}

export type ExportPayloadFactory = () =>
  | TauriExportPayload
  | Promise<TauriExportPayload>;

export interface ExportJobController extends ExportJobState {
  start: (prepareFormData: ExportPayloadFactory) => Promise<void>;
  cancel: () => Promise<void>;
  fail: (error: unknown) => void;
  clearError: () => void;
}

function getErrorMessage(error: unknown, fallback = 'Error desconocido'): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message?: unknown }).message === 'string') {
    return (error as { message: string }).message;
  }
  return String(error ?? fallback);
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'name' in error && (error as { name?: unknown }).name === 'AbortError');
}

export interface ExportJobOptions {
  onSaved?: (savedPath: string) => void;
}

export default function useExportJob(
  exportConfig: ExportJobConfigLike,
  options?: ExportJobOptions,
): ExportJobController {
  const [state, dispatch] = useReducer(exportJobReducer, INITIAL_EXPORT_STATE);
  const jobIdRef = useRef<string | null>(null);
  const unsubscribeRef = useRef<Unsubscribe | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const operationRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const onSavedRef = useRef(options?.onSaved);
  onSavedRef.current = options?.onSaved;

  const closeSubscription = useCallback(() => {
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
  }, []);

  useEffect(() => () => {
    operationRef.current += 1;
    abortRef.current?.abort();
    closeSubscription();
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
  }, [closeSubscription]);

  const fail = useCallback((error: unknown) => {
    closeSubscription();
    jobIdRef.current = null;
    dispatch({ type: 'fail', error: getErrorMessage(error) });
  }, [closeSubscription]);

  const finishDownload = useCallback(async (jobId: string, operation: number) => {
    try {
      const filename = `siwocut-${exportConfig.resolution}p-${Date.now()}.mp4`;
      const savedPath = await backend.export.saveExport(jobId, filename);
      if (operation !== operationRef.current || jobIdRef.current !== jobId) return;
      closeSubscription();
      jobIdRef.current = null;
      if (savedPath === null) {
        dispatch({ type: 'reset' });
        return;
      }
      onSavedRef.current?.(savedPath);
      dispatch({ type: 'complete' });
      resetTimerRef.current = setTimeout(() => dispatch({ type: 'reset' }), 2500);
    } catch (error) {
      if (operation !== operationRef.current || jobIdRef.current !== jobId) return;
      fail(error);
    }
  }, [exportConfig.resolution, closeSubscription, fail]);

  const start = useCallback(async (prepareFormData: ExportPayloadFactory) => {
    const operation = operationRef.current + 1;
    operationRef.current = operation;
    abortRef.current?.abort();
    abortRef.current = new AbortController();
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    dispatch({ type: 'start' });
    try {
      const formData = await prepareFormData();
      if (operationRef.current !== operation) return;
      const jobId = await backend.export.createJob(
        formData,
        abortRef.current.signal,
        (fraction) => {
          if (operationRef.current === operation) {
            dispatch({ type: 'progress', progress: fraction });
          }
        }
      );
      if (operationRef.current !== operation) {
        await backend.export.cancel(jobId).catch(() => {});
        return;
      }
      jobIdRef.current = jobId;
      dispatch({ type: 'processing', progress: 0 });
      // En Android el resultado puede llegar con la WebView suspendida, incluso sin el evento ready.
      const nativeSave = backend.capabilities.platform === 'android';
      if (nativeSave) void finishDownload(jobId, operation);
      let rendering = true;
      unsubscribeRef.current = backend.export.subscribe(
        jobId,
        (update) => {
          if (!rendering || jobIdRef.current !== jobId) return;
          const progress = Number(update.progress);
          if (Number.isFinite(progress)) dispatch({ type: 'progress', progress });
          if (update.status === 'ready') {
            rendering = false;
            closeSubscription();
            dispatch({ type: 'downloading' });
            if (!nativeSave) void finishDownload(jobId, operation);
          } else if (update.status === 'error' || update.status === 'cancelled') {
            fail(new Error(update.error || `La exportación terminó con estado: ${update.status}.`));
          }
        },
        (error) => {
          if (rendering && !nativeSave && jobIdRef.current === jobId) fail(error);
        }
      );
    } catch (error) {
      if (operationRef.current !== operation || isAbortError(error)) return;
      fail(error);
    }
  }, [closeSubscription, fail, finishDownload]);

  const cancel = useCallback(async () => {
    operationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    const jobId = jobIdRef.current;
    jobIdRef.current = null;
    closeSubscription();
    dispatch({ type: 'reset' });
    if (!jobId) return;
    try {
      await backend.export.cancel(jobId);
    } catch (error) {
      dispatch({ type: 'fail', error: getErrorMessage(error, 'No se pudo cancelar la exportación.') });
    }
  }, [closeSubscription]);

  const clearError = useCallback(() => {
    dispatch({ type: 'reset' });
  }, []);

  return { ...state, start, cancel, fail, clearError };
}
