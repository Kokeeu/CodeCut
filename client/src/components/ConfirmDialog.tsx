import { useEffect, useRef } from 'react';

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
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel?.();
      }
      if (e.key === 'Enter' && (e.target === dialogRef.current || e.target === document.body)) {
        e.preventDefault();
        onConfirm?.();
      }
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onCancel, onConfirm]);

  useEffect(() => {
    if (open) {
      dialogRef.current?.focus();
    }
  }, [open]);

  if (!open) return null;

  const isDanger = variant === 'danger';
  const Icon = isDanger ? WarningIcon : InfoIcon;
  const iconColor = isDanger ? 'text-flare-soft' : 'text-accent';
  const iconBg = isDanger ? 'bg-flare/15 border-flare/30' : 'bg-accent/10 border-accent/20';
  const confirmClass = isDanger
    ? 'bg-flare hover:bg-flare-deep text-white border-flare/40'
    : 'bg-gradient-to-br from-accent to-accent-dim text-white border-accent/30 shadow-glow-accent-sm hover:shadow-glow-accent';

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
        className="relative glass-floating rounded-2xl p-5 w-full max-w-sm mx-4 outline-none animate-scale-in shadow-panel-lg"
      >
        <div className="flex items-start gap-3 mb-4">
          <div className={['shrink-0 w-10 h-10 rounded-xl flex items-center justify-center border', iconBg, iconColor].join(' ')}>
            <Icon />
          </div>
          <div className="flex-1 min-w-0">
            {title && <h3 id="confirm-dialog-title" className="text-sm font-semibold text-ink mb-1 text-balance">{title}</h3>}
            {message && <p id="confirm-dialog-desc" className="text-xs text-ink-muted leading-relaxed text-balance">{message}</p>}
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2 flex-wrap">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-2 rounded-lg bg-glass-panel border border-glass-border hover:border-white/20 text-ink text-xs font-medium transition-all duration-150 focus-ring"
          >
            {cancelLabel}
          </button>
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              onClick={onSecondary}
              className="px-3.5 py-2 rounded-lg bg-flare/15 border border-flare/35 hover:bg-flare/25 text-flare-soft text-xs font-medium transition-all duration-150 focus-ring"
            >
              {secondaryLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            className={['px-3.5 py-2 rounded-lg border text-xs font-semibold transition-all duration-150 focus-ring', confirmClass].join(' ')}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
