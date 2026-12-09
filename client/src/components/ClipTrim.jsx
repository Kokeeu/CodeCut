import { useCallback, useEffect, useRef, useState } from 'react';
import usePlaybackOffset from '../hooks/usePlaybackOffset.js';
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
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00:00.000';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`;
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

const STEP_BUTTON_CLASS = 'w-7 h-7 shrink-0 rounded-lg border border-glass-border bg-glass-panel text-neutral-400 hover:text-neutral-100 hover:bg-white/[0.06] text-[9px] transition-colors focus-ring';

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
        ◀
      </button>
      <input
        type="text"
        inputMode="decimal"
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
        ▶
      </button>
    </div>
  );
}

export default function ClipTrim({ clip, file, onChange, onSeek }) {
  const currentOffset = usePlaybackOffset(clip?.id);
  const trackRef = useRef(null);
  const containerRef = useRef(null);
  const [dragging, setDragging] = useState(null);
  const [trimZoom, setTrimZoom] = useState(1);
  const [scrollLeft, setScrollLeft] = useState(0);
  
  const fileDuration = file?.duration || 0;
  const waveform = file?.waveform;
  const safeDuration = Math.max(0.01, fileDuration || 0.01);
  const maxSourceEnd = fileDuration > 0 ? fileDuration - 0.01 : 1e9;
  
  const startPct = (clip.sourceStart / safeDuration) * 100;
  const endPct = (clip.sourceEnd / safeDuration) * 100;
  const playheadPct = clamp(((clip.sourceStart + currentOffset) / safeDuration) * 100, 0, 100);

  const getTimeFromEvent = useCallback((e) => {
    if (!trackRef.current || !containerRef.current) return 0;
    const trackRect = trackRef.current.getBoundingClientRect();
    const containerRect = containerRef.current.getBoundingClientRect();
    
    // Calcular la posición del click relativa al track completo
    const clickX = e.clientX - trackRect.left;
    const trackWidth = trackRect.width;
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

  const updateFromEvent = useCallback((e) => {
    if (!dragging) return;
    const t = getTimeFromEvent(e);

    if (dragging === 'start') {
      onChange({ sourceStart: clamp(t, 0, clip.sourceEnd - MIN_GAP), sourceEnd: clip.sourceEnd });
    } else if (dragging === 'end') {
      onChange({ sourceStart: clip.sourceStart, sourceEnd: clamp(t, clip.sourceStart + MIN_GAP, maxSourceEnd) });
    } else if (dragging === 'seek') {
      const clamped = clamp(t, clip.sourceStart, clip.sourceEnd);
      onSeek?.(clamped - clip.sourceStart);
    }
  }, [dragging, getTimeFromEvent, clip.sourceStart, clip.sourceEnd, onChange, onSeek, safeDuration]);

  useEffect(() => {
    if (!dragging) return undefined;
    const onMove = (e) => updateFromEvent(e);
    const onUp = () => setDragging(null);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging, updateFromEvent]);

  const onTrackMouseDown = (e) => {
    setDragging('seek');
    const t = getTimeFromEvent(e);
    const clamped = clamp(t, clip.sourceStart, clip.sourceEnd);
    onSeek?.(clamped - clip.sourceStart);
  };

  const handleScroll = (e) => {
    setScrollLeft(e.target.scrollLeft);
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
    const newStart = clip.sourceStart + currentOffset;
    onChange({ sourceStart: clamp(newStart, 0, clip.sourceEnd - MIN_GAP), sourceEnd: clip.sourceEnd });
  };

  const setOutPoint = () => {
    const newEnd = clip.sourceStart + currentOffset;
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
            className="h-7 rounded-lg bg-accent hover:bg-accent-hover text-[10px] text-white font-semibold transition-colors focus-ring"
            title="Marcar el punto actual como inicio"
          >
            Marcar inicio
          </button>
          <button
            type="button"
            onClick={setOutPoint}
            className="h-7 rounded-lg bg-accent hover:bg-accent-hover text-[10px] text-white font-semibold transition-colors focus-ring"
            title="Marcar el punto actual como fin"
          >
            Marcar fin
          </button>
        </div>
        <div className="text-[10px] text-neutral-400 font-mono text-center tabular-nums">
          Duración: {formatTime(Math.max(0, clip.sourceEnd - clip.sourceStart))}
        </div>
      </div>

      <div className="overflow-x-auto" ref={containerRef} onScroll={handleScroll}>
        <div
          ref={trackRef}
          onMouseDown={onTrackMouseDown}
          className="relative h-16 rounded-lg bg-glass-panel cursor-pointer select-none border border-glass-border"
          style={{ width: `${trackWidth}%`, minWidth: '100%' }}
        >
          {waveform && (
            <div className="absolute inset-0 flex items-center gap-px px-1 pointer-events-none opacity-40">
              {waveform.map((peak, i) => (
                <div
                  key={i}
                  className="flex-1 bg-neutral-400 rounded-t"
                  style={{ height: `${Math.max(2, peak * 100)}%` }}
                />
              ))}
            </div>
          )}

          <div
            className="absolute top-0 bottom-0 bg-accent/15 border-x border-accent pointer-events-none"
            style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
          />

          <div
            className="absolute top-0 bottom-0 w-0.5 bg-signal shadow-[0_0_8px_rgba(34,211,238,0.7)] pointer-events-none"
            style={{ left: `${playheadPct}%` }}
          />

          <div
            onMouseDown={(e) => { e.stopPropagation(); setDragging('start'); }}
            className="absolute top-0 bottom-0 w-0.5 -ml-0.5 cursor-ew-resize bg-accent hover:bg-accent-hover hover:w-1 hover:-ml-1 z-10 transition-all"
            style={{ left: `${startPct}%` }}
            title="Inicio del recorte"
          />

          <div
            onMouseDown={(e) => { e.stopPropagation(); setDragging('end'); }}
            className="absolute top-0 bottom-0 w-0.5 -ml-0.5 cursor-ew-resize bg-accent hover:bg-accent-hover hover:w-1 hover:-ml-1 z-10 transition-all"
            style={{ left: `${endPct}%` }}
            title="Fin del recorte"
          />
        </div>
      </div>

      <div className="flex items-center justify-between text-[10px] text-neutral-500 font-mono mt-1">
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
