import { memo, useEffect, useState, type ReactNode } from 'react';
import ExportButton from './ExportButton.tsx';
import ProjectIO from './ProjectIO.tsx';
import UndoRedoButtons from './UndoRedoButtons.tsx';
import type { ProjectClip, ProjectMeta } from '../lib/projectDocument.ts';
import type { AudioTrackClip } from '../lib/audioTracks.ts';
import type { TransitionSpec } from '../lib/transitions.ts';
import type { ExportConfig } from '../lib/exportSettings.ts';
import type { ProjectMediaFile, ProjectSessionState } from '../hooks/useProjectState.ts';
import type { AutosaveStatus } from '../hooks/useProjectAutosave.ts';

export interface TopBarProps {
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

function LogoMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="logo-grad" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#d9f99d" />
          <stop offset="0.48" stopColor="#a3e635" />
          <stop offset="1" stopColor="#65a30d" />
        </linearGradient>
      </defs>
      <path d="M5 2h12l5 5v12a3 3 0 01-3 3H5a3 3 0 01-3-3V5a3 3 0 013-3z" fill="url(#logo-grad)" />
      <path d="M9 7.8l7.2 4.2L9 16.2V7.8z" fill="#071006" />
      <path d="M18.2 3.2l2.6 2.6-2.6 1.1V3.2z" fill="#3f6212" />
    </svg>
  );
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
        'inline-flex items-center justify-center rounded-lg transition-all duration-150 focus-ring disabled:opacity-30 disabled:cursor-not-allowed max-md:min-w-[44px] max-md:min-h-[44px]',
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
  exportConfig, onExportConfigChange, canUndo, canRedo, onUndo, onRedo,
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
    <header className="h-16 pt-safe studio-topbar backdrop-blur-xl border-b flex items-center px-2.5 sm:px-5 gap-1.5 sm:gap-3 shrink-0 relative z-30">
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

      <div className="flex items-center gap-2.5 min-w-0">
        <div className="relative shrink-0">
          <LogoMark size={28} />
          <span className="absolute -right-0.5 -bottom-0.5 w-2 h-2 rounded-full bg-signal border-2 border-editor-panel shadow-[0_0_8px_rgba(74,222,128,0.8)]" />
        </div>
        <div className="hidden sm:flex flex-col leading-none">
          <div className="flex items-baseline gap-1.5">
            <span className="display-font text-[13px] font-bold tracking-[0.08em] text-ink">SIWOCUT</span>
            <span className="text-[10px] text-signal font-mono tracking-[0.14em]">9:16</span>
          </div>
          <span className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-ink-muted">Estudio vertical</span>
        </div>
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
                    className="w-2 h-2 rounded-full bg-signal shrink-0 shadow-[0_0_6px_rgba(74,222,128,0.85)]"
                    title="Cambios sin guardar"
                    aria-label="Cambios sin guardar"
                  />
                )}
              </button>
            )}
          </div>
          <div className="vdivider hidden sm:block" />
          <UndoRedoButtons canUndo={canUndo} canRedo={canRedo} onUndo={onUndo} onRedo={onRedo} />
          <div className="vdivider hidden lg:block" />
          <div className="hidden lg:flex items-center gap-1.5 text-[10px] text-ink-muted">
            <div className="px-2.5 py-1.5 rounded-lg bg-glass-panel border border-glass-border">
              <span className="text-ink-muted uppercase tracking-wider">Medios</span>
              <span className="ml-1.5 font-mono text-ink font-semibold">{files.length}</span>
            </div>
            <div className="px-2.5 py-1.5 rounded-lg bg-glass-panel border border-glass-border">
              <span className="text-ink-muted uppercase tracking-wider">Clips</span>
              <span className="ml-1.5 font-mono text-ink font-semibold">{clips.length}</span>
            </div>
            <div className="px-2.5 py-1.5 rounded-lg bg-accent/[0.08] border border-accent/20 font-mono text-signal font-semibold tabular-nums">
              {formatTime(totalDuration)}
            </div>
          </div>
        </>
      )}

      <div className="flex-1" />

      {hasFiles && (
        <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-glass-panel border border-glass-border">
          <span
            className={[
              'w-1.5 h-1.5 rounded-full',
              autosaveStatus === 'error'
                ? 'bg-flare'
                : !projectSession.isDirty && projectSession.lastSavedAt
                  ? 'bg-emerald-400 shadow-[0_0_7px_rgba(52,211,153,0.65)]'
                  : autosaveStatus === 'saved'
                    ? 'bg-signal shadow-[0_0_7px_rgba(74,222,128,0.65)]'
                    : 'bg-ink-subtle',
            ].join(' ')}
          />
          <span className="text-[10px] font-semibold text-ink-muted uppercase tracking-wider">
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
        onReset={hasFiles ? onReset : undefined}
      />

      {hasFiles && (
        <>
          <div className="vdivider hidden sm:block" />
          <ExportButton files={files} clips={clips} audioTrack={audioTrack} transitions={transitions} meta={meta} exportConfig={exportConfig} onExportConfigChange={onExportConfigChange} />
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
