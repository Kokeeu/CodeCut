import RangeSlider from './RangeSlider.tsx';
import type { AudioSpec } from '../lib/projectDefaults.ts';

export interface AudioPanelProps {
  audio?: Partial<AudioSpec> | null;
  onChange: (audio: AudioSpec) => void;
}

export default function AudioPanel({ audio, onChange }: AudioPanelProps) {
  const vol = audio?.volume ?? 1;
  const mute = audio?.mute ?? false;
  const fadeIn = audio?.fadeIn ?? 0;
  const fadeOut = audio?.fadeOut ?? 0;

  const base: AudioSpec = { ...(audio ?? {}), volume: vol, mute, fadeIn, fadeOut };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onChange({ ...base, mute: !mute })}
          aria-pressed={mute}
          title="Silenciar o activar el audio del clip (M)"
          className={[
            'h-7 px-2.5 rounded-lg border text-[10px] font-semibold transition-colors focus-ring shrink-0 inline-flex items-center gap-1.5',
            mute
              ? 'bg-flare/[0.12] border-flare/35 text-flare-soft'
              : 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink hover:border-glass-border-strong',
          ].join(' ')}
        >
          <span className={['w-1.5 h-1.5 rounded-full', mute ? 'bg-flare' : 'bg-signal'].join(' ')} />
          {mute ? 'Silenciado' : 'Audio activo'}
        </button>
        {vol > 1 && !mute && (
          <button
            type="button"
            onClick={() => onChange({ ...base, volume: 1 })}
            className="h-7 px-2 rounded-lg border border-signal/30 bg-signal/10 text-[10px] font-semibold text-signal hover:bg-signal/20 transition-colors focus-ring"
            title="Volver el volumen al 100%"
          >
            Restablecer 100%
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="control-label w-14 shrink-0">Volumen</span>
        <RangeSlider
          min="0"
          max="2"
          step="0.05"
          value={vol}
          onChange={(e) => onChange({ ...base, volume: Number(e.target.value) })}
          disabled={mute}
          className="flex-1 min-w-0 disabled:opacity-40"
          aria-label="Volumen del clip"
        />
        <span className={['control-value', vol > 1 && !mute ? 'text-signal' : ''].join(' ')}>
          {Math.round(vol * 100)}%
        </span>
      </div>
      <div className="flex items-center gap-2">
        <span className="control-label w-14 shrink-0">Entrada</span>
        <RangeSlider
          min="0"
          max="5"
          step="0.1"
          value={fadeIn}
          onChange={(e) => onChange({ ...base, fadeIn: Number(e.target.value) })}
          className="flex-1 min-w-0"
          aria-label="Fundido de entrada"
        />
        <span className="control-value">{fadeIn.toFixed(1)} s</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="control-label w-14 shrink-0">Salida</span>
        <RangeSlider
          min="0"
          max="5"
          step="0.1"
          value={fadeOut}
          onChange={(e) => onChange({ ...base, fadeOut: Number(e.target.value) })}
          className="flex-1 min-w-0"
          aria-label="Fundido de salida"
        />
        <span className="control-value">{fadeOut.toFixed(1)} s</span>
      </div>
    </div>
  );
}
