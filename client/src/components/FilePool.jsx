import LazyImage from './LazyImage.jsx';

function formatTime(seconds) {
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

function DeleteButton({ file, onDeleteFile, usage, className = '' }) {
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

function PreviewButton({ file, onPreviewFile }) {
  return (
    <button
      type="button"
      onClick={() => onPreviewFile(file.id)}
      disabled={!!file._pending || !file.url}
      aria-label={`Vista previa de ${file.name}`}
      className="mt-1 inline-flex items-center justify-center gap-1 w-full px-2 py-1 rounded-md border border-glass-border text-ink-muted text-[11px] font-medium hover:bg-glass-strong hover:text-ink disabled:opacity-40 disabled:cursor-not-allowed focus-ring"
    >
      <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
        <path d="M4 2.5L9 6l-5 3.5v-7z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      </svg>
      Vista previa
    </button>
  );
}

export default function FilePool({ files, onAddClip, onPreviewFile, onDeleteFile, onRequestRelink, fileUsage }) {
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
          className="inline-flex items-center justify-center gap-1.5 w-full px-2.5 py-1.5 rounded-lg bg-accent/15 border border-accent/25 text-signal text-[11px] font-semibold hover:bg-accent/25 hover:border-accent/45 transition-colors focus-ring"
          title="Añade todos los videos listos a la línea de tiempo en orden"
        >
          <PlusIcon />
          Añadir todos a la línea de tiempo ({readyFiles.length})
        </button>
      )}
      {files.map((f) => {
        const usage = (fileUsage?.[f.id]?.clips || 0) + (fileUsage?.[f.id]?.pip || 0);
        return (
          <div
            key={f.id}
            className="group rounded-xl bg-glass-panel border border-glass-border overflow-hidden card-hover"
          >
            <div className="flex gap-2 p-2">
              <div className="shrink-0">
                {f.thumbnail ? (
                  <LazyImage
                    src={f.thumbnail}
                    alt={f.name}
                    className="w-16 h-10 rounded-lg overflow-hidden"
                  />
                ) : (
                  <div className="w-16 h-10 bg-glass-strong rounded-lg flex items-center justify-center text-ink-muted">
                    <VideoIcon />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0 flex flex-col justify-between gap-1">
                <div className="flex items-start justify-between gap-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] text-ink font-medium truncate" title={f.name}>
                      {f.name}
                    </p>
                    <p className="text-[10px] text-ink-muted font-mono tracking-tight">
                      {f._pending ? 'Archivo pendiente' : formatTime(f.duration)}
                      {usage > 0 ? ` · ${usage} ${usage === 1 ? 'uso' : 'usos'}` : ''}
                    </p>
                  </div>
                  <DeleteButton file={f} onDeleteFile={onDeleteFile} usage={usage} />
                </div>
                {f._pending ? (
                  <button
                    type="button"
                    onClick={() => onRequestRelink?.()}
                    className="inline-flex items-center justify-center gap-1 w-full px-2 py-1 rounded-md bg-flare/15 border border-flare/30 text-flare-soft text-[10px] font-semibold hover:bg-flare/25 transition-all duration-150 focus-ring"
                  >
                    Volver a cargar archivo
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAddClip(f.id)}
                    disabled={!f.duration}
                    className="inline-flex items-center justify-center gap-1 w-full px-2 py-1 rounded-md bg-accent/15 border border-accent/25 text-signal text-[10px] font-semibold hover:bg-accent/25 hover:border-accent/45 transition-all duration-150 disabled:opacity-40 disabled:cursor-not-allowed focus-ring"
                  >
                    <PlusIcon />
                    Línea de tiempo
                  </button>
                )}
                {onPreviewFile && <PreviewButton file={f} onPreviewFile={onPreviewFile} />}
              </div>
            </div>
          </div>
        );
      })}
      {files.length === 0 && (
        <div className="p-4 rounded-xl bg-glass-panel border border-dashed border-glass-border text-center">
          <p className="text-[11px] text-ink-muted leading-relaxed">
            Aún no hay medios. Suelta videos aquí o añádelos para comenzar tu proyecto.
          </p>
        </div>
      )}
    </div>
  );
}
