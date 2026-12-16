import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  ANDROID_SAF_BUDGET_BYTES,
  ANDROID_SAF_SOFT_WARN_BYTES,
  MAX_MEDIA_FILES,
} from '../lib/mediaImport.ts';
import { backend } from '../lib/backend/index.ts';
import type { MediaFileMeta } from '../lib/backend/adapter.ts';
import type { AddedMediaMeta } from '../hooks/useProjectState.ts';
import FullscreenLoader from './FullscreenLoader.tsx';

export interface VideoUploaderHandle {
  openFilePicker: () => void;
}

export interface VideoUploaderProps {
  onFilesAdded: (metas: AddedMediaMeta[]) => { added: number; rejected: number } | void;
  compact?: boolean;
  remainingSlots?: number;
  totalMediaBytes?: number;
}

function getErrorMessage(err: unknown): string | null {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message || null;
  }
  return null;
}

function formatGigabytes(bytes: number): string {
  return (bytes / (1024 * 1024 * 1024)).toFixed(2);
}

const VideoUploader = forwardRef<VideoUploaderHandle, VideoUploaderProps>(function VideoUploader(
  { onFilesAdded, compact, remainingSlots = MAX_MEDIA_FILES, totalMediaBytes = 0 },
  ref,
) {
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isAndroid = backend.capabilities.platform === 'android';
  const showAndroidSafWarning = isAndroid && totalMediaBytes >= ANDROID_SAF_SOFT_WARN_BYTES;
  const androidSafPercent = Math.min(999, Math.round((totalMediaBytes / ANDROID_SAF_BUDGET_BYTES) * 100));

  const releaseMetas = useCallback((metas: MediaFileMeta[] | null | undefined) => {
    (metas || []).forEach((meta) => {
      if (meta?.mediaId) {
        void backend.media.releaseNativeMedia(meta.mediaId).catch(() => {});
      }
    });
  }, []);

  const handleNativeMetas = useCallback((metas: MediaFileMeta[] | null | undefined) => {
    if (!metas || metas.length === 0) return;
    if (metas.length > remainingSlots) {
      releaseMetas(metas);
      setError(remainingSlots <= 0
        ? `La biblioteca ya contiene el máximo de ${MAX_MEDIA_FILES} archivos.`
        : `Se encontraron ${metas.length} videos. Solo puedes añadir ${remainingSlots} video${remainingSlots === 1 ? '' : 's'} más. Selecciona menos archivos o una carpeta más pequeña.`);
      return;
    }
    const result = onFilesAdded(metas);
    if (typeof result === 'object' && result !== null && result.rejected > 0) {
      setError(`No se ${result.rejected === 1 ? 'pudo añadir' : 'pudieron añadir'} ${result.rejected} video${result.rejected === 1 ? '' : 's'} porque la biblioteca está llena.`);
    }
  }, [onFilesAdded, remainingSlots, releaseMetas]);

  const openNativePicker = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setBusy(true);
    try {
      if (remainingSlots <= 0) {
        setError(`La biblioteca ya contiene el máximo de ${MAX_MEDIA_FILES} archivos.`);
        return;
      }
      const metas = await backend.media.pickNativeMedia({ remainingSlots });
      handleNativeMetas(metas);
    } catch (err) {
      setError(getErrorMessage(err) || 'No se pudieron leer los archivos seleccionados.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [handleNativeMetas, remainingSlots]);

  const openNativeFolder = useCallback(async () => {
    if (!backend.media.pickNativeFolder || busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setBusy(true);
    try {
      if (remainingSlots <= 0) {
        setError(`La biblioteca ya contiene el máximo de ${MAX_MEDIA_FILES} archivos.`);
        return;
      }
      const metas = await backend.media.pickNativeFolder({ remainingSlots });
      if (metas && metas.length > 0) handleNativeMetas(metas);
    } catch (err) {
      setError(getErrorMessage(err) || 'No se pudo leer la carpeta seleccionada.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [handleNativeMetas, remainingSlots]);

  useImperativeHandle(ref, () => ({
    openFilePicker: () => {
      void openNativePicker();
    },
  }), [openNativePicker]);

  const folderImportEnabled = backend.capabilities.folderImportEnabled && Boolean(backend.media.pickNativeFolder);
  const dragDropEnabled = backend.capabilities.dragDropEnabled;

  const safWarningBanner = showAndroidSafWarning ? (
    <p role="status" className="mt-1.5 text-[11px] text-amber-300/90 px-1 leading-snug">
      Caché temporal de Android al {androidSafPercent}% ({formatGigabytes(totalMediaBytes)} GB / 2.00 GB). Si superas 2 GB, los archivos más antiguos se re-copiarán al usarlos.
    </p>
  ) : null;

  if (compact) {
    return (
      <div className="relative rounded-xl">
        <div className={folderImportEnabled ? 'grid grid-cols-[1fr_auto] gap-1.5' : 'grid grid-cols-1'}>
          <button
            type="button"
            onClick={() => { void openNativePicker(); }}
            disabled={busy || remainingSlots <= 0}
            className="group inline-flex items-center justify-center gap-1.5 w-full px-3 py-2 rounded-xl border border-dashed border-glass-border hover:border-accent/50 hover:bg-accent/5 text-xs text-ink disabled:opacity-50 transition-all duration-150 focus-ring"
          >
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none" className="text-accent/70 group-hover:text-accent transition-colors">
              <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            {busy ? 'Cargando…' : remainingSlots <= 0 ? 'Biblioteca llena' : 'Añadir videos'}
          </button>
          {folderImportEnabled && (
            <button
              type="button"
              onClick={() => { void openNativeFolder(); }}
              disabled={busy || remainingSlots <= 0}
              title="Seleccionar carpeta con videos"
              aria-label="Seleccionar carpeta"
              className="inline-flex items-center justify-center px-2.5 py-2 rounded-xl border border-glass-border bg-glass-panel hover:border-accent/40 hover:bg-accent/10 text-xs text-ink-muted hover:text-ink disabled:opacity-50 transition-all duration-150 focus-ring"
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M2 4.5A1.5 1.5 0 013.5 3h3l1.3 1.5h4.7A1.5 1.5 0 0114 6v5.5a1.5 1.5 0 01-1.5 1.5h-9A1.5 1.5 0 012 11.5v-7z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </div>
        {safWarningBanner}
        {error && (
          <p role="alert" className="mt-1.5 text-[11px] text-flare-soft px-1 leading-snug">{error}</p>
        )}
        {busy && <FullscreenLoader message="Procesando videos…" />}
      </div>
    );
  }

  return (
    <div className="w-full max-w-xl mx-auto">
      <div
        role="button"
        tabIndex={busy ? -1 : 0}
        aria-label={dragDropEnabled ? 'Seleccionar videos o arrastrar una carpeta' : 'Seleccionar videos de tu galería'}
        aria-disabled={busy}
        onClick={() => { void openNativePicker(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            void openNativePicker();
          }
        }}
        className="group relative cursor-pointer rounded-2xl border-2 border-dashed p-10 sm:p-12 text-center transition-all duration-200 overflow-hidden focus-ring border-glass-border bg-glass-panel hover:border-accent/40 hover:bg-glass-strong"
      >
        <div className="absolute inset-0 bg-gradient-radial from-accent/5 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />
        <div className="relative">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-accent-soft border border-accent/20 mb-4 group-hover:scale-110 transition-transform duration-300">
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none" className="text-accent">
              <rect x="3" y="6" width="22" height="16" rx="2.5" stroke="currentColor" strokeWidth="1.6" />
              <path d="M11 11l6 3-6 3v-6z" fill="currentColor" />
              <path d="M19 19l3 2M19 21l3-2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.6" />
            </svg>
          </div>
          <p className="text-base sm:text-lg font-semibold text-neutral-100">
            {busy
              ? 'Leyendo videos…'
              : dragDropEnabled
                ? 'Arrastra tus videos o una carpeta aquí'
                : 'Selecciona tus videos'}
          </p>
          <p className="text-sm text-neutral-400 mt-1.5">
            {dragDropEnabled
              ? 'o haz clic para seleccionar videos · incluye videos de subcarpetas'
              : 'Toca aquí para elegir videos desde tu galería'}
          </p>
          <div className="flex items-center justify-center gap-1.5 mt-4 text-[10px] text-neutral-500">
            <span className="px-1.5 py-0.5 rounded bg-glass-panel border border-glass-border font-mono">MP4</span>
            <span className="px-1.5 py-0.5 rounded bg-glass-panel border border-glass-border font-mono">MOV</span>
            <span className="px-1.5 py-0.5 rounded bg-glass-panel border border-glass-border font-mono">WebM</span>
            <span className="px-1.5 py-0.5 rounded bg-glass-panel border border-glass-border font-mono">MKV</span>
            <span className="mx-1 text-neutral-700">·</span>
            <span>
              {isAndroid
                ? `hasta ${MAX_MEDIA_FILES} archivos · caché máx. 2 GB`
                : `hasta ${MAX_MEDIA_FILES} archivos · lectura directa`}
            </span>
          </div>
        </div>
      </div>
      {folderImportEnabled && (
        <div className="mt-3 text-center">
          <button
            type="button"
            disabled={busy || remainingSlots <= 0}
            onClick={() => { void openNativeFolder(); }}
            className="px-3 py-2 rounded-xl border border-glass-border text-sm text-accent hover:bg-accent/10 disabled:opacity-50 focus-ring"
          >
            Seleccionar carpeta
          </button>
        </div>
      )}
      {showAndroidSafWarning && (
        <p role="status" className="mt-3 text-xs text-amber-300/90 text-center">
          Caché temporal de Android al {androidSafPercent}% ({formatGigabytes(totalMediaBytes)} GB / 2.00 GB).
        </p>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-flare text-center">{error}</p>}
      {busy && <FullscreenLoader message="Procesando videos…" />}
    </div>
  );
});

export default VideoUploader;
