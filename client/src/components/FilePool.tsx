import LazyImage from './LazyImage.tsx';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

export interface FileUsageCounts {
  clips: number;
  pip: number;
}

export interface FilePoolProps {
  files: ProjectMediaFile[];
  onAddClip?: (fileId: string) => void;
  onPreviewFile?: (fileId: string) => void;
  onDeleteFile?: (fileId: string) => void | boolean;
  onRequestRelink?: (file: ProjectMediaFile) => void;
  fileUsage?: Record<string, FileUsageCounts>;
}

interface DeleteButtonProps {
  file: ProjectMediaFile;
  onDeleteFile?: (fileId: string) => void | boolean;
  usage: number;
  className?: string;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function PlusIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function VideoIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="2" y="4" width="16" height="12" rx="2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8 8l4 2-4 2V8z" fill="currentColor" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2.5 3.5h7M4.5 3.5V2.4h3v1.1M3.4 3.5l.4 6.2h4.4l.4-6.2M5 5.5v2.8M7 5.5v2.8" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function DeleteButton({ file, onDeleteFile, usage, className = '' }: DeleteButtonProps) {
  const used = usage > 0;
  return (
    <button
      type="button"
      onClick={() => onDeleteFile?.(file.id)}
      disabled={!onDeleteFile || used}
      aria-label={`Quitar ${file.name} de la biblioteca`}
      title={used
        ? `En uso por ${usage} ${usage === 1 ? 'clip' : 'clips'}. Quita esos clips antes de borrar el archivo.`
        : 'Quitar de la biblioteca y liberar espacio local'}
      className={[
        'w-6 h-6 shrink-0 rounded-md flex items-center justify-center border transition-colors focus-ring',
        used
          ? 'bg-black/30 border-white/10 text-ink-subtle cursor-not-allowed'
          : 'bg-glass-panel border-glass-border text-ink-muted hover:text-flare-soft hover:border-flare/40 hover:bg-flare/15',
        className,
      ].join(' ')}
    >
      <TrashIcon />
    </button>
  );
}

export default function FilePool({ files, onAddClip, onPreviewFile, onDeleteFile, onRequestRelink, fileUsage }: FilePoolProps) {
  const readyFiles = files.filter((f) => !f._pending && f.duration > 0);
  const handleAddAll = () => {
    readyFiles.forEach((file) => onAddClip?.(file.id));
  };

  return (
    <div className="flex flex-col gap-1.5">
      {readyFiles.length >= 2 && (
        <button
          type="button"
          onClick={handleAddAll}
          className="inline-flex items-center justify-center gap-1.5 w-full h-8 px-2.5 rounded-lg bg-accent/15 border border-accent/25 text-signal text-[11px] font-semibold hover:bg-accent/25 hover:border-accent/45 transition-colors focus-ring"
          title="Añade todos los videos listos a la línea de tiempo en orden"
        >
          <PlusIcon />
          Añadir todos al timeline ({readyFiles.length})
        </button>
      )}
      {files.map((f) => {
        const usage = (fileUsage?.[f.id]?.clips || 0) + (fileUsage?.[f.id]?.pip || 0);
        const canPreview = Boolean(onPreviewFile && !f._pending && f.url);
        return (
          <div
            key={f.id}
            className="group rounded-xl bg-glass-panel border border-glass-border overflow-hidden card-hover"
          >
            <div className="flex items-center gap-2 p-1.5">
              <button
                type="button"
                onClick={() => canPreview && onPreviewFile?.(f.id)}
                disabled={!canPreview}
                aria-label={`Vista previa de ${f.name}`}
                title={canPreview ? `Vista previa de ${f.name}` : f.name}
                className="relative shrink-0 w-14 h-10 rounded-lg overflow-hidden bg-glass-strong flex items-center justify-center text-ink-muted focus-ring disabled:cursor-default group/thumb"
              >
                {f.thumbnail ? (
                  <LazyImage
                    src={f.thumbnail}
                    alt={f.name}
                    className="w-full h-full"
                  />
                ) : (
                  <VideoIcon />
                )}
                {canPreview && (
                  <span className="absolute inset-0 bg-black/45 opacity-0 group-hover/thumb:opacity-100 group-focus-visible/thumb:opacity-100 transition-opacity flex items-center justify-center text-white">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                      <path d="M4.5 3L11 7l-6.5 4V3z" />
                    </svg>
                  </span>
                )}
              </button>

              <div className="flex-1 min-w-0">
                <p className="text-[11px] text-ink font-medium truncate leading-tight" title={f.name}>
                  {f.name}
                </p>
                <p className="text-[10px] text-ink-muted font-mono tracking-tight mt-0.5 truncate">
                  {f._pending ? 'Pendiente' : formatTime(f.duration)}
                  {usage > 0 ? ` · ${usage} ${usage === 1 ? 'uso' : 'usos'}` : ''}
                </p>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {f._pending ? (
                  <button
                    type="button"
                    onClick={() => onRequestRelink?.(f)}
                    title="Re-vincular archivo pendiente; puede tener otro nombre"
                    className="h-7 px-2 rounded-md bg-flare/15 border border-flare/35 text-flare-soft text-[10px] font-semibold hover:bg-flare/25 transition-colors focus-ring"
                  >
                    Re-vincular
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAddClip?.(f.id)}
                    disabled={!f.duration}
                    title={`Añadir «${f.name}» a la línea de tiempo`}
                    aria-label={`Añadir ${f.name} a la línea de tiempo`}
                    className="h-7 px-2 rounded-md bg-accent/15 border border-accent/30 text-signal text-[10px] font-semibold hover:bg-accent/25 hover:border-accent/45 transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-ring inline-flex items-center gap-1"
                  >
                    <PlusIcon />
                    <span className="hidden sm:inline">Clip</span>
                  </button>
                )}
                <DeleteButton file={f} onDeleteFile={onDeleteFile} usage={usage} className="w-7 h-7" />
              </div>
            </div>
          </div>
        );
      })}
      {files.length === 0 && (
        <div className="p-4 rounded-xl bg-glass-panel border border-dashed border-glass-border text-center">
          <p className="text-[11px] text-ink-muted leading-relaxed">
            Aún no hay medios. Suelta videos aquí o añádelos arriba para comenzar tu proyecto.
          </p>
        </div>
      )}
    </div>
  );
}
