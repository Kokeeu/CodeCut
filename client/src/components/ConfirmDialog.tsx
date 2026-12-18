import { useDialogFocus } from '../hooks/useDialogFocus.ts';

function WarningIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
      <path d="M10 2L18 17H2L10 2z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M10 8v4M10 14v0.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
      <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 9v5M10 6v0.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export type ConfirmDialogVariant = 'danger' | 'info' | 'default';

export interface ConfirmDialogProps {
  open: boolean;
  title?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  secondaryLabel?: string;
  onConfirm?: () => void;
  onSecondary?: () => void;
  onCancel?: () => void;
  variant?: ConfirmDialogVariant;
}

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  secondaryLabel,
  onConfirm,
  onSecondary,
  onCancel,
  variant = 'danger',
}: ConfirmDialogProps) {
  const dialogRef = useDialogFocus(open, () => onCancel?.());

  if (!open) return null;

  const isDanger = variant === 'danger';
  const Icon = isDanger ? WarningIcon : InfoIcon;
  const iconColor = isDanger ? 'text-flare-soft' : 'text-accent';
  const iconBg = isDanger ? 'bg-flare/15 border-flare/30' : 'bg-accent/10 border-accent/20';
  const confirmClass = isDanger
    ? 'bg-flare-deep hover:bg-flare-deep/80 text-white border-flare/40'
    : 'primary-action border-accent/30';

  return (
    <div data-modal-open="true" className="fixed inset-0 z-[220] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-fade-in"
        onClick={onCancel}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={title ? 'confirm-dialog-title' : undefined}
        aria-describedby={message ? 'confirm-dialog-desc' : undefined}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.target === event.currentTarget) {
            event.preventDefault();
            onConfirm?.();
          }
        }}
        className="relative glass-floating rounded-xl p-5 sm:p-6 w-full max-w-lg max-h-[90dvh] overflow-y-auto outline-none animate-scale-in shadow-panel-lg"
      >
        <div className="flex items-start gap-3 mb-4">
          <div className={['shrink-0 w-10 h-10 rounded-xl flex items-center justify-center border', iconBg, iconColor].join(' ')}>
            <Icon />
          </div>
          <div className="flex-1 min-w-0">
            {title && <h3 id="confirm-dialog-title" className="text-lg font-semibold text-ink mb-1 text-balance">{title}</h3>}
            {message && <p id="confirm-dialog-desc" className="text-sm text-ink-muted leading-relaxed break-words">{message}</p>}
          </div>
        </div>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 flex-wrap">
          <button
            type="button"
            onClick={onCancel}
            className="project-action bg-glass-panel border border-glass-border hover:border-white/20 text-ink"
          >
            {cancelLabel}
          </button>
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              onClick={onSecondary}
              className="project-action border border-flare/35 hover:bg-flare/10 text-flare-soft"
            >
              {secondaryLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            className={['project-action border', confirmClass].join(' ')}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
