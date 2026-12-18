import type { ReactNode } from 'react';

type StatusPillTone = 'neutral' | 'signal' | 'accent' | 'flare';

export interface CanvasClipStatus {
  current: number;
  duration: number;
  isIntro: boolean;
  isCropped: boolean;
  isMuted: boolean;
  transitionType: string | null;
}

export interface CanvasWorkspaceProps {
  children?: ReactNode;
  activeFileName: string | null;
  activeClipIndex: number;
  clipsCount: number;
  showGuides: boolean;
  onToggleGuides: () => void;
  showSafeZone?: boolean;
  onToggleSafeZone?: () => void;
  resolutionLabel?: string;
  clipStatus?: CanvasClipStatus | null;
  variant?: 'desktop' | 'mobile';
}

function GuidesIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <rect x="1.5" y="1.5" width="11" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5 1.5v11M9 1.5v11M1.5 5h11M1.5 9h11" stroke="currentColor" strokeWidth="1" opacity="0.55" />
    </svg>
  );
}

function SafeZoneIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <rect x="3" y="1.2" width="8" height="11.6" rx="1.6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M3 3.2h8M3 10.4h8" stroke="currentColor" strokeWidth="1" strokeDasharray="1.5 1.2" opacity="0.7" />
      <circle cx="9.6" cy="7" r="0.7" fill="currentColor" />
      <circle cx="9.6" cy="8.8" r="0.7" fill="currentColor" />
    </svg>
  );
}

const TRANSITION_LABELS: Record<string, string> = {
  fade: 'Fundido',
  fadeblack: 'A negro',
  fadewhite: 'A blanco',
  wipeleft: 'Barrido ←',
  wiperight: 'Barrido →',
  slideleft: 'Deslizar ←',
  slideright: 'Deslizar →',
  circleopen: 'Círculo ⊕',
  circleclose: 'Círculo ⊖',
};

function formatClipTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function StatusPill({ tone = 'neutral', children }: { tone?: StatusPillTone; children: ReactNode }) {
  const tones: Record<StatusPillTone, string> = {
    neutral: 'border-glass-border bg-glass-panel text-ink',
    signal: 'border-signal/35 bg-signal/[0.08] text-signal',
    accent: 'border-accent/35 bg-accent/[0.14] text-ink',
    flare: 'border-flare/35 bg-flare/[0.1] text-flare-soft',
  };
  return (
    <span className={['h-6 px-2 rounded-md inline-flex items-center border text-[10px] font-mono font-semibold whitespace-nowrap shrink-0', tones[tone] || tones.neutral].join(' ')}>
      {children}
    </span>
  );
}

export default function CanvasWorkspace({
  children,
  activeFileName,
  activeClipIndex,
  clipsCount,
  showGuides,
  onToggleGuides,
  showSafeZone = false,
  onToggleSafeZone,
  resolutionLabel = '1080 × 1920',
  clipStatus = null,
  variant = 'desktop',
}: CanvasWorkspaceProps) {
  if (variant === 'mobile') {
    return (
      <section className="flex-1 min-h-0 flex flex-col bg-black overflow-hidden" aria-label="Lienzo">
        <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden relative bg-black">
          {children}
        </div>
      </section>
    );
  }
  const shortClipLabel = activeClipIndex >= 0 ? `${activeClipIndex + 1}/${clipsCount}` : '—';
  const fullClipLabel = activeClipIndex >= 0 ? `Clip ${activeClipIndex + 1} de ${clipsCount}` : 'Sin clip seleccionado';
  const transitionLabel = clipStatus?.transitionType
    ? TRANSITION_LABELS[clipStatus.transitionType] || clipStatus.transitionType
    : null;

  return (
    <section className="flex-1 min-h-0 flex flex-col bg-editor-bg overflow-hidden">
      <div className="h-11 flex items-center gap-2 px-3 sm:px-4 border-b border-glass-border bg-editor-panel/70 backdrop-blur-md shrink-0 overflow-hidden">
        <div className="min-w-0 flex-1 flex items-center gap-2 overflow-hidden">
          <span className="w-1.5 h-1.5 rounded-full bg-signal shadow-[0_0_9px_rgba(34,211,238,0.8)] shrink-0" />
          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-ink-muted shrink-0">Lienzo</span>
          <span className="text-ink-subtle shrink-0">/</span>
          <span className="text-[11px] font-medium text-ink truncate min-w-0" title={activeFileName || ''}>
            {activeFileName || 'Proyecto sin título'}
          </span>
          <span
            className="hidden sm:inline-flex h-5 px-1.5 rounded bg-glass-panel border border-glass-border items-center text-[10px] font-mono text-ink-muted shrink-0"
            title={fullClipLabel}
          >
            {shortClipLabel}
          </span>
        </div>

        {clipStatus && (
          <div className="hidden lg:flex items-center gap-1 shrink-0" aria-live="off">
            <StatusPill>
              <span className="tabular-nums">{formatClipTime(clipStatus.current)} / {formatClipTime(clipStatus.duration)}</span>
            </StatusPill>
            {clipStatus.isIntro && <StatusPill tone="signal">INTRO</StatusPill>}
            {clipStatus.isCropped && <StatusPill tone="signal">Recorte</StatusPill>}
            {clipStatus.isMuted && <StatusPill tone="flare">Silencio</StatusPill>}
            {transitionLabel && <StatusPill tone="accent">{transitionLabel}</StatusPill>}
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleSafeZone && (
            <button
              type="button"
              onClick={onToggleSafeZone}
              aria-pressed={showSafeZone}
              className={[
                'h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 border transition-colors focus-ring shrink-0',
                showSafeZone
                  ? 'bg-flare/[0.12] border-flare/35 text-flare-soft'
                  : 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink hover:border-glass-border-strong',
              ].join(' ')}
              title="Mostrar zonas ocupadas por la interfaz de TikTok, Reels y Shorts"
            >
              <SafeZoneIcon />
              <span className="hidden xl:inline text-[10px] font-semibold">Zona TikTok</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleGuides}
            aria-pressed={showGuides}
            className={[
              'h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 border transition-colors focus-ring shrink-0',
              showGuides
                ? 'bg-accent/[0.12] border-accent/30 text-signal'
                : 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink hover:border-glass-border-strong',
            ].join(' ')}
            title="Mostrar u ocultar cuadrícula de tercios"
          >
            <GuidesIcon />
            <span className="hidden xl:inline text-[10px] font-semibold">Guías</span>
          </button>
          <span
            className="hidden 2xl:inline-flex h-8 px-2.5 rounded-lg items-center border border-glass-border bg-glass-panel text-[10px] font-mono font-semibold text-ink shrink-0"
            title="Resolución y fotogramas de exportación"
          >
            {resolutionLabel}
          </span>
        </div>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden relative canvas-stage">
        <div className="absolute left-5 top-5 w-10 h-px bg-gradient-to-r from-flare/70 to-transparent pointer-events-none" />
        <div className="absolute right-5 bottom-5 w-10 h-px bg-gradient-to-l from-signal/70 to-transparent pointer-events-none" />
        {children}
      </div>
    </section>
  );
}
