import { useEffect, useState, type ReactNode } from 'react';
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

function MenuRow({ onClick, disabled, danger, children }: {
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={[
        'w-full min-h-[48px] px-4 py-3 flex items-center gap-3 text-left text-sm font-medium rounded-xl transition-colors focus-ring disabled:opacity-40',
        danger ? 'text-flare-soft hover:bg-flare/10' : 'text-ink hover:bg-white/5',
      ].join(' ')}
    >
      {children}
    </button>
  );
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
  const openLabel = isAndroid ? 'Importar .siwocut…' : 'Abrir proyecto…';

  return (
    <BottomSheet open={open} onClose={onClose} title="Proyecto">
      <div className="px-2 pb-2">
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

        <MenuRow onClick={() => runAndClose(onSaveProject)} disabled={saving}>
          <span className="flex-1">{saving ? 'Guardando…' : 'Guardar'}</span>
          {isDirty && <span className="w-2 h-2 rounded-full bg-accent shrink-0" aria-hidden="true" />}
        </MenuRow>
        <MenuRow onClick={() => runAndClose(onSaveProjectAs)} disabled={saving}>{saveAsLabel}</MenuRow>
        <MenuRow onClick={() => runAndClose(onOpenProjects)}>Proyectos</MenuRow>
        <MenuRow onClick={() => runAndClose(onOpenProjectFile)}>{openLabel}</MenuRow>

        {onReset && (
          <>
            <div className="my-2 h-px bg-white/10" aria-hidden="true" />
            <MenuRow onClick={() => runAndClose(onReset)} danger>Nuevo proyecto</MenuRow>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
