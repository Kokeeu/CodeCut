import { useEffect, useMemo, useRef, useState, memo } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { clipOutputDuration } from '../lib/transitions.js';
import { sliceWaveformPeaks } from '../lib/waveform.js';
import { hasCrop, normalizeCrop } from '../lib/crop.js';
import {
  getCachedTimelineFrame,
  getClipTileSlots,
  requestTimelineFrame,
} from '../lib/timelineThumbnails.js';

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatPreciseTime(seconds) {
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
  canDelete,
  onSelect,
  onDelete,
  onDuplicate,
  onTrim,
  effectivePxPerSec = 26,
  overlapLeft = 0,
  overlapRight = 0,
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: clip.id });
  const [trimHud, setTrimHud] = useState(null);
  const justTrimmedRef = useRef(false);

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    width: `${width}px`,
    opacity: isDragging ? 0.72 : 1,
    zIndex: isDragging ? 30 : isActive ? 10 : undefined,
  };

  const sourceDuration = Math.max(0.05, (Number(clip.sourceEnd) || 0) - (Number(clip.sourceStart) || 0));
  const outputDuration = clipOutputDuration(clip);
  const speed = Number(clip.speed) || 1;
  const waveform = file?.waveform;
  const fileUrl = file?.url || null;
  const fileDuration = file?.duration || 0;
  const texts = clip.texts || [];
  const isIntro = clip.templatePhase === 'intro' || clip.videoLayout === 'cover';
  const isMuted = Boolean(clip.audio?.mute);
  const crop = normalizeCrop(clip.crop);
  const isCropped = hasCrop(crop);

  const tileSlots = useMemo(
    () => getClipTileSlots(width, clip.sourceStart, clip.sourceEnd),
    [width, clip.sourceStart, clip.sourceEnd]
  );

  const slotsSignature = useMemo(
    () => tileSlots.map((slot) => slot.key).join(','),
    [tileSlots]
  );

  const [thumbStore, setThumbStore] = useState(() => {
    const map = {};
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

    const cachedNow = {};
    const missing = [];
    for (const slot of tileSlots) {
      const hit = getCachedTimelineFrame(fileUrl, slot.key);
      if (hit) cachedNow[slot.key] = hit;
      else missing.push(slot);
    }

    setThumbStore((prev) => {
      const base = prev.url === fileUrl ? prev.map : {};
      if (Object.keys(cachedNow).length === 0 && prev.url === fileUrl) return prev;
      return { url: fileUrl, map: { ...base, ...cachedNow } };
    });

    if (missing.length === 0) return undefined;

    let cancelled = false;
    let cancels = [];
    const timer = setTimeout(() => {
      if (cancelled) return;
      cancels = missing.map((slot) => requestTimelineFrame(
        fileUrl,
        slot.timeSec,
        slot.key,
        (key, dataUrl) => {
          if (cancelled) return;
          setThumbStore((prev) => {
            const base = prev.url === fileUrl ? prev.map : {};
            if (base[key] === dataUrl) return prev;
            return { url: fileUrl, map: { ...base, [key]: dataUrl } };
          });
        }
      ));
    }, 80);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      cancels.forEach((cancel) => cancel());
    };
  }, [fileUrl, slotsSignature, tileSlots]);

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
    return sliceWaveformPeaks(waveform, clip.sourceStart, clip.sourceEnd, fileDuration, maxBars);
  }, [waveform, clip.sourceStart, clip.sourceEnd, fileDuration, width]);

  const startTrimDrag = (edge) => (event) => {
    if (!onTrim || !fileDuration) return;
    event.stopPropagation();
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture?.(event.pointerId);
    const startX = event.clientX;
    const initStart = Number(clip.sourceStart) || 0;
    const initEnd = Number(clip.sourceEnd) || fileDuration;
    const maxEnd = Math.max(initEnd, fileDuration - 0.01);
    const minSourceSpan = Math.max(0.15, 0.1 * speed);
    justTrimmedRef.current = true;

    const onMove = (moveEvent) => {
      const dx = moveEvent.clientX - startX;
      const deltaSourceSec = (dx / Math.max(1, effectivePxPerSec)) * speed;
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

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setTrimHud(null);
      setTimeout(() => { justTrimmedRef.current = false; }, 60);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleClick = () => {
    if (justTrimmedRef.current) return;
    onSelect(clip.id);
  };

  const thumbs = thumbStore.url === fileUrl ? thumbStore.map : {};
  const showDetails = width >= 96;
  const showFileName = width >= 180;
  const showTrimHandles = Boolean(onTrim && fileDuration > 0 && width >= 44);
  const leftInset = overlapLeft > 0 ? Math.min(Math.round(overlapLeft) + 6, Math.floor(width * 0.28)) : 6;
  const rightInset = overlapRight > 0 ? Math.min(Math.round(overlapRight) + 6, Math.floor(width * 0.28)) : 6;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={handleClick}
      className={[
        'relative h-[88px] max-md:h-[76px] rounded-xl overflow-hidden cursor-pointer select-none border-2 shrink-0',
        'transition-[border-color,box-shadow] duration-150 group',
        isActive
          ? 'border-accent shadow-glow-accent ring-1 ring-accent/35'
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
              isIntro
                ? 'bg-signal/25 border-signal/50 text-signal'
                : isActive
                  ? 'bg-accent/90 border-accent text-white'
                  : 'bg-black/70 border-white/15 text-neutral-100',
            ].join(' ')}
          >
            {isIntro ? 'INTRO' : `#${index + 1}`}
          </span>
          {showFileName && file?.name && (
            <span className="text-[10px] font-medium text-neutral-100 truncate drop-shadow">
              {file.name.replace(/\.[^.]+$/, '')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {showDetails && texts.length > 0 && (
            <span className="inline-flex items-center gap-0.5 px-1.5 h-4 rounded bg-accent/35 border border-accent/50 text-[9px] font-mono font-semibold text-white backdrop-blur-sm">
              <svg width="7" height="7" viewBox="0 0 8 8" fill="none">
                <path d="M1 2h6M4 2v5M2 7h4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
              </svg>
              {texts.length}
            </span>
          )}
          {showDetails && isCropped && (
            <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-emerald-500/30 border border-emerald-400/50 text-emerald-200" title="Bordes recortados">
              <CropIcon />
            </span>
          )}
          {showDetails && isMuted && (
            <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-red-500/30 border border-red-400/50 text-red-200" title="Audio silenciado">
              <MuteIcon />
            </span>
          )}
          <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150 flex items-center gap-0.5 pointer-events-none">
            {onDuplicate && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onDuplicate(clip.id); }}
                onPointerDown={(e) => e.stopPropagation()}
                className="pointer-events-auto w-5 h-5 rounded bg-black/80 hover:bg-accent text-neutral-200 hover:text-white flex items-center justify-center transition-colors border border-white/15 focus-ring"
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
                className="pointer-events-auto w-5 h-5 rounded bg-black/80 hover:bg-red-500 text-neutral-200 hover:text-white flex items-center justify-center transition-colors border border-white/15 focus-ring"
                title="Eliminar clip"
                aria-label="Eliminar clip"
              >
                <TrashIcon />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Mini-carril sutil de rangos de texto */}
      {texts.length > 0 && width >= 40 && (
        <div className="absolute top-[23px] left-1 right-1 h-1 pointer-events-none z-[7]">
          {texts.slice(0, 6).map((text) => {
            const startFrac = Math.max(0, Math.min(1, (Number(text.startOffset) || 0) / sourceDuration));
            const endFrac = Math.max(startFrac, Math.min(1, (text.endOffset == null ? sourceDuration : Number(text.endOffset)) / sourceDuration));
            const isSel = text.id === selectedTextId && isActive;
            return (
              <div
                key={text.id}
                className={[
                  'absolute top-0 h-[2.5px] rounded-full',
                  isSel ? 'bg-signal shadow-[0_0_6px_rgba(34,211,238,0.9)] z-10' : 'bg-accent/55',
                ].join(' ')}
                style={{
                  left: `${startFrac * 100}%`,
                  width: `${Math.max(2, (endFrac - startFrac) * 100)}%`,
                }}
              />
            );
          })}
        </div>
      )}

      {/* Banda inferior: waveform recortado al tramo real */}
      {slicedWaveform.length > 0 && (
        <div className="absolute bottom-0 left-0 right-0 h-8 flex items-end gap-px px-1 pointer-events-none z-[5]">
          {slicedWaveform.map((peak, i) => (
            <div
              key={i}
              className="flex-1 rounded-t-[1px]"
              style={{
                height: `${Math.max(8, peak * 100)}%`,
                opacity: isMuted ? 0.28 : 0.85,
                background: isMuted
                  ? 'rgba(148,163,184,0.45)'
                  : isActive
                    ? 'linear-gradient(to top, rgba(22,136,255,0.72), rgba(34,211,238,0.92))'
                    : 'linear-gradient(to top, rgba(148,163,184,0.45), rgba(226,232,240,0.7))',
              }}
            />
          ))}
        </div>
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
          <span className="inline-flex items-center px-1.5 h-4 rounded bg-amber-400/20 border border-amber-400/45 text-[9px] font-mono font-semibold text-amber-200 backdrop-blur-sm">
            {clip.speed}×
          </span>
        )}
      </div>

      {/* Asas de recorte directo en el timeline */}
      {showTrimHandles && (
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
            className="absolute top-0 bottom-0 left-0 w-2.5 cursor-ew-resize z-[15] flex items-center justify-center group/handle"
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
            className="absolute top-0 bottom-0 right-0 w-2.5 cursor-ew-resize z-[15] flex items-center justify-center group/handle"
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
