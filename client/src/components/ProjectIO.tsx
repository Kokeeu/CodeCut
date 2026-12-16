import { useRef, useState, useEffect, type ChangeEvent } from 'react';
import { backend } from '../lib/backend/index.ts';
import type { SavedProjectData } from '../hooks/useProjectState.ts';

export interface ProjectIOProps {
  onSave: () => SavedProjectData | null | undefined;
  onLoad: (data: SavedProjectData) => void | Promise<void>;
  onReset?: () => void;
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
}

function SaveIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none">
      <path d="M3 2h7l3 3v7a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M5 2v3h4V2M5 13V9h4v4" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

function LoadIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none">
      <path d="M3 2h7l3 3v7a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M5 8l2 2 2-2M7 5v5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ResetIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M3 7a4.2 4.2 0 1 0 1.2-3M3 2.5v2.7h2.7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function ProjectIO({ onSave, onLoad, onReset }: ProjectIOProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!error) return undefined;
    const t = setTimeout(() => setError(null), 3000);
    return () => clearTimeout(t);
  }, [error]);

  const handleSave = async () => {
    const data = onSave();
    if (!data) return;
    const json = JSON.stringify(data, null, 2);
    const suggestedName = `codecut-project-${Date.now()}.json`;
    if (backend.project?.saveProjectFile) {
      try {
        await backend.project.saveProjectFile(suggestedName, json);
      } catch (err) {
        setError(getErrorMessage(err, 'No se pudo guardar el proyecto'));
      }
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = suggestedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const loadFromText = (text: string) => {
    const data = JSON.parse(text) as SavedProjectData;
    if (!data || !data.version || !data.clips) {
      throw new Error('Archivo de proyecto inválido');
    }
    onLoad(data);
  };

  const handleOpen = async () => {
    if (!backend.project?.openProjectFile) {
      fileInputRef.current?.click();
      return;
    }
    setError(null);
    try {
      const opened = await backend.project.openProjectFile();
      if (!opened) return;
      loadFromText(opened.contents);
    } catch (err) {
      setError(getErrorMessage(err, 'No se pudo cargar el proyecto'));
    }
  };

  const handleLoad = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      loadFromText(text);
    } catch (err) {
      setError(getErrorMessage(err, 'No se pudo cargar el proyecto'));
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="relative flex items-center gap-0.5">
      <button
        type="button"
        onClick={handleSave}
        title="Guardar proyecto (.json)"
        aria-label="Guardar proyecto"
        className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-ink-muted hover:text-ink hover:bg-white/5 transition-all duration-150 focus-ring"
      >
        <SaveIcon />
      </button>
      <button
        type="button"
        onClick={handleOpen}
        title="Cargar proyecto (.json)"
        aria-label="Cargar proyecto"
        className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-ink-muted hover:text-ink hover:bg-white/5 transition-all duration-150 focus-ring"
      >
        <LoadIcon />
      </button>
      {onReset && (
        <button
          type="button"
          onClick={onReset}
          title="Reiniciar proyecto"
          aria-label="Reiniciar proyecto"
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-ink-muted hover:text-flare-soft hover:bg-flare/10 transition-all duration-150 focus-ring"
        >
          <ResetIcon />
        </button>
      )}
      <input ref={fileInputRef} type="file" accept=".json" onChange={handleLoad} className="hidden" />
      {error && (
        <span role="alert" className="absolute top-full mt-1 right-0 px-2.5 py-1 rounded-md text-[10px] text-flare-soft bg-editor-panel border border-flare/35 shadow-panel whitespace-nowrap z-50">
          {error}
        </span>
      )}
    </div>
  );
}
