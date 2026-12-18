export interface RestoreBannerProps {
  onRestore: () => void | Promise<void>;
  onDismiss: () => void;
  projectName?: string;
}

function ClockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8 5v3l2 1.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

export default function RestoreBanner({ onRestore, onDismiss, projectName }: RestoreBannerProps) {
  return (
    <div role="status" aria-live="polite" className="bg-editor-surface border-b border-editor-border animate-slide-down">
      <div className="max-w-7xl mx-auto px-4 py-2.5 flex items-center gap-3">
        <div className="shrink-0 w-8 h-8 rounded-lg bg-accent/15 border border-accent/30 text-accent flex items-center justify-center">
          <ClockIcon />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[12px] text-ink font-medium truncate">Copia de «{projectName || 'Proyecto sin título'}»</p>
          <p className="text-xs text-ink-muted leading-tight">Puedes recuperar los cambios del autoguardado.</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRestore}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md primary-action text-xs focus-ring"
          >
            Restaurar
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex items-center px-3 py-1.5 rounded-lg bg-glass-panel border border-glass-border hover:border-white/20 text-ink text-[11px] font-medium transition-all duration-150 focus-ring"
          >
            Descartar
          </button>
        </div>
      </div>
    </div>
  );
}
