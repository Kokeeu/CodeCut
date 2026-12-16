import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

export interface PendingFilesBannerProps {
  files?: ProjectMediaFile[] | null;
  onRelinkFile?: ((file: ProjectMediaFile) => void | Promise<unknown>) | null;
}

export default function PendingFilesBanner({ files, onRelinkFile }: PendingFilesBannerProps) {
  if (!files || files.length === 0) return null;
  const names = files.map((f) => f.name).filter(Boolean);
  const label = names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2} más`;

  return (
    <div role="status" aria-live="polite" className="bg-yellow-500/10 border-b border-yellow-500/20 px-4 py-2 flex items-center gap-3 flex-wrap">
      <div className="w-2 h-2 rounded-full bg-yellow-400 shrink-0" />
      <p className="text-[11px] text-yellow-100 leading-snug">
        Vuelve a cargar estos archivos para restaurar los medios y exportar: <span className="font-medium text-yellow-50">{label}</span>.
        {onRelinkFile ? ' Re-vincula cada archivo; puede tener otro nombre.' : ' Suelta archivos con los mismos nombres en el panel de medios.'}
      </p>
      {onRelinkFile && files.map((file) => (
        <button
          key={file.id}
          type="button"
          onClick={() => void onRelinkFile?.(file)}
          title={`Re-vincular ${file.name}`}
          className="h-6 px-2 rounded-md bg-yellow-400/15 border border-yellow-400/35 text-yellow-50 text-[10px] font-semibold hover:bg-yellow-400/25 transition-colors focus-ring"
        >
          {`Re-vincular ${file.name}`}
        </button>
      ))}
    </div>
  );
}
