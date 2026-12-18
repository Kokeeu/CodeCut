import { useState, type ReactNode } from 'react';
import { formatZoom, sliderZoom, stepZoomValue, zoomSliderValue, MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from '../lib/timelineScale.ts';
import RangeSlider from './RangeSlider.tsx';

export interface MobileTransportBarProps {
  isPlaying: boolean;
  onPlayPause: () => void;
  onStepFrame?: (direction: number) => void;
  onSplit: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  clipsCount: number;
  timelineZoom: number;
  minimumZoom?: number;
  onTimelineZoomChange?: (zoom: number) => void;
}

function TransportButton({ onClick, disabled, title, children, active }: {
  onClick?: () => void;
  disabled?: boolean;
  title: string;
  children: ReactNode;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className={[
        'w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-lg transition-colors focus-ring disabled:opacity-30 disabled:pointer-events-none',
        active ? 'bg-accent text-white' : 'text-white/85 hover:text-white hover:bg-white/10',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

function UndoIcon() {
  return (<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M7 4L3.5 7.5L7 11M3.8 7.5H11a3.5 3.5 0 0 1 0 7H9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>);
}
function RedoIcon() {
  return (<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M11 4l3.5 3.5L11 11M14.2 7.5H7a3.5 3.5 0 0 0 0 7h2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>);
}
function SplitIcon() {
  return (<svg width="17" height="17" viewBox="0 0 14 14" fill="none" aria-hidden="true"><circle cx="3" cy="4.5" r="1.5" stroke="currentColor" strokeWidth="1.2" /><circle cx="3" cy="9.5" r="1.5" stroke="currentColor" strokeWidth="1.2" /><path d="M4.5 4.8L11 7M4.5 9.2L11 7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>);
}
function StepIcon({ direction }: { direction: number }) {
  return direction < 0
    ? (<svg width="16" height="16" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3.5 3.5v7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /><path d="M10.5 3.5L5.8 7l4.7 3.5V3.5z" fill="currentColor" /></svg>)
    : (<svg width="16" height="16" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M10.5 3.5v7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /><path d="M3.5 3.5L8.2 7l-4.7 3.5V3.5z" fill="currentColor" /></svg>);
}
function PlayIcon({ paused }: { paused: boolean }) {
  return paused
    ? (<svg width="17" height="17" viewBox="0 0 15 15" fill="currentColor" aria-hidden="true"><path d="M4 2.6l8.2 4.9L4 12.4V2.6z" /></svg>)
    : (<svg width="17" height="17" viewBox="0 0 15 15" fill="currentColor" aria-hidden="true"><rect x="3.5" y="2.5" width="2.7" height="10" rx="0.6" /><rect x="8.8" y="2.5" width="2.7" height="10" rx="0.6" /></svg>);
}

export default function MobileTransportBar({
  isPlaying,
  onPlayPause,
  onStepFrame,
  onSplit,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  clipsCount,
  timelineZoom,
  minimumZoom = MIN_ZOOM,
  onTimelineZoomChange,
}: MobileTransportBarProps) {
  const [showZoom, setShowZoom] = useState(false);
  const stepZoom = (delta: number) => onTimelineZoomChange?.(stepZoomValue(timelineZoom, delta, minimumZoom));
  return (
    <div className="relative shrink-0" onKeyDown={(e) => { if (e.key === 'Escape') setShowZoom(false); }}>
      {showZoom && onTimelineZoomChange && (
        <div role="group" aria-label="Zoom de la línea de tiempo" className="absolute bottom-full inset-x-1 z-[60] h-12 rounded-t-lg flex items-center px-1 bg-editor-panel border border-editor-border shadow-panel">
          <TransportButton onClick={() => stepZoom(-0.5)} disabled={timelineZoom <= minimumZoom} title="Alejar línea de tiempo">−</TransportButton>
          <RangeSlider min={0} max={100} step={ZOOM_STEP} value={zoomSliderValue(timelineZoom, minimumZoom)}
            aria-label="Zoom de la línea de tiempo" aria-valuetext={formatZoom(timelineZoom)}
            className="min-w-0 flex-1 !h-11" onChange={(e) => onTimelineZoomChange(sliderZoom(Number(e.target.value), minimumZoom))} />
          <TransportButton onClick={() => stepZoom(0.5)} disabled={timelineZoom >= MAX_ZOOM} title="Acercar línea de tiempo">+</TransportButton>
          <span className="font-mono text-xs text-signal">{formatZoom(timelineZoom)}</span>
          <button type="button" autoFocus className="px-3 h-11 text-sm font-semibold focus-ring" onClick={() => setShowZoom(false)}>Listo</button>
        </div>
      )}
      <div className="h-12 px-1 bg-editor-panel border-y border-editor-border flex items-center justify-evenly shrink-0" role="group" aria-label="Controles de reproducción y edición">
        <TransportButton onClick={onUndo} disabled={!canUndo} title="Deshacer"><UndoIcon /></TransportButton>
        <TransportButton onClick={onRedo} disabled={!canRedo} title="Rehacer"><RedoIcon /></TransportButton>
        {onStepFrame && (
          <TransportButton onClick={() => onStepFrame(-1)} disabled={isPlaying || clipsCount === 0} title="Fotograma anterior"><StepIcon direction={-1} /></TransportButton>
        )}
        <button
          type="button"
          onClick={onPlayPause}
          title={isPlaying ? 'Pausar' : 'Reproducir'}
          aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
          className="w-11 h-11 shrink-0 rounded-full primary-action inline-flex items-center justify-center transition-colors focus-ring"
        >
          <PlayIcon paused={!isPlaying} />
        </button>
        {onStepFrame && (
          <TransportButton onClick={() => onStepFrame(1)} disabled={isPlaying || clipsCount === 0} title="Fotograma siguiente"><StepIcon direction={1} /></TransportButton>
        )}
        <TransportButton onClick={onSplit} disabled={clipsCount === 0} title="Dividir clip"><SplitIcon /></TransportButton>
        {onTimelineZoomChange && (
          <TransportButton onClick={() => setShowZoom((open) => !open)} active={showZoom} title="Zoom de la línea de tiempo">
            <svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <circle cx="8.5" cy="8.5" r="6" /><path d="m13 13 5 5M5 8.5h7M8.5 5v7" />
            </svg>
          </TransportButton>
        )}
      </div>
    </div>
  );
}
