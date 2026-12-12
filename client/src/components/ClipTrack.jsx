import { forwardRef, memo, useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import ClipBlock from './ClipBlock.jsx';
import TransitionPicker from './TransitionPicker.jsx';
import {
  getEffectivePxPerSec,
  getPlayheadLeft,
  MIN_CLIP_WIDTH,
} from '../lib/timelineScale.js';
import { clipOutputDuration, globalTimeFromClipOffset, resolvePlayback, resolveTransitionDurations } from '../lib/transitions.js';
import { getPlaybackClock, subscribePlaybackClock } from '../lib/playbackClock.js';
import usePlaybackGlobalTime from '../hooks/usePlaybackGlobalTime.js';

const EMPTY_TRANSITION = { type: 'none', durationSec: 0 };

const TrackPlayhead = memo(function TrackPlayhead({ clips, transitions, timelineZoom }) {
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

const ClipSeam = memo(function ClipSeam({
  index,
  value,
  maxDuration,
  canApplyAll,
  onChange,
  onApplyAll,
  onPreview,
}) {
  const handleChange = useCallback((next) => onChange(index, next), [index, onChange]);
  const handleApplyAll = useCallback((next) => onApplyAll?.(next), [onApplyAll]);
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

const ClipTrack = forwardRef(function ClipTrack(
  {
    clips,
    activeClipId,
    selectedTextId,
    transitions,
    fileById,
    onSelect,
    onSelectText,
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
  },
  forwardedRef
) {
  const containerRef = useRef(null);
  const [visibleRange, setVisibleRange] = useState({ start: 0, end: clips.length });
  const [incomingClipId, setIncomingClipId] = useState(null);
  const incomingIdRef = useRef(null);
  const dragAutoScrollRef = useRef({ rafId: null, dir: 0, speed: 0 });
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  const stopDragAutoScroll = useCallback(() => {
    if (dragAutoScrollRef.current.rafId) {
      cancelAnimationFrame(dragAutoScrollRef.current.rafId);
      dragAutoScrollRef.current.rafId = null;
    }
    dragAutoScrollRef.current.dir = 0;
    dragAutoScrollRef.current.speed = 0;
  }, []);

  const handleDragEnd = useCallback((event) => {
    stopDragAutoScroll();
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = clips.findIndex((c) => c.id === active.id);
    const newIndex = clips.findIndex((c) => c.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(arrayMove(clips, oldIndex, newIndex));
  }, [clips, onReorder, stopDragAutoScroll]);

  const handleDragMove = useCallback((event) => {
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
    if (!container) return;
    const handler = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      container.scrollLeft += e.deltaY + e.deltaX;
    };
    container.addEventListener('wheel', handler, { passive: false });
    return () => container.removeEventListener('wheel', handler);
  }, [clips.length]);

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
      let nextId = null;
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
    return subscribePlaybackClock(updateIncoming);
  }, [hasActiveTransitions, clips, transitions]);

  useEffect(() => {
    if (!isPlaying) return undefined;
    const container = containerRef.current;
    if (!container || !clips.length) return undefined;
    const scrollToPlayhead = () => {
      const clock = getPlaybackClock();
      const time = clock.clipId
        ? globalTimeFromClipOffset(clips, transitions || [], clock.clipId, clock.offset)
        : 0;
      const playheadX = getPlayheadLeft(clips, transitions || [], time, timelineZoom);
      const clientWidth = container.clientWidth;
      const buffer = 80;

      if (playheadX < container.scrollLeft + buffer) {
        container.scrollLeft = Math.max(0, playheadX - buffer);
      } else if (playheadX > container.scrollLeft + clientWidth - buffer) {
        container.scrollLeft = playheadX - clientWidth + buffer;
      }
    };
    scrollToPlayhead();
    return subscribePlaybackClock(scrollToPlayhead);
  }, [isPlaying, clips, transitions, timelineZoom]);

  const effectivePxPerSec = getEffectivePxPerSec(timelineZoom);

  const clipMetrics = useMemo(() => {
    const list = [];
    const transDurs = resolveTransitionDurations(clips, transitions);
    let cum = 0;
    for (let i = 0; i < clips.length; i += 1) {
      const outDur = clipOutputDuration(clips[i]);
      const width = Math.max(MIN_CLIP_WIDTH, outDur * effectivePxPerSec);
      const overlapIn = i > 0 ? (transDurs[i - 1] || 0) * effectivePxPerSec : 0;
      const overlapOut = i < clips.length - 1 ? (transDurs[i] || 0) * effectivePxPerSec : 0;
      if (overlapIn > 0) cum -= overlapIn;
      list.push({ startX: cum, width, outDur, overlapIn, overlapOut });
      cum += width;
    }
    return list;
  }, [clips, transitions, effectivePxPerSec]);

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
        if (startIdx === -1 && startX + width > scrollLeft - 240) {
          startIdx = Math.max(0, i - 2);
        }
        if (startX > scrollLeft + clientWidth + 240) {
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
  }, [clips.length, clipMetrics]);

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
  }, [forwardedRef]);

  const sortableItems = useMemo(() => clips.map((c) => c.id), [clips]);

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
    <div className="h-full">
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
            className="h-full flex items-center overflow-x-auto pb-1.5 pt-1 scrollbar-thin timeline-scroll"
            style={{
              backgroundImage: 'linear-gradient(rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.02) 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }}
          >
            <div className="relative inline-flex items-center min-w-full pr-12">
              {leadingOffsetPx > 0 && (
                <div className="shrink-0" style={{ width: `${leadingOffsetPx}px` }} aria-hidden="true" />
              )}
              {visibleClips.map((clip, idx) => {
                const i = startIndex + idx;
                const metrics = clipMetrics[i];
                const nextClip = clips[i + 1];
                const overlapInPx = metrics?.overlapIn || 0;
                const overlapOutPx = metrics?.overlapOut || 0;
                const width = metrics?.width || MIN_CLIP_WIDTH;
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
                      clip={clip}
                      index={i}
                      width={width}
                      file={fileById[clip.fileId]}
                      isActive={clip.id === activeClipId || clip.id === incomingClipId}
                      selectedTextId={clip.id === activeClipId ? selectedTextId : null}
                      canDelete={clips.length > 1}
                      onSelect={onSelect}
                      onSelectText={onSelectText}
                      onUpdateTextRange={onUpdateTextRange}
                      onDelete={onDelete}
                      onDuplicate={onDuplicate}
                      onTrim={onTrimClip}
                      effectivePxPerSec={effectivePxPerSec}
                      overlapLeft={overlapInPx}
                      overlapRight={overlapOutPx}
                    />
                    {nextClip && (
                      <div
                        className="relative shrink-0 z-[25]"
                        style={{ width: 0 }}
                      >
                        <div
                          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2"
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

              {/* Cabezal vertical continuo sobre los clips */}
              <TrackPlayhead
                clips={clips}
                transitions={transitions}
                timelineZoom={timelineZoom}
              />
            </div>
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
});

export default ClipTrack;
