import { useEffect, useState } from 'react';
import BottomSheet from './BottomSheet.tsx';
import { backend } from '../lib/backend/index.ts';

export interface ProjectMenuSheetProps {
  open: boolean;
  onClose: () => void;
  projectName: string;
  isDirty: boolean;
  saving?: boolean;
  onRenameProject: (nextName: string) => void;
  onSaveProject: () => unknown | Promise<unknown>;
  onSaveProjectAs: () => unknown | Promise<unknown>;
  onOpenProjectFile: () => unknown | Promise<unknown>;
  onOpenProjects: () => void;
  onReset?: () => void;
}

export default function ProjectMenuSheet({
  open,
  onClose,
  projectName,
  isDirty,
  saving = false,
  onRenameProject,
  onSaveProject,
  onSaveProjectAs,
  onOpenProjectFile,
  onOpenProjects,
  onReset,
}: ProjectMenuSheetProps) {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);
  const isAndroid = backend.capabilities.platform === 'android';

  useEffect(() => {
    if (open && !editingName) setDraftName(projectName);
  }, [open, projectName, editingName]);

  const commitName = () => {
    setEditingName(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== projectName) onRenameProject(trimmed);
    else setDraftName(projectName);
  };

  const runAndClose = (fn: () => unknown | Promise<unknown>) => {
    onClose();
    void fn();
  };

  const saveAsLabel = isAndroid ? 'Exportar .siwocut…' : 'Guardar como .siwocut…';

  return (
    <BottomSheet open={open} onClose={onClose} title="Proyecto [9:16]" initialSnap="full">
      <div className="px-4 py-4">
        <div className="px-2 pt-1 pb-3">
          {editingName ? (
            <input
              type="text"
              autoFocus
              value={draftName}
              maxLength={120}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitName();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setDraftName(projectName);
                  setEditingName(false);
                }
              }}
              aria-label="Nombre del proyecto"
              className="w-full h-11 px-3 text-sm font-medium rounded-lg bg-white/5 border border-accent text-ink focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftName(projectName);
                setEditingName(true);
              }}
              title="Renombrar proyecto"
              className="w-full min-h-[48px] px-2 py-1.5 rounded-lg text-left hover:bg-white/5 transition-colors focus-ring"
            >
              <span className="block truncate text-sm font-semibold text-ink">{projectName}</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-ink-muted">
                <span className={['w-1.5 h-1.5 rounded-full shrink-0', isDirty ? 'bg-accent' : 'bg-emerald-400'].join(' ')} />
                {isDirty ? 'Sin guardar · toca el nombre para renombrar' : 'Guardado · toca el nombre para renombrar'}
              </span>
            </button>
          )}
        </div>

        <button type="button" className="project-action primary-action w-full disabled:opacity-50" onClick={() => runAndClose(onSaveProject)} disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar proyecto'}
        </button>
        <button type="button" className="project-action w-full mt-2 text-ink-muted hover:bg-editor-hover" onClick={() => runAndClose(onSaveProjectAs)} disabled={saving}>{saveAsLabel}</button>
        <div className="border-t border-editor-border my-3 pt-5 grid grid-cols-2 gap-3">
          <button type="button" className="project-action min-h-20 flex-col border border-editor-border bg-editor-hover" onClick={() => runAndClose(onOpenProjects)}>
            <span aria-hidden="true" className="font-mono text-signal">[=]</span> Mis proyectos
          </button>
          <button type="button" className="project-action min-h-20 flex-col border border-editor-border bg-editor-hover" onClick={() => runAndClose(onOpenProjectFile)}>
            <span aria-hidden="true" className="font-mono text-signal">[↗]</span> Abrir archivo
          </button>
        </div>
        {onReset && (
          <button type="button" className="project-action w-full bg-accent/10 text-signal" onClick={() => runAndClose(onReset)}>
            <span aria-hidden="true" className="font-mono">[+]</span> Nuevo proyecto
          </button>
        )}
      </div>
    </BottomSheet>
  );
}
