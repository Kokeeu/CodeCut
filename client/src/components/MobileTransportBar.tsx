import type { ReactNode } from 'react';
import usePlaybackGlobalTime from '../hooks/usePlaybackGlobalTime.ts';
import { clampZoom, MAX_ZOOM, MIN_ZOOM } from '../lib/timelineScale.ts';
import type { ProjectClip } from '../lib/projectDocument.ts';
import type { TransitionSpec } from '../lib/transitions.ts';

export interface MobileTransportBarProps {
  isPlaying: boolean;
  onPlayPause: () => void;
  onStepFrame?: (direction: number) => void;
  onSplit: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  clips: ProjectClip[];
  transitions: TransitionSpec[];
  totalDuration: number;
  clipsCount: number;
  timelineZoom: number;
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
        'w-10 h-11 shrink-0 inline-flex items-center justify-center rounded-lg transition-colors focus-ring disabled:opacity-30 disabled:pointer-events-none',
        active ? 'bg-accent text-white' : 'text-white/85 hover:text-white hover:bg-white/10',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

function formatTransportTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0';
  const minutes = Math.floor(seconds / 60);
  const wholeSeconds = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${minutes.toString().padStart(2, '0')}:${wholeSeconds.toString().padStart(2, '0')}.${tenths}`;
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
  clips,
  transitions,
  totalDuration,
  clipsCount,
  timelineZoom,
  onTimelineZoomChange,
}: MobileTransportBarProps) {
  const currentTime = usePlaybackGlobalTime(clips, transitions);
  const stepZoom = (delta: number) => onTimelineZoomChange?.(clampZoom(timelineZoom + delta));
  return (
    <div className="h-12 px-1 bg-black border-t border-white/10 flex items-center gap-0 shrink-0" aria-label="Transporte">
      <TransportButton onClick={onUndo} disabled={!canUndo} title="Deshacer"><UndoIcon /></TransportButton>
      <TransportButton onClick={onRedo} disabled={!canRedo} title="Rehacer"><RedoIcon /></TransportButton>
      <TransportButton onClick={onSplit} disabled={clipsCount === 0} title="Dividir clip"><SplitIcon /></TransportButton>
      <div className="flex-1" />
      {onStepFrame && (
        <TransportButton onClick={() => onStepFrame(-1)} disabled={isPlaying || clipsCount === 0} title="Fotograma anterior"><StepIcon direction={-1} /></TransportButton>
      )}
      <button
        type="button"
        onClick={onPlayPause}
        title={isPlaying ? 'Pausar' : 'Reproducir'}
        aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
        className="w-11 h-11 shrink-0 rounded-full bg-accent text-white inline-flex items-center justify-center hover:bg-accent-hover transition-colors focus-ring"
      >
        <PlayIcon paused={!isPlaying} />
      </button>
      {onStepFrame && (
        <TransportButton onClick={() => onStepFrame(1)} disabled={isPlaying || clipsCount === 0} title="Fotograma siguiente"><StepIcon direction={1} /></TransportButton>
      )}
      <div className="min-w-0 px-0.5 font-mono tabular-nums whitespace-nowrap text-[11px]">
        <span className="font-semibold text-white">{formatTransportTime(currentTime)}</span>
        <span className="text-white/40"> / </span>
        <span className="text-white/60">{formatTransportTime(totalDuration)}</span>
      </div>
      {onTimelineZoomChange && (
        <>
          <TransportButton onClick={() => stepZoom(-0.5)} disabled={timelineZoom <= MIN_ZOOM} title="Alejar línea de tiempo"><span className="text-base font-mono leading-none">−</span></TransportButton>
          <TransportButton onClick={() => stepZoom(0.5)} disabled={timelineZoom >= MAX_ZOOM} title="Acercar línea de tiempo"><span className="text-base font-mono leading-none">+</span></TransportButton>
        </>
      )}
    </div>
  );
}
