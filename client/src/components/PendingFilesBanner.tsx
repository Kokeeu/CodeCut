import { useState } from 'react';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

export interface PendingFilesBannerProps {
  files?: ProjectMediaFile[] | null;
  onRelinkFile?: ((file: ProjectMediaFile) => void | Promise<unknown>) | null;
  onRelinkFolder?: (() => Promise<{ matched: number; remaining: number }>) | null;
}

export default function PendingFilesBanner({ files, onRelinkFile, onRelinkFolder }: PendingFilesBannerProps) {
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderFeedback, setFolderFeedback] = useState<string | null>(null);

  if (!files || files.length === 0) return null;
  const names = files.map((f) => f.name).filter(Boolean);
  const label = names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2} más`;

  const handleFolderClick = async () => {
    if (!onRelinkFolder || folderBusy) return;
    setFolderBusy(true);
    setFolderFeedback(null);
    try {
      const res = await onRelinkFolder();
      if (res.matched === 0) {
        setFolderFeedback('No se encontraron coincidencias en esa carpeta.');
      } else if (res.remaining > 0) {
        setFolderFeedback(`Se re-vincularon ${res.matched}; faltan ${res.remaining}.`);
      }
    } catch {
      setFolderFeedback('No se pudo analizar la carpeta seleccionada.');
    } finally {
      setFolderBusy(false);
    }
  };

  return (
    <div role="status" aria-live="polite" className="bg-yellow-500/10 border-b border-yellow-500/20 px-4 py-2 flex items-center gap-2.5 flex-wrap">
      <div className="w-2 h-2 rounded-full bg-yellow-400 shrink-0" />
      <p className="text-[11px] text-yellow-100 leading-snug">
        Faltan estos archivos para restaurar los medios y exportar: <span className="font-medium text-yellow-50">{label}</span>.
      </p>
      {onRelinkFolder && (
        <button
          type="button"
          disabled={folderBusy}
          onClick={() => void handleFolderClick()}
          title="Elegir una carpeta para re-vincular automáticamente por tamaño y nombre"
          className="h-6 px-2.5 rounded-md bg-accent/20 border border-accent/45 text-signal text-[10px] font-semibold hover:bg-accent/30 disabled:opacity-50 transition-colors focus-ring"
        >
          {folderBusy ? 'Buscando…' : 'Re-vincular carpeta…'}
        </button>
      )}
      {onRelinkFile && files.map((file) => (
        <button
          key={file.id}
          type="button"
          onClick={() => void onRelinkFile(file)}
          title={`Re-vincular ${file.name}`}
          className="h-6 px-2 rounded-md bg-yellow-400/15 border border-yellow-400/35 text-yellow-50 text-[10px] font-semibold hover:bg-yellow-400/25 transition-colors focus-ring"
        >
          {`Re-vincular ${file.name}`}
        </button>
      ))}
      {folderFeedback && (
        <span className="text-[10px] text-yellow-200/90">{folderFeedback}</span>
      )}
    </div>
  );
}
