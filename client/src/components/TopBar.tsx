import { memo, useEffect, useState, type ReactNode } from 'react';
import ExportButton from './ExportButton.tsx';
import type { ExportJobController } from '../hooks/useExportJob.ts';
import ProjectIO from './ProjectIO.tsx';
import UndoRedoButtons from './UndoRedoButtons.tsx';
import type { ProjectClip, ProjectMeta } from '../lib/projectDocument.ts';
import type { AudioTrackClip } from '../lib/audioTracks.ts';
import type { TransitionSpec } from '../lib/transitions.ts';
import type { ExportConfig } from '../lib/exportSettings.ts';
import type { ProjectMediaFile, ProjectSessionState } from '../hooks/useProjectState.ts';
import type { AutosaveStatus } from '../hooks/useProjectAutosave.ts';

export interface TopBarProps {
  exportJob: ExportJobController;
  projectSession: ProjectSessionState;
  onRenameProject: (nextName: string) => void;
  savingProject?: boolean;
  onSaveProject: () => unknown | Promise<unknown>;
  onSaveProjectAs: () => unknown | Promise<unknown>;
  onOpenProjectFile: () => unknown | Promise<unknown>;
  onOpenProjects: () => void;
  onReset?: () => void;
  files: ProjectMediaFile[];
  clips: ProjectClip[];
  audioTrack?: AudioTrackClip[];
  transitions: TransitionSpec[];
  meta: ProjectMeta;
  totalDuration: number;
  exportConfig: ExportConfig;
  onExportConfigChange: (config: ExportConfig) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onToggleLeftPanel: () => void;
  onToggleRightPanel: () => void;
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  onOpenShortcuts?: () => void;
  hasFiles: boolean;
  autosaveStatus?: AutosaveStatus;
}

interface IconButtonProps {
  onClick?: () => void;
  title: string;
  children: ReactNode;
  pressed?: boolean;
  className?: string;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function IconButton({ onClick, title, children, pressed, className = '' }: IconButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      aria-pressed={pressed}
      className={[
        'inline-flex items-center justify-center rounded-lg transition-all duration-150 focus-ring disabled:opacity-30 disabled:cursor-not-allowed',
        pressed ? 'text-signal bg-accent/[0.1] hover:bg-accent/[0.16]' : 'text-ink-muted hover:text-ink hover:bg-white/5',
        className,
      ].join(' ')}
    >
      {children}
    </button>
  );
}

function PanelLeftIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="3" width="12" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M6 3v10" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function PanelRightIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="3" width="12" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10 3v10" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export default memo(function TopBar({
  projectSession, onRenameProject, savingProject,
  onSaveProject, onSaveProjectAs, onOpenProjectFile, onOpenProjects, onReset,
  files, clips, audioTrack = [], transitions, meta, totalDuration,
  exportJob, exportConfig, onExportConfigChange, canUndo, canRedo, onUndo, onRedo,
  onToggleLeftPanel, onToggleRightPanel, leftPanelOpen, rightPanelOpen,
  onOpenShortcuts, hasFiles, autosaveStatus,
}: TopBarProps) {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectSession.currentProjectName);

  useEffect(() => {
    if (!editingName) {
      setDraftName(projectSession.currentProjectName);
    }
  }, [projectSession.currentProjectName, editingName]);

  const commitName = () => {
    setEditingName(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== projectSession.currentProjectName) {
      onRenameProject(trimmed);
    } else {
      setDraftName(projectSession.currentProjectName);
    }
  };

  return (
    <header className="h-14 studio-topbar border-b flex items-center px-2.5 xl:px-4 gap-1.5 xl:gap-3 shrink-0 relative z-30">
      {hasFiles && (
        <IconButton
          onClick={onToggleLeftPanel}
          title={leftPanelOpen ? 'Cerrar biblioteca' : 'Abrir biblioteca'}
          pressed={leftPanelOpen}
          className="w-9 h-9"
        >
          <PanelLeftIcon />
        </IconButton>
      )}

      <div className="flex items-center gap-2 shrink-0" aria-label="SiwoCut">
        <span className="font-mono text-lg font-bold text-signal leading-none" aria-hidden="true">[▶]</span>
        <span className={`display-font font-bold text-base tracking-wide ${hasFiles ? 'hidden lg:inline' : ''}`}>SiwoCut<span className="text-signal" aria-hidden="true">_</span></span>
      </div>

      {hasFiles && (
        <>
          <div className="vdivider hidden sm:block" />
          <div className="flex items-center gap-1.5 min-w-0 max-w-[140px] sm:max-w-[200px]">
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
                    setDraftName(projectSession.currentProjectName);
                    setEditingName(false);
                  }
                }}
                aria-label="Nombre del proyecto"
                className="h-7 px-2 py-0.5 text-xs font-medium rounded-md bg-editor-surface border border-accent text-ink w-full focus:outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setDraftName(projectSession.currentProjectName);
                  setEditingName(true);
                }}
                title={
                  projectSession.currentProjectPath
                    ? `${projectSession.currentProjectName} (${projectSession.currentProjectPath}) · clic para renombrar`
                    : `${projectSession.currentProjectName} · clic para renombrar`
                }
                className="inline-flex items-center gap-1.5 min-w-0 px-2 py-1 rounded-lg hover:bg-white/5 text-xs font-medium text-ink transition-colors focus-ring"
              >
                <span className="truncate">{projectSession.currentProjectName}</span>
                {projectSession.isDirty && (
                  <span
                    className="w-2 h-2 rounded-full bg-signal shrink-0"
                    title="Cambios sin guardar"
                    aria-label="Cambios sin guardar"
                  />
                )}
              </button>
            )}
          </div>
          <div className="vdivider hidden sm:block" />
          <UndoRedoButtons canUndo={canUndo} canRedo={canRedo} onUndo={onUndo} onRedo={onRedo} />
          <div className="hidden 2xl:flex items-center gap-3 text-xs font-mono text-ink-muted">
            <span>{files.length} {files.length === 1 ? 'medio' : 'medios'}</span>
            <span aria-hidden="true">/</span>
            <span>{clips.length} {clips.length === 1 ? 'clip' : 'clips'}</span>
            <span className="text-signal">[{formatTime(totalDuration)}]</span>
          </div>
        </>
      )}

      <div className="flex-1" />

      {hasFiles && (
        <div className="hidden xl:flex items-center gap-1.5 px-1 py-1.5">
          <span
            className={[
              'w-1.5 h-1.5 rounded-full',
              autosaveStatus === 'error'
                ? 'bg-flare'
                : !projectSession.isDirty && projectSession.lastSavedAt
                  ? 'bg-success'
                  : autosaveStatus === 'saved'
                    ? 'bg-signal'
                    : 'bg-ink-subtle',
            ].join(' ')}
          />
          <span className="text-[11px] font-mono text-ink-muted">
            {autosaveStatus === 'error'
              ? 'Error al guardar'
              : !projectSession.isDirty && projectSession.lastSavedAt
                ? 'Guardado'
                : autosaveStatus === 'saved'
                  ? 'Borrador'
                  : projectSession.isDirty
                    ? 'Sin guardar'
                    : 'Listo'}
          </span>
        </div>
      )}

      {onOpenShortcuts && (
        <IconButton
          onClick={onOpenShortcuts}
          title="Atajos de teclado (?)"
          className="w-8 h-8 font-mono text-xs font-semibold"
        >
          ?
        </IconButton>
      )}

      {hasFiles && (
        <>
          <ProjectIO
            hasFiles={hasFiles}
            isDirty={projectSession.isDirty}
            storageKind={projectSession.storageKind}
            currentProjectPath={projectSession.currentProjectPath}
            saving={savingProject}
            onSave={onSaveProject}
            onSaveAs={onSaveProjectAs}
            onOpenFile={onOpenProjectFile}
            onOpenProjects={onOpenProjects}
            onReset={onReset}
          />
          <div className="vdivider hidden sm:block" />
          <ExportButton exportJob={exportJob} files={files} clips={clips} audioTrack={audioTrack} transitions={transitions} meta={meta} exportConfig={exportConfig} onExportConfigChange={onExportConfigChange} />
          <IconButton
            onClick={onToggleRightPanel}
            title={rightPanelOpen ? 'Cerrar inspector' : 'Abrir inspector'}
            pressed={rightPanelOpen}
            className="w-9 h-9"
          >
            <PanelRightIcon />
          </IconButton>
        </>
      )}
    </header>
  );
});
