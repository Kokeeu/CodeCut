import RangeSlider from './RangeSlider.tsx';
import { DEFAULT_DUCKING_AMOUNT, audioClipSourceDuration, type AudioTrackClip } from '../lib/audioTracks.ts';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

export interface AudioTrackInspectorProps {
  clip: AudioTrackClip;
  file: ProjectMediaFile | null;
  totalTimelineDuration: number;
  onUpdate: (clipId: string, patch: Partial<AudioTrackClip>) => void;
  onTrim: (clipId: string, range: { sourceStart: number; sourceEnd: number }) => void;
  onDelete: (clipId: string) => void;
  onBack: () => void;
}

function factorToDbLabel(factor: number): string {
  const safe = Math.max(0.05, Math.min(1, factor));
  const db = Math.round(20 * Math.log10(safe));
  return `${db} dB`;
}

export default function AudioTrackInspector({
  clip,
  file,
  totalTimelineDuration,
  onUpdate,
  onTrim,
  onDelete,
  onBack,
}: AudioTrackInspectorProps) {
  const maxSource = Math.max(clip.sourceEnd, file?.duration || clip.sourceEnd);
  const clipDur = audioClipSourceDuration(clip);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-glass-border">
        <button
          type="button"
          onClick={onBack}
          className="h-7 px-2 rounded-lg border border-glass-border text-[11px] font-medium text-ink-muted hover:text-ink hover:bg-white/5 transition-colors focus-ring"
        >
          ← Volver al clip
        </button>
        <span className="text-[10px] font-mono uppercase tracking-wider text-signal truncate max-w-[140px]" title={file?.name}>
          {file?.name || 'Pista de audio'}
        </span>
      </div>

      <div className="rounded-xl bg-glass-panel border border-glass-border p-3 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onUpdate(clip.id, { mute: !clip.mute })}
            aria-pressed={clip.mute}
            className={[
              'h-7 px-2.5 rounded-lg border text-[10px] font-semibold transition-colors focus-ring inline-flex items-center gap-1.5',
              clip.mute
                ? 'bg-flare/[0.12] border-flare/35 text-flare-soft'
                : 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink hover:border-glass-border-strong',
            ].join(' ')}
          >
            <span className={['w-1.5 h-1.5 rounded-full', clip.mute ? 'bg-flare' : 'bg-signal'].join(' ')} />
            {clip.mute ? 'Silenciado' : 'Pista activa'}
          </button>
          <span className="text-[10px] font-mono text-ink-subtle">
            Duración: {clipDur.toFixed(1)} s
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Inicio TL</span>
          <RangeSlider
            min="0"
            max={Math.max(10, Number(totalTimelineDuration.toFixed(1)))}
            step="0.1"
            value={clip.timelineStart}
            onChange={(e) => onUpdate(clip.id, { timelineStart: Number(e.target.value) })}
            className="flex-1 min-w-0"
            aria-label="Posición de inicio en la línea de tiempo"
          />
          <span className="control-value">{clip.timelineStart.toFixed(1)} s</span>
        </div>

        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Volumen</span>
          <RangeSlider
            min="0"
            max="2"
            step="0.05"
            value={clip.volume}
            onChange={(e) => onUpdate(clip.id, { volume: Number(e.target.value) })}
            disabled={clip.mute}
            className="flex-1 min-w-0 disabled:opacity-40"
            aria-label="Volumen de la pista de audio"
          />
          <span className={['control-value', clip.volume > 1 && !clip.mute ? 'text-signal' : ''].join(' ')}>
            {Math.round(clip.volume * 100)}%
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Entrada</span>
          <RangeSlider
            min="0"
            max="8"
            step="0.1"
            value={clip.fadeIn}
            onChange={(e) => onUpdate(clip.id, { fadeIn: Number(e.target.value) })}
            className="flex-1 min-w-0"
            aria-label="Fundido de entrada de la pista"
          />
          <span className="control-value">{clip.fadeIn.toFixed(1)} s</span>
        </div>

        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Salida</span>
          <RangeSlider
            min="0"
            max="8"
            step="0.1"
            value={clip.fadeOut}
            onChange={(e) => onUpdate(clip.id, { fadeOut: Number(e.target.value) })}
            className="flex-1 min-w-0"
            aria-label="Fundido de salida de la pista"
          />
          <span className="control-value">{clip.fadeOut.toFixed(1)} s</span>
        </div>
      </div>

      <div className="rounded-xl bg-glass-panel border border-glass-border p-3 flex flex-col gap-2.5">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">Recorte del archivo</p>
        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Desde</span>
          <RangeSlider
            min="0"
            max={Math.max(0, Number((clip.sourceEnd - 0.1).toFixed(2)))}
            step="0.05"
            value={clip.sourceStart}
            onChange={(e) => onTrim(clip.id, { sourceStart: Number(e.target.value), sourceEnd: clip.sourceEnd })}
            className="flex-1 min-w-0"
            aria-label="Inicio del recorte de audio"
          />
          <span className="control-value">{clip.sourceStart.toFixed(1)} s</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Hasta</span>
          <RangeSlider
            min={Number((clip.sourceStart + 0.1).toFixed(2))}
            max={Number(maxSource.toFixed(2))}
            step="0.05"
            value={clip.sourceEnd}
            onChange={(e) => onTrim(clip.id, { sourceStart: clip.sourceStart, sourceEnd: Number(e.target.value) })}
            className="flex-1 min-w-0"
            aria-label="Final del recorte de audio"
          />
          <span className="control-value">{clip.sourceEnd.toFixed(1)} s</span>
        </div>
      </div>

      <div className="rounded-xl bg-glass-panel border border-glass-border p-3 flex flex-col gap-2.5">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">Comportamiento</p>

        <label className="flex items-center justify-between gap-2 cursor-pointer select-none text-xs text-ink">
          <span>Repetir en bucle (loop)</span>
          <input
            type="checkbox"
            checked={clip.loopEnabled}
            onChange={(e) => onUpdate(clip.id, { loopEnabled: e.target.checked })}
            className="accent-signal w-4 h-4 rounded focus-ring"
          />
        </label>

        <label className="flex items-center justify-between gap-2 cursor-pointer select-none text-xs text-ink">
          <span>Atenuar con voz/clips (ducking)</span>
          <input
            type="checkbox"
            checked={clip.duckingEnabled}
            onChange={(e) => onUpdate(clip.id, { duckingEnabled: e.target.checked })}
            className="accent-signal w-4 h-4 rounded focus-ring"
          />
        </label>

        {clip.duckingEnabled && (
          <div className="flex items-center gap-2 pt-1">
            <span className="control-label w-14 shrink-0">Atenuar</span>
            <RangeSlider
              min="0.1"
              max="0.7"
              step="0.05"
              value={clip.duckingAmount ?? DEFAULT_DUCKING_AMOUNT}
              onChange={(e) => onUpdate(clip.id, { duckingAmount: Number(e.target.value) })}
              className="flex-1 min-w-0"
              aria-label="Nivel de atenuación automática"
            />
            <span className="control-value text-signal">
              {factorToDbLabel(clip.duckingAmount ?? DEFAULT_DUCKING_AMOUNT)}
            </span>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => onDelete(clip.id)}
        className="h-8 px-3 rounded-xl border border-flare/35 bg-flare/10 text-flare-soft text-xs font-semibold hover:bg-flare/20 transition-colors focus-ring"
      >
        Eliminar audio de la pista
      </button>
    </div>
  );
}
