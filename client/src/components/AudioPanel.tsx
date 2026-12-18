import RangeSlider from './RangeSlider.tsx';
import type { AudioSpec } from '../lib/projectDefaults.ts';

export interface AudioPanelProps {
  audio?: Partial<AudioSpec> | null;
  onChange: (audio: AudioSpec) => void;
  onApplyNormalizeAll?: (normalize: boolean) => void;
  canApplyAll?: boolean;
}

export default function AudioPanel({
  audio,
  onChange,
  onApplyNormalizeAll,
  canApplyAll = false,
}: AudioPanelProps) {
  const vol = audio?.volume ?? 1;
  const mute = audio?.mute ?? false;
  const fadeIn = audio?.fadeIn ?? 0;
  const fadeOut = audio?.fadeOut ?? 0;
  const normalize = Boolean(audio?.normalize);

  const base: AudioSpec = { ...(audio ?? {}), volume: vol, mute, fadeIn, fadeOut, normalize };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onChange({ ...base, mute: !mute })}
          aria-label="Silenciar el clip"
          aria-pressed={mute}
          title="Silenciar o activar el audio del clip (M)"
          className={[
            'h-8 px-2.5 rounded-lg border text-[11px] font-semibold transition-colors focus-ring shrink-0 inline-flex items-center gap-1.5',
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
            className="h-7 px-2 rounded-lg border border-signal/30 bg-signal/10 text-[11px] font-semibold text-signal hover:bg-signal/20 transition-colors focus-ring"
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
      <div className="pt-1.5 border-t border-white/[0.06] flex flex-col gap-1.5">
        <label className="flex items-center justify-between gap-2 cursor-pointer select-none text-xs text-ink max-md:min-h-10">
          <span title="Iguala el volumen al estándar -14 LUFS al exportar sin alterar los otros clips en caché">
            Igualar volumen (−14 LUFS)
          </span>
          <input
            type="checkbox"
            checked={normalize}
            disabled={mute}
            onChange={(e) => onChange({ ...base, normalize: e.target.checked })}
            className="accent-signal w-4 h-4 rounded focus-ring disabled:opacity-40"
          />
        </label>
        {canApplyAll && onApplyNormalizeAll && (
          <button
            type="button"
            onClick={() => onApplyNormalizeAll(normalize)}
            className="self-start h-7 px-2 rounded-md border border-glass-border bg-white/[0.03] text-[11px] font-medium text-ink-muted hover:text-signal hover:border-signal/35 transition-colors focus-ring"
            title="Aplica este ajuste de normalización a todos los clips de la línea de tiempo"
          >
            Aplicar a todos los clips
          </button>
        )}
      </div>
    </div>
  );
}
