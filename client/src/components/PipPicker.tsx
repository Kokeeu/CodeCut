import type { ChangeEvent } from 'react';
import RangeSlider from './RangeSlider.tsx';
import { DEFAULT_PIP, type PipSpec } from '../lib/projectDefaults.ts';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

export interface PipPositionOption {
  value: string;
  label: string;
}

export interface PipPickerProps {
  pip?: PipSpec | null;
  files: ProjectMediaFile[];
  onChange: (pip: PipSpec) => void;
}

export const PIP_POSITIONS: PipPositionOption[] = [
  { value: 'top-left', label: 'Superior izquierda' },
  { value: 'top-right', label: 'Superior derecha' },
  { value: 'bottom-left', label: 'Inferior izquierda' },
  { value: 'bottom-right', label: 'Inferior derecha' },
];

const OPTION_BASE = 'rounded-lg border text-[11px] font-semibold transition-colors focus-ring';
const OPTION_ACTIVE = 'bg-accent/15 border-accent/35 text-signal';
const OPTION_IDLE = 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink';

export default function PipPicker({ pip, files, onChange }: PipPickerProps) {
  const enabled = pip?.enabled ?? false;
  const position = pip?.position || 'bottom-right';
  const size = pip?.size || 30;
  const opacity = pip?.opacity ?? 1;
  const border = pip?.border ?? true;
  const borderWidth = pip?.borderWidth ?? 4;
  const borderRadius = pip?.borderRadius ?? 8;
  const fileId = pip?.fileId || null;

  const set = <K extends keyof PipSpec>(key: K, val: PipSpec[K]) => onChange({ ...DEFAULT_PIP, ...(pip || {}), [key]: val });

  const availableFiles = files.filter((f) => f.mediaType !== 'audio' && f.url && f.duration > 0 && !f._pending);

  return (
    <div className="flex flex-col gap-2.5">
      <label className="toggle-row">
        <input type="checkbox" checked={enabled} onChange={(e) => set('enabled', e.target.checked)} />
        Superponer otro video
      </label>

      {enabled && (
        <>
          <div className="flex flex-col gap-1">
            <span className="control-label">Video de origen</span>
            <select
              value={fileId || ''}
              onChange={(e) => set('fileId', e.target.value || null)}
              className="w-full text-[11px]"
              aria-label="Video para superponer"
            >
              <option value="">Selecciona un video…</option>
              {availableFiles.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <span className="control-label">Posición</span>
            <div className="grid grid-cols-2 gap-1.5">
              {PIP_POSITIONS.map((pos) => (
                <button
                  key={pos.value}
                  type="button"
                  onClick={() => set('position', pos.value)}
                  aria-pressed={position === pos.value}
                  className={[OPTION_BASE, 'h-7 px-2 truncate', position === pos.value ? OPTION_ACTIVE : OPTION_IDLE].join(' ')}
                >
                  {pos.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="control-label w-14 shrink-0">Tamaño</span>
            <RangeSlider
              min="10"
              max="50"
              step="5"
              value={size}
              onChange={(e: ChangeEvent<HTMLInputElement>) => set('size', Number(e.target.value))}
              className="flex-1 min-w-0"
              aria-label="Tamaño del PIP"
            />
            <span className="control-value">{size}%</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="control-label w-14 shrink-0">Opacidad</span>
            <RangeSlider
              min="0.1"
              max="1"
              step="0.1"
              value={opacity}
              onChange={(e: ChangeEvent<HTMLInputElement>) => set('opacity', Number(e.target.value))}
              className="flex-1 min-w-0"
              aria-label="Opacidad del PIP"
            />
            <span className="control-value">{Math.round(opacity * 100)}%</span>
          </div>

          <label className="toggle-row">
            <input type="checkbox" checked={border} onChange={(e) => set('border', e.target.checked)} />
            Borde
          </label>
          {border && (
            <div className="flex items-center gap-2">
              <span className="control-label w-14 shrink-0">Grosor</span>
              <RangeSlider
                min="1"
                max="10"
                step="1"
                value={borderWidth}
                onChange={(e: ChangeEvent<HTMLInputElement>) => set('borderWidth', Number(e.target.value))}
                className="flex-1 min-w-0"
                aria-label="Grosor del borde del PIP"
              />
              <span className="control-value">{borderWidth} px</span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <span className="control-label w-14 shrink-0">Radio</span>
            <RangeSlider
              min="0"
              max="50"
              step="2"
              value={borderRadius}
              onChange={(e: ChangeEvent<HTMLInputElement>) => set('borderRadius', Number(e.target.value))}
              className="flex-1 min-w-0"
              aria-label="Radio de las esquinas del PIP"
            />
            <span className="control-value">{borderRadius} px</span>
          </div>
        </>
      )}
    </div>
  );
}
