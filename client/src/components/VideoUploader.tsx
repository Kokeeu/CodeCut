import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type InputHTMLAttributes,
} from 'react';
import {
  MAX_MEDIA_FILE_MB,
  MAX_MEDIA_FILES,
} from '../lib/mediaImport.ts';
import { backend } from '../lib/backend/index.ts';
import type { MediaFileMeta } from '../lib/backend/adapter.ts';
import type { AddedMediaMeta } from '../hooks/useProjectState.ts';
import FullscreenLoader from './FullscreenLoader.tsx';
import { collectDroppedFiles, selectFolderVideos } from '../lib/mediaDrop.ts';

export interface VideoUploaderHandle {
  handleDropEvent: (e: DragEvent<HTMLElement>) => void;
  openFilePicker: () => void;
}

export interface VideoUploaderProps {
  onFilesAdded: (metas: AddedMediaMeta[]) => { added: number; rejected: number } | void;
  compact?: boolean;
  remainingSlots?: number;
}

const FOLDER_INPUT_ATTRS: InputHTMLAttributes<HTMLInputElement> = {
  webkitdirectory: '',
} as InputHTMLAttributes<HTMLInputElement> & { webkitdirectory?: string };

function getErrorMessage(err: unknown): string | null {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message || null;
  }
  return null;
}

const VideoUploader = forwardRef<VideoUploaderHandle, VideoUploaderProps>(function VideoUploader(
  { onFilesAdded, compact, remainingSlots = MAX_MEDIA_FILES },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleFiles = useCallback(async (readFiles: () => File[] | Promise<File[]>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setBusy(true);
    try {
      if (remainingSlots <= 0) {
        setError(`La biblioteca ya contiene el máximo de ${MAX_MEDIA_FILES} archivos.`);
        return;
      }
      const list = Array.from(await readFiles());
      if (list.length === 0) {
        setError('No se encontraron videos. Prueba con otra carpeta o selecciona los archivos.');
        return;
      }
      if (list.length > remainingSlots) {
        setError(`Se encontraron ${list.length} videos. Solo puedes añadir ${remainingSlots} video${remainingSlots === 1 ? '' : 's'} más. Selecciona menos archivos o una carpeta más pequeña.`);
        return;
      }
      for (const file of list) {
        const err = backend.media.validateFile(file);
        if (err) {
          setError(err);
          return;
        }
      }
      const results = await Promise.all(list.map((file) => backend.media.extractMetadata(file)));
      const metas = results.filter((item): item is MediaFileMeta => Boolean(item));
      if (metas.length !== list.length) {
        metas.forEach(({ url }) => URL.revokeObjectURL(url));
        const failedNames = list.filter((_, index) => !results[index]).map((file) => file.name);
        setError(`No se pudo importar el lote. Comprueba el formato de: ${failedNames.join(', ')}.`);
        return;
      }
      if (metas.length > 0) {
        const result = onFilesAdded(metas);
        if (typeof result === 'object' && result !== null && result.rejected > 0) {
          setError(`No se ${result.rejected === 1 ? 'pudo añadir' : 'pudieron añadir'} ${result.rejected} video${result.rejected === 1 ? '' : 's'} porque la biblioteca está llena.`);
        }
      }
    } catch {
      setError('No se pudieron leer los archivos o la carpeta. Prueba con Seleccionar carpeta o elige los videos directamente.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [onFilesAdded, remainingSlots]);

  const onDrop = useCallback((e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setIsDragging(false);
    handleFiles(() => collectDroppedFiles(e.dataTransfer));
  }, [handleFiles]);

  const releaseMetas = useCallback((metas: MediaFileMeta[] | null | undefined) => {
    (metas || []).forEach((meta) => {
      if (meta?.mediaId && backend.media.releaseNativeMedia) {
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
    if (!backend.media.pickNativeMedia || busyRef.current) return false;
    busyRef.current = true;
    setError(null);
    setBusy(true);
    try {
      if (remainingSlots <= 0) {
        setError(`La biblioteca ya contiene el máximo de ${MAX_MEDIA_FILES} archivos.`);
        return true;
      }
      const metas = await backend.media.pickNativeMedia({ remainingSlots });
      handleNativeMetas(metas);
      return true;
    } catch (err) {
      setError(getErrorMessage(err) || 'No se pudieron leer los archivos seleccionados.');
      return true;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [handleNativeMetas, remainingSlots]);

  const openNativeFolder = useCallback(async () => {
    if (!backend.media.pickNativeFolder || busyRef.current) return false;
    busyRef.current = true;
    setError(null);
    setBusy(true);
    try {
      if (remainingSlots <= 0) {
        setError(`La biblioteca ya contiene el máximo de ${MAX_MEDIA_FILES} archivos.`);
        return true;
      }
      const metas = await backend.media.pickNativeFolder({ remainingSlots });
      if (metas && metas.length > 0) handleNativeMetas(metas);
      return true;
    } catch (err) {
      setError(getErrorMessage(err) || 'No se pudo leer la carpeta seleccionada.');
      return true;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [handleNativeMetas, remainingSlots]);

  const openFolderPicker = useCallback(() => {
    if (busyRef.current) return;
    if (backend.media.pickNativeFolder) void openNativeFolder();
    else folderInputRef.current?.click();
  }, [openNativeFolder]);

  useImperativeHandle(ref, () => ({
    handleDropEvent: onDrop,
    openFilePicker: () => {
      if (busyRef.current) return;
      if (backend.media.pickNativeMedia) void openNativePicker();
      else inputRef.current?.click();
    },
  }), [onDrop, openNativePicker]);

  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length > 0) handleFiles(() => files);
  };

  const onFolderChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length > 0) handleFiles(() => selectFolderVideos(files));
  };

  const folderImportEnabled = backend.capabilities.folderImportEnabled;
  const dragDropEnabled = backend.capabilities.dragDropEnabled;

  if (compact) {
    return (
      <div
        className={[
          'relative rounded-xl transition-colors',
          isDragging ? 'ring-1 ring-accent bg-accent/10 p-1' : '',
        ].join(' ')}
        onDrop={dragDropEnabled ? onDrop : undefined}
        onDragOver={dragDropEnabled ? (e) => { e.preventDefault(); setIsDragging(true); } : undefined}
        onDragLeave={dragDropEnabled ? () => setIsDragging(false) : undefined}
      >
        <div className={folderImportEnabled ? 'grid grid-cols-[1fr_auto] gap-1.5' : 'grid grid-cols-1'}>
          <button
            type="button"
            onClick={() => { if (backend.media.pickNativeMedia) void openNativePicker(); else inputRef.current?.click(); }}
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
              onClick={openFolderPicker}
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
        <input ref={inputRef} type="file" accept="video/*,.mp4,.mov,.webm,.mkv,.m4v,.avi,.mpg,.mpeg,.ogv,.3gp,.mts,.m2ts" multiple onChange={onChange} className="hidden" />
        {folderImportEnabled && (
          <input ref={folderInputRef} type="file" {...FOLDER_INPUT_ATTRS} multiple onChange={onFolderChange} className="hidden" />
        )}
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
        onClick={() => {
          if (busyRef.current) return;
          if (backend.media.pickNativeMedia) void openNativePicker();
          else inputRef.current?.click();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (busyRef.current) return;
            if (backend.media.pickNativeMedia) void openNativePicker();
            else inputRef.current?.click();
          }
        }}
        onDrop={dragDropEnabled ? onDrop : undefined}
        onDragOver={dragDropEnabled ? (e) => { e.preventDefault(); setIsDragging(true); } : undefined}
        onDragLeave={dragDropEnabled ? () => setIsDragging(false) : undefined}
        className={[
          'group relative cursor-pointer rounded-2xl border-2 border-dashed p-10 sm:p-12 text-center transition-all duration-200 overflow-hidden focus-ring',
          isDragging
            ? 'border-accent bg-accent/10 shadow-glow-accent'
            : 'border-glass-border bg-glass-panel hover:border-accent/40 hover:bg-glass-strong',
        ].join(' ')}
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
            <span>hasta {MAX_MEDIA_FILES} archivos · {MAX_MEDIA_FILE_MB} MB por archivo</span>
          </div>
        </div>
      </div>
      <input ref={inputRef} type="file" accept="video/*,.mp4,.mov,.webm,.mkv,.m4v,.avi,.mpg,.mpeg,.ogv,.3gp,.mts,.m2ts" multiple onChange={onChange} className="hidden" />
      {folderImportEnabled && (
        <>
          <input ref={folderInputRef} type="file" {...FOLDER_INPUT_ATTRS} multiple onChange={onFolderChange} className="hidden" />
          <div className="mt-3 text-center">
            <button
              type="button"
              disabled={busy || remainingSlots <= 0}
              onClick={openFolderPicker}
              className="px-3 py-2 rounded-xl border border-glass-border text-sm text-accent hover:bg-accent/10 disabled:opacity-50 focus-ring"
            >
              Seleccionar carpeta
            </button>
          </div>
        </>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-flare text-center">{error}</p>}
      {busy && <FullscreenLoader message="Procesando videos…" />}
    </div>
  );
});

export default VideoUploader;
