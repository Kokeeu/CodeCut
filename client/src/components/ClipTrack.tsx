import { forwardRef, memo, useRef, useState, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import ClipBlock from './ClipBlock.tsx';
import TransitionPicker from './TransitionPicker.tsx';
import AudioTrackLane from './AudioTrackLane.tsx';
import MobileLayerTracks from './MobileLayerTracks.tsx';
import { TRACK_NAMES, type AudioRange, type TimelinePrefs, type TrackKind } from '../lib/timelineTools.ts';
import {
  getEffectivePxPerSec,
  getPlayheadLeft,
  MIN_CLIP_WIDTH,
} from '../lib/timelineScale.ts';
import {
  clipOutputDuration,
  getTotalDuration,
  globalTimeFromClipOffset,
  resolvePlayback,
  resolveTransitionDurations,
  type TransitionSpec,
} from '../lib/transitions.ts';
import { getPlaybackClock, subscribePlaybackClock } from '../lib/playbackClock.ts';
import usePlaybackGlobalTime from '../hooks/usePlaybackGlobalTime.ts';
import type { AudioTrackClip } from '../lib/audioTracks.ts';
import type { ProjectClip } from '../lib/projectDocument.ts';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

export interface ClipTrackProps {
  prefs: TimelinePrefs;
  magneticPoints: number[];
  onExpand: (kind: TrackKind) => void;
  clips: ProjectClip[];
  audioTrack?: AudioTrackClip[];
  activeClipId: string | null;
  selectedTextId: string | null;
  selectedImageId?: string | null;
  selectedAudioClipId?: string | null;
  transitions: TransitionSpec[];
  fileById: Record<string, ProjectMediaFile | undefined>;
  onSelect: (clipId: string) => void;
  onSelectText?: (clipId: string, textId: string) => void;
  onSelectImage?: (clipId: string, imageId: string) => void;
  onUpdateImageRange?: (clipId: string, imageId: string, partial: { startOffset?: number; endOffset?: number }) => void;
  onSelectAudioClip?: (clipId: string) => void;
  onMoveAudioClip?: (clipId: string, timelineStart: number) => void;
  onTrimAudioClip?: (clipId: string, range: AudioRange) => void;
  onImportAudio?: () => void;
  onUpdateTextRange?: (clipId: string, textId: string, partial: { startOffset?: number; endOffset?: number }) => void;
  onDelete: (clipId: string) => void;
  onDuplicate?: (clipId: string) => void;
  onTrimClip?: (clipId: string, range: { sourceStart: number; sourceEnd: number }) => void;
  onReorder: (newClips: ProjectClip[]) => void;
  onTransitionChange: (index: number, value: TransitionSpec) => void;
  onApplyTransitionToAll?: (value: TransitionSpec) => void;
  onPreviewTransition?: (index: number) => void;
  timelineZoom?: number;
  trackWidth?: number;
  isPlaying?: boolean;
  mobile?: boolean;
  onAddClip?: () => void;
  centerPlayhead?: boolean;
  mobileClipSelected?: boolean;
}

interface TrackPlayheadProps {
  clips: ProjectClip[];
  transitions: TransitionSpec[];
  timelineZoom: number;
}

interface ClipSeamProps {
  index: number;
  value: TransitionSpec;
  maxDuration: number;
  canApplyAll: boolean;
  onChange: (index: number, next: TransitionSpec) => void;
  onApplyAll?: (next: TransitionSpec) => void;
  onPreview?: (index: number) => void;
}

interface ClipMetric {
  startX: number;
  width: number;
  outDur: number;
  overlapIn: number;
  overlapOut: number;
}

const EMPTY_TRANSITION: TransitionSpec = { type: 'none', durationSec: 0 };

const TrackPlayhead = memo(function TrackPlayhead({ clips, transitions, timelineZoom }: TrackPlayheadProps) {
  const currentGlobalTime = usePlaybackGlobalTime(clips, transitions);
  const playheadX = getPlayheadLeft(clips, transitions || [], currentGlobalTime, timelineZoom);
  return (
    <div
      className="absolute top-0 bottom-0 left-0 w-0.5 bg-signal pointer-events-none z-30 will-change-transform"
      style={{
        transform: `translate3d(${playheadX}px, 0, 0)`,
        boxShadow: '0 0 10px rgba(34, 211, 238, 0.85), 0 0 4px rgba(22, 136, 255, 0.9)',
      }}
    />
  );
});

function CenterPlayhead() {
  return <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-0.5 bg-white pointer-events-none z-40" aria-hidden="true" />;
}

const ClipSeam = memo(function ClipSeam({
  index,
  value,
  maxDuration,
  canApplyAll,
  onChange,
  onApplyAll,
  onPreview,
}: ClipSeamProps) {
  const handleChange = useCallback((next: TransitionSpec) => onChange(index, next), [index, onChange]);
  const handleApplyAll = useCallback((next: TransitionSpec) => onApplyAll?.(next), [onApplyAll]);
  const handlePreview = useCallback(() => onPreview?.(index), [index, onPreview]);
  return (
    <TransitionPicker
      value={value}
      maxDuration={maxDuration}
      onChange={handleChange}
      onApplyAll={handleApplyAll}
      onPreview={onPreview ? handlePreview : undefined}
      canApplyAll={canApplyAll}
    />
  );
});

const ClipTrack = forwardRef<HTMLDivElement, ClipTrackProps>(function ClipTrack(
  {
    prefs, magneticPoints, onExpand,
    clips,
    audioTrack = [],
    activeClipId,
    selectedTextId,
    selectedImageId = null,
    selectedAudioClipId = null,
    transitions,
    fileById,
    onSelect,
    onSelectText,
    onSelectImage,
    onUpdateImageRange,
    onSelectAudioClip,
    onMoveAudioClip,
    onTrimAudioClip,
    onImportAudio,
    onUpdateTextRange,
    onDelete,
    onDuplicate,
    onTrimClip,
    onReorder,
    onTransitionChange,
    onApplyTransitionToAll,
    onPreviewTransition,
    timelineZoom = 1,
    isPlaying = false,
    mobile = false,
    onAddClip,
    centerPlayhead = false,
    mobileClipSelected,
  },
  forwardedRef
) {
  const centerEnabled = Boolean(mobile && centerPlayhead);
  const videoLocked = prefs.locked.includes('video');
  const audioLocked = prefs.locked.includes('audio');
  const separateLayers = mobile || prefs.modes.video !== 'open';
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const centerPad = centerEnabled ? containerWidth / 2 : 0;
  const [visibleRange, setVisibleRange] = useState({ start: 0, end: clips.length });
  const [incomingClipId, setIncomingClipId] = useState<string | null>(null);
  const incomingIdRef = useRef<string | null>(null);
  const dragAutoScrollRef = useRef<{ rafId: number | null; dir: number; speed: number }>({
    rafId: null,
    dir: 0,
    speed: 0,
  });
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  const stopDragAutoScroll = useCallback(() => {
    if (dragAutoScrollRef.current.rafId) {
      cancelAnimationFrame(dragAutoScrollRef.current.rafId);
      dragAutoScrollRef.current.rafId = null;
    }
    dragAutoScrollRef.current.dir = 0;
    dragAutoScrollRef.current.speed = 0;
  }, []);

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    stopDragAutoScroll();
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = clips.findIndex((c) => c.id === active.id);
    const newIndex = clips.findIndex((c) => c.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(arrayMove(clips, oldIndex, newIndex));
  }, [clips, onReorder, stopDragAutoScroll]);

  const handleDragMove = useCallback((event: DragMoveEvent) => {
    const container = containerRef.current;
    if (!container) return;

    const translated = event.active?.rect?.current?.translated;
    if (!translated) return;

    const pointerX = translated.left + translated.width / 2;
    const rect = container.getBoundingClientRect();
    const EDGE = 60;
    const MAX_SPEED = 14;

    let dir = 0;
    let speed = 0;

    if (pointerX < rect.left + EDGE) {
      dir = -1;
      const dist = rect.left + EDGE - pointerX;
      speed = Math.max(1, MAX_SPEED * (dist / EDGE));
    } else if (pointerX > rect.right - EDGE) {
      dir = 1;
      const dist = pointerX - (rect.right - EDGE);
      speed = Math.max(1, MAX_SPEED * (dist / EDGE));
    }

    dragAutoScrollRef.current.dir = dir;
    dragAutoScrollRef.current.speed = speed;

    if (dir === 0) {
      if (dragAutoScrollRef.current.rafId) {
        cancelAnimationFrame(dragAutoScrollRef.current.rafId);
        dragAutoScrollRef.current.rafId = null;
      }
      return;
    }

    if (dragAutoScrollRef.current.rafId) return;

    const tick = () => {
      const s = dragAutoScrollRef.current;
      const c = containerRef.current;
      if (s.dir === 0 || !c) {
        s.rafId = null;
        return;
      }
      c.scrollLeft += s.dir * s.speed;
      s.rafId = requestAnimationFrame(tick);
    };
    dragAutoScrollRef.current.rafId = requestAnimationFrame(tick);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mobile) return;
    const handler = (e: WheelEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (container.scrollHeight > container.clientHeight + 1 && !e.shiftKey && !e.deltaX) return;
      e.preventDefault();
      container.scrollLeft += e.deltaY + e.deltaX;
    };
    container.addEventListener('wheel', handler, { passive: false });
    return () => container.removeEventListener('wheel', handler);
  }, [clips.length, mobile]);

  const hasActiveTransitions = useMemo(
    () => (transitions || []).some((t) => t && t.type && t.type !== 'none' && (Number(t.durationSec) || 0) > 0),
    [transitions]
  );

  useEffect(() => {
    if (!hasActiveTransitions) {
      if (incomingIdRef.current !== null) {
        incomingIdRef.current = null;
        setIncomingClipId(null);
      }
      return undefined;
    }
    const updateIncoming = () => {
      const clock = getPlaybackClock();
      let nextId: string | null = null;
      if (clock.clipId && clips.length) {
        const time = globalTimeFromClipOffset(clips, transitions || [], clock.clipId, clock.offset);
        const hit = resolvePlayback(clips, transitions || [], time);
        nextId = hit.incoming ? clips[hit.incoming.index]?.id || null : null;
      }
      if (incomingIdRef.current === nextId) return;
      incomingIdRef.current = nextId;
      setIncomingClipId(nextId);
    };
    updateIncoming();
    const unsubscribe = subscribePlaybackClock(updateIncoming);
    return () => { unsubscribe(); };
  }, [hasActiveTransitions, clips, transitions]);

  const hasClips = clips.length > 0;
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    const updateWidth = () => setContainerWidth(container.clientWidth);
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(container);
    return () => ro.disconnect();
  }, [hasClips]);

  useLayoutEffect(() => {
    if (!isPlaying && !centerEnabled) return undefined;
    const container = containerRef.current;
    if (!container || !clips.length) return undefined;
    let expectedScroll = container.scrollLeft;
    let following = true;
    const scrollToPlayhead = () => {
      const clock = getPlaybackClock();
      const time = clock.clipId
        ? globalTimeFromClipOffset(clips, transitions || [], clock.clipId, clock.offset)
        : 0;
      const playheadX = getPlayheadLeft(clips, transitions || [], time, timelineZoom);
      if (centerEnabled) {
        const target = Math.max(0, playheadX);
        if (Math.abs(container.scrollLeft - target) > 0.5) container.scrollLeft = target;
        return;
      }
      const clientWidth = container.clientWidth;
      const buffer = Math.min(80, clientWidth / 4);
      if (Math.abs(container.scrollLeft - expectedScroll) > 0.5) following = false;
      expectedScroll = container.scrollLeft;
      if (!following) {
        const x = playheadX - container.scrollLeft;
        if (x < buffer || x > clientWidth - buffer) return;
        following = true;
      }

      if (playheadX < container.scrollLeft + buffer) {
        container.scrollLeft = Math.max(0, playheadX - buffer);
      } else if (playheadX > container.scrollLeft + clientWidth - buffer) {
        container.scrollLeft = playheadX - clientWidth + buffer;
      }
      expectedScroll = container.scrollLeft;
    };
    scrollToPlayhead();
    const unsubscribe = subscribePlaybackClock(scrollToPlayhead);
    return () => { unsubscribe(); };
  }, [isPlaying, centerEnabled, centerPad, clips, transitions, timelineZoom]);

  const effectivePxPerSec = getEffectivePxPerSec(timelineZoom);

  const clipMetrics = useMemo(() => {
    const list: ClipMetric[] = [];
    const transDurs = resolveTransitionDurations(clips, transitions);
    let cum = 0;
    for (let i = 0; i < clips.length; i += 1) {
      const outDur = clipOutputDuration(clips[i]);
      const width = outDur * effectivePxPerSec;
      const overlapIn = i > 0 ? (transDurs[i - 1] || 0) * effectivePxPerSec : 0;
      const overlapOut = i < clips.length - 1 ? (transDurs[i] || 0) * effectivePxPerSec : 0;
      if (overlapIn > 0) cum -= overlapIn;
      list.push({ startX: cum, width, outDur, overlapIn, overlapOut });
      cum += width;
    }
    return list;
  }, [clips, transitions, effectivePxPerSec, mobile]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateVisibleRange = () => {
      const scrollLeft = container.scrollLeft;
      const clientWidth = container.clientWidth;
      let startIdx = -1;
      let endIdx = clips.length;

      for (let i = 0; i < clipMetrics.length; i += 1) {
        const { startX, width } = clipMetrics[i];
        const metricX = startX + centerPad;
        if (startIdx === -1 && metricX + width > scrollLeft - 240) {
          startIdx = Math.max(0, i - 2);
        }
        if (metricX > scrollLeft + clientWidth + 240) {
          endIdx = Math.min(clips.length, i + 2);
          break;
        }
      }

      if (startIdx === -1) startIdx = 0;
      setVisibleRange((prev) =>
        prev.start === startIdx && prev.end === endIdx
          ? prev
          : { start: startIdx, end: endIdx }
      );
    };

    updateVisibleRange();
    container.addEventListener('scroll', updateVisibleRange);
    return () => container.removeEventListener('scroll', updateVisibleRange);
  }, [clips.length, clipMetrics, centerPad]);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || !forwardedRef) return;
    if (typeof forwardedRef === 'function') {
      forwardedRef(node);
    } else {
      forwardedRef.current = node;
    }
    return () => {
      if (typeof forwardedRef === 'function') {
        forwardedRef(null);
      } else if (forwardedRef) {
        forwardedRef.current = null;
      }
    };
  }, [forwardedRef, hasClips]);

  const sortableItems = useMemo(() => clips.map((c) => c.id), [clips]);
  const folded = (kind: TrackKind) => prefs.modes[kind] === 'folded' && (
    <button type="button" className="sticky left-1 self-start shrink-0 mt-1 px-3 min-h-8 text-xs text-ink-muted bg-editor-surface border border-editor-border rounded-md focus-ring"
      onClick={() => onExpand(kind)} aria-label={'Desplegar pista de ' + TRACK_NAMES[kind]}>
      ▸ {TRACK_NAMES[kind]} {prefs.locked.includes(kind) ? '· bloqueada' : ''}
    </button>
  );

  if (clips.length === 0) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-center">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" className="mx-auto mb-2 text-neutral-600" aria-hidden="true">
            <rect x="2.5" y="6.5" width="19" height="11" rx="2" stroke="currentColor" strokeWidth="1.2" />
            <path d="M6.5 6.5v11M17.5 6.5v11M2.5 10.5h4M2.5 13.5h4M17.5 10.5h4M17.5 13.5h4" stroke="currentColor" strokeWidth="1.2" />
          </svg>
          <p className="text-xs text-neutral-500">La línea de tiempo está vacía</p>
          <p className="text-[10px] text-neutral-600 mt-0.5">Añade un clip desde la biblioteca</p>
        </div>
      </div>
    );
  }

  const startIndex = Math.min(visibleRange.start, Math.max(0, clips.length - 1));
  const endIndex = Math.min(Math.max(startIndex + 1, visibleRange.end), clips.length);
  const visibleClips = clips.slice(startIndex, endIndex);
  const leadingOffsetPx = startIndex > 0 && clipMetrics[startIndex]
    ? Math.max(0, clipMetrics[startIndex].startX)
    : 0;
  const lastMetric = clipMetrics[clipMetrics.length - 1];
  const totalMetricsWidth = lastMetric ? lastMetric.startX + lastMetric.width : 0;
  const lastVisibleMetric = clipMetrics[endIndex - 1];
  const trailingOffsetPx = endIndex < clips.length && lastVisibleMetric
    ? Math.max(0, totalMetricsWidth - (lastVisibleMetric.startX + lastVisibleMetric.width))
    : 0;

  return (
    <div className="h-full relative">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
        onDragCancel={stopDragAutoScroll}
      >
        <SortableContext items={sortableItems} strategy={horizontalListSortingStrategy}>
          <div
            ref={containerRef}
            className={['h-full pb-1.5 pt-1 scrollbar-thin timeline-scroll', mobile
              ? 'overflow-x-hidden overflow-y-auto overscroll-none touch-none'
              : 'flex items-start overflow-auto'].join(' ')}
            style={{
              backgroundImage: 'linear-gradient(rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.02) 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }}
          >
            <div
              className={mobile ? 'relative flex flex-col min-h-full' : 'relative flex flex-col justify-center min-h-full min-w-full pr-12 shrink-0'}
              style={centerEnabled ? {
                width: containerWidth + totalMetricsWidth,
                paddingInline: centerPad,
              } : { width: totalMetricsWidth + 48 }}
            >
              {folded('video')}
              {prefs.modes.video === 'open' && <div className="inline-flex items-center shrink-0">
              {leadingOffsetPx > 0 && (
                <div className="shrink-0" style={{ width: `${leadingOffsetPx}px` }} aria-hidden="true" />
              )}
              {visibleClips.map((clip, idx) => {
                const i = startIndex + idx;
                const metrics = clipMetrics[i];
                const nextClip = clips[i + 1];
                const overlapInPx = metrics?.overlapIn || 0;
                const overlapOutPx = metrics?.overlapOut || 0;
                const width = metrics?.width ?? MIN_CLIP_WIDTH;
                const outDur = metrics?.outDur || 0;
                const seamMaxDur = nextClip
                  ? Math.max(0, Math.min(outDur, clipOutputDuration(nextClip)) - 0.02)
                  : 0;
                return (
                  <div
                    key={clip.id}
                    className="flex items-center shrink-0"
                    style={{ marginLeft: idx > 0 && overlapInPx > 0 ? -overlapInPx : 0 }}
                  >
                    <ClipBlock
                      locked={videoLocked}
                      prefs={prefs}
                      startTime={metrics.startX / effectivePxPerSec}
                      magneticPoints={magneticPoints}
                      clip={clip}
                      index={i}
                      width={width}
                      file={clip.fileId ? fileById[clip.fileId] : undefined}
                      isActive={clip.id === activeClipId || clip.id === incomingClipId}
                      mobile={mobile}
                      mobileSelected={mobileClipSelected && !isPlaying && clip.id === activeClipId}
                      selectedTextId={clip.id === activeClipId ? selectedTextId : null}
                      selectedImageId={clip.id === activeClipId ? selectedImageId : null}
                      canDelete={!videoLocked && clips.length > 1}
                      onSelect={onSelect}
                      onSelectText={onSelectText}
                      onUpdateTextRange={onUpdateTextRange}
                      onSelectImage={onSelectImage}
                      onUpdateImageRange={onUpdateImageRange}
                      onDelete={onDelete}
                      onDuplicate={videoLocked ? undefined : onDuplicate}
                      onTrim={videoLocked ? undefined : onTrimClip}
                      effectivePxPerSec={effectivePxPerSec}
                      overlapLeft={overlapInPx}
                      overlapRight={overlapOutPx}
                    />
                    {nextClip && !videoLocked && (
                      <div
                        className="relative shrink-0 z-[25]"
                        style={{ width: 0 }}
                      >
                        <div
                          className={['absolute -translate-x-1/2', mobile ? '-top-9' : 'top-1/2 -translate-y-1/2'].join(' ')}
                          style={{ left: overlapOutPx > 0 ? -overlapOutPx / 2 : 0 }}
                        >
                          <ClipSeam
                            index={i}
                            value={transitions[i] || EMPTY_TRANSITION}
                            maxDuration={seamMaxDur}
                            onChange={onTransitionChange}
                            onApplyAll={onApplyTransitionToAll}
                            onPreview={onPreviewTransition}
                            canApplyAll={clips.length > 2}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {trailingOffsetPx > 0 && (
                <div className="shrink-0" style={{ width: `${trailingOffsetPx}px` }} aria-hidden="true" />
              )}
              {mobile && !videoLocked && onAddClip && (
                <button
                  type="button"
                  onClick={onAddClip}
                  title="Añadir clip"
                  aria-label="Añadir clip"
                  className="ml-3 mr-1 shrink-0 self-center w-12 h-12 rounded-full bg-white text-black text-[26px] leading-none font-medium inline-flex items-center justify-center shadow-panel hover:bg-neutral-200 transition-colors focus-ring"
                >
                  +
                </button>
              )}
              </div>}

              {folded('text')}
              {folded('image')}
              {separateLayers && (
                <MobileLayerTracks
                  prefs={prefs}
                  clips={clips}
                  transitions={transitions}
                  activeClipId={activeClipId}
                  selectedTextId={selectedTextId}
                  selectedImageId={selectedImageId}
                  onSelectText={onSelectText}
                  onSelectImage={onSelectImage}
                  onUpdateTextRange={mobile ? onUpdateTextRange : undefined}
                  onUpdateImageRange={mobile ? onUpdateImageRange : undefined}
                  pxPerSecond={effectivePxPerSec}
                  first={startIndex}
                  last={endIndex}
                />
              )}

              {folded('audio')}
              {prefs.modes.audio === 'open' && (onSelectAudioClip || audioTrack.length > 0 || onImportAudio) && (
                <AudioTrackLane
                  locked={audioLocked}
                  snapPoints={magneticPoints}
                  audioTrack={audioTrack}
                  fileById={fileById}
                  selectedAudioClipId={selectedAudioClipId}
                  effectivePxPerSec={effectivePxPerSec}
                  totalDuration={getTotalDuration(clips, transitions)}
                  onSelectAudioClip={(id) => onSelectAudioClip?.(id)}
                  onMoveAudioClip={(id, start) => onMoveAudioClip?.(id, start)}
                  onTrimAudioClip={(id, range) => onTrimAudioClip?.(id, range)}
                  onImportAudio={audioLocked ? undefined : onImportAudio}
                  mobile={mobile}
                />
              )}

              {/* Cabezal vertical continuo sobre los clips y la pista de audio */}
              {!centerEnabled && (
                <TrackPlayhead
                  clips={clips}
                  transitions={transitions}
                  timelineZoom={timelineZoom}
                />
              )}
            </div>
          </div>
        </SortableContext>
      </DndContext>
      {centerEnabled && (
        <CenterPlayhead />
      )}
    </div>
  );
});

export default ClipTrack;
