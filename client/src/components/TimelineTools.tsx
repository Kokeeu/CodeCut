import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from '../hooks/useDialogFocus.ts';
import { backend } from '../lib/backend/index.ts';
import { getPlaybackClock } from '../lib/playbackClock.ts';
import { getEffectivePxPerSec } from '../lib/timelineScale.ts';
import { getTrimRange } from '../lib/mobileTimeline.ts';
import { clipSelectSourceOffset, getClipStarts, globalTimeFromClipOffset } from '../lib/transitions.ts';
import { detectRhythm, MAX_MARKS, nearestTime, sortedTimes, TRACK_KINDS, TRACK_NAMES,
  type TrackMode, type RhythmSource } from '../lib/timelineTools.ts';
import type { TimelineDockProps } from './TimelineDock.tsx';

function playhead({ track }: TimelineDockProps) {
  const clock = getPlaybackClock();
  return globalTimeFromClipOffset(track.clips, track.transitions, clock.clipId ?? undefined, clock.offset);
}

export function toggleMark(props: TimelineDockProps) {
  const time = playhead(props);
  props.updatePrefs(p => {
    const existing = nearestTime(p.marks, time, 0.5 / props.fps);
    if (existing !== undefined) return { ...p, marks: p.marks.filter(t => t !== existing) };
    return p.marks.length >= MAX_MARKS ? p : { ...p, marks: sortedTimes([...p.marks, time]) };
  });
}

const button = 'min-h-11 rounded-lg px-2 text-xs font-semibold text-ink bg-editor-hover border border-editor-border focus-ring disabled:opacity-40';
const active = 'min-h-11 rounded-lg px-2 text-xs font-semibold bg-accent/15 text-signal border border-accent/50 focus-ring';
const presets = { all: 'Ver todo', clip: 'Ver clip', precision: 'Precisión' } as const;

function FineTrim({ dock }: { dock: TimelineDockProps }) {
  const { track, prefs, fps } = dock;
  const clip = track.clips.find(c => c.id === track.activeClipId);
  const file = clip?.fileId ? track.fileById[clip.fileId] : null;
  if (!clip || !file?.duration || !track.onTrimClip || prefs.locked.includes('video')) return null;
  const start = clip.sourceStart ?? 0;
  const end = clip.sourceEnd ?? file.duration;
  const step = (clip.speed || 1) / fps;
  return (
    <details className="rounded-lg border border-editor-border px-3">
      <summary className="cursor-pointer py-3 text-xs text-ink font-semibold">Ajustar corte · 1 fotograma · {fps} fps</summary>
      {(['start', 'end'] as const).map(edge => {
        const label = edge === 'start' ? 'Inicio' : 'Fin';
        return (
          <div key={edge} className="flex items-center gap-2 pb-2 text-xs">
            <span className="flex-1">{label} <span className="font-mono text-signal">{(edge === 'start' ? start : end).toFixed(3)} s</span></span>
            {[-1, 1].map(direction => {
              const range = getTrimRange(edge, direction * step, start, end, file.duration - 0.01, 0.1);
              return (
                <button key={direction} type="button" className={button + ' w-12'} aria-label={label + (direction < 0 ? ' un fotograma antes' : ' un fotograma después')}
                  disabled={Math.abs(range[edge] - (edge === 'start' ? start : end)) < step - 0.00001}
                  onClick={() => track.onTrimClip?.(clip.id, { sourceStart: range.start, sourceEnd: range.end })}>
                  {direction < 0 ? '−1' : '+1'}
                </button>
              );
            })}
          </div>
        );
      })}
    </details>
  );
}

export default function TimelineTools({ dock, close }: { dock: TimelineDockProps; close: () => void }) {
  const { prefs, updatePrefs, track, ruler, onZoomPreset } = dock;
  const { clips, transitions, fileById, audioTrack = [] } = track;
  const modal = useDialogFocus(true, close);
  const [sourceId, setSourceId] = useState(track.selectedAudioClipId ?? audioTrack[0]?.id ?? '');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const time = playhead(dock);
  const marks = ruler.markers ?? [];
  const before = [...marks].reverse().find(t => t < time - 0.01);
  const after = marks.find(t => t > time + 0.01);
  const current = nearestTime(marks, time, 0.5 / dock.fps);
  const audio = audioTrack.find(a => a.id === sourceId);
  const index = clips.findIndex(c => c.id === track.activeClipId);
  const clip = clips[index];
  const fileId = audio?.fileId ?? clip?.fileId;
  const file = fileId ? fileById[fileId] : null;
  const seek = (t?: number) => {
    if (t == null) return;
    ruler.onSeek(t);
    if (dock.variant !== 'mobile' && ruler.scrollContainer) {
      ruler.scrollContainer.scrollLeft = t * getEffectivePxPerSec(ruler.timelineZoom) - ruler.scrollContainer.clientWidth / 2;
    }
    close();
  };
  const analyze = useCallback(async () => {
    if (!file?.duration || (!audio && !clip) || busy) return;
    setBusy(true);
    setStatus('Analizando los cambios de intensidad…');
    try {
      const count = Math.min(90000, Math.max(64, Math.ceil(file.duration * 50)));
      const waveform = file.mediaId ? await backend.media.extractNativeWaveform(file.mediaId, count) : null;
      const peaks = waveform?.length ? waveform : file.waveform;
      if (!peaks?.length || peaks.length / file.duration < 5) {
        setStatus('Faltan datos de audio para detectar golpes. Puedes añadir marcas a mano.');
        return;
      }
      const source: RhythmSource = audio
        ? { start: audio.sourceStart, end: audio.sourceEnd, position: audio.timelineStart, speed: 1, loop: audio.loopEnabled }
        : { start: clip.sourceStart ?? 0, end: clip.sourceEnd ?? file.duration, position: getClipStarts(clips, transitions)[index],
            speed: clip.speed || 1, loop: false };
      const beats = detectRhythm(peaks, file.duration, source, ruler.totalDuration);
      if (!mounted.current) return;
      if (beats.length) updatePrefs(p => ({ ...p, beats }));
      setStatus(beats.length ? 'Se marcaron ' + beats.length + ' golpes estimados.' : 'No encontré golpes claros en este fragmento.');
    } catch {
      setStatus('No se pudo analizar el audio. Prueba con otra pista.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, [file, audio, clip, busy, clips, transitions, index, ruler.totalDuration, updatePrefs]);

  return createPortal(
    <div className="fixed inset-0 z-[190] flex items-end md:items-center justify-center bg-black/70" data-modal-open="true"
      onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div ref={modal} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Pistas y ritmo"
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain bg-editor-panel text-ink rounded-t-2xl md:rounded-2xl border border-editor-border outline-none safe-area-bottom">
        <div className="sticky top-0 z-10 flex items-center justify-between px-4 py-2 bg-editor-panel border-b border-editor-border">
          <h2 className="font-mono text-sm font-semibold">// PISTAS Y RITMO</h2>
          <button type="button" className="min-h-11 px-3 text-sm font-semibold text-signal focus-ring" onClick={close}>Listo</button>
        </div>
        <div className="p-4 space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {(['all', 'clip', 'precision'] as const).map(mode => (
              <button type="button" key={mode} className={button} onClick={() => { onZoomPreset(mode); close(); }}>{presets[mode]}</button>
            ))}
          </div>
          <label className="block text-xs text-ink-muted">Ir a un clip
            <select value="" className={button + ' mt-1 block w-full'} onChange={e => {
              const index = Number(e.target.value);
              const target = clips[index];
              if (!target) return;
              if (!prefs.locked.includes('video')) track.onSelect(target.id);
              const midpoint = ((target.sourceEnd ?? 0) - (target.sourceStart ?? 0)) / 2;
              const offset = Math.max(midpoint, clipSelectSourceOffset(clips, transitions, index));
              seek(getClipStarts(clips, transitions)[index] + offset / (target.speed || 1));
            }}>
              <option value="" disabled>Selecciona entre {clips.length} clips</option>
              {clips.map((c, i) => <option key={c.id} value={i}>{i + 1} · {(c.fileId && fileById[c.fileId]?.name) || 'Video'}</option>)}
            </select>
          </label>
          <FineTrim dock={dock} />
          <button type="button" className={['w-full flex items-center justify-between', prefs.magnet ? active : button].join(' ')}
            aria-pressed={prefs.magnet} onClick={() => updatePrefs(p => ({ ...p, magnet: !p.magnet }))}>
            Ajuste magnético <span>{prefs.magnet ? 'Activado' : 'Desactivado'}</span>
          </button>
          <section className="space-y-2">
            <h3 className="panel-label">Pistas</h3>
            {TRACK_KINDS.map(kind => {
              const locked = prefs.locked.includes(kind);
              return (
                <div key={kind} className="grid grid-cols-[1fr_1.3fr_1.25fr] gap-2 items-center text-xs">
                  <span>{TRACK_NAMES[kind]}</span>
                  <select className={button + ' min-w-0'} value={prefs.modes[kind]} aria-label={'Vista de ' + TRACK_NAMES[kind]}
                    onChange={e => {
                      const mode = e.target.value as TrackMode;
                      updatePrefs(p => ({ ...p, modes: { ...p.modes, [kind]: mode } }));
                    }}>
                    <option value="open">Visible</option>
                    <option value="folded">Plegada</option>
                    <option value="hidden">Oculta</option>
                  </select>
                  <button type="button" aria-pressed={locked} aria-label={'Bloquear pista de ' + TRACK_NAMES[kind]}
                    className={locked ? active : button} onClick={() => updatePrefs(p => ({ ...p,
                      locked: locked ? p.locked.filter(k => k !== kind) : [...p.locked, kind],
                    }))}>{locked ? 'Bloqueada' : 'Bloquear'}</button>
                </div>
              );
            })}
            <p className="text-xs text-ink-muted">La vista y el bloqueo se aplican a la línea de tiempo. El inspector y la exportación conservan su contenido.</p>
          </section>
          <section className="space-y-2">
            <h3 className="panel-label">Marcadores · {marks.length}</h3>
            <div className="grid grid-cols-3 gap-2">
              <button type="button" className={button} disabled={before == null} onClick={() => seek(before)}>Anterior</button>
              <button type="button" className={active} onClick={() => {
                if (current == null) toggleMark(dock);
                else updatePrefs(p => ({ ...p, beats: p.beats.filter(t => t !== current), marks: p.marks.filter(t => t !== current) }));
              }}>{current == null ? 'Marcar' : 'Quitar'}</button>
              <button type="button" className={button} disabled={after == null} onClick={() => seek(after)}>Siguiente</button>
            </div>
            <label className="block text-xs text-ink-muted pt-1">Fuente para detectar el ritmo
              <select className={button + ' block w-full mt-1'} value={sourceId} onChange={e => { setSourceId(e.target.value); setStatus(''); }} disabled={busy}>
                <option value="">Audio del clip activo</option>
                {audioTrack.map((a, i) => <option key={a.id} value={a.id}>{i + 1} · {fileById[a.fileId]?.name ?? 'Audio'}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={button} disabled={busy || !file?.duration || file.hasAudio === false}
                onClick={() => void analyze()}>{busy ? 'Analizando…' : 'Detectar ritmo'}</button>
              <button type="button" disabled={busy || !prefs.beats.length} className={button}
                onClick={() => { updatePrefs(p => ({ ...p, beats: [] })); setStatus(''); }}>Borrar ritmo</button>
            </div>
            {status && <p role="status" className="text-xs text-signal">{status}</p>}
            <p className="text-xs text-ink-muted">El análisis sustituye los golpes automáticos y conserva las marcas manuales. Las marcas quedan fijas en el tiempo y se guardan en este dispositivo.</p>
          </section>
        </div>
      </div>
    </div>, document.body,
  );
}
