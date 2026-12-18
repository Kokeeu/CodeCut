import { useEffect, useRef, useState, type RefObject } from 'react';
import { arrayMove } from '@dnd-kit/sortable';
import type { TimelineDockProps } from '../components/TimelineDock.tsx';
import { MIN_AUDIO_CLIP_DURATION } from '../lib/audioTracks.ts';
import { nearestTime, trimTimelineAudio } from '../lib/timelineTools.ts';
import { getPlaybackClock } from '../lib/playbackClock.ts';
import { getTrimRange, type TrimEdge } from '../lib/mobileTimeline.ts';
import { getEffectivePxPerSec, pinchZoom } from '../lib/timelineScale.ts';
import { globalTimeFromClipOffset, resolvePlayback } from '../lib/transitions.ts';

interface Point {
  x: number;
  y: number;
}

interface EditPreview {
  label: string;
  marker: number;
  frame?: { url: string; time: number };
  commit: () => void;
}

type Gesture = 'pending' | 'pan' | 'vertical' | 'trim' | 'move' | 'pinch' | 'cancelled';

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function previewTrim(
  item: HTMLElement, edge: TrimEdge, delta: number, track: TimelineDockProps['track'], scale: number,
  scroller: HTMLElement, head: number, fps: number, total: number,
): EditPreview | null {
  const { timelineClip, timelineAudio, owner, layerId, layerKind } = item.dataset;
  const clip = track.clips.find((c) => c.id === (owner ?? timelineClip));
  const audio = timelineAudio ? track.audioTrack?.find((a) => a.id === timelineAudio) : undefined;
  const media = audio ?? clip;
  if (!media) return null;
  const speed = audio ? 1 : clip?.speed || 1;
  const span = (media.sourceEnd ?? 0) - (media.sourceStart ?? 0);
  const layer = layerKind === 'text' ? clip?.texts?.find((t) => t.id === layerId)
    : layerKind === 'image' ? clip?.imageLayers?.find((i) => i.id === layerId) : undefined;
  if (layerId && !layer) return null;
  const start = layer ? layer.startOffset ?? 0 : media.sourceStart ?? 0;
  const end = layer ? layer.endOffset ?? span : media.sourceEnd ?? 0;
  const file = media.fileId ? track.fileById[media.fileId] : null;
  const limit = layer ? span : (file?.duration ?? end) - (audio ? 0 : 0.01);
  const minimum = layer ? 0.1 : audio ? MIN_AUDIO_CLIP_DURATION : Math.max(0.15, 0.1 * speed);
  const rect = item.getBoundingClientRect();
  const viewport = scroller.getBoundingClientRect();
  const origin = ((edge === 'start' ? rect.left : rect.right) - viewport.left - viewport.width / 2 + scroller.scrollLeft) / scale;
  const change = snapDelta(track.magneticPoints, origin, delta, scale, head);
  if (audio) {
    const range = trimTimelineAudio(audio, edge, change, total, limit);
    const marker = edge === 'start' ? rect.left + (range.timelineStart - audio.timelineStart) * scale
      : rect.left + (range.sourceEnd - range.sourceStart) * scale;
    const time = range.timelineStart + (edge === 'end' ? range.sourceEnd - range.sourceStart : 0);
    return {
      label: (edge === 'start' ? 'Inicio ' : 'Fin ') + time.toFixed(2) + ' s · Audio',
      marker,
      commit() {
        if (range.sourceStart !== audio.sourceStart || range.sourceEnd !== audio.sourceEnd) {
          track.onTrimAudioClip?.(audio.id, range);
        }
      },
    };
  }
  const range = getTrimRange(edge, change * speed, start, end, limit, minimum);
  const frameTime = range[edge] + (layer ? media.sourceStart ?? 0 : 0);
  return {
    label: (edge === 'start' ? 'Inicio ' : 'Fin ') + range[edge].toFixed(2) + ' s · Dura ' + ((range.end - range.start) / speed).toFixed(2) + ' s',
    frame: file?.url ? { url: file.url, time: Math.max(0, frameTime - (edge === 'end' ? speed / fps : 0)) } : undefined,
    marker: edge === 'start' ? rect.left + (range.start - start) * scale / speed
      : rect.right + (range.end - end) * scale / speed,
    commit() {
      if (range.start === start && range.end === end) return;
      if (layer && owner) {
        const update = layerKind === 'text' ? track.onUpdateTextRange : track.onUpdateImageRange;
        update?.(owner, layer.id, edge === 'start' ? { startOffset: range.start } : { endOffset: range.end });
      } else {
        track.onTrimClip?.(media.id, { sourceStart: range.start, sourceEnd: range.end });
      }
    },
  };
}

function snapDelta(points: number[], start: number, delta: number, scale: number, head: number) {
  if (!points.length) return delta;
  const candidate = start + delta;
  const radius = Math.min(0.25, 8 / scale);
  const point = nearestTime(points, candidate, radius);
  if (Math.abs(candidate - head) < Math.min(radius, Math.abs(candidate - (point ?? Infinity)))) return head - start;
  return point == null ? delta : point - start;
}

function previewMove(
  item: HTMLElement, x: number, delta: number, props: TimelineDockProps, scroller: HTMLElement, scale: number,
): EditPreview | null {
  const { track, ruler } = props;
  const { timelineClip, timelineAudio } = item.dataset;
  const rect = scroller.getBoundingClientRect();
  if (timelineAudio) {
    const audio = track.audioTrack?.find((a) => a.id === timelineAudio);
    if (!audio) return null;
    const head = scroller.scrollLeft / scale;
    const snapped = snapDelta(track.magneticPoints, audio.timelineStart, delta, scale, head);
    const next = Math.max(0, Math.min(ruler.totalDuration - MIN_AUDIO_CLIP_DURATION, audio.timelineStart + snapped));
    return {
      label: 'Audio · ' + next.toFixed(2) + ' s',
      marker: rect.left + rect.width / 2 + next * scale - scroller.scrollLeft,
      commit: () => track.onMoveAudioClip?.(audio.id, next),
    };
  }
  const from = track.clips.findIndex((c) => c.id === timelineClip);
  const time = (scroller.scrollLeft + x - rect.left - rect.width / 2) / scale;
  const to = resolvePlayback(track.clips, track.transitions, time).index;
  if (from < 0 || to < 0) return null;
  return {
    label: 'Clip ' + (from + 1) + ' → posición ' + (to + 1),
    marker: x,
    commit() {
      if (from !== to) track.onReorder(arrayMove(track.clips, from, to));
    },
  };
}

export default function useMobileTimeline(surface: RefObject<HTMLDivElement>, props: TimelineDockProps) {
  const latest = useRef(props);
  latest.current = props;
  const [preview, setPreview] = useState<Omit<EditPreview, 'commit'> | null>(null);
  const scroller = props.ruler.scrollContainer;
  const mobile = props.variant === 'mobile';

  useEffect(() => {
    const root = surface.current;
    if (!mobile || !root || !scroller) return;
    const pointers = new Map<number, Point>();
    let mode: Gesture = 'pending';
    let origin: Point = { x: 0, y: 0 };
    let startTime = 0;
    let startTop = 0;
    let startZoom = 1;
    let startDistance = 0;
    let startScroll = 0;
    let item: HTMLElement | null = null;
    let edge: TrimEdge | null = null;
    let onRuler = false;
    let blockClick = false;
    let timer = 0;
    let frame = 0;
    let velocity = 0;
    let lastMove = 0;
    let glide = 0;

    function clearPending() {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(glide);
      glide = 0;
      frame = 0;
    }

    function coast(point: Point) {
      const scale = getEffectivePxPerSec(startZoom);
      let time = startTime - (point.x - origin.x) / scale;
      let last = performance.now();
      const tick = (now: number) => {
        const { ruler, track } = latest.current;
        if (track.isPlaying || pointers.size || ruler.timelineZoom !== startZoom) return;
        const elapsed = Math.min(36, now - last);
        last = now;
        velocity *= Math.exp(-elapsed / 140);
        time -= velocity * elapsed / scale;
        const done = time <= 0 || time >= ruler.totalDuration || Math.abs(velocity) < 0.055;
        const snap = done ? nearestTime(track.magneticPoints, time, Math.min(0.2, 7 / scale)) : undefined;
        ruler.onSeek(Math.max(0, Math.min(ruler.totalDuration, snap ?? time)));
        if (!done) glide = requestAnimationFrame(tick);
        else glide = 0;
      };
      glide = requestAnimationFrame(tick);
    }

    function update(final = false) {
      frame = 0;
      const [point, second] = pointers.values();
      if (!point || !scroller || !root) return;
      const { ruler, track, transport } = latest.current;
      if (mode === 'pinch' && second) {
        const zoom = pinchZoom(startZoom, distance(point, second) / startDistance, transport.minimumZoom);
        transport.onTimelineZoomChange?.(zoom);
        return;
      }
      const scale = getEffectivePxPerSec(startZoom);
      const dx = point.x - origin.x;
      if (mode === 'vertical') {
        scroller.scrollTop = startTop + origin.y - point.y;
      } else if (mode === 'pan') {
        const time = startTime - dx / scale;
        const snap = final ? nearestTime(track.magneticPoints, time, Math.min(0.18, 6 / scale)) : undefined;
        ruler.onSeek(Math.min(ruler.totalDuration, Math.max(0, snap ?? time)));
      } else if (mode === 'pending' && onRuler && final) {
        const bounds = root.getBoundingClientRect();
        const time = startTime + (point.x - bounds.left - bounds.width / 2) / scale;
        const snap = nearestTime(track.magneticPoints, time, Math.min(0.25, 8 / scale));
        ruler.onSeek(Math.max(0, Math.min(ruler.totalDuration, snap ?? time)));
      } else if (item && (mode === 'move' || mode === 'trim')) {
        const delta = (dx + scroller.scrollLeft - startScroll) / scale;
        const edit = mode === 'trim' && edge
          ? previewTrim(item, edge, delta, track, scale, scroller, startTime, latest.current.fps, ruler.totalDuration)
          : previewMove(item, point.x, delta, latest.current, scroller, scale);
        if (!edit) return;
        if (final) {
          if (Math.abs(delta * scale) >= 5) edit.commit();
        } else {
          const bounds = root.getBoundingClientRect();
          setPreview({ label: edit.label, marker: edit.marker - bounds.left, frame: edit.frame });
          if (mode === 'move' && Math.abs(dx) >= 6) {
            const outside = point.x < bounds.left + 28 ? point.x - bounds.left - 28
              : Math.max(0, point.x - bounds.right + 28);
            if (outside) {
              const next = Math.max(0, Math.min(ruler.totalDuration, (scroller.scrollLeft + outside / 4) / scale));
              if (Math.abs(next * scale - scroller.scrollLeft) > 0.5) {
                ruler.onSeek(next);
                schedule();
              }
            }
          }
        }
      }
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => update());
    }

    function down(e: PointerEvent) {
      if (e.button !== 0 || !(e.target instanceof Element)) return;
      if (e.isPrimary && pointers.size) cancel();
      const point = { x: e.clientX, y: e.clientY };
      pointers.set(e.pointerId, point);
      clearPending();
      const { ruler, track, onInteract } = latest.current;
      if (pointers.size > 1) {
        // El segundo dedo descarta la edición provisional antes de iniciar el zoom.
        setPreview(null);
        item = null;
        blockClick = true;
        mode = pointers.size === 2 ? 'pinch' : 'cancelled';
        const [a, b] = pointers.values();
        startZoom = ruler.timelineZoom;
        startDistance = Math.max(8, distance(a, b));
        for (const id of pointers.keys()) root?.setPointerCapture(id);
        return;
      }
      onInteract?.();
      blockClick = false;
      mode = 'pending';
      origin = point;
      velocity = 0;
      lastMove = e.timeStamp;
      startTop = scroller?.scrollTop ?? 0;
      startScroll = scroller?.scrollLeft ?? 0;
      startZoom = ruler.timelineZoom;
      const clock = getPlaybackClock();
      startTime = clock.clipId ? globalTimeFromClipOffset(track.clips, track.transitions, clock.clipId, clock.offset) : 0;
      onRuler = Boolean(e.target.closest('[data-mobile-ruler]'));
      item = e.target.closest<HTMLElement>('[data-timeline-clip],[data-timeline-audio],[data-layer-id]');
      const handle = e.target.closest<HTMLElement>('[data-trim]')?.dataset.trim;
      edge = handle === 'start' || handle === 'end' ? handle : null;
      if (edge) blockClick = true;
      if (!edge && (item?.dataset.timelineAudio || (item?.dataset.timelineClip && track.clips.length > 1))) {
        timer = window.setTimeout(() => {
          if (mode !== 'pending' || pointers.size !== 1) return;
          mode = 'move';
          blockClick = true;
          root?.setPointerCapture(e.pointerId);
          schedule();
        }, 460);
      }
    }

    function move(e: PointerEvent) {
      const previous = pointers.get(e.pointerId);
      if (!previous || mode === 'cancelled') return;
      const point = { x: e.clientX, y: e.clientY };
      const elapsed = Math.max(4, e.timeStamp - lastMove);
      velocity = Math.max(-2.4, Math.min(2.4, velocity * 0.4 + 0.6 * (point.x - previous.x) / elapsed));
      lastMove = e.timeStamp;
      pointers.set(e.pointerId, point);
      if (mode === 'pending') {
        if (distance(point, origin) < 6) return;
        window.clearTimeout(timer);
        const vertical = !onRuler && Math.abs(point.y - origin.y) > Math.abs(point.x - origin.x);
        mode = vertical ? 'vertical' : edge ? 'trim' : 'pan';
        blockClick = true;
        root?.setPointerCapture(e.pointerId);
      }
      schedule();
    }

    function end(e: PointerEvent) {
      if (!pointers.has(e.pointerId)) return;
      clearPending();
      if (e.type === 'pointerup') {
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (mode === 'pan' && e.timeStamp - lastMove < 65 && Math.abs(velocity) > 0.45 &&
          Math.abs(e.clientX - origin.x) > 28 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          update();
          coast({ x: e.clientX, y: e.clientY });
        } else if (mode !== 'cancelled') update(true);
      } else {
        blockClick = true;
      }
      pointers.delete(e.pointerId);
      mode = 'cancelled';
      item = null;
      setPreview(null);
    }

    function click(e: MouseEvent) {
      if (!blockClick || e.detail === 0) return;
      e.preventDefault();
      e.stopPropagation();
    }

    function cancel() {
      clearPending();
      pointers.clear();
      mode = 'cancelled';
      blockClick = true;
      item = null;
      setPreview(null);
    }

    function lost(e: PointerEvent) {
      if (e.target === root && pointers.has(e.pointerId)) cancel();
    }

    function preventMenu(e: Event) { e.preventDefault(); }
    function stopGlide() {
      cancelAnimationFrame(glide);
      glide = 0;
    }

    window.addEventListener('pointerdown', stopGlide, true);
    window.addEventListener('keydown', stopGlide, true);
    window.addEventListener('blur', cancel);
    root.addEventListener('lostpointercapture', lost);
    root.addEventListener('pointerdown', down, true);
    root.addEventListener('pointermove', move, true);
    root.addEventListener('pointerup', end, true);
    root.addEventListener('pointercancel', end, true);
    root.addEventListener('click', click, true);
    root.addEventListener('contextmenu', preventMenu);
    return () => {
      clearPending();
      window.removeEventListener('pointerdown', stopGlide, true);
      window.removeEventListener('keydown', stopGlide, true);
      window.removeEventListener('blur', cancel);
      root.removeEventListener('lostpointercapture', lost);
      root.removeEventListener('pointerdown', down, true);
      root.removeEventListener('pointermove', move, true);
      root.removeEventListener('pointerup', end, true);
      root.removeEventListener('pointercancel', end, true);
      root.removeEventListener('click', click, true);
      root.removeEventListener('contextmenu', preventMenu);
    };
  }, [mobile, surface, scroller]);

  return preview;
}
