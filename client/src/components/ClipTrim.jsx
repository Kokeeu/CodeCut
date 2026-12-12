import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import usePlaybackOffset from '../hooks/usePlaybackOffset.js';
import { getPlaybackClock } from '../lib/playbackClock.js';
import RangeSlider from './RangeSlider.jsx';

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.0';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 10);
  return `${m}:${s.toString().padStart(2, '0')}.${ms}`;
}

function formatTimeInput(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const cs = Math.floor((seconds % 1) * 100);
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
}

function parseTimeInput(str) {
  const trimmed = str.trim();
  if (!trimmed) return 0;
  
  const parts = trimmed.split(':');
  
  if (parts.length === 3) {
    const h = parseFloat(parts[0]) || 0;
    const m = parseFloat(parts[1]) || 0;
    const s = parseFloat(parts[2]) || 0;
    return h * 3600 + m * 60 + s;
  } else if (parts.length === 2) {
    const m = parseFloat(parts[0]) || 0;
    const s = parseFloat(parts[1]) || 0;
    return m * 60 + s;
  } else {
    return parseFloat(trimmed) || 0;
  }
}

const MIN_GAP = 0.1;
const FRAME_DURATION = 1 / 30;

const STEP_BUTTON_CLASS = 'w-7 h-7 shrink-0 rounded-lg border border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors focus-ring';

function StepArrow({ direction }) {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path
        d={direction < 0 ? 'M6.5 2L3.5 5l3 3' : 'M3.5 2l3 3-3 3'}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TimecodeField({ label, seconds, onCommit, onStep }) {
  const [draft, setDraft] = useState(null);
  const display = draft ?? formatTimeInput(seconds);

  const commit = () => {
    if (draft === null) return;
    const parsed = parseTimeInput(draft);
    setDraft(null);
    if (Number.isFinite(parsed)) onCommit(parsed);
  };

  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <span className="control-label w-9 shrink-0">{label}</span>
      <button type="button" onClick={() => onStep(-1)} className={STEP_BUTTON_CLASS} title="Retroceder 1 fotograma" aria-label={`${label}: retroceder 1 fotograma`}>
        <StepArrow direction={-1} />
      </button>
      <input
        type="text"
        inputMode="text"
        value={display}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
        className="flex-1 min-w-0 h-7 !px-2 !py-0 !text-[11px] font-mono tabular-nums text-center"
        aria-label={`${label} del recorte`}
      />
      <button type="button" onClick={() => onStep(1)} className={STEP_BUTTON_CLASS} title="Avanzar 1 fotograma" aria-label={`${label}: avanzar 1 fotograma`}>
        <StepArrow direction={1} />
      </button>
    </div>
  );
}

const TrimPlayhead = memo(function TrimPlayhead({ clipId, sourceStart, safeDuration }) {
  const currentOffset = usePlaybackOffset(clipId);
  const playheadPct = clamp(((sourceStart + currentOffset) / safeDuration) * 100, 0, 100);
  return (
    <div
      className="absolute top-0 bottom-0 w-0.5 bg-signal shadow-[0_0_8px_rgba(34,211,238,0.7)] pointer-events-none"
      style={{ left: `${playheadPct}%` }}
    />
  );
});

function buildWaveformPath(peaks) {
  if (!peaks || peaks.length === 0) return '';
  let d = '';
  for (let i = 0; i < peaks.length; i += 1) {
    const h = Math.max(2, Math.min(100, (Number(peaks[i]) || 0) * 100));
    const y = (100 - h) / 2;
    d += `M${i + 0.15},${y.toFixed(1)}h0.7v${h.toFixed(1)}h-0.7z`;
  }
  return d;
}

export default function ClipTrim({ clip, file, onChange, onSeek }) {
  const trackRef = useRef(null);
  const rafRef = useRef(null);
  const pendingClientXRef = useRef(null);
  const [dragging, setDragging] = useState(null);
  const [trimZoom, setTrimZoom] = useState(1);

  const fileDuration = file?.duration || 0;
  const waveform = file?.waveform;
  const safeDuration = Math.max(0.01, fileDuration || 0.01);
  const maxSourceEnd = fileDuration > 0 ? fileDuration - 0.01 : 1e9;

  const startPct = (clip.sourceStart / safeDuration) * 100;
  const endPct = (clip.sourceEnd / safeDuration) * 100;
  const waveformPath = useMemo(() => buildWaveformPath(waveform), [waveform]);

  const getTimeFromClientX = useCallback((clientX) => {
    if (!trackRef.current) return 0;
    const trackRect = trackRef.current.getBoundingClientRect();
    const clickX = clientX - trackRect.left;
    const trackWidth = trackRect.width || 1;
    const pct = clamp(clickX / trackWidth, 0, 1);
    let t = pct * safeDuration;

    const threshold = 0.15;
    if (Math.abs(t - 0) <= threshold) t = 0;
    else if (Math.abs(t - safeDuration) <= threshold) t = safeDuration;
    else {
      const rounded = Math.round(t);
      if (Math.abs(t - rounded) <= threshold && rounded > 0 && rounded < safeDuration) t = rounded;
    }

    return t;
  }, [safeDuration]);

  const updateFromClientX = useCallback((clientX) => {
    if (!dragging) return;
    const t = getTimeFromClientX(clientX);

    if (dragging === 'start') {
      onChange({ sourceStart: clamp(t, 0, clip.sourceEnd - MIN_GAP), sourceEnd: clip.sourceEnd });
    } else if (dragging === 'end') {
      onChange({ sourceStart: clip.sourceStart, sourceEnd: clamp(t, clip.sourceStart + MIN_GAP, maxSourceEnd) });
    } else if (dragging === 'seek') {
      const clamped = clamp(t, clip.sourceStart, clip.sourceEnd);
      onSeek?.(clamped - clip.sourceStart);
    }
  }, [dragging, getTimeFromClientX, clip.sourceStart, clip.sourceEnd, maxSourceEnd, onChange, onSeek]);

  useEffect(() => {
    if (!dragging) return undefined;
    const onMove = (e) => {
      pendingClientXRef.current = e.clientX;
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (pendingClientXRef.current !== null) {
          updateFromClientX(pendingClientXRef.current);
        }
      });
    };
    const onUp = () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
        if (pendingClientXRef.current !== null) updateFromClientX(pendingClientXRef.current);
      }
      pendingClientXRef.current = null;
      setDragging(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragging, updateFromClientX]);

  const onTrackPointerDown = (e) => {
    setDragging('seek');
    const t = getTimeFromClientX(e.clientX);
    const clamped = clamp(t, clip.sourceStart, clip.sourceEnd);
    onSeek?.(clamped - clip.sourceStart);
  };

  const handleTimeInput = (handle, t) => {
    if (handle === 'start') {
      onChange({ sourceStart: clamp(t, 0, clip.sourceEnd - MIN_GAP), sourceEnd: clip.sourceEnd });
    } else {
      onChange({ sourceStart: clip.sourceStart, sourceEnd: clamp(t, clip.sourceStart + MIN_GAP, maxSourceEnd) });
    }
  };

  const adjustFrame = (handle, direction) => {
    const delta = direction * FRAME_DURATION;
    if (handle === 'start') {
      const newStart = clamp(clip.sourceStart + delta, 0, clip.sourceEnd - MIN_GAP);
      onChange({ sourceStart: newStart, sourceEnd: clip.sourceEnd });
    } else {
      const newEnd = clamp(clip.sourceEnd + delta, clip.sourceStart + MIN_GAP, maxSourceEnd);
      onChange({ sourceStart: clip.sourceStart, sourceEnd: newEnd });
    }
  };

  const setInPoint = () => {
    const clock = getPlaybackClock();
    const offset = clock.clipId === clip.id ? clock.offset : 0;
    const newStart = clip.sourceStart + offset;
    if (newStart >= clip.sourceEnd - MIN_GAP) return;
    onChange({ sourceStart: clamp(newStart, 0, clip.sourceEnd - MIN_GAP), sourceEnd: clip.sourceEnd });
    onSeek?.(0);
  };

  const setOutPoint = () => {
    const clock = getPlaybackClock();
    const offset = clock.clipId === clip.id ? clock.offset : 0;
    const newEnd = clip.sourceStart + offset;
    onChange({ sourceStart: clip.sourceStart, sourceEnd: clamp(newEnd, clip.sourceStart + MIN_GAP, maxSourceEnd) });
  };

  const trackWidth = trimZoom * 100;

  return (
    <div className="w-full">
      <div className="flex flex-col gap-2 mb-3">
        <TimecodeField label="Inicio" seconds={clip.sourceStart} onCommit={(t) => handleTimeInput('start', t)} onStep={(direction) => adjustFrame('start', direction)} />
        <TimecodeField label="Fin" seconds={clip.sourceEnd} onCommit={(t) => handleTimeInput('end', t)} onStep={(direction) => adjustFrame('end', direction)} />
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={setInPoint}
            className="h-7 px-2 rounded-lg border border-accent/35 bg-accent/15 hover:bg-accent/25 text-[10px] text-signal font-semibold transition-colors focus-ring inline-flex items-center justify-center gap-1.5"
            title="Marcar el punto actual como inicio (I)"
          >
            <span>Marcar inicio</span>
            <span className="font-mono text-[10px] opacity-75">I</span>
          </button>
          <button
            type="button"
            onClick={setOutPoint}
            className="h-7 px-2 rounded-lg border border-accent/35 bg-accent/15 hover:bg-accent/25 text-[10px] text-signal font-semibold transition-colors focus-ring inline-flex items-center justify-center gap-1.5"
            title="Marcar el punto actual como fin (O)"
          >
            <span>Marcar fin</span>
            <span className="font-mono text-[10px] opacity-75">O</span>
          </button>
        </div>
        <div className="text-[10px] text-ink-muted font-mono text-center tabular-nums">
          Duración: {formatTime(Math.max(0, clip.sourceEnd - clip.sourceStart))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <div
          ref={trackRef}
          onPointerDown={onTrackPointerDown}
          className="relative h-16 rounded-lg bg-glass-panel cursor-pointer select-none touch-none border border-glass-border"
          style={{ width: `${trackWidth}%`, minWidth: '100%' }}
        >
          {waveformPath && (
            <svg
              viewBox={`0 0 ${waveform.length} 100`}
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full px-1 pointer-events-none opacity-45 text-ink-muted"
              aria-hidden="true"
            >
              <path d={waveformPath} fill="currentColor" />
            </svg>
          )}

          <div
            className="absolute top-0 bottom-0 bg-accent/15 border-x border-accent pointer-events-none"
            style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
          />

          <TrimPlayhead clipId={clip?.id} sourceStart={clip.sourceStart} safeDuration={safeDuration} />

          <div
            onPointerDown={(e) => { e.stopPropagation(); setDragging('start'); }}
            className="group/trim absolute top-0 bottom-0 w-3.5 -ml-[7px] cursor-ew-resize z-10 flex items-center justify-center touch-none"
            style={{ left: `${startPct}%` }}
            title="Inicio del recorte"
          >
            <span className="w-0.5 h-full bg-accent group-hover/trim:w-1 group-hover/trim:bg-signal transition-all" />
          </div>

          <div
            onPointerDown={(e) => { e.stopPropagation(); setDragging('end'); }}
            className="group/trim absolute top-0 bottom-0 w-3.5 -ml-[7px] cursor-ew-resize z-10 flex items-center justify-center touch-none"
            style={{ left: `${endPct}%` }}
            title="Fin del recorte"
          >
            <span className="w-0.5 h-full bg-accent group-hover/trim:w-1 group-hover/trim:bg-signal transition-all" />
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between text-[10px] text-ink-muted font-mono mt-1">
        <span>0:00</span>
        <span>{formatTime(safeDuration)}</span>
      </div>

      <div className="flex items-center gap-2 mt-3">
        <span className="control-label shrink-0">Zoom</span>
        <RangeSlider
          min="1"
          max="10"
          step="0.5"
          value={trimZoom}
          onChange={(e) => setTrimZoom(Number(e.target.value))}
          className="flex-1 min-w-0"
          aria-label="Zoom del recorte"
        />
        <span className="control-value">
          {trimZoom.toFixed(1)}×
        </span>
      </div>
    </div>
  );
}
