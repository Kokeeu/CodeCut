import type { ChangeEvent, ReactNode } from 'react';
import { clampZoom, MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from '../lib/timelineScale.ts';
import RangeSlider from './RangeSlider.tsx';
import PlaybackTime from './PlaybackTime.tsx';
import type { ProjectClip } from '../lib/projectDocument.ts';
import type { TransitionSpec } from '../lib/transitions.ts';

export interface TransportBarProps {
  isPlaying: boolean;
  onPlayPause: () => void;
  onStepFrame?: (direction: number) => void;
  onSplit: () => void;
  onDuplicate?: () => void;
  onDelete: () => void;
  onFitZoom?: () => void;
  clips: ProjectClip[];
  transitions: TransitionSpec[];
  totalDuration: number;
  clipsCount: number;
  canDelete: boolean;
  timelineZoom: number;
  onTimelineZoomChange?: (zoom: number) => void;
}

interface ToolButtonProps {
  onClick?: () => void;
  disabled?: boolean;
  title: string;
  children: ReactNode;
  danger?: boolean;
}

function PlayIcon({ paused }: { paused: boolean }) {
  return paused ? (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="currentColor"><path d="M4 2.6l8.2 4.9L4 12.4V2.6z" /></svg>
  ) : (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="currentColor"><rect x="3.5" y="2.5" width="2.7" height="10" rx="0.6" /><rect x="8.8" y="2.5" width="2.7" height="10" rx="0.6" /></svg>
  );
}

function StepFrameIcon({ direction }: { direction: number }) {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none">
      {direction < 0 ? (
        <>
          <path d="M3.5 3.5v7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M10.5 3.5L5.8 7l4.7 3.5V3.5z" fill="currentColor" />
        </>
      ) : (
        <>
          <path d="M10.5 3.5v7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M3.5 3.5L8.2 7l-4.7 3.5V3.5z" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

function SplitIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <circle cx="3" cy="4.5" r="1.5" stroke="currentColor" strokeWidth="1.2" /><circle cx="3" cy="9.5" r="1.5" stroke="currentColor" strokeWidth="1.2" /><path d="M4.5 4.8L11 7M4.5 9.2L11 7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function DuplicateIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none">
      <rect x="4" y="4" width="7" height="7" rx="1.4" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2.5 8.5V3.5a1 1 0 011-1h5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
      <path d="M2 3.5h9M5 3.5V2.2h3v1.3M3.2 3.5l.5 7h5.6l.5-7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FitZoomIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none">
      <path d="M2 5V2.5h2.5M9.5 2.5H12V5M12 9v2.5H9.5M4.5 11.5H2V9" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ToolButton({ onClick, disabled, title, children, danger = false }: ToolButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className={[
        'w-8 h-8 max-md:w-11 max-md:h-11 rounded-lg inline-flex items-center justify-center border border-transparent transition-colors focus-ring',
        danger ? 'text-ink-muted hover:text-flare-soft hover:bg-flare/10 hover:border-flare/25' : 'text-ink-muted hover:text-ink hover:bg-white/5 hover:border-glass-border',
        'disabled:opacity-30 disabled:pointer-events-none',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

export default function TransportBar({
  isPlaying,
  onPlayPause,
  onStepFrame,
  onSplit,
  onDuplicate,
  onDelete,
  onFitZoom,
  clips,
  transitions,
  totalDuration,
  clipsCount,
  canDelete,
  timelineZoom,
  onTimelineZoomChange,
}: TransportBarProps) {
  const stepZoom = (delta: number) => {
    onTimelineZoomChange?.(clampZoom(timelineZoom + delta));
  };

  return (
    <div className="h-12 max-md:h-14 px-2.5 flex items-center gap-2 border-b border-glass-border bg-editor-panel/80 shrink-0">
      <div className="flex items-center gap-1 min-w-0">
        <div className="hidden sm:block min-w-16 mr-1">
          <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-ink-muted">Línea de tiempo</div>
          <div className="text-[10px] font-mono text-ink-subtle">{clipsCount} {clipsCount === 1 ? 'clip' : 'clips'}</div>
        </div>
        <span className="hidden sm:block vdivider" />
        <ToolButton onClick={onSplit} title="Dividir clip (S)"><SplitIcon /></ToolButton>
        {onDuplicate && (
          <ToolButton onClick={onDuplicate} disabled={clipsCount === 0} title="Duplicar clip activo"><DuplicateIcon /></ToolButton>
        )}
        <ToolButton onClick={onDelete} disabled={!canDelete} title="Eliminar clip" danger><TrashIcon /></ToolButton>
      </div>

      <div className="flex-1 flex items-center justify-center gap-1.5 min-w-0">
        {onStepFrame && (
          <ToolButton onClick={() => onStepFrame(-1)} disabled={isPlaying || clipsCount === 0} title="Fotograma anterior (←)">
            <StepFrameIcon direction={-1} />
          </ToolButton>
        )}
        <button
          type="button"
          onClick={onPlayPause}
          title={isPlaying ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'}
          aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
          className="w-10 h-10 max-md:w-12 max-md:h-12 rounded-xl inline-flex items-center justify-center bg-gradient-to-br from-signal via-accent to-accent-dim text-[#071006] shadow-glow-accent-sm hover:shadow-glow-accent transition-shadow focus-ring"
        >
          <PlayIcon paused={!isPlaying} />
        </button>
        {onStepFrame && (
          <ToolButton onClick={() => onStepFrame(1)} disabled={isPlaying || clipsCount === 0} title="Fotograma siguiente (→)">
            <StepFrameIcon direction={1} />
          </ToolButton>
        )}
        <PlaybackTime clips={clips} transitions={transitions} totalDuration={totalDuration} />
      </div>

      <div className="flex items-center justify-end gap-1 min-w-0">
        {onTimelineZoomChange && (
          <div className="flex md:hidden items-center gap-0.5">
            <button
              type="button"
              onClick={() => stepZoom(-0.5)}
              disabled={timelineZoom <= MIN_ZOOM}
              title="Alejar línea de tiempo"
              aria-label="Alejar línea de tiempo"
              className="w-11 h-11 rounded-md inline-flex items-center justify-center text-base font-mono text-ink-muted hover:text-ink hover:bg-white/5 disabled:opacity-30 transition-colors focus-ring"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => stepZoom(0.5)}
              disabled={timelineZoom >= MAX_ZOOM}
              title="Acercar línea de tiempo"
              aria-label="Acercar línea de tiempo"
              className="w-11 h-11 rounded-md inline-flex items-center justify-center text-base font-mono text-ink-muted hover:text-ink hover:bg-white/5 disabled:opacity-30 transition-colors focus-ring"
            >
              +
            </button>
            {onFitZoom && (
              <ToolButton onClick={onFitZoom} disabled={clipsCount === 0} title="Ajustar todo el proyecto en pantalla">
                <FitZoomIcon />
              </ToolButton>
            )}
          </div>
        )}
        <div className="hidden md:flex items-center gap-1 w-44 lg:w-52">
          <button
            type="button"
            onClick={() => stepZoom(-0.5)}
            disabled={timelineZoom <= MIN_ZOOM}
            title="Alejar línea de tiempo"
            aria-label="Alejar línea de tiempo"
            className="w-6 h-6 rounded-md inline-flex items-center justify-center text-xs font-mono text-ink-muted hover:text-ink hover:bg-white/5 disabled:opacity-30 transition-colors focus-ring shrink-0"
          >
            −
          </button>
          <RangeSlider
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={ZOOM_STEP}
            value={timelineZoom}
            onChange={(event: ChangeEvent<HTMLInputElement>) => onTimelineZoomChange?.(Number(event.target.value))}
            className="flex-1 min-w-0"
            aria-label="Zoom de la línea de tiempo"
            title="Zoom: Alt + rueda en Windows u Option ⌥ + rueda en Mac. Arriba amplía; abajo reduce."
          />
          <button
            type="button"
            onClick={() => stepZoom(0.5)}
            disabled={timelineZoom >= MAX_ZOOM}
            title="Acercar línea de tiempo"
            aria-label="Acercar línea de tiempo"
            className="w-6 h-6 rounded-md inline-flex items-center justify-center text-xs font-mono text-ink-muted hover:text-ink hover:bg-white/5 disabled:opacity-30 transition-colors focus-ring shrink-0"
          >
            +
          </button>
          <span className="text-[10px] font-mono text-ink-muted w-8 text-right tabular-nums shrink-0">{timelineZoom.toFixed(1)}×</span>
          {onFitZoom && (
            <ToolButton onClick={onFitZoom} disabled={clipsCount === 0} title="Ajustar todo el proyecto en pantalla">
              <FitZoomIcon />
            </ToolButton>
          )}
        </div>
      </div>
    </div>
  );
}
