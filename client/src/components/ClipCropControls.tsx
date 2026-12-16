import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { CROP_PRESETS, DEFAULT_CROP, cropsEqual, hasCrop, normalizeCrop, type Crop } from '../lib/crop.ts';
import { detectClipBlackBars } from '../lib/letterboxDetect.ts';
import useToast from '../hooks/useToast.ts';
import RangeSlider from './RangeSlider.tsx';
import type { ProjectClip } from '../lib/projectDocument.ts';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

export interface ClipCropControlsProps {
  clip: ProjectClip | null | undefined;
  file: ProjectMediaFile | null | undefined;
  clips?: ProjectClip[];
  fileById?: Record<string, ProjectMediaFile>;
  onCropChange?: (crop: Crop) => void;
  onApplyCropsBatch?: (cropsById: Record<string, Crop>) => void;
}

type BusyMode = 'single' | 'all' | null;

const SIDE_FIELDS: Array<{ key: keyof Crop; label: string }> = [
  { key: 'top', label: 'Arriba' },
  { key: 'bottom', label: 'Abajo' },
  { key: 'left', label: 'Izquierda' },
  { key: 'right', label: 'Derecha' },
];

function formatCropSummary(crop: Crop): string {
  const parts: string[] = [];
  if (crop.top > 0) parts.push(`${crop.top}% arriba`);
  if (crop.bottom > 0) parts.push(`${crop.bottom}% abajo`);
  if (crop.left > 0) parts.push(`${crop.left}% izq.`);
  if (crop.right > 0) parts.push(`${crop.right}% der.`);
  return parts.join(' · ');
}

export default function ClipCropControls({
  clip,
  file,
  clips = [],
  fileById = {},
  onCropChange,
  onApplyCropsBatch,
}: ClipCropControlsProps) {
  const crop = normalizeCrop(clip?.crop);
  const active = hasCrop(crop);
  const [busyMode, setBusyMode] = useState<BusyMode>(null);
  const mountedRef = useRef(true);
  const activeClipIdRef = useRef<string | undefined>(clip?.id);
  activeClipIdRef.current = clip?.id;
  const toast = useToast();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleSideChange = useCallback((side: keyof Crop, value: string | number) => {
    onCropChange?.({ ...crop, [side]: Number(value) });
  }, [crop, onCropChange]);

  const handleDetectCurrent = useCallback(async () => {
    if (!clip || !file?.url || busyMode) return;
    const targetClipId = clip.id;
    setBusyMode('single');
    try {
      const result = await detectClipBlackBars(file.url, {
        sourceStart: clip.sourceStart,
        sourceEnd: clip.sourceEnd,
      });
      if (!mountedRef.current) return;
      if (result.detected) {
        if (activeClipIdRef.current === targetClipId) {
          onCropChange?.(result.crop);
        } else {
          onApplyCropsBatch?.({ [targetClipId]: result.crop });
        }
        toast.success(`Bordes eliminados (${formatCropSummary(result.crop)})`);
      } else {
        toast.info('No se detectaron bordes negros en este clip.');
      }
    } catch {
      if (mountedRef.current) {
        toast.error('No se pudo analizar el video para detectar bordes.');
      }
    } finally {
      if (mountedRef.current) setBusyMode(null);
    }
  }, [clip, file, busyMode, onCropChange, onApplyCropsBatch, toast]);

  const handleDetectAll = useCallback(async () => {
    if (!clips.length || busyMode) return;
    setBusyMode('all');
    try {
      const cropsById: Record<string, Crop> = {};
      let detectedCount = 0;
      for (const item of clips) {
        const media = item.fileId ? fileById[item.fileId] : undefined;
        if (!media?.url || media._pending) continue;
        try {
          const result = await detectClipBlackBars(media.url, {
            sourceStart: item.sourceStart,
            sourceEnd: item.sourceEnd,
          });
          if (result.detected) {
            cropsById[item.id] = result.crop;
            detectedCount += 1;
          }
        } catch {
          // Continue analyzing the remaining clips.
        }
      }
      if (!mountedRef.current) return;
      if (detectedCount > 0) {
        onApplyCropsBatch?.(cropsById);
        toast.success(`Bordes negros eliminados en ${detectedCount} de ${clips.length} clips.`);
      } else {
        toast.info('No se detectaron bordes negros en los clips.');
      }
    } finally {
      if (mountedRef.current) setBusyMode(null);
    }
  }, [clips, fileById, busyMode, onApplyCropsBatch, toast]);

  const handleApplyCurrentToAll = useCallback(() => {
    if (!clips.length) return;
    const cropsById: Record<string, Crop> = Object.fromEntries(clips.map((item) => [item.id, crop]));
    onApplyCropsBatch?.(cropsById);
    toast.success(`Recorte aplicado a ${clips.length} clips.`);
  }, [clips, crop, onApplyCropsBatch, toast]);

  return (
    <div className="flex flex-col gap-2.5 pt-1">
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={handleDetectCurrent}
          disabled={!file?.url || Boolean(busyMode)}
          className="flex-1 h-8 px-2.5 rounded-lg bg-accent/15 border border-accent/35 hover:bg-accent/25 hover:border-accent/50 disabled:opacity-40 disabled:pointer-events-none text-signal text-[10px] font-semibold transition-colors focus-ring"
          title="Analiza varios fotogramas del clip y recorta automáticamente las franjas negras"
        >
          {busyMode === 'single' ? 'Detectando...' : 'Quitar bordes negros'}
        </button>
        {clips.length > 1 && (
          <button
            type="button"
            onClick={handleDetectAll}
            disabled={Boolean(busyMode)}
            className="h-8 px-2.5 rounded-lg border border-glass-border bg-glass-panel hover:bg-white/[0.06] disabled:opacity-40 disabled:pointer-events-none text-ink text-[10px] font-semibold transition-colors focus-ring"
            title="Detecta y quita bordes negros en todos los clips del proyecto"
          >
            {busyMode === 'all' ? 'Analizando...' : 'Todos'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {CROP_PRESETS.map((preset) => {
          const isSelected = cropsEqual(crop, preset.crop);
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onCropChange?.(preset.crop)}
              className={[
                'h-7 rounded-lg border text-[10px] font-semibold transition-colors focus-ring',
                isSelected
                  ? 'bg-accent/15 border-accent/35 text-signal'
                  : 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink',
              ].join(' ')}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-1.5">
        {SIDE_FIELDS.map(({ key, label }) => (
          <div key={key} className="flex items-center gap-2">
            <span className="control-label w-14 shrink-0">{label}</span>
            <RangeSlider
              aria-label={`Recorte ${label.toLowerCase()}`}
              min="0"
              max="40"
              step="0.5"
              value={crop[key]}
              onChange={(event: ChangeEvent<HTMLInputElement>) => handleSideChange(key, event.target.value)}
              className="flex-1"
            />
            <span className="control-value w-10 text-right">{crop[key].toFixed(1)}%</span>
          </div>
        ))}
      </div>

      {active && (
        <div className="flex gap-1.5 pt-0.5">
          {clips.length > 1 && (
            <button
              type="button"
              onClick={handleApplyCurrentToAll}
              className="flex-1 h-7 px-2 rounded-lg border border-glass-border bg-glass-panel hover:bg-white/[0.06] text-ink text-[10px] font-semibold transition-colors focus-ring"
              title="Copiar este mismo recorte a todos los clips"
            >
              Aplicar a todos
            </button>
          )}
          <button
            type="button"
            onClick={() => onCropChange?.(DEFAULT_CROP)}
            className="h-7 px-2.5 rounded-lg border border-glass-border bg-glass-panel hover:bg-white/[0.06] text-ink-muted hover:text-ink text-[10px] font-semibold transition-colors focus-ring"
          >
            Restablecer
          </button>
        </div>
      )}
    </div>
  );
}
