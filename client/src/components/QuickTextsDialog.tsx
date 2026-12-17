import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RANK_ORDER_OPTIONS } from '../lib/clipTemplates.ts';
import useToast from '../hooks/useToast.ts';
import type { ProjectClip, ProjectMeta } from '../lib/projectDocument.ts';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

export interface QuickTextsDialogProps {
  clips?: ProjectClip[];
  fileById?: Record<string, ProjectMediaFile>;
  meta?: ProjectMeta;
  activeClipId?: string | null;
  onBatchUpdateTexts?: (updatesByClip: Record<string, Record<string, Record<string, unknown>>>) => void;
  onAutofillFromFiles?: (format: string, overwrite: boolean) => number;
  onChangeRankOrder?: (rankOrder: string) => void;
  onChangeClipPhase?: (clipId: string, phase: string) => void;
  onSelectClip?: (clipId: string) => void;
  onClose: () => void;
}

const INPUT_CLASS = 'w-full rounded-lg border border-glass-border bg-editor-surface px-2.5 py-1.5 text-xs text-ink focus-ring disabled:opacity-45';

export default function QuickTextsDialog({
  clips = [],
  fileById = {},
  meta = {},
  activeClipId,
  onBatchUpdateTexts,
  onAutofillFromFiles,
  onChangeRankOrder,
  onChangeClipPhase,
  onSelectClip,
  onClose,
}: QuickTextsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [filenameFormat, setFilenameFormat] = useState('artist-song');
  const [overwriteFiles, setOverwriteFiles] = useState(false);
  const toast = useToast();

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);

  const hasAutoRank = useMemo(
    () => clips.some((clip) => (clip.texts || []).some((t) => Boolean(t.autoRank))),
    [clips]
  );

  const columns = useMemo(() => {
    const map = new Map<string, string>();
    clips.forEach((clip) => {
      (clip.texts || []).forEach((text) => {
        if (!text.dataKey) return;
        if (!map.has(text.dataKey)) {
          map.set(text.dataKey, text.dataLabel || text.dataKey);
        }
      });
    });
    return [...map.entries()].map(([key, label]) => ({ key, label }));
  }, [clips]);

  const handleFieldChange = (clipId: string, textId: string, value: string) => {
    onBatchUpdateTexts?.({ [clipId]: { [textId]: { text: value } } });
  };

  const handleAutofill = () => {
    const count = onAutofillFromFiles?.(filenameFormat, overwriteFiles) || 0;
    if (count > 0) {
      toast.success(`Se completaron ${count} campo(s) desde los nombres de archivo.`);
    } else {
      toast.info('No hubo campos nuevos que completar desde los nombres de archivo.');
    }
  };

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-modal-open="true"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="m-auto w-[calc(100%_-_2rem)] max-w-5xl max-h-[calc(100dvh_-_2rem)] overflow-y-auto rounded-2xl border border-glass-border bg-editor-panel p-0 text-ink shadow-panel-lg backdrop:bg-black/70 backdrop:backdrop-blur-sm"
    >
      <div className="p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="text-base font-bold text-ink">Textos rápidos de todos los clips</h2>
            <p className="mt-1 text-[11px] text-ink-muted">
              Edita los textos clave de cada clip en un solo lugar, ajusta la fase o rellena canción/artista desde los nombres de archivo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 rounded-lg border border-glass-border bg-glass-panel text-xs font-semibold text-ink hover:bg-glass-strong focus-ring shrink-0"
          >
            Cerrar
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-glass-border bg-glass-panel p-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">Autocompletar desde archivos</span>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Formato de nombres de archivo"
                value={filenameFormat}
                onChange={(e) => setFilenameFormat(e.target.value)}
                className="flex-1 min-w-0 text-[11px]"
              >
                <option value="artist-song">Artista - Canción.mp4</option>
                <option value="song-artist">Canción - Artista.mp4</option>
                <option value="song">Solo canción.mp4</option>
              </select>
              <button
                type="button"
                onClick={handleAutofill}
                className="h-8 px-2.5 rounded-lg border border-accent/35 bg-accent/15 hover:bg-accent/25 text-[10px] font-semibold text-signal shrink-0 focus-ring"
              >
                Rellenar
              </button>
            </div>
            <label className="toggle-row text-[10px] text-ink-muted">
              <input
                type="checkbox"
                checked={overwriteFiles}
                onChange={(e) => setOverwriteFiles(e.target.checked)}
              />
              Reemplazar textos ya escritos
            </label>
          </div>

          {hasAutoRank && onChangeRankOrder && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">Numeración automática</span>
              <select
                aria-label="Orden de numeración"
                value={meta?.rankOrder || 'descending'}
                onChange={(e) => onChangeRankOrder(e.target.value)}
                className="w-full text-[11px]"
              >
                {RANK_ORDER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
              <p className="text-[10px] text-ink-muted">
                Recalcula los puestos al instante según el orden del timeline.
              </p>
            </div>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-glass-border">
          <table className="w-full text-left text-xs">
            <thead className="bg-editor-surface text-ink-muted">
              <tr>
                <th className="px-3 py-2 font-semibold whitespace-nowrap">Clip</th>
                <th className="px-2 py-2 font-semibold whitespace-nowrap">Fase</th>
                {columns.length > 0 ? columns.map((col) => (
                  <th key={col.key} className="px-2 py-2 font-semibold whitespace-nowrap">{col.label}</th>
                )) : (
                  <th className="px-2 py-2 font-semibold">Textos del clip</th>
                )}
              </tr>
            </thead>
            <tbody>
              {clips.map((clip, index) => {
                const fileName = (clip.fileId ? fileById[clip.fileId]?.name : undefined) || 'Sin archivo';
                const phase = clip.templatePhase || 'main';
                const isAct = clip.id === activeClipId;
                return (
                  <tr key={clip.id} className={['border-t border-glass-border', isAct ? 'bg-accent/[0.06]' : ''].join(' ')}>
                    <td className="px-3 py-2 align-top max-w-[150px]">
                      <button
                        type="button"
                        onClick={() => onSelectClip?.(clip.id)}
                        className="text-left focus-ring rounded"
                        title="Ir a este clip"
                      >
                        <div className="font-mono text-[11px] font-semibold text-signal">#{index + 1}</div>
                        <div className="text-[10px] text-ink-muted truncate max-w-[130px]">{fileName}</div>
                      </button>
                    </td>
                    <td className="px-2 py-2 align-top">
                      <select
                        aria-label={`Fase del clip ${index + 1}`}
                        value={phase}
                        onChange={(e) => onChangeClipPhase?.(clip.id, e.target.value)}
                        className="text-[10px] !py-1 !px-2 !pr-6"
                      >
                        <option value="intro">Intro</option>
                        <option value="main">Tarjeta</option>
                        <option value="outro">Cierre</option>
                      </select>
                    </td>
                    {columns.length > 0 ? columns.map((col) => {
                      const target = (clip.texts || []).find((t) => t.dataKey === col.key);
                      if (!target) {
                        return <td key={col.key} className="px-2 py-2 text-[10px] text-ink-subtle align-middle">—</td>;
                      }
                      return (
                        <td key={col.key} className="px-2 py-2 align-top min-w-[160px]">
                          <input
                            type="text"
                            value={target.text || ''}
                            onChange={(e) => handleFieldChange(clip.id, target.id, e.target.value)}
                            aria-label={`${col.label} del clip ${index + 1}`}
                            className={INPUT_CLASS}
                          />
                        </td>
                      );
                    }) : (
                      <td className="px-2 py-2 align-top">
                        <div className="flex flex-col gap-1.5">
                          {(clip.texts || []).map((t, ti) => (
                            <input
                              key={t.id}
                              type="text"
                              value={t.text || ''}
                              onChange={(e) => handleFieldChange(clip.id, t.id, e.target.value)}
                              aria-label={`Texto ${ti + 1} del clip ${index + 1}`}
                              className={INPUT_CLASS}
                            />
                          ))}
                          {(!clip.texts || clip.texts.length === 0) && (
                            <span className="text-[11px] text-ink-muted">Sin textos: añade uno desde el panel Texto</span>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end pt-2 border-t border-glass-border">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-lg border border-accent/35 bg-accent/15 hover:bg-accent/25 text-xs font-semibold text-signal focus-ring"
          >
            Listo
          </button>
        </div>
      </div>
    </dialog>,
    document.body
  );
}
