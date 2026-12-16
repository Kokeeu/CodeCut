import RangeSlider from './RangeSlider.tsx';
import {
  CLIP_COLOR_PRESETS,
  DEFAULT_CLIP_COLOR,
  hasClipColorAdjustment,
  normalizeClipColor,
  type ClipColor,
  type ClipColorPresetId,
} from '../lib/colorAdjustments.ts';

export interface ClipColorPanelProps {
  color: ClipColor | null | undefined;
  onChange: (color: ClipColor) => void;
  onApplyAll?: (color: ClipColor) => void;
  canApplyAll?: boolean;
}

export default function ClipColorPanel({
  color,
  onChange,
  onApplyAll,
  canApplyAll = false,
}: ClipColorPanelProps) {
  const current = normalizeClipColor(color);
  const adjusted = hasClipColorAdjustment(current);

  const selectPreset = (presetId: ClipColorPresetId) => {
    const preset = CLIP_COLOR_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    onChange({ ...preset.values, preset: preset.id });
  };

  const updateField = (field: 'brightness' | 'contrast' | 'saturation' | 'vignette', value: number) => {
    const next = normalizeClipColor({
      ...current,
      [field]: value,
      preset: undefined,
    });
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="grid grid-cols-3 gap-1">
        {CLIP_COLOR_PRESETS.map((preset) => {
          const active = current.preset === preset.id
            || (preset.id === 'original' && !adjusted && !current.preset);
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              onClick={() => selectPreset(preset.id)}
              className={[
                'h-7 rounded-lg border text-[11px] font-semibold transition-colors focus-ring',
                active
                  ? 'bg-accent/15 border-accent/45 text-signal'
                  : 'bg-black/15 border-glass-border text-ink-muted hover:text-ink',
              ].join(' ')}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-2 pt-1 border-t border-glass-border/60">
        <div className="flex items-center gap-2">
          <span className="control-label w-16 shrink-0">Brillo</span>
          <RangeSlider
            min="-0.5"
            max="0.5"
            step="0.02"
            value={current.brightness}
            onChange={(e) => updateField('brightness', Number(e.target.value))}
            className="flex-1 min-w-0"
            aria-label="Brillo del clip"
          />
          <button
            type="button"
            onClick={() => updateField('brightness', DEFAULT_CLIP_COLOR.brightness)}
            className="control-value hover:text-ink focus-ring rounded"
            title="Restablecer brillo"
          >
            {current.brightness > 0 ? `+${Math.round(current.brightness * 100)}` : Math.round(current.brightness * 100)}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="control-label w-16 shrink-0">Contraste</span>
          <RangeSlider
            min="0.5"
            max="1.5"
            step="0.02"
            value={current.contrast}
            onChange={(e) => updateField('contrast', Number(e.target.value))}
            className="flex-1 min-w-0"
            aria-label="Contraste del clip"
          />
          <button
            type="button"
            onClick={() => updateField('contrast', DEFAULT_CLIP_COLOR.contrast)}
            className="control-value hover:text-ink focus-ring rounded"
            title="Restablecer contraste"
          >
            {Math.round(current.contrast * 100)}%
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="control-label w-16 shrink-0">Saturación</span>
          <RangeSlider
            min="0"
            max="2"
            step="0.02"
            value={current.saturation}
            onChange={(e) => updateField('saturation', Number(e.target.value))}
            className="flex-1 min-w-0"
            aria-label="Saturación del clip"
          />
          <button
            type="button"
            onClick={() => updateField('saturation', DEFAULT_CLIP_COLOR.saturation)}
            className="control-value hover:text-ink focus-ring rounded"
            title="Restablecer saturación"
          >
            {Math.round(current.saturation * 100)}%
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="control-label w-16 shrink-0">Viñeta</span>
          <RangeSlider
            min="0"
            max="1"
            step="0.05"
            value={current.vignette}
            onChange={(e) => updateField('vignette', Number(e.target.value))}
            className="flex-1 min-w-0"
            aria-label="Viñeta del clip"
          />
          <button
            type="button"
            onClick={() => updateField('vignette', DEFAULT_CLIP_COLOR.vignette)}
            className="control-value hover:text-ink focus-ring rounded"
            title="Restablecer viñeta"
          >
            {Math.round(current.vignette * 100)}%
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_CLIP_COLOR })}
          disabled={!adjusted}
          className="h-7 px-2.5 rounded-lg border border-glass-border bg-black/15 text-[11px] font-semibold text-ink-muted hover:text-ink disabled:opacity-40 focus-ring"
        >
          Restablecer
        </button>
        {canApplyAll && onApplyAll && (
          <button
            type="button"
            onClick={() => onApplyAll(current)}
            className="h-7 px-2.5 rounded-lg border border-glass-border bg-glass-panel text-[11px] font-semibold text-ink hover:border-signal/40 hover:text-signal transition-colors focus-ring"
          >
            Aplicar a todos
          </button>
        )}
      </div>
    </div>
  );
}
