import ColorField from './ColorField.tsx';
import RangeSlider from './RangeSlider.tsx';
import {
  DEFAULT_BACKGROUND,
  resolveProjectBackground,
  type BackgroundMode,
  type BackgroundSpec,
} from '../lib/colorAdjustments.ts';
import type { ProjectMeta } from '../lib/projectDocument.ts';

export interface CanvasBackgroundControlsProps {
  meta: ProjectMeta | null | undefined;
  onChangeBackground: (background: BackgroundSpec, extra?: { blur?: number; blurEnabled?: boolean }) => void;
  onChangeBlur?: (blur: number) => void;
}

const MODE_OPTIONS: Array<{ id: BackgroundMode; label: string }> = [
  { id: 'blur', label: 'Desenfoque' },
  { id: 'solid', label: 'Sólido' },
  { id: 'gradient', label: 'Degradado' },
  { id: 'cover', label: 'Cubrir 9:16' },
];

export default function CanvasBackgroundControls({
  meta,
  onChangeBackground,
  onChangeBlur,
}: CanvasBackgroundControlsProps) {
  const bg = resolveProjectBackground(meta);

  const handleModeSelect = (mode: BackgroundMode) => {
    onChangeBackground(
      { ...bg, mode },
      { blurEnabled: mode === 'blur' },
    );
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-1.5">
        <span className="control-label">Modo de fondo</span>
        <div className="grid grid-cols-2 gap-1">
          {MODE_OPTIONS.map((opt) => {
            const active = bg.mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleModeSelect(opt.id)}
                className={[
                  'h-7 rounded-lg border text-[11px] font-semibold transition-colors focus-ring',
                  active
                    ? 'bg-accent/15 border-accent/45 text-signal'
                    : 'bg-black/15 border-glass-border text-ink-muted hover:text-ink',
                ].join(' ')}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {bg.mode === 'blur' && (
        <div className="flex items-center gap-2">
          <span className="control-label w-16 shrink-0">Intensidad</span>
          <RangeSlider
            min="0"
            max="120"
            step="5"
            value={meta?.blur ?? 30}
            onChange={(event) => onChangeBlur?.(Number(event.target.value))}
            className="flex-1 min-w-0"
            aria-label="Intensidad del desenfoque global"
          />
          <span className="control-value">{meta?.blur ?? 30}</span>
        </div>
      )}

      {bg.mode === 'solid' && (
        <div className="flex items-center justify-between gap-2">
          <span className="control-label">Color de fondo</span>
          <ColorField
            size="sm"
            value={bg.color}
            onChange={(color) => onChangeBackground({ ...bg, mode: 'solid', color }, { blurEnabled: false })}
            themeId={meta?.themeId}
            ariaLabel="Color sólido del fondo"
            title="Color sólido del fondo"
            onReset={bg.color !== DEFAULT_BACKGROUND.color
              ? () => onChangeBackground({ ...bg, mode: 'solid', color: DEFAULT_BACKGROUND.color }, { blurEnabled: false })
              : undefined}
            resetLabel="Negro"
          />
        </div>
      )}

      {bg.mode === 'gradient' && (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-black/15 border border-glass-border">
              <span className="text-[10px] text-ink-muted">Inicio</span>
              <ColorField
                size="sm"
                value={bg.gradientFrom}
                onChange={(gradientFrom) => onChangeBackground({ ...bg, mode: 'gradient', gradientFrom }, { blurEnabled: false })}
                themeId={meta?.themeId}
                ariaLabel="Color inicial del degradado"
                title="Color inicial del degradado"
              />
            </div>
            <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-black/15 border border-glass-border">
              <span className="text-[10px] text-ink-muted">Fin</span>
              <ColorField
                size="sm"
                value={bg.gradientTo}
                onChange={(gradientTo) => onChangeBackground({ ...bg, mode: 'gradient', gradientTo }, { blurEnabled: false })}
                themeId={meta?.themeId}
                ariaLabel="Color final del degradado"
                title="Color final del degradado"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="control-label w-16 shrink-0">Ángulo</span>
            <RangeSlider
              min="0"
              max="360"
              step="15"
              value={bg.gradientAngle}
              onChange={(event) => onChangeBackground(
                { ...bg, mode: 'gradient', gradientAngle: Number(event.target.value) },
                { blurEnabled: false },
              )}
              className="flex-1 min-w-0"
              aria-label="Ángulo del degradado"
            />
            <span className="control-value">{bg.gradientAngle}°</span>
          </div>
        </div>
      )}

      {bg.mode === 'cover' && (
        <p className="text-[10px] text-ink-muted leading-snug">
          El video principal llena el lienzo 9:16 completo. Usa <strong className="text-ink">Transformación</strong> (X/Y y zoom) para reencuadrar.
        </p>
      )}
    </div>
  );
}
