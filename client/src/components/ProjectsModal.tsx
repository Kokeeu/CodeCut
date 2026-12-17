import { useEffect, useMemo, useRef, useState } from 'react';
import ConfirmDialog from './ConfirmDialog.tsx';
import type { ProjectStorageKind, ProjectSummary } from '../lib/backend/adapter.ts';
import { backend } from '../lib/backend/index.ts';

export interface ProjectGallerySectionProps {
  projects: ProjectSummary[];
  loading?: boolean;
  currentProjectId?: string;
  compact?: boolean;
  onOpenProject: (project: ProjectSummary) => void | Promise<void>;
  onRenameProject: (projectId: string, newName: string) => void | Promise<void>;
  onDuplicateProject: (project: ProjectSummary) => void | Promise<void>;
  onDeleteProject: (project: ProjectSummary) => void | Promise<void>;
}

export interface ProjectsModalProps extends ProjectGallerySectionProps {
  open: boolean;
  hasActiveFiles: boolean;
  onClose: () => void;
  onOpenExternalFile: () => void | Promise<void>;
  onCreateNewProject?: () => void;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatUpdatedDate(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return '';
  try {
    return new Intl.DateTimeFormat('es', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestampMs));
  } catch {
    return '';
  }
}

function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M2.5 2.5l9 9M11.5 2.5l-9 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function FilmPlaceholderIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true" className="text-ink-subtle">
      <rect x="3" y="4" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8.5 7.5l4.5 2.5-4.5 2.5V7.5Z" fill="currentColor" />
    </svg>
  );
}

export function ProjectGallerySection({
  projects,
  loading = false,
  currentProjectId,
  compact = false,
  onOpenProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
}: ProjectGallerySectionProps) {
  const [query, setQuery] = useState('');
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<ProjectSummary | null>(null);

  const filtered = useMemo(() => {
    const clean = query.trim().toLowerCase();
    const list = clean
      ? projects.filter((item) => item.name.toLowerCase().includes(clean))
      : projects;
    return compact ? list.slice(0, 6) : list;
  }, [projects, query, compact]);

  const entryKey = (item: ProjectSummary) => `${item.kind}:${item.id}:${item.filePath || ''}`;

  const commitRename = async (item: ProjectSummary) => {
    setRenamingKey(null);
    const trimmed = renameDraft.trim();
    if (!trimmed || trimmed === item.name) return;
    await onRenameProject(item.id, trimmed);
  };

  if (loading && projects.length === 0) {
    return (
      <div className="py-6 text-center text-xs text-ink-muted">Cargando proyectos…</div>
    );
  }

  if (projects.length === 0) {
    return (
      <div className="py-6 text-center rounded-xl border border-dashed border-glass-border bg-glass-panel/50 px-4">
        <p className="text-xs font-medium text-ink">Aún no hay proyectos guardados</p>
        <p className="text-[11px] text-ink-muted mt-1">
          Guarda tu primer proyecto y aparecerá aquí con su portada y duración para retomarlo cuando quieras.
        </p>
      </div>
    );
  }

  return (
    <>
      {!compact && projects.length > 4 && (
        <div className="mb-3">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar proyecto por nombre…"
            aria-label="Buscar proyecto"
            className="w-full h-8 px-3 rounded-lg bg-editor-surface border border-editor-border text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent"
          />
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="py-6 text-center text-xs text-ink-muted">
          No hay proyectos que coincidan con «{query}». Prueba con otro nombre o borra la búsqueda.
        </div>
      ) : (
        <div className={compact ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5' : 'grid grid-cols-1 sm:grid-cols-2 gap-3'}>
          {filtered.map((item) => {
            const key = entryKey(item);
            const isActive = item.id === currentProjectId && item.kind === 'library';
            const isLibrary = item.kind === 'library';
            const isRenaming = renamingKey === key;
            const unavailable = !item.fileExists;

            return (
              <div
                key={key}
                className={[
                  'group rounded-xl border bg-editor-surface/90 p-2.5 flex gap-3 transition-all',
                  isActive
                    ? 'border-accent/55 bg-accent/[0.06]'
                    : 'border-glass-border hover:border-glass-border-strong',
                ].join(' ')}
              >
                <button
                  type="button"
                  disabled={unavailable}
                  onClick={() => void onOpenProject(item)}
                  title={unavailable ? 'Archivo no disponible' : `Abrir «${item.name}»`}
                  className="w-12 h-20 rounded-lg overflow-hidden bg-gradient-to-b from-slate-800/80 to-slate-950 border border-glass-border shrink-0 flex items-center justify-center focus-ring disabled:opacity-45"
                >
                  {item.coverDataUrl ? (
                    <img
                      src={item.coverDataUrl}
                      alt={`Portada de ${item.name}`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <FilmPlaceholderIcon />
                  )}
                </button>

                <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                  <div>
                    <div className="flex items-start justify-between gap-1.5">
                      {isRenaming ? (
                        <input
                          type="text"
                          autoFocus
                          value={renameDraft}
                          maxLength={120}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => void commitRename(item)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void commitRename(item);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setRenamingKey(null);
                            }
                          }}
                          className="h-6 px-1.5 text-xs font-medium rounded bg-editor-panel border border-accent text-ink w-full focus:outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          disabled={unavailable}
                          onClick={() => void onOpenProject(item)}
                          className="text-left text-xs font-semibold text-ink hover:text-signal truncate focus-ring rounded disabled:opacity-50"
                          title={item.filePath || item.name}
                        >
                          {item.name}
                        </button>
                      )}
                      <span
                        className={[
                          'px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider shrink-0',
                          unavailable
                            ? 'bg-flare/15 text-flare-soft'
                            : isLibrary
                              ? 'bg-accent/15 text-signal'
                              : 'bg-white/10 text-ink-muted',
                        ].join(' ')}
                      >
                        {unavailable ? 'No encontrado' : isLibrary ? 'Biblioteca' : 'Archivo'}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center gap-1.5 text-[10px] font-mono text-ink-muted">
                      <span>{item.clipCount} {item.clipCount === 1 ? 'clip' : 'clips'}</span>
                      <span className="text-ink-subtle">·</span>
                      <span>{formatDuration(item.durationSec)}</span>
                      {item.updatedAt > 0 && (
                        <>
                          <span className="text-ink-subtle">·</span>
                          <span className="truncate">{formatUpdatedDate(item.updatedAt)}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 flex-wrap">
                    <button
                      type="button"
                      disabled={unavailable}
                      onClick={() => void onOpenProject(item)}
                      className="h-6 px-2 rounded-md bg-accent/15 border border-accent/35 text-[10px] font-semibold text-signal hover:bg-accent/25 disabled:opacity-40 focus-ring"
                    >
                      Abrir
                    </button>
                    {isLibrary && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingKey(key);
                            setRenameDraft(item.name);
                          }}
                          className="h-6 px-2 rounded-md border border-glass-border text-[10px] text-ink-muted hover:text-ink hover:bg-white/5 focus-ring"
                        >
                          Renombrar
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDuplicateProject(item)}
                          className="h-6 px-2 rounded-md border border-glass-border text-[10px] text-ink-muted hover:text-ink hover:bg-white/5 focus-ring"
                        >
                          Duplicar
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (isLibrary) {
                          setConfirmDelete(item);
                        } else {
                          void onDeleteProject(item);
                        }
                      }}
                      className="h-6 px-2 rounded-md border border-glass-border text-[10px] text-ink-muted hover:text-flare-soft hover:border-flare/35 hover:bg-flare/10 focus-ring ml-auto"
                    >
                      {isLibrary ? 'Borrar' : 'Quitar'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="¿Eliminar proyecto de la biblioteca?"
        message={confirmDelete
          ? `Se eliminará «${confirmDelete.name}» de la biblioteca local. Tus videos originales en disco no se tocarán.`
          : undefined}
        confirmLabel="Eliminar"
        cancelLabel="Cancelar"
        variant="danger"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          const target = confirmDelete;
          setConfirmDelete(null);
          if (target) void onDeleteProject(target);
        }}
      />
    </>
  );
}

export default function ProjectsModal({
  open,
  hasActiveFiles,
  onClose,
  onOpenExternalFile,
  onCreateNewProject,
  ...galleryProps
}: ProjectsModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const isAndroid = backend.capabilities.platform === 'android';

  useEffect(() => {
    if (!open) return undefined;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div data-modal-open="true" className="fixed inset-0 z-[210] flex items-center justify-center p-3 sm:p-6">
      <button
        type="button"
        className="absolute inset-0 bg-black/75 backdrop-blur-sm"
        onClick={onClose}
        aria-label="Cerrar galería de proyectos"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="projects-modal-title"
        tabIndex={-1}
        className="relative w-full max-w-3xl max-h-[88vh] overflow-hidden rounded-2xl bg-editor-panel border border-glass-border shadow-2xl flex flex-col outline-none animate-scale-in"
      >
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-glass-border">
          <div>
            <h2 id="projects-modal-title" className="text-sm font-semibold text-ink">
              Proyectos
            </h2>
            <p className="text-[11px] text-ink-muted">
              Biblioteca local gestionada y archivos <span className="font-mono">.siwocut</span> recientes (sin duplicar videos).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onOpenExternalFile()}
              className="h-8 px-3 rounded-lg border border-glass-border bg-glass-panel hover:border-accent/40 text-xs font-medium text-ink focus-ring"
            >
              {isAndroid ? 'Importar .siwocut…' : 'Abrir .siwocut…'}
            </button>
            {hasActiveFiles && onCreateNewProject && (
              <button
                type="button"
                onClick={onCreateNewProject}
                className="h-8 max-md:min-h-[44px] px-3 rounded-lg bg-accent hover:bg-accent-hover text-xs font-semibold text-[#071006] focus-ring"
              >
                Nuevo proyecto
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-white/5 focus-ring"
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 scrollbar-thin">
          <ProjectGallerySection {...galleryProps} />
        </div>
      </div>
    </div>
  );
}
