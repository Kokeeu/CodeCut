import { memo, useEffect, useRef, useState, useCallback, type PointerEvent } from 'react';
import { getEffectivePxPerSec, getPlayheadLeft } from '../lib/timelineScale.ts';
import usePlaybackGlobalTime from '../hooks/usePlaybackGlobalTime.ts';
import { nearestTime } from '../lib/timelineTools.ts';
import type { ProjectClip } from '../lib/projectDocument.ts';
import type { TransitionSpec } from '../lib/transitions.ts';

export interface TimelineRulerProps {
  totalDuration: number;
  onSeek: (globalTime: number) => void;
  timelineZoom: number;
  trackWidth: number;
  scrollContainer?: HTMLElement | null;
  snapPoints?: number[];
  magneticPoints?: number[];
  markers?: number[];
  clips: ProjectClip[];
  transitions?: TransitionSpec[];
  variant?: 'desktop' | 'mobile';
  centerPlayhead?: boolean;
}

interface RulerPlayheadProps {
  clips: ProjectClip[];
  transitions?: TransitionSpec[];
  timelineZoom: number;
  scrollLeft: number;
}

interface PendingMove {
  clientX: number;
  buttons: number;
  pointerType: string;
}

interface HoverInfo {
  x: number;
  time: number;
}

function useSyncedScroll(scrollContainer: HTMLElement | null | undefined): number {
  const [scrollLeft, setScrollLeft] = useState(0);

  useEffect(() => {
    if (!scrollContainer) return;
    const sync = () => setScrollLeft(scrollContainer.scrollLeft);
    scrollContainer.addEventListener('scroll', sync);
    sync();
    return () => scrollContainer.removeEventListener('scroll', sync);
  }, [scrollContainer]);

  return scrollLeft;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatHoverTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.0';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${m}:${s.toString().padStart(2, '0')}.${tenths}`;
}

const MobileProgress = memo(function MobileProgress({
  clips, transitions, totalDuration,
}: Pick<TimelineRulerProps, 'clips' | 'transitions' | 'totalDuration'>) {
  const time = usePlaybackGlobalTime(clips, transitions);
  const progress = totalDuration > 0 ? Math.min(1, time / totalDuration) : 0;
  return (
    <div role="progressbar" aria-label="Progreso del proyecto" aria-valuenow={Math.round(progress * 100)}
      className="absolute inset-x-0 top-0 h-0.5 bg-editor-border pointer-events-none">
      <div className="h-full origin-left bg-signal" style={{ transform: `scaleX(${progress})` }} />
    </div>
  );
});

const RulerPlayhead = memo(function RulerPlayhead({ clips, transitions, timelineZoom, scrollLeft }: RulerPlayheadProps) {
  const currentGlobalTime = usePlaybackGlobalTime(clips, transitions);
  const playheadLeft = clips && transitions
    ? getPlayheadLeft(clips, transitions, currentGlobalTime, timelineZoom) - scrollLeft
    : currentGlobalTime * getEffectivePxPerSec(timelineZoom) - scrollLeft;
  return (
    <>
      <div
        className="absolute top-0 bottom-0 left-0 w-0.5 bg-signal pointer-events-none z-20 will-change-transform"
        style={{
          transform: `translate3d(${playheadLeft}px, 0, 0)`,
          boxShadow: '0 0 8px rgba(34, 211, 238, 0.85)',
        }}
      />
      <div
        className="absolute top-0 left-0 w-3 h-2.5 bg-signal rounded-b-sm pointer-events-none z-20 -ml-[5px] will-change-transform"
        style={{
          transform: `translate3d(${playheadLeft}px, 0, 0)`,
          clipPath: 'polygon(0 0, 100% 0, 100% 55%, 50% 100%, 0 55%)',
          boxShadow: '0 0 12px rgba(22, 136, 255, 0.9)',
        }}
      />
    </>
  );
});

export default function TimelineRuler({
  totalDuration,
  onSeek,
  timelineZoom,
  trackWidth,
  scrollContainer,
  snapPoints,
  magneticPoints = [],
  markers = [],
  clips,
  transitions,
  variant = 'desktop',
  centerPlayhead = false,
}: TimelineRulerProps) {
  const isMobile = variant === 'mobile';
  const centerEnabled = Boolean(isMobile && centerPlayhead);
  const [rulerWidth, setRulerWidth] = useState(0);
  const centerPad = centerEnabled ? rulerWidth / 2 : 0;
  const rulerRef = useRef<HTMLDivElement>(null);
  const moveRafRef = useRef<number | null>(null);
  const pendingMoveRef = useRef<PendingMove | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const effectivePxPerSec = getEffectivePxPerSec(timelineZoom);
  const scrollLeft = useSyncedScroll(scrollContainer);

  useEffect(() => () => {
    if (moveRafRef.current) cancelAnimationFrame(moveRafRef.current);
  }, []);

  useEffect(() => {
    const el = rulerRef.current;
    if (!el) return undefined;
    const updateWidth = () => setRulerWidth(el.clientWidth);
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const getTimeFromX = useCallback((clientX: number): number => {
    const el = rulerRef.current;
    if (!el || totalDuration <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + scrollLeft - centerPad;
    const time = Math.max(0, Math.min(totalDuration, x / effectivePxPerSec));
    return nearestTime(magneticPoints, time, Math.min(0.25, 7 / effectivePxPerSec)) ?? time;
  }, [totalDuration, effectivePxPerSec, scrollLeft, magneticPoints, centerPad]);

  const handlePointerDown = useCallback((e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    setDragging(true);
    setHoverInfo(null);
    rulerRef.current?.setPointerCapture(e.pointerId);
    onSeek(getTimeFromX(e.clientX));
  }, [getTimeFromX, onSeek]);

  const handlePointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
    pendingMoveRef.current = { clientX: e.clientX, buttons: e.buttons, pointerType: e.pointerType };
    if (moveRafRef.current) return;
    moveRafRef.current = requestAnimationFrame(() => {
      moveRafRef.current = null;
      const pending = pendingMoveRef.current;
      if (!pending) return;
      const el = rulerRef.current;
      if (pending.pointerType === 'mouse' && el && totalDuration > 0) {
        const rect = el.getBoundingClientRect();
        const localX = Math.max(0, Math.min(rect.width, pending.clientX - rect.left));
        setHoverInfo({ x: localX, time: getTimeFromX(pending.clientX) });
      }
      if (!dragging || (pending.pointerType === 'mouse' && pending.buttons === 0)) return;
      onSeek(getTimeFromX(pending.clientX));
    });
  }, [dragging, getTimeFromX, onSeek, totalDuration]);

  const handlePointerUp = useCallback(() => setDragging(false), []);
  const handlePointerLeave = useCallback(() => {
    setDragging(false);
    setHoverInfo(null);
  }, []);

  const labelWidth = totalDuration >= 3600 ? 64 : 52;
  const tickInterval = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600]
    .find((step) => step * effectivePxPerSec >= labelWidth) ?? Math.ceil(labelWidth / effectivePxPerSec);
  const tickWidth = tickInterval * effectivePxPerSec;
  const firstTick = Math.max(0, Math.floor((scrollLeft - centerPad) / tickWidth));
  const lastTick = Math.ceil((scrollLeft - centerPad + rulerWidth) / tickWidth);
  const ticks: number[] = [];
  for (let i = firstTick; i <= lastTick && i * tickInterval <= totalDuration; i++) {
    ticks.push(i * tickInterval);
  }

  return (
    <div
      ref={rulerRef}
      data-mobile-ruler={isMobile ? '' : undefined}
      onPointerDown={isMobile ? undefined : handlePointerDown}
      onPointerMove={isMobile ? undefined : handlePointerMove}
      onPointerUp={isMobile ? undefined : handlePointerUp}
      onPointerCancel={isMobile ? undefined : handlePointerUp}
      onPointerLeave={isMobile ? undefined : handlePointerLeave}
      className={['relative h-7 max-md:h-8 select-none overflow-x-hidden cursor-pointer touch-none', isMobile ? 'bg-black border-b border-white/10' : 'bg-glass-panel border-b border-glass-border backdrop-blur-sm'].join(' ')}
    >
      {centerEnabled && <MobileProgress clips={clips} transitions={transitions} totalDuration={totalDuration} />}
      <div
        className="absolute top-0 bottom-0 left-0 pointer-events-none"
        style={{ width: Math.max(0, trackWidth), transform: `translateX(${centerPad - scrollLeft}px)` }}
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-1"
          style={{ background: `repeating-linear-gradient(to right, #555 0 1px, transparent 1px ${tickWidth / 5}px)` }}
        />
        {ticks.map((t) => (
          <div key={t} className="absolute top-0 bottom-0" style={{ left: t * effectivePxPerSec }}>
            <div className="absolute bottom-0 w-px h-2.5 bg-ink-subtle" />
            <span className="absolute top-1 left-1.5 text-[11px] font-mono text-ink-muted whitespace-nowrap tracking-tight">
              {tickInterval < 1 ? formatHoverTime(t + 0.0001) : formatTime(t)}
            </span>
          </div>
        ))}

        {markers.filter(t => t * effectivePxPerSec >= scrollLeft - centerPad - 5 &&
          t * effectivePxPerSec <= scrollLeft - centerPad + rulerWidth + 5).map(t => (
          <span key={'m' + t} className="absolute bottom-1 w-2 h-2 -ml-1 rotate-45 bg-amber-300 ring-1 ring-black" style={{ left: t * effectivePxPerSec }} />
        ))}
        {(snapPoints || []).slice(1, -1).map((point) => {
          const left = totalDuration > 0 ? (point / totalDuration) * trackWidth : 0;
          return (
            <div
              key={point}
              className="absolute bottom-0 w-1 h-1.5 -ml-0.5 rounded-t-full bg-signal/60"
              style={{ left }}
            />
          );
        })}
      </div>

      {hoverInfo && !dragging && (
        <div
          className="absolute top-0 bottom-0 pointer-events-none z-10"
          style={{ left: hoverInfo.x }}
        >
          <div className="w-px h-full bg-white/30" />
          <span className="absolute top-0.5 left-1 px-1 rounded bg-editor-bg/90 border border-white/15 text-[8px] font-mono text-neutral-200 whitespace-nowrap">
            {formatHoverTime(hoverInfo.time)}
          </span>
        </div>
      )}

      {centerEnabled ? (
        <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 pointer-events-none z-20" aria-hidden="true">
          <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-0.5 bg-white" />
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-3 h-2.5 bg-white rounded-b-sm" style={{ clipPath: 'polygon(0 0, 100% 0, 100% 55%, 50% 100%, 0 55%)' }} />
        </div>
      ) : (
        <RulerPlayhead
          clips={clips}
          transitions={transitions}
          timelineZoom={timelineZoom}
          scrollLeft={scrollLeft}
        />
      )}
    </div>
  );
}
