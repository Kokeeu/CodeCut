import { useId, type ReactNode } from 'react';
import { useDialogFocus } from '../hooks/useDialogFocus.ts';

interface ProjectDialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  library?: boolean;
  busy?: boolean;
}

export default function ProjectDialog({ title, onClose, children, library, busy }: ProjectDialogProps) {
  const titleId = useId();
  const close = () => { if (!busy) onClose(); };
  const panelRef = useDialogFocus(true, close);

  return (
    <div data-modal-open="true" className="fixed inset-0 z-[190] flex items-end sm:items-center justify-center bg-black/75 sm:p-5" onClick={(event) => {
      if (event.target === event.currentTarget) close();
    }}>
      <div
        ref={panelRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy}
        className={[
          'relative flex flex-col w-full bg-editor-panel border border-editor-border shadow-panel-lg outline-none animate-slide-up safe-area-bottom sm:rounded-xl',
          library
            ? 'max-w-[1240px] h-[100dvh] sm:h-[min(900px,90dvh)] max-sm:safe-area-top'
            : 'max-w-[540px] max-h-[min(92dvh,860px)] rounded-t-xl',
        ].join(' ')}
      >
        <div className="flex items-center justify-between pl-5 pr-3 sm:pl-7 sm:pr-5 py-3 border-b border-editor-border shrink-0">
          <h2 id={titleId} className="display-font text-xl sm:text-2xl font-bold text-ink tracking-tight">
            <span className="font-mono text-signal mr-2 text-base" aria-hidden="true">//</span>{title}
          </h2>
          <button type="button" className="w-11 h-11 flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-editor-hover focus-ring disabled:opacity-40" onClick={close} disabled={busy} aria-label="Cerrar">
            <svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.6" fill="none" aria-hidden="true">
              <path d="m4 4 12 12M16 4 4 16" />
            </svg>
          </button>
        </div>
        <div className="min-h-0 flex-auto overflow-y-auto overscroll-contain p-4 sm:p-7">
          {children}
        </div>
      </div>
    </div>
  );
}

export function formatProjectDuration(seconds: number) {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function ProjectCover({ src, duration }: { src?: string | null; duration: number }) {
  return (
    <span className="relative isolate block h-full w-full overflow-hidden bg-editor-bg">
      {src ? (
        <img loading="lazy" src={src} alt="" className="absolute inset-0 w-full h-full object-contain" />
      ) : (
        <span aria-hidden="true" className="canvas-stage absolute inset-0 grid place-items-center text-ink-muted">
          <svg width="44" height="34" viewBox="0 0 44 34" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M9 2H2v30h7M35 2h7v30h-7M8 10h4m-4 7h4m-4 7h4m20-14h4m-4 7h4m-4 7h4" />
            <path d="m18 10 10 7-10 7z" fill="currentColor" />
          </svg>
        </span>
      )}
      <span className="absolute right-1.5 bottom-1.5 px-1.5 py-0.5 bg-black/85 rounded font-mono text-[11px] text-white">
        {formatProjectDuration(duration)}
      </span>
    </span>
  );
}
