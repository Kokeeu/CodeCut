import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MAX_MEDIA_FILES,
  PERSISTENT_MEDIA_MAX_BYTES,
  probeMediaUrl,
} from '../lib/mediaImport.ts';
import {
  mimeForFileName,
  parseYouTubeInput,
  YOUTUBE_QUALITY_OPTIONS,
  type YoutubeQualityOption,
} from '../lib/youtubeImport.ts';
import { backend } from '../lib/backend/index.ts';
import type { Unsubscribe, YoutubeJob } from '../lib/backend/adapter.ts';
import type { AddedMediaMeta } from '../hooks/useProjectState.ts';

export interface YouTubeImporterProps {
  onFilesAdded: (metas: AddedMediaMeta[]) => { added: number; rejected: number } | void;
  currentFileCount?: number;
  compact?: boolean;
}

type ImportRowStatus =
  | 'queued'
  | 'downloading'
  | 'processing'
  | 'fetching'
  | 'preparing'
  | 'prepared'
  | 'imported'
  | 'error'
  | 'cancelled';

interface ImportRow {
  id: string;
  sourceUrl: string;
  index: number;
  status: ImportRowStatus | string;
  progress: number;
  title: string | null;
  error: string | null;
  name?: string;
  large?: boolean;
}

interface HealthState {
  checking: boolean;
  available: boolean | null;
  version: string | null;
  error: string | null;
  warning: string | null;
}

const TERMINAL_STATUSES = new Set<string>(['prepared', 'imported', 'error', 'cancelled']);

const STATUS_LABELS: Record<string, string> = {
  queued: 'En cola',
  downloading: 'Descargando',
  processing: 'Uniendo audio y video',
  fetching: 'Transfiriendo al editor',
  preparing: 'Preparando preview',
  prepared: 'Listo para agregar',
  imported: 'Importado',
  error: 'Error',
  cancelled: 'Cancelado',
};

function getErrorName(error: unknown): string {
  if (error instanceof Error) return error.name;
  if (error && typeof error === 'object' && 'name' in error && typeof (error as { name?: unknown }).name === 'string') {
    return (error as { name: string }).name;
  }
  return '';
}

function getErrorMessage(error: unknown, fallback = ''): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message?: unknown }).message === 'string') {
    return (error as { message: string }).message || fallback;
  }
  return fallback;
}

function YouTubeIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <rect x="2" y="5" width="20" height="14" rx="5" fill="currentColor" opacity="0.9" />
      <path d="M10 9l5 3-5 3V9z" fill="white" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path d="M2.5 2.5l9 9M11.5 2.5l-9 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function statusColor(status: string): string {
  if (status === 'imported') return 'text-emerald-400';
  if (status === 'error') return 'text-red-400';
  if (status === 'cancelled') return 'text-neutral-500';
  return 'text-accent';
}

export default function YouTubeImporter(props: YouTubeImporterProps) {
  if (!backend.capabilities.youtubeEnabled) return null;
  return <YouTubeImporterContent {...props} />;
}

function YouTubeImporterContent({
  onFilesAdded,
  currentFileCount = 0,
  compact = false,
}: YouTubeImporterProps) {
  const [open, setOpen] = useState(false);
  const [urlsText, setUrlsText] = useState('');
  const [maxHeight, setMaxHeight] = useState<YoutubeQualityOption['value']>(1080);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthState>({
    checking: false,
    available: null,
    version: null,
    error: null,
    warning: null,
  });
  const rowsRef = useRef<ImportRow[]>([]);
  const sourcesRef = useRef<Map<string, Unsubscribe>>(new Map());
  const abortersRef = useRef<Map<string, AbortController>>(new Map());
  const metadataRef = useRef<Map<string, AddedMediaMeta>>(new Map());
  const processingChainRef = useRef<Promise<void>>(Promise.resolve());
  const finalizingRef = useRef(false);
  const onFilesAddedRef = useRef(onFilesAdded);
  onFilesAddedRef.current = onFilesAdded;

  const remainingSlots = Math.max(0, MAX_MEDIA_FILES - currentFileCount);

  const replaceRows = (next: ImportRow[]) => {
    rowsRef.current = next;
    setRows(next);
  };

  const patchRow = (id: string, patch: Partial<ImportRow>) => {
    replaceRows(rowsRef.current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const finalizeBatchIfReady = () => {
    const allDone = rowsRef.current.length > 0 && rowsRef.current.every((row) => TERMINAL_STATUSES.has(row.status));
    if (!allDone || finalizingRef.current) return;
    finalizingRef.current = true;
    const preparedRows = rowsRef.current.filter((row) => row.status === 'prepared').sort((a, b) => a.index - b.index);
    const metadata = preparedRows
      .map((row) => metadataRef.current.get(row.id))
      .filter((item): item is AddedMediaMeta => Boolean(item));
    const result = metadata.length > 0 ? onFilesAddedRef.current(metadata) : { added: 0, rejected: 0 };
    let accepted = (typeof result === 'object' && result !== null ? result.added : undefined) ?? metadata.length;
    replaceRows(rowsRef.current.map((row) => {
      if (row.status !== 'prepared') return row;
      if (accepted > 0) {
        accepted -= 1;
        return { ...row, status: 'imported' };
      }
      return { ...row, status: 'error', error: 'El media pool se llenó antes de terminar la importación.' };
    }));
    metadataRef.current.clear();
    setRunning(false);
  };

  const checkHealth = async () => {
    setHealth({ checking: true, available: null, version: null, error: null, warning: null });
    try {
      const data = await backend.youtube.health();
      setHealth({ checking: false, available: data.available, version: data.version, error: data.error, warning: data.warning || null });
    } catch {
      setHealth({ checking: false, available: false, version: null, error: 'No se pudo contactar al servidor.', warning: null });
    }
  };

  const openDialog = () => {
    if (remainingSlots <= 0) return;
    setUrlsText('');
    setRows([]);
    rowsRef.current = [];
    metadataRef.current.forEach((meta) => {
      if (meta?.mediaId && backend.media.releaseNativeMedia) {
        void backend.media.releaseNativeMedia(meta.mediaId).catch(() => {});
      } else if (meta?.url?.startsWith('blob:')) {
        URL.revokeObjectURL(meta.url);
      }
    });
    metadataRef.current.clear();
    finalizingRef.current = false;
    setError(null);
    setRunning(false);
    setOpen(true);
    checkHealth();
  };

  const prepareDownloadedFile = async (jobId: string) => {
    const row = rowsRef.current.find((item) => item.id === jobId);
    if (!row || row.status === 'cancelled') return;
    patchRow(jobId, { status: 'fetching', progress: 1 });
    const controller = new AbortController();
    abortersRef.current.set(jobId, controller);
    try {
      const downloaded = await backend.youtube.fetchFile(jobId, controller.signal);
      const name = downloaded.name;
      if (downloaded.mediaId) {
        if (!downloaded.url) throw new Error('El video descargado no tiene una dirección de reproducción local.');
        if (rowsRef.current.find((item) => item.id === jobId)?.status === 'cancelled') {
          if (backend.media.releaseNativeMedia) {
            void backend.media.releaseNativeMedia(downloaded.mediaId).catch(() => {});
          }
          return;
        }
        patchRow(jobId, {
          status: 'preparing',
          name,
          large: !downloaded.sourcePath && (downloaded.size || 0) > PERSISTENT_MEDIA_MAX_BYTES,
        });
        const [probed, nativeProbe, waveform, fingerprint] = await Promise.all([
          probeMediaUrl(downloaded.url),
          backend.media.probeNativeMedia
            ? backend.media.probeNativeMedia(downloaded.mediaId).catch(() => null)
            : Promise.resolve(null),
          backend.media.extractNativeWaveform
            ? backend.media.extractNativeWaveform(downloaded.mediaId, 200).catch(() => null)
            : Promise.resolve(null),
          backend.media.getNativeFingerprint
            ? backend.media.getNativeFingerprint(downloaded.mediaId).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (probed.failed) {
          if (backend.media.releaseNativeMedia) {
            void backend.media.releaseNativeMedia(downloaded.mediaId).catch(() => {});
          }
          throw new Error('No se pudo leer el video descargado.');
        }
        if (rowsRef.current.find((item) => item.id === jobId)?.status === 'cancelled') {
          if (backend.media.releaseNativeMedia) {
            void backend.media.releaseNativeMedia(downloaded.mediaId).catch(() => {});
          }
          return;
        }
        metadataRef.current.set(jobId, {
          file: null,
          url: downloaded.url,
          duration: nativeProbe?.duration || probed.duration || 0,
          thumbnail: probed.thumbnail || null,
          waveform,
          filmstrip: null,
          name,
          mediaId: downloaded.mediaId,
          ...(downloaded.sourcePath ? { sourcePath: downloaded.sourcePath } : {}),
          ...(fingerprint ? { mediaFingerprint: fingerprint } : {}),
        });
        patchRow(jobId, { status: 'prepared', name, progress: 1 });
        return;
      }
      const blob = downloaded.blob;
      if (!blob) throw new Error('El video descargado no está disponible.');
      const type = mimeForFileName(name, blob.type);
      const file = new File([blob], name, { type });
      const validationError = backend.media.validateFile(file);
      if (validationError) throw new Error(validationError);
      if (rowsRef.current.find((item) => item.id === jobId)?.status === 'cancelled') return;
      patchRow(jobId, { status: 'preparing', name, large: file.size > PERSISTENT_MEDIA_MAX_BYTES });
      const metadata = await backend.media.extractMetadata(file);
      if (!metadata) throw new Error('El navegador no pudo leer el video descargado.');
      if (rowsRef.current.find((item) => item.id === jobId)?.status === 'cancelled') {
        if (metadata.url?.startsWith('blob:')) URL.revokeObjectURL(metadata.url);
        return;
      }
      metadataRef.current.set(jobId, metadata);
      patchRow(jobId, { status: 'prepared', name, progress: 1 });
    } catch (downloadError) {
      if (getErrorName(downloadError) !== 'AbortError' && rowsRef.current.find((item) => item.id === jobId)?.status !== 'cancelled') {
        patchRow(jobId, { status: 'error', error: getErrorMessage(downloadError, 'No se pudo importar el video.') });
      }
    } finally {
      abortersRef.current.delete(jobId);
      finalizeBatchIfReady();
    }
  };

  const enqueuePreparation = (jobId: string) => {
    processingChainRef.current = processingChainRef.current
      .then(() => prepareDownloadedFile(jobId))
      .catch(() => {});
  };

  const connectToJob = (job: YoutubeJob) => {
    const unsubscribe = backend.youtube.subscribe(
      job.id,
      (data) => {
        if (data.status === 'ready') {
          unsubscribe();
          sourcesRef.current.delete(job.id);
          patchRow(job.id, { title: data.title || null, status: 'fetching', progress: 1 });
          enqueuePreparation(job.id);
          return;
        }
        if (data.status === 'error' || data.status === 'cancelled') {
          unsubscribe();
          sourcesRef.current.delete(job.id);
          patchRow(job.id, { status: data.status, error: data.error || null, progress: data.progress || 0 });
          finalizeBatchIfReady();
          return;
        }
        patchRow(job.id, {
          status: data.status || 'queued',
          title: data.title || null,
          progress: Number.isFinite(Number(data.progress)) ? Number(data.progress) : 0,
        });
      },
      (connectionError) => {
        const current = rowsRef.current.find((row) => row.id === job.id);
        if (!current || ['fetching', 'preparing', 'imported', 'error', 'cancelled'].includes(current.status)) return;
        unsubscribe();
        sourcesRef.current.delete(job.id);
        patchRow(job.id, { status: 'error', error: connectionError.message });
        finalizeBatchIfReady();
      },
    );
    sourcesRef.current.set(job.id, unsubscribe);
  };

  const startImport = async () => {
    let urls: string[];
    try {
      urls = parseYouTubeInput(urlsText, remainingSlots);
    } catch (validationError) {
      setError(getErrorMessage(validationError, 'Enlace inválido.'));
      return;
    }
    setError(null);
    setRunning(true);
    try {
      const data = await backend.youtube.startImport(urls, maxHeight);
      const nextRows: ImportRow[] = data.jobs.map((job, index) => ({
        id: job.id,
        sourceUrl: job.sourceUrl || '',
        index,
        status: 'queued',
        progress: 0,
        title: null,
        error: null,
      }));
      replaceRows(nextRows);
      data.jobs.forEach(connectToJob);
    } catch (startError) {
      setRunning(false);
      setError(getErrorMessage(startError, 'No se pudo iniciar la importación.'));
    }
  };

  const cancelJob = (id: string) => {
    const current = rowsRef.current.find((row) => row.id === id);
    if (!current || TERMINAL_STATUSES.has(current.status)) return;
    sourcesRef.current.get(id)?.();
    sourcesRef.current.delete(id);
    abortersRef.current.get(id)?.abort();
    abortersRef.current.delete(id);
    patchRow(id, { status: 'cancelled', error: null });
    backend.youtube.cancel(id).catch(() => {});
    finalizeBatchIfReady();
  };

  const cancelAll = () => {
    rowsRef.current.forEach((row) => cancelJob(row.id));
  };

  const closeDialog = () => {
    if (running) return;
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !running) {
        event.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, running]);

  useEffect(() => () => {
    sourcesRef.current.forEach((unsubscribe) => unsubscribe());
    abortersRef.current.forEach((controller) => controller.abort());
    metadataRef.current.forEach((meta) => {
      if (meta?.mediaId && backend.media.releaseNativeMedia) {
        void backend.media.releaseNativeMedia(meta.mediaId).catch(() => {});
      } else if (meta?.url?.startsWith('blob:')) {
        URL.revokeObjectURL(meta.url);
      }
    });
    metadataRef.current.clear();
  }, []);

  const triggerClass = compact
    ? 'inline-flex items-center justify-center gap-1.5 w-full px-3 py-2 rounded-xl border border-flare/25 bg-flare/[0.07] hover:bg-flare/15 hover:border-flare/45 text-xs text-flare-soft disabled:opacity-40 disabled:cursor-not-allowed transition-all focus-ring'
    : 'inline-flex items-center justify-center gap-2 w-full px-4 py-3 rounded-xl border border-flare/30 bg-flare/[0.08] hover:bg-flare/15 hover:border-flare/50 text-sm font-semibold text-flare-soft disabled:opacity-40 disabled:cursor-not-allowed transition-all focus-ring';

  return (
    <>
      <button type="button" onClick={openDialog} disabled={remainingSlots <= 0} className={triggerClass}>
        <YouTubeIcon size={compact ? 14 : 18} />
        {remainingSlots <= 0 ? 'Biblioteca llena' : 'Importar desde YouTube'}
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div data-modal-open="true" className="fixed inset-0 z-[210] flex items-center justify-center p-3 sm:p-6">
          <button type="button" className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={closeDialog} aria-label="Cerrar importador" />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="youtube-importer-title"
            className="relative w-full max-w-2xl max-h-[90vh] overflow-hidden rounded-2xl bg-editor-panel border border-glass-border shadow-2xl flex flex-col"
          >
            <div className="flex items-center gap-3 px-4 sm:px-5 py-4 border-b border-glass-border">
              <div className="w-9 h-9 rounded-xl bg-flare/15 border border-flare/30 text-flare-soft flex items-center justify-center">
                <YouTubeIcon size={19} />
              </div>
              <div className="flex-1 min-w-0">
                <h2 id="youtube-importer-title" className="text-sm font-semibold text-ink">Importar desde YouTube</h2>
                <p className="text-[11px] text-ink-muted">{remainingSlots} espacio{remainingSlots === 1 ? '' : 's'} disponible{remainingSlots === 1 ? '' : 's'} · máximo 1 GB por video</p>
              </div>
              <button type="button" onClick={closeDialog} disabled={running} className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-white/5 disabled:opacity-30 focus-ring" aria-label="Cerrar">
                <CloseIcon />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 scrollbar-thin">
              {rows.length === 0 ? (
                <div className="space-y-4">
                  <div>
                    <label htmlFor="youtube-urls-input" className="block text-[11px] font-medium text-ink mb-1.5">Enlaces — uno por línea</label>
                    <textarea
                      id="youtube-urls-input"
                      value={urlsText}
                      onChange={(event) => setUrlsText(event.target.value)}
                      disabled={running}
                      rows={6}
                      placeholder={'https://www.youtube.com/watch?v=...\nhttps://youtu.be/...'}
                      className="w-full resize-none rounded-xl bg-editor-surface border border-editor-border px-3 py-2.5 text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent font-mono"
                    />
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-ink mb-1.5">Calidad máxima</span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {YOUTUBE_QUALITY_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={maxHeight === option.value}
                          onClick={() => setMaxHeight(option.value)}
                          className={[
                            'px-3 py-2 rounded-lg border text-xs font-medium transition-colors focus-ring',
                            maxHeight === option.value
                              ? 'border-accent bg-accent/15 text-signal'
                              : 'border-editor-border bg-editor-surface text-ink-muted hover:border-glass-border-strong hover:text-ink',
                          ].join(' ')}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-xl bg-yellow-500/[0.06] border border-yellow-500/15 p-3 text-[11px] leading-relaxed text-yellow-100/80">
                    Importa únicamente videos propios, de dominio público o para los que tengas permiso. No se admiten playlists completas, directos ni contenido que requiera iniciar sesión.
                  </div>
                  {health.checking && <p className="text-[11px] text-ink-muted">Comprobando yt-dlp…</p>}
                  {health.available && <p className="text-[11px] text-signal">yt-dlp {health.version || ''} listo.</p>}
                  {health.available && health.warning && <p role="alert" className="text-[11px] text-yellow-200/90">{health.warning}</p>}
                  {health.available === false && <p role="alert" className="text-[11px] text-flare-soft">{health.error}</p>}
                  {error && <p role="alert" className="text-[11px] text-flare-soft">{error}</p>}
                </div>
              ) : (
                <div className="space-y-2">
                  {rows.map((row, index) => (
                    <div key={row.id} className="rounded-xl bg-editor-surface border border-editor-border p-3">
                      <div className="flex items-start gap-3">
                        <div className="w-6 h-6 rounded-lg bg-white/5 text-[10px] font-mono text-ink-muted flex items-center justify-center shrink-0">{index + 1}</div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs text-ink font-medium truncate" title={row.title || row.sourceUrl}>{row.title || row.sourceUrl}</p>
                          <div className="flex items-center justify-between mt-1">
                            <span className={`text-[10px] font-medium ${statusColor(row.status)}`}>{STATUS_LABELS[row.status] || row.status}</span>
                            {!TERMINAL_STATUSES.has(row.status) && (
                              <button type="button" onClick={() => cancelJob(row.id)} className="text-[10px] text-ink-muted hover:text-flare-soft focus-ring rounded px-1">Cancelar</button>
                            )}
                          </div>
                          {!TERMINAL_STATUSES.has(row.status) && (
                            <div className="h-1.5 bg-editor-border rounded-full overflow-hidden mt-2">
                              <div className="h-full bg-gradient-to-r from-accent-dim to-signal transition-all duration-200" style={{ width: `${Math.round((row.progress || 0) * 100)}%` }} />
                            </div>
                          )}
                          {row.error && <p className="text-[10px] text-flare-soft mt-1.5 leading-relaxed">{row.error}</p>}
                          {row.status === 'imported' && row.large && <p className="text-[10px] text-yellow-300/85 mt-1.5">Archivo grande: no se conservará en la caché tras recargar.</p>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-4 sm:px-5 py-3 border-t border-glass-border">
              {running ? (
                <button type="button" onClick={cancelAll} className="px-4 py-2 rounded-lg border border-flare/35 bg-flare/10 text-xs font-medium text-flare-soft hover:bg-flare/20 focus-ring">Cancelar todo</button>
              ) : rows.length > 0 ? (
                <button type="button" onClick={closeDialog} className="px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-xs font-semibold text-white focus-ring">Cerrar</button>
              ) : (
                <button type="button" onClick={startImport} disabled={health.available !== true || !urlsText.trim()} className="px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-xs font-semibold text-white disabled:bg-editor-surface disabled:text-ink-subtle disabled:cursor-not-allowed focus-ring">
                  Importar videos
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
