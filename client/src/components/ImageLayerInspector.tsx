import { useState } from 'react';
import ColorField from './ColorField.tsx';
import RangeSlider from './RangeSlider.tsx';
import { getAnimationTypes, OUT_ANIMATION_TYPES } from '../lib/textAnimations.ts';
import type { ClipImageLayer } from '../lib/imageLayers.ts';

export interface ImageLayerInspectorProps {
  layer: ClipImageLayer;
  clipDuration: number;
  clipsCount: number;
  layerIndex: number;
  totalLayers: number;
  currentClipOffset: number;
  themeId?: string | null;
  onUpdate: (patch: Partial<ClipImageLayer>) => void;
  onReorder: (direction: number) => void;
  onDuplicate: () => void;
  onCopyToAll?: () => void;
  onDelete: () => void;
  onBack: () => void;
}

export default function ImageLayerInspector({
  layer,
  clipDuration,
  clipsCount,
  layerIndex,
  totalLayers,
  currentClipOffset,
  themeId,
  onUpdate,
  onReorder,
  onDuplicate,
  onCopyToAll,
  onDelete,
  onBack,
}: ImageLayerInspectorProps) {
  const [lockAspect, setLockAspect] = useState(true);
  const animTypes = getAnimationTypes().filter((item) => item.value && item.value !== 'none' && item.value !== 'typewriter' && item.value !== 'karaoke');
  const outAnimTypes = OUT_ANIMATION_TYPES.filter((item) => item.value && item.value !== 'none');
  const aspectRatio = (layer.naturalWidth && layer.naturalHeight)
    ? (layer.naturalWidth / layer.naturalHeight)
    : (layer.width / Math.max(1, layer.height));

  const handleWidthChange = (nextW: number) => {
    const safeW = Math.max(24, Math.min(1080, Math.round(nextW)));
    if (lockAspect) {
      const nextH = Math.max(24, Math.min(1920, Math.round(safeW / Math.max(0.05, aspectRatio))));
      onUpdate({ width: safeW, height: nextH });
    } else {
      onUpdate({ width: safeW });
    }
  };

  const handleHeightChange = (nextH: number) => {
    const safeH = Math.max(24, Math.min(1920, Math.round(nextH)));
    if (lockAspect) {
      const nextW = Math.max(24, Math.min(1080, Math.round(safeH * aspectRatio)));
      onUpdate({ width: nextW, height: safeH });
    } else {
      onUpdate({ height: safeH });
    }
  };

  const startOffset = Math.max(0, Number(layer.startOffset) || 0);
  const endOffset = layer.endOffset == null ? clipDuration : Math.min(clipDuration, Number(layer.endOffset));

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
        <span className="text-[10px] font-mono uppercase tracking-wider text-signal truncate max-w-[140px]" title={layer.name}>
          {layer.name}
        </span>
      </div>

      <div className="rounded-xl bg-glass-panel border border-glass-border p-3 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onUpdate({ hidden: !layer.hidden })}
            aria-pressed={Boolean(layer.hidden)}
            className={[
              'h-7 px-2.5 rounded-lg border text-[10px] font-semibold transition-colors focus-ring',
              layer.hidden
                ? 'bg-flare/15 border-flare/35 text-flare-soft'
                : 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink',
            ].join(' ')}
          >
            {layer.hidden ? 'Oculta' : 'Visible'}
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={layerIndex <= 0}
              onClick={() => onReorder(-1)}
              title="Enviar atrás"
              className="h-7 px-2 rounded-lg border border-glass-border text-[10px] text-ink-muted hover:text-ink disabled:opacity-35 focus-ring"
            >
              Atrás
            </button>
            <button
              type="button"
              disabled={layerIndex >= totalLayers - 1}
              onClick={() => onReorder(1)}
              title="Traer al frente"
              className="h-7 px-2 rounded-lg border border-glass-border text-[10px] text-ink-muted hover:text-ink disabled:opacity-35 focus-ring"
            >
              Frente
            </button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1">
          <button type="button" onClick={() => onUpdate({ x: 540 })} className="h-7 rounded-lg border border-glass-border bg-black/15 text-[10px] font-semibold text-ink-muted hover:text-ink focus-ring">Centro H</button>
          <button type="button" onClick={() => onUpdate({ y: 240 })} className="h-7 rounded-lg border border-glass-border bg-black/15 text-[10px] font-semibold text-ink-muted hover:text-ink focus-ring">Arriba</button>
          <button type="button" onClick={() => onUpdate({ y: 960 })} className="h-7 rounded-lg border border-glass-border bg-black/15 text-[10px] font-semibold text-ink-muted hover:text-ink focus-ring">Centro V</button>
          <button type="button" onClick={() => onUpdate({ y: 1500 })} className="h-7 rounded-lg border border-glass-border bg-black/15 text-[10px] font-semibold text-ink-muted hover:text-ink focus-ring">Abajo</button>
        </div>

        <label className="flex items-center justify-between gap-2 text-[11px] text-ink cursor-pointer select-none pt-0.5">
          <span>Conservar proporción</span>
          <input
            type="checkbox"
            checked={lockAspect}
            onChange={(e) => setLockAspect(e.target.checked)}
            className="accent-signal w-4 h-4 rounded focus-ring"
          />
        </label>

        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Ancho</span>
          <RangeSlider min="24" max="1080" step="2" value={layer.width} onChange={(e) => handleWidthChange(Number(e.target.value))} className="flex-1 min-w-0" aria-label="Ancho de la imagen" />
          <span className="control-value">{layer.width} px</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Alto</span>
          <RangeSlider min="24" max="1920" step="2" value={layer.height} onChange={(e) => handleHeightChange(Number(e.target.value))} className="flex-1 min-w-0" aria-label="Alto de la imagen" />
          <span className="control-value">{layer.height} px</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Rotación</span>
          <RangeSlider min="-180" max="180" step="1" value={layer.rotation} onChange={(e) => onUpdate({ rotation: Number(e.target.value) })} className="flex-1 min-w-0" aria-label="Rotación de la imagen" />
          <span className="control-value">{layer.rotation}°</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Opacidad</span>
          <RangeSlider min="0.05" max="1" step="0.05" value={layer.opacity} onChange={(e) => onUpdate({ opacity: Number(e.target.value) })} className="flex-1 min-w-0" aria-label="Opacidad de la imagen" />
          <span className="control-value">{Math.round(layer.opacity * 100)}%</span>
        </div>
      </div>

      <div className="rounded-xl bg-glass-panel border border-glass-border p-3 flex flex-col gap-2.5">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">Estilo y bordes</p>
        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Radio</span>
          <RangeSlider min="0" max="240" step="2" value={layer.borderRadius} onChange={(e) => onUpdate({ borderRadius: Number(e.target.value) })} className="flex-1 min-w-0" aria-label="Bordes redondeados" />
          <span className="control-value">{layer.borderRadius} px</span>
        </div>
        <div className="flex items-center gap-2">
          <ColorField
            size="sm"
            value={layer.borderColor || '#ffffff'}
            onChange={(borderColor) => onUpdate({ borderColor })}
            themeId={themeId}
            ariaLabel="Color del borde"
            title="Color del borde"
          />
          <span className="control-label w-12 shrink-0">Borde</span>
          <RangeSlider min="0" max="24" step="1" value={layer.borderWidth} onChange={(e) => onUpdate({ borderWidth: Number(e.target.value) })} className="flex-1 min-w-0" aria-label="Grosor del borde" />
          <span className="control-value">{layer.borderWidth} px</span>
        </div>
        <label className="toggle-row">
          <input type="checkbox" checked={layer.shadowEnabled} onChange={(e) => onUpdate({ shadowEnabled: e.target.checked })} />
          Sombra exterior
        </label>
        {layer.shadowEnabled && (
          <div className="flex items-center gap-2">
            <ColorField
              size="sm"
              value={layer.shadowColor || '#000000'}
              onChange={(shadowColor) => onUpdate({ shadowColor })}
              themeId={themeId}
              ariaLabel="Color de sombra"
              title="Color de sombra"
            />
            <span className="control-label w-12 shrink-0">Difum.</span>
            <RangeSlider min="0" max="48" step="1" value={layer.shadowBlur} onChange={(e) => onUpdate({ shadowBlur: Number(e.target.value) })} className="flex-1 min-w-0" aria-label="Difuminado de sombra" />
            <span className="control-value">{layer.shadowBlur} px</span>
          </div>
        )}
      </div>

      <div className="rounded-xl bg-glass-panel border border-glass-border p-3 flex flex-col gap-2">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">Tiempo y animación</p>
        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Inicio</span>
          <RangeSlider min="0" max={Math.max(0, Number((endOffset - 0.05).toFixed(2)))} step="0.05" value={startOffset} onChange={(e) => onUpdate({ startOffset: Number(e.target.value) })} className="flex-1 min-w-0" aria-label="Inicio en clip" />
          <span className="control-value">{startOffset.toFixed(1)} s</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="control-label w-14 shrink-0">Fin</span>
          <RangeSlider min={Number((startOffset + 0.05).toFixed(2))} max={Math.max(0.1, Number(clipDuration.toFixed(2)))} step="0.05" value={endOffset} onChange={(e) => onUpdate({ endOffset: Number(e.target.value) })} className="flex-1 min-w-0" aria-label="Fin en clip" />
          <span className="control-value">{endOffset.toFixed(1)} s</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onUpdate({ startOffset: Math.min(currentClipOffset, Math.max(0, endOffset - 0.1)) })}
            className="h-7 rounded-lg border border-glass-border bg-black/15 text-[10px] font-medium text-ink-muted hover:text-signal focus-ring"
          >
            Iniciar en cabezal
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ endOffset: Math.max(currentClipOffset, startOffset + 0.1) })}
            className="h-7 rounded-lg border border-glass-border bg-black/15 text-[10px] font-medium text-ink-muted hover:text-signal focus-ring"
          >
            Terminar en cabezal
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5 pt-1">
          <select
            value={layer.animation?.type || ''}
            onChange={(e) => onUpdate({ animation: e.target.value ? { type: e.target.value, duration: layer.animation?.duration ?? 0.45 } : null })}
            aria-label="Animación de entrada"
            className="h-8 rounded-lg bg-editor-bg border border-glass-border px-2 text-[11px] text-ink focus-ring"
          >
            <option value="">Entrada: ninguna</option>
            {animTypes.map((a) => (
              <option key={a.value} value={a.value}>{a.label}</option>
            ))}
          </select>
          <select
            value={layer.outAnimation?.type || ''}
            onChange={(e) => onUpdate({ outAnimation: e.target.value ? { type: e.target.value, duration: layer.outAnimation?.duration ?? 0.35 } : null })}
            aria-label="Animación de salida"
            className="h-8 rounded-lg bg-editor-bg border border-glass-border px-2 text-[11px] text-ink focus-ring"
          >
            <option value="">Salida: ninguna</option>
            {outAnimTypes.map((a) => (
              <option key={a.value} value={a.value}>{a.label}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={onDuplicate}
          className="h-8 px-3 rounded-lg border border-glass-border bg-glass-panel text-[11px] font-semibold text-ink hover:border-signal/40 hover:text-signal transition-colors focus-ring"
        >
          Duplicar imagen
        </button>
        {clipsCount > 1 && onCopyToAll && (
          <button
            type="button"
            onClick={onCopyToAll}
            className="h-8 px-3 rounded-lg border border-accent/30 bg-accent/15 text-[11px] font-semibold text-signal hover:bg-accent/25 transition-colors focus-ring"
          >
            Copiar a todos los clips
          </button>
        )}
        <button
          type="button"
          onClick={onDelete}
          className="h-8 px-3 rounded-lg border border-flare/35 bg-flare/10 text-[11px] font-semibold text-flare-soft hover:bg-flare/20 transition-colors focus-ring"
        >
          Eliminar imagen
        </button>
      </div>
    </div>
  );
}
