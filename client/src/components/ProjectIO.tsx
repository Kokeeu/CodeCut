import { useState, useEffect } from 'react';
import { backend } from '../lib/backend/index.ts';
import type { ProjectStorageKind } from '../lib/backend/adapter.ts';

export interface ProjectIOProps {
  hasFiles: boolean;
  isDirty: boolean;
  storageKind: ProjectStorageKind;
  currentProjectPath: string | null;
  saving?: boolean;
  onSave: () => unknown | Promise<unknown>;
  onSaveAs: () => unknown | Promise<unknown>;
  onOpenFile: () => unknown | Promise<unknown>;
  onOpenProjects: () => void;
  onReset?: () => void;
}

function FolderProjectsIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M1.8 3.8A1.2 1.2 0 0 1 3 2.6h2.6l1.1 1.2H11a1.2 1.2 0 0 1 1.2 1.2v5.2A1.2 1.2 0 0 1 11 11.4H3a1.2 1.2 0 0 1-1.2-1.2V3.8Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

function SaveIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M3 2h7l3 3v7a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M5 2v3h4V2M5 13V9h4v4" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

function SaveAsIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M2.5 2h6.3l2.7 2.7v6.8a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M7 6v4M5 8h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

function LoadIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M3 2h7l3 3v7a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M5 8l2 2 2-2M7 5v5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function ProjectIO({
  hasFiles,
  isDirty,
  storageKind,
  currentProjectPath,
  saving = false,
  onSave,
  onSaveAs,
  onOpenFile,
  onOpenProjects,
  onReset,
}: ProjectIOProps) {
  const [error, setError] = useState<string | null>(null);
  const isAndroid = backend.capabilities.platform === 'android';

  useEffect(() => {
    if (!error) return undefined;
    const t = setTimeout(() => setError(null), 3000);
    return () => clearTimeout(t);
  }, [error]);

  const runAction = async (fn: () => unknown | Promise<unknown>, fallback: string) => {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : fallback);
    }
  };

  const saveLabel = storageKind === 'external' && currentProjectPath
    ? 'Guardar .siwocut (Ctrl+S)'
    : 'Guardar en biblioteca (Ctrl+S)';
  const saveAsLabel = isAndroid
    ? 'Exportar .siwocut…'
    : 'Guardar como .siwocut… (Ctrl+Shift+S)';
  const openLabel = isAndroid
    ? 'Importar .siwocut…'
    : 'Abrir proyecto (.siwocut / .codecut / .json)';

  return (
    <div className="relative flex items-center gap-0.5">
      <button
        type="button"
        onClick={onOpenProjects}
        title="Proyectos guardados y recientes"
        aria-label="Proyectos"
        aria-haspopup="dialog"
        className="inline-flex items-center gap-2 h-10 px-3 rounded-md text-sm font-medium text-ink bg-editor-surface border border-editor-border hover:border-signal transition-colors focus-ring"
      >
        <FolderProjectsIcon />
        <span className="hidden sm:inline">Proyectos</span>
      </button>

      {hasFiles && (
        <>
          <button
            type="button"
            disabled={saving}
            onClick={() => void runAction(onSave, 'No se pudo guardar el proyecto')}
            title={saveLabel}
            aria-label={saveLabel}
            className={[
              'inline-flex items-center gap-2 h-10 px-3 rounded-md text-sm font-medium transition-colors focus-ring disabled:opacity-45',
              isDirty
                ? 'text-signal bg-accent/10 border border-accent/25 hover:bg-accent/20'
                : 'text-ink hover:bg-white/5',
            ].join(' ')}
          >
            <SaveIcon />
            <span className="hidden lg:inline">{saving ? 'Guardando…' : 'Guardar'}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void runAction(onSaveAs, 'No se pudo exportar el archivo .siwocut')}
            title={saveAsLabel}
            aria-label={saveAsLabel}
            className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-ink-muted hover:text-ink hover:bg-white/5 transition-colors focus-ring disabled:opacity-45"
          >
            <SaveAsIcon />
          </button>
        </>
      )}

      <button
        type="button"
        onClick={() => void runAction(onOpenFile, 'No se pudo abrir el proyecto')}
        title={openLabel}
        aria-label={openLabel}
        className="inline-flex gap-2 items-center justify-center px-2.5 h-10 rounded-lg text-sm text-ink-muted hover:text-ink hover:bg-white/5 transition-colors focus-ring"
      >
        <LoadIcon />
        <span className="hidden xl:inline">Abrir</span>
      </button>

      {onReset && (
        <button
          type="button"
          onClick={onReset}
          title="Nuevo proyecto"
          aria-label="Nuevo proyecto"
          className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-signal hover:bg-accent/10 transition-colors focus-ring"
        >
          <span aria-hidden="true" className="font-mono text-sm">[+]</span>
        </button>
      )}

      {error && (
        <span role="alert" className="absolute top-full mt-1 right-0 px-2.5 py-1 rounded-md text-[10px] text-flare-soft bg-editor-panel border border-flare/35 shadow-panel whitespace-nowrap z-50">
          {error}
        </span>
      )}
    </div>
  );
}
