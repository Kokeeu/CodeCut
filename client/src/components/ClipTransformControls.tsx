import type { ChangeEvent } from 'react';
import RangeSlider from './RangeSlider.tsx';
import type { TransformSpec } from '../lib/projectDefaults.ts';

export interface ClipTransformControlsProps {
  transform?: TransformSpec | null;
  onTransformChange: (transform: TransformSpec) => void;
}

const OUTPUT_W = 1080;
const OUTPUT_H = 1920;
const MAIN_VIDEO_Y = 360;
const FILL_16_9_SCALE = Math.round((OUTPUT_H / (OUTPUT_W * (9 / 16))) * 100) / 100;

const ACTION_CLASS = 'h-7 rounded-lg border border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:bg-white/[0.06] text-[10px] font-semibold transition-colors focus-ring';

export default function ClipTransformControls({ transform, onTransformChange }: ClipTransformControlsProps) {
  const t = transform || { x: 0, y: 0, scale: 1 };

  const handleCenter = () => {
    onTransformChange({ x: 0, y: 0, scale: t.scale });
  };

  const handleFitW = () => {
    onTransformChange({ x: 0, y: 0, scale: 1 });
  };

  const handleFill = () => {
    onTransformChange({ x: 0, y: -MAIN_VIDEO_Y, scale: FILL_16_9_SCALE });
  };

  const handleScaleChange = (e: ChangeEvent<HTMLInputElement>) => {
    onTransformChange({ x: t.x, y: t.y, scale: Number(e.target.value) });
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <span className="control-label w-12 shrink-0">Escala</span>
        <RangeSlider
          min="0.1"
          max="4"
          step="0.05"
          value={t.scale}
          onChange={handleScaleChange}
          className="flex-1 min-w-0"
          aria-label="Escala del video"
        />
        <span className="control-value">{Math.round(t.scale * 100)}%</span>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <button type="button" onClick={handleCenter} className={ACTION_CLASS} title="Centrar (restablece X/Y)">
          Centrar
        </button>
        <button type="button" onClick={handleFitW} className={ACTION_CLASS} title="Ajustar al ancho y restablecer posición">
          Ajustar
        </button>
        <button type="button" onClick={handleFill} className={ACTION_CLASS} title={`Llenar pantalla 9:16 (escala ${FILL_16_9_SCALE}×)`}>
          Llenar
        </button>
      </div>

      <div className="flex items-center gap-3 text-[10px] font-mono text-ink-muted tabular-nums">
        <span>X {Math.round(t.x)}</span>
        <span>Y {Math.round(t.y)}</span>
        <span>{t.scale.toFixed(2)}×</span>
      </div>
    </div>
  );
}
