import { useEffect, useMemo, useRef, useState, memo, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { clipOutputDuration } from '../lib/transitions.ts';
import { sliceWaveformPeaks } from '../lib/waveform.ts';
import { hasCrop, normalizeCrop } from '../lib/crop.ts';
import {
  getCachedTimelineFrame,
  getClipTileSlots,
  requestTimelineFrame,
  type TimelineTileSlot,
} from '../lib/timelineThumbnails.ts';
import type { ClipImageLayer } from '../lib/imageLayers.ts';
import { nearestTime, type TimelinePrefs } from '../lib/timelineTools.ts';
import type { ProjectClip, ProjectText } from '../lib/projectDocument.ts';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

export interface ClipBlockProps {
  locked: boolean;
  prefs: TimelinePrefs;
  startTime: number;
  magneticPoints: number[];
  clip: ProjectClip;
  index: number;
  width: number;
  file?: ProjectMediaFile | null;
  isActive: boolean;
  mobile?: boolean;
  mobileSelected?: boolean;
  selectedTextId?: string | null;
  selectedImageId?: string | null;
  canDelete: boolean;
  onSelect: (clipId: string) => void;
  onSelectText?: (clipId: string, textId: string) => void;
  onUpdateTextRange?: (clipId: string, textId: string, partial: { startOffset?: number; endOffset?: number }) => void;
  onSelectImage?: (clipId: string, imageId: string) => void;
  onUpdateImageRange?: (clipId: string, imageId: string, partial: { startOffset?: number; endOffset?: number }) => void;
  onDelete: (clipId: string) => void;
  onDuplicate?: (clipId: string) => void;
  onTrim?: (clipId: string, range: { sourceStart: number; sourceEnd: number }) => void;
  effectivePxPerSec?: number;
  overlapLeft?: number;
  overlapRight?: number;
}

interface TrimHudState {
  edge: 'left' | 'right';
  value: number;
  duration: number;
}

interface ThumbStore {
  url: string | null;
  map: Record<string, string>;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatPreciseTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.0';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${m}:${s.toString().padStart(2, '0')}.${tenths}`;
}

function TrashIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
      <path d="M2 3h8M4.5 3V2a1 1 0 011-1h1a1 1 0 011 1v1M3 3l.5 7a1 1 0 001 1h3a1 1 0 001-1L9 3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function DuplicateIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
      <rect x="3" y="3" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2 7V3a1 1 0 011-1h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function MuteIcon() {
  return (
    <svg width="9" height="9" viewBox="0 0 12 12" fill="none">
      <path d="M2 4.5h2l2.5-2v7L4 7.5H2v-3zM8.5 4.2l2.5 3.6M11 4.2L8.5 7.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CropIcon() {
  return (
    <svg width="9" height="9" viewBox="0 0 12 12" fill="none">
      <path d="M3.5 1.5v7h7M1.5 3.5h7v7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ClipBlock = memo(function ClipBlock({
  clip,
  index,
  width,
  file,
  isActive,
  selectedTextId,
  selectedImageId,
  canDelete,
  onSelect,
  onSelectText,
  onUpdateTextRange,
  onSelectImage,
  onUpdateImageRange,
  onDelete,
  onDuplicate,
  onTrim,
  effectivePxPerSec = 26,
  overlapLeft = 0,
  overlapRight = 0,
  mobile = false,
  mobileSelected = false,
  locked, prefs, startTime, magneticPoints,
}: ClipBlockProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: clip.id, disabled: mobile || locked });
  const [trimHud, setTrimHud] = useState<TrimHudState | null>(null);
  const justTrimmedRef = useRef(false);

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    width: `${width}px`,
    height: mobile ? 'var(--mobile-clip-height)' : undefined,
    borderWidth: width < 4 ? 0 : undefined,
    opacity: isDragging ? 0.72 : 1,
    zIndex: isDragging ? 30 : isActive ? 10 : undefined,
  };

  const clipSourceStart = Number(clip.sourceStart) || 0;
  const clipSourceEnd = Number(clip.sourceEnd) || 0;
  const sourceDuration = Math.max(0.05, clipSourceEnd - clipSourceStart);
  const outputDuration = clipOutputDuration(clip);
  const speed = Number(clip.speed) || 1;
  const waveform = file?.waveform;
  const fileUrl = file?.url || null;
  const fileDuration = file?.duration || 0;
  const texts = clip.texts || [];
  const imageLayers: ClipImageLayer[] = clip.imageLayers || [];
  const isIntro = clip.templatePhase === 'intro' || clip.videoLayout === 'cover';
  const isOutro = clip.templatePhase === 'outro';
  const isMuted = Boolean(clip.audio?.mute);
  const crop = normalizeCrop(clip.crop);
  const isCropped = hasCrop(crop);

  const tileSlots = useMemo(
    () => getClipTileSlots(width, clipSourceStart, clipSourceEnd),
    [width, clipSourceStart, clipSourceEnd]
  );

  const slotsSignature = useMemo(
    () => tileSlots.map((slot) => slot.key).join(','),
    [tileSlots]
  );

  const [thumbStore, setThumbStore] = useState<ThumbStore>(() => {
    const map: Record<string, string> = {};
    if (fileUrl) {
      for (const slot of tileSlots) {
        const hit = getCachedTimelineFrame(fileUrl, slot.key);
        if (hit) map[slot.key] = hit;
      }
    }
    return { url: fileUrl, map };
  });

  useEffect(() => {
    if (!fileUrl) {
      setThumbStore({ url: null, map: {} });
      return undefined;
    }

    const cachedNow: Record<string, string> = {};
    const missing: TimelineTileSlot[] = [];
    for (const slot of tileSlots) {
      const hit = getCachedTimelineFrame(fileUrl, slot.key);
      if (hit) cachedNow[slot.key] = hit;
      else missing.push(slot);
    }

    const validKeys = new Set(tileSlots.map((slot) => slot.key));
    setThumbStore((prev) => {
      const prevMap = prev.url === fileUrl ? prev.map : {};
      const nextMap: Record<string, string> = {};
      let changed = prev.url !== fileUrl;
      for (const key of Object.keys(prevMap)) {
        if (validKeys.has(key)) nextMap[key] = prevMap[key];
        else changed = true;
      }
      for (const [key, value] of Object.entries(cachedNow)) {
        if (nextMap[key] !== value) {
          nextMap[key] = value;
          changed = true;
        }
      }
      if (!changed) return prev;
      return { url: fileUrl, map: nextMap };
    });

    if (missing.length === 0) return undefined;

    let cancelled = false;
    let cancels: Array<() => void> = [];
    const timer = setTimeout(() => {
      if (cancelled) return;
      cancels = missing.map((slot) => requestTimelineFrame(
        fileUrl,
        slot.timeSec,
        slot.key,
        (key, dataUrl) => {
          if (cancelled || !validKeys.has(key)) return;
          setThumbStore((prev) => {
            const base = prev.url === fileUrl ? prev.map : {};
            if (base[key] === dataUrl) return prev;
            return { url: fileUrl, map: { ...base, [key]: dataUrl } };
          });
        },
        file?.mediaId,
      ));
    }, 80);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      cancels.forEach((cancel) => cancel());
    };
  }, [fileUrl, file?.mediaId, slotsSignature]);

  const tileCropScale = useMemo(() => {
    if (!isCropped) return undefined;
    const visH = Math.max(0.25, 1 - (crop.top + crop.bottom) / 100);
    const visW = Math.max(0.25, 1 - (crop.left + crop.right) / 100);
    const zoom = Math.min(2.5, Math.max(1 / visH, 1 / visW));
    return zoom > 1.02 ? `scale(${zoom.toFixed(3)})` : undefined;
  }, [isCropped, crop.top, crop.bottom, crop.left, crop.right]);

  const slicedWaveform = useMemo(() => {
    if (!waveform) return [];
    const maxBars = Math.max(12, Math.min(160, Math.floor(width / 3.5)));
    return sliceWaveformPeaks(waveform, clipSourceStart, clipSourceEnd, fileDuration, maxBars);
  }, [waveform, clipSourceStart, clipSourceEnd, fileDuration, width]);

  const waveformPath = useMemo(() => {
    if (slicedWaveform.length === 0) return '';
    let d = '';
    for (let i = 0; i < slicedWaveform.length; i += 1) {
      const h = Math.max(8, Math.min(100, (Number(slicedWaveform[i]) || 0) * 100));
      const y = 100 - h;
      d += `M${i + 0.12},${y.toFixed(1)}h0.76v${h.toFixed(1)}h-0.76z`;
    }
    return d;
  }, [slicedWaveform]);

  const trimCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    trimCleanupRef.current?.();
  }, []);

  const startTrimDrag = (edge: 'left' | 'right') => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!onTrim || !fileDuration) return;
    event.stopPropagation();
    event.preventDefault();
    trimCleanupRef.current?.();
    const handle = event.currentTarget;
    handle.setPointerCapture?.(event.pointerId);
    const startX = event.clientX;
    const initStart = Number(clip.sourceStart) || 0;
    const initEnd = Number(clip.sourceEnd) || fileDuration;
    const maxEnd = Math.max(initEnd, fileDuration - 0.01);
    const minSourceSpan = Math.max(0.15, 0.1 * speed);
    justTrimmedRef.current = true;
    let rafId: number | null = null;
    let latestClientX = startX;

    const applyMove = () => {
      const dx = latestClientX - startX;
      const anchor = startTime + (edge === 'left' ? 0 : (initEnd - initStart) / speed);
      const candidate = anchor + dx / effectivePxPerSec;
      const snapped = nearestTime(magneticPoints, candidate, Math.min(0.25, 7 / effectivePxPerSec));
      const deltaSourceSec = ((snapped ?? candidate) - anchor) * speed;
      if (edge === 'left') {
        const nextStart = Math.max(0, Math.min(initEnd - minSourceSpan, initStart + deltaSourceSec));
        onTrim(clip.id, { sourceStart: nextStart, sourceEnd: initEnd });
        setTrimHud({ edge: 'left', value: nextStart, duration: (initEnd - nextStart) / speed });
      } else {
        const nextEnd = Math.max(initStart + minSourceSpan, Math.min(maxEnd, initEnd + deltaSourceSec));
        onTrim(clip.id, { sourceStart: initStart, sourceEnd: nextEnd });
        setTrimHud({ edge: 'right', value: nextEnd, duration: (nextEnd - initStart) / speed });
      }
    };

    const onMove = (moveEvent: PointerEvent) => {
      latestClientX = moveEvent.clientX;
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        applyMove();
      });
    };

    const cleanup = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      trimCleanupRef.current = null;
    };

    const onUp = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
        applyMove();
      }
      cleanup();
      setTrimHud(null);
      setTimeout(() => { justTrimmedRef.current = false; }, 60);
    };

    trimCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startLayerRangeDrag = (
    kind: 'text' | 'image',
    layerId: string,
    rawStart: number | undefined,
    rawEnd: number | null | undefined,
    edge: 'start' | 'end',
  ) => (event: ReactPointerEvent<HTMLSpanElement>) => {
    const updater = kind === 'text' ? onUpdateTextRange : onUpdateImageRange;
    if (!updater || width <= 20) return;
    event.stopPropagation();
    event.preventDefault();
    trimCleanupRef.current?.();
    const handle = event.currentTarget;
    handle.setPointerCapture?.(event.pointerId);
    const startX = event.clientX;
    const initStart = Math.max(0, Number(rawStart) || 0);
    const initEnd = rawEnd == null ? sourceDuration : Math.min(sourceDuration, Math.max(initStart + 0.1, Number(rawEnd)));
    justTrimmedRef.current = true;
    let rafId: number | null = null;
    let latestClientX = startX;

    const applyMove = () => {
      const dx = latestClientX - startX;
      const origin = startTime + (edge === 'start' ? initStart : initEnd) / speed;
      const candidate = origin + dx / effectivePxPerSec;
      const target = nearestTime(magneticPoints, candidate, Math.min(0.18, 6 / effectivePxPerSec));
      const deltaSource = ((target ?? candidate) - origin) * speed;
      if (edge === 'start') {
        const nextStart = Math.max(0, Math.min(initEnd - 0.1, initStart + deltaSource));
        updater(clip.id, layerId, { startOffset: nextStart });
      } else {
        const nextEnd = Math.max(initStart + 0.1, Math.min(sourceDuration, initEnd + deltaSource));
        updater(clip.id, layerId, { endOffset: nextEnd });
      }
    };

    const onMove = (moveEvent: PointerEvent) => {
      latestClientX = moveEvent.clientX;
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        applyMove();
      });
    };

    const cleanup = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      trimCleanupRef.current = null;
    };

    const onUp = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
        applyMove();
      }
      cleanup();
      setTimeout(() => { justTrimmedRef.current = false; }, 60);
    };

    trimCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleClick = () => {
    if (justTrimmedRef.current || locked) return;
    onSelect(clip.id);
  };

  const thumbs = thumbStore.url === fileUrl ? thumbStore.map : {};
  const showDetails = width >= 96;
  const showFileName = width >= 180;
  const showTrimHandles = Boolean(onTrim && fileDuration > 0 && (mobile ? mobileSelected && width >= 72 : width >= 44));
  const leftInset = overlapLeft > 0 ? Math.min(Math.round(overlapLeft) + 6, Math.floor(width * 0.28)) : 6;
  const rightInset = overlapRight > 0 ? Math.min(Math.round(overlapRight) + 6, Math.floor(width * 0.28)) : 6;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(mobile ? { role: 'button', tabIndex: 0 } : { ...attributes, ...listeners })}
      data-timeline-clip={mobile && !locked ? clip.id : undefined}
      aria-disabled={locked}
      aria-label={mobile ? `Clip ${index + 1}, ${file?.name ?? ''}` : undefined}
      aria-pressed={mobile ? mobileSelected : undefined}
      onKeyDown={mobile ? (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleClick();
        }
      } : undefined}
      onClick={handleClick}
      className={[
        'relative h-[88px] rounded-md overflow-hidden cursor-pointer select-none border-2 shrink-0',
        'transition-[border-color,box-shadow] duration-150 group',
        isActive
          ? 'border-accent ring-1 ring-signal/50'
          : 'border-glass-border hover:border-white/30',
        'bg-editor-panel',
      ].join(' ')}
      title={file ? `${file.name} (${formatTime(outputDuration)})` : ''}
    >
      {/* Tira real de fotogramas nítidos del tramo del clip */}
      <div className="absolute inset-0 flex pointer-events-none bg-editor-surface/80">
        {tileSlots.map((slot) => {
          const src = thumbs[slot.key] || null;
          return (
            <div
              key={`${slot.index}-${slot.key}`}
              className="relative flex-1 h-full overflow-hidden border-r border-black/35 last:border-r-0"
            >
              {src ? (
                <img
                  src={src}
                  alt=""
                  draggable={false}
                  className="w-full h-full object-cover"
                  style={tileCropScale ? { transform: tileCropScale } : undefined}
                />
              ) : file?.thumbnail ? (
                <img
                  src={file.thumbnail}
                  alt=""
                  draggable={false}
                  className="w-full h-full object-cover opacity-35"
                  style={tileCropScale ? { transform: tileCropScale } : undefined}
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-glass-panel to-glass-strong" />
              )}
            </div>
          );
        })}
      </div>

      <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/5 to-black/75 pointer-events-none" />
      <div className="absolute inset-0 ring-1 ring-inset ring-white/[0.06] rounded-xl pointer-events-none" />

      {overlapLeft > 2 && (
        <div
          className="absolute top-0 bottom-0 left-0 pointer-events-none z-[4] border-r border-signal/35"
          style={{
            width: overlapLeft,
            backgroundImage: 'repeating-linear-gradient(-45deg, rgba(34,211,238,0.18), rgba(34,211,238,0.18) 4px, rgba(22,136,255,0.08) 4px, rgba(22,136,255,0.08) 8px)',
          }}
        />
      )}
      {overlapRight > 2 && (
        <div
          className="absolute top-0 bottom-0 right-0 pointer-events-none z-[4] border-l border-signal/35"
          style={{
            width: overlapRight,
            backgroundImage: 'repeating-linear-gradient(-45deg, rgba(34,211,238,0.18), rgba(34,211,238,0.18) 4px, rgba(22,136,255,0.08) 4px, rgba(22,136,255,0.08) 8px)',
          }}
        />
      )}

      {/* Banda superior: cabecera limpia */}
      <div
        className="absolute top-0 left-0 right-0 h-6 flex items-center justify-between gap-1 pointer-events-none z-[8]"
        style={{ paddingLeft: `${leftInset}px`, paddingRight: `${rightInset}px` }}
      >
        <div className="flex items-center gap-1 min-w-0">
          <span
            className={[
              'shrink-0 inline-flex items-center px-1.5 h-4 rounded text-[9px] font-mono font-bold border',
              isOutro
                ? 'bg-flare/25 border-flare/50 text-flare-soft'
                : isIntro
                  ? 'bg-signal/25 border-signal/50 text-signal'
                  : isActive
                    ? 'bg-accent/90 border-accent text-white'
                    : 'bg-black/70 border-white/15 text-neutral-100',
            ].join(' ')}
          >
            {isOutro ? 'CTA' : isIntro ? 'INTRO' : `#${index + 1}`}
          </span>
          {showFileName && file?.name && (
            <span className="text-[10px] font-medium text-neutral-100 truncate drop-shadow">
              {file.name.replace(/\.[^.]+$/, '')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {showDetails && imageLayers.length > 0 && (
            <span className="inline-flex items-center gap-0.5 px-1.5 h-4 rounded bg-emerald-500/25 border border-emerald-400/50 text-[9px] font-mono font-semibold text-emerald-200 backdrop-blur-sm" title={`${imageLayers.length} imágenes/stickers`}>
              {imageLayers.length} img
            </span>
          )}
          {showDetails && texts.length > 0 && (
            <span className="inline-flex items-center gap-0.5 px-1.5 h-4 rounded bg-accent/35 border border-accent/50 text-[9px] font-mono font-semibold text-white backdrop-blur-sm">
              <svg width="7" height="7" viewBox="0 0 8 8" fill="none">
                <path d="M1 2h6M4 2v5M2 7h4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
              </svg>
              {texts.length}
            </span>
          )}
          {showDetails && isCropped && (
            <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-signal/20 border border-signal/45 text-signal" title="Bordes recortados">
              <CropIcon />
            </span>
          )}
          {showDetails && isMuted && (
            <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-flare/20 border border-flare/45 text-flare-soft" title="Audio silenciado">
              <MuteIcon />
            </span>
          )}
          <div className={[
            'transition-opacity duration-150 hidden md:flex items-center gap-0.5 pointer-events-none',
            isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100',
          ].join(' ')}>
            {onDuplicate && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onDuplicate(clip.id); }}
                onPointerDown={(e) => e.stopPropagation()}
                className="pointer-events-auto w-5 h-5 rounded bg-black/80 hover:bg-accent text-ink hover:text-white flex items-center justify-center transition-colors border border-white/15 focus-ring"
                title="Duplicar clip"
                aria-label="Duplicar clip"
              >
                <DuplicateIcon />
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onDelete(clip.id); }}
                onPointerDown={(e) => e.stopPropagation()}
                className="pointer-events-auto w-5 h-5 rounded bg-black/80 hover:bg-flare text-ink hover:text-white flex items-center justify-center transition-colors border border-white/15 focus-ring"
                title="Eliminar clip"
                aria-label="Eliminar clip"
              >
                <TrashIcon />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Subcarril escalonado interactivo de rangos de textos e imágenes */}
      {!mobile && (texts.length > 0 || imageLayers.length > 0) && width >= 40 && (() => {
        type LaneItem = {
          kind: 'text' | 'image';
          id: string;
          startOffset?: number;
          endOffset?: number | null;
          label: string;
          canUpdateRange: boolean;
          selected: boolean;
        };
        const items: LaneItem[] = [
          ...texts.filter((t) => !t.hidden && prefs.modes.text === 'open').map((t) => ({
            kind: 'text' as const,
            id: t.id,
            startOffset: t.startOffset,
            endOffset: t.endOffset,
            label: String(t.text || '').replace(/\s+/g, ' ').trim() || 'Texto',
            canUpdateRange: !prefs.locked.includes('text') && Boolean(onUpdateTextRange),
            selected: isActive && t.id === selectedTextId,
          })),
          ...imageLayers.filter((img) => !img.hidden && prefs.modes.image === 'open').map((img) => ({
            kind: 'image' as const,
            id: img.id,
            startOffset: img.startOffset,
            endOffset: img.endOffset,
            label: img.name || 'Imagen',
            canUpdateRange: !prefs.locked.includes('image') && Boolean(onUpdateImageRange),
            selected: isActive && img.id === selectedImageId,
          })),
        ];
        if (items.length === 0) return null;
        const maxLanes = 4;
        const selectedItem = items.find((item) => item.selected) || null;
        const laneItems = selectedItem
          ? [selectedItem, ...items.filter((item) => !(item.id === selectedItem.id && item.kind === selectedItem.kind))].slice(0, maxLanes)
          : items.slice(0, maxLanes);
        return (
          <div className="absolute top-[25px] left-1.5 right-1.5 z-[11]" style={{ height: `${laneItems.length * 8 + 2}px` }}>
            {laneItems.map((item, laneIdx) => {
              const tStart = Math.max(0, Number(item.startOffset) || 0);
              const tEnd = item.endOffset == null ? sourceDuration : Math.min(sourceDuration, Number(item.endOffset));
              const startFrac = Math.max(0, Math.min(1, tStart / sourceDuration));
              const endFrac = Math.max(startFrac, Math.min(1, tEnd / sourceDuration));
              const isSel = item.selected;
              const selectFn = prefs.locked.includes(item.kind) ? undefined : item.kind === 'text' ? onSelectText : onSelectImage;
              return (
                <div
                  key={`${item.kind}-${item.id}`}
                  role="button"
                  tabIndex={0}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    selectFn?.(clip.id, item.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      selectFn?.(clip.id, item.id);
                    }
                  }}
                  title={`${item.label} (${tStart.toFixed(1)}s – ${tEnd.toFixed(1)}s)`}
                  className={[
                    'absolute rounded-full transition-colors cursor-pointer focus-ring',
                    isSel
                      ? 'h-[6px] bg-signal shadow-[0_0_8px_rgba(34,211,238,0.95)] z-20'
                      : item.kind === 'image'
                        ? 'h-[5px] bg-emerald-400/75 hover:bg-signal/85 z-10'
                        : 'h-[5px] bg-accent/70 hover:bg-signal/85 z-10',
                  ].join(' ')}
                  style={{
                    top: `${laneIdx * 8}px`,
                    left: `${startFrac * 100}%`,
                    width: `${Math.max(4, (endFrac - startFrac) * 100)}%`,
                  }}
                >
                  {isSel && item.canUpdateRange && (
                    <>
                      <span
                        onPointerDown={startLayerRangeDrag(item.kind, item.id, item.startOffset, item.endOffset, 'start')}
                        onClick={(e) => e.stopPropagation()}
                        title="Arrastra para mover el inicio"
                        className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-2.5 h-3.5 max-md:w-4 max-md:h-5 rounded-sm bg-white border border-signal cursor-ew-resize touch-none"
                      />
                      <span
                        onPointerDown={startLayerRangeDrag(item.kind, item.id, item.startOffset, item.endOffset, 'end')}
                        onClick={(e) => e.stopPropagation()}
                        title="Arrastra para mover el final"
                        className="absolute -right-1.5 top-1/2 -translate-y-1/2 w-2.5 h-3.5 max-md:w-4 max-md:h-5 rounded-sm bg-white border border-signal cursor-ew-resize touch-none"
                      />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Banda inferior: waveform recortado al tramo real en un solo SVG */}
      {waveformPath && (
        <svg
          viewBox={`0 0 ${slicedWaveform.length} 100`}
          preserveAspectRatio="none"
          className="absolute bottom-0 left-0 right-0 w-full h-8 px-1 pointer-events-none z-[5]"
          style={{ opacity: isMuted ? 0.28 : 0.85 }}
          aria-hidden="true"
        >
          <path
            d={waveformPath}
            fill={isMuted ? 'rgba(148,163,184,0.55)' : isActive ? '#22d3ee' : 'rgba(141,163,194,0.65)'}
          />
        </svg>
      )}

      {/* Metadatos inferiores: duración real y velocidad */}
      <div
        className="absolute bottom-1 left-0 right-0 flex items-center justify-between gap-1 pointer-events-none z-[8]"
        style={{ paddingLeft: `${leftInset}px`, paddingRight: `${rightInset}px` }}
      >
        <span className="inline-flex items-center px-1.5 h-4 rounded bg-black/75 backdrop-blur-sm text-[9px] font-mono text-neutral-100 border border-white/10">
          {formatTime(outputDuration)}
        </span>
        {clip.speed && clip.speed !== 1 && showDetails && (
          <span className="inline-flex items-center px-1.5 h-4 rounded bg-signal/20 border border-signal/45 text-[9px] font-mono font-semibold text-signal backdrop-blur-sm">
            {clip.speed}×
          </span>
        )}
      </div>

      {/* Asas de recorte directo en el timeline */}
      {showTrimHandles && mobile && <>
        <span className="timeline-grip left-0 my-3 rounded-r" data-trim="start" />
        <span className="timeline-grip right-0 my-3 rounded-l" data-trim="end" />
      </>}
      {showTrimHandles && !mobile && (
        <>
          <div
            role="slider"
            aria-label={`Recortar inicio del clip ${index + 1}`}
            aria-valuemin={0}
            aria-valuemax={Number(clip.sourceEnd) || 0}
            aria-valuenow={Number(clip.sourceStart) || 0}
            onPointerDown={startTrimDrag('left')}
            onClick={(e) => e.stopPropagation()}
            title="Arrastra para recortar el inicio del clip"
            className="absolute top-0 bottom-0 left-0 w-2.5 max-md:w-5 cursor-ew-resize touch-none z-[15] flex items-center justify-center group/handle"
          >
            <span
              className={[
                'w-1 h-7 rounded-full transition-all',
                trimHud?.edge === 'left'
                  ? 'bg-signal scale-y-125 shadow-[0_0_8px_rgba(34,211,238,0.9)]'
                  : isActive
                    ? 'bg-white/60 group-hover/handle:bg-signal'
                    : 'bg-white/0 group-hover:bg-white/35 group-hover/handle:bg-signal',
              ].join(' ')}
            />
          </div>
          <div
            role="slider"
            aria-label={`Recortar final del clip ${index + 1}`}
            aria-valuemin={Number(clip.sourceStart) || 0}
            aria-valuemax={fileDuration}
            aria-valuenow={Number(clip.sourceEnd) || 0}
            onPointerDown={startTrimDrag('right')}
            onClick={(e) => e.stopPropagation()}
            title="Arrastra para recortar el final del clip"
            className="absolute top-0 bottom-0 right-0 w-2.5 max-md:w-5 cursor-ew-resize touch-none z-[15] flex items-center justify-center group/handle"
          >
            <span
              className={[
                'w-1 h-7 rounded-full transition-all',
                trimHud?.edge === 'right'
                  ? 'bg-signal scale-y-125 shadow-[0_0_8px_rgba(34,211,238,0.9)]'
                  : isActive
                    ? 'bg-white/60 group-hover/handle:bg-signal'
                    : 'bg-white/0 group-hover:bg-white/35 group-hover/handle:bg-signal',
              ].join(' ')}
            />
          </div>
        </>
      )}

      {trimHud && (
        <div
          className={[
            'absolute top-1/2 -translate-y-1/2 px-2 py-0.5 rounded-md bg-editor-bg/95 border border-signal/60 text-[10px] font-mono text-signal shadow-panel pointer-events-none z-[20] whitespace-nowrap',
            trimHud.edge === 'left' ? 'left-3' : 'right-3',
          ].join(' ')}
        >
          {formatPreciseTime(trimHud.value)} · {trimHud.duration.toFixed(1)}s
        </div>
      )}
    </div>
  );
});

export default ClipBlock;
