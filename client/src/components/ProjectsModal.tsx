import { useMemo, useState } from 'react';
import ConfirmDialog from './ConfirmDialog.tsx';
import ProjectDialog, { ProjectCover } from './ProjectDialog.tsx';
import type { ProjectStorageKind, ProjectSummary } from '../lib/backend/adapter.ts';

export interface ProjectBrowserProps {
  projects: ProjectSummary[];
  loading: boolean;
  currentProjectId?: string;
  currentProjectPath?: string | null;
  onOpenExternalFile: () => void;
  onCreateNewProject: () => void;
  onOpenProject: (project: ProjectSummary) => void;
  onRenameProject: (projectId: string, newName: string) => Promise<boolean>;
  onDuplicateProject: (project: ProjectSummary) => Promise<boolean>;
  onDeleteProject: (project: ProjectSummary) => Promise<void>;
}

const dateFormat = new Intl.DateTimeFormat('es', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

function formatUpdatedDate(timestamp: number) {
  const date = new Date(timestamp);
  return timestamp > 0 && Number.isFinite(date.getTime()) ? dateFormat.format(date) : '';
}

function ProjectActions({ home, onCreateNewProject, onOpenExternalFile }: Pick<ProjectBrowserProps, 'onCreateNewProject' | 'onOpenExternalFile'> & { home: boolean }) {
  return (
    <div className={`grid grid-cols-2 gap-3 sm:gap-5 ${home ? 'mb-7 sm:mb-10' : 'mb-5 sm:flex sm:justify-end sm:gap-3'}`}>
      <button
        type="button"
        onClick={onCreateNewProject}
        className={`project-action primary-action ${home ? 'project-action-tile' : ''}`}
      >
        <span className="font-mono text-lg leading-none" aria-hidden="true">[+]</span>
        <span>
          <span className={home ? 'project-action-title' : ''}>Nuevo proyecto</span>
          {home && <span className="hidden sm:block text-sm text-white/90 mt-1.5 font-medium">Crear un video vertical</span>}
        </span>
        {home && (
          <svg className="project-action-art" viewBox="0 0 200 120" fill="none" aria-hidden="true">
            <path d="M0 24h198M0 96h198" stroke="currentColor" opacity=".32" strokeDasharray="2 5" />
            {Array.from({ length: 38 }, (_, i) => {
              const h = 4 + Math.abs(Math.sin(i * 0.74) * Math.sin(i * 0.2)) * 30;
              return <path key={i} d={`M${i * 5 + 6} ${60 - h}v${2 * h}`} stroke="currentColor" strokeWidth="2" opacity={0.18 + i / 68} />;
            })}
            <path d="M112 12v96m-6-96h12v6l-6 6-6-6z" stroke="currentColor" fill="currentColor" />
          </svg>
        )}
      </button>
      <button
        type="button"
        onClick={onOpenExternalFile}
        title="Abrir un archivo de proyecto .siwocut"
        className={`project-action border border-glass-border-strong bg-editor-surface hover:bg-editor-hover hover:border-signal text-ink ${home ? 'project-action-tile' : ''}`}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" className="shrink-0 text-signal" stroke="currentColor" strokeWidth="1.7" fill="none" aria-hidden="true">
          <path d="M2 19V6a2 2 0 0 1 2-2h5l2 2h8a2 2 0 0 1 2 2v2M2 19l3-9h18l-3 9a1 1 0 0 1-1 1H3l-1-1Z" strokeLinejoin="round" />
        </svg>
        <span>
          <span className={home ? 'project-action-title' : ''}>Abrir proyecto</span>
          {home && <span className="hidden sm:block text-sm text-ink-muted mt-1.5 font-medium">Elegir un archivo <span className="font-mono">.siwocut</span></span>}
        </span>
        {home && (
          <svg className="project-action-art text-signal" viewBox="0 0 200 120" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <g key={i} transform={`translate(${i * 28} 0)`} opacity={0.2 + i * 0.25}>
                <rect x="54" y="16" width="50" height="88" rx="4" fill="var(--color-surface)" />
                <path d="M60 24h38M60 96h38" strokeDasharray="3 4" />
              </g>
            ))}
            <path d="M130 49v22l16-11z" fill="currentColor" />
          </svg>
        )}
      </button>
    </div>
  );
}

function ProjectOptions({ item, onClose, onRenameProject, onDuplicateProject, onDeleteProject }: Pick<ProjectBrowserProps, 'onRenameProject' | 'onDuplicateProject' | 'onDeleteProject'> & { item: ProjectSummary; onClose: () => void }) {
  const [name, setName] = useState(item.name);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isLibrary = item.kind === 'library';
  const run = async (action: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    try {
      if (await action()) onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ProjectDialog title="Opciones del proyecto" onClose={onClose} busy={busy}>
        <div className="flex items-center gap-4 mb-5">
          <div className="w-28 aspect-video shrink-0 rounded-lg overflow-hidden"><ProjectCover src={item.coverDataUrl} duration={item.durationSec} /></div>
          <div className="min-w-0">
            <p className="font-semibold text-base break-words">{item.name}</p>
            <p className="text-xs mt-1 text-ink-muted break-all">{isLibrary ? 'Biblioteca de SiwoCut' : item.filePath}</p>
          </div>
        </div>
        {isLibrary && (
          <form className="mb-4" onSubmit={(event) => {
            event.preventDefault();
            if (name.trim() && name.trim() !== item.name) void run(() => onRenameProject(item.id, name.trim()));
          }}>
            <label className="block text-sm text-ink-muted" htmlFor="rename-project">Nombre del proyecto</label>
            <input id="rename-project" type="text" className="project-name-field" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} disabled={busy} />
            <button type="submit" disabled={busy || !name.trim() || name.trim() === item.name} className="project-action primary-action w-full mt-3 disabled:opacity-40">
              Guardar nombre
            </button>
          </form>
        )}
        <div className="flex flex-col sm:flex-row gap-3 border-t border-editor-border pt-4">
          {isLibrary && (
            <button type="button" disabled={busy || !item.fileExists} onClick={() => void run(() => onDuplicateProject(item))} className="project-action flex-1 border border-editor-border hover:bg-editor-hover disabled:opacity-40">Duplicar proyecto</button>
          )}
          <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)} className="project-action flex-1 text-flare-soft border border-flare/30 hover:bg-flare/10">
            {isLibrary ? 'Eliminar proyecto' : 'Quitar de recientes'}
          </button>
        </div>
      </ProjectDialog>
      <ConfirmDialog
        open={confirmDelete}
        title={isLibrary ? '¿Eliminar proyecto?' : '¿Quitar de recientes?'}
        message={isLibrary
          ? `Se eliminará «${item.name}» de la biblioteca. Tus videos originales se conservarán.`
          : `«${item.name}» dejará de aparecer en esta lista. El archivo se conservará.`}
        confirmLabel={isLibrary ? 'Eliminar' : 'Quitar'}
        cancelLabel="Cancelar"
        variant="danger"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => { onClose(); void onDeleteProject(item); }}
      />
    </>
  );
}

const filters: { id: 'all' | ProjectStorageKind; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'library', label: 'Biblioteca' },
  { id: 'external', label: 'Archivos' },
];

export function ProjectBrowser({ home = false, ...props }: ProjectBrowserProps & { home?: boolean }) {
  const { projects, loading, currentProjectId, currentProjectPath, onOpenProject } = props;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | ProjectStorageKind>('all');
  const [listView, setListView] = useState(false);
  const [options, setOptions] = useState<ProjectSummary | null>(null);
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return projects.filter((item) => (filter === 'all' || filter === item.kind)
      && item.name.toLocaleLowerCase().includes(term)).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [projects, filter, query]);

  return (
    <>
      <ProjectActions home={home} onCreateNewProject={props.onCreateNewProject} onOpenExternalFile={props.onOpenExternalFile} />
      <section aria-label="Proyectos recientes">
        <div className="flex items-center gap-3 flex-wrap mb-3 sm:mb-4">
          <h2 className="flex-1 flex items-baseline gap-2 display-font font-bold text-xl sm:text-2xl tracking-tight">
            Recientes <span className="text-signal text-sm font-mono tracking-normal">[{projects.length}]</span>
          </h2>
          {projects.length > 0 && (
            <>
              <label className="order-last sm:order-none w-full sm:w-72 relative">
                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" className="absolute top-1/2 -translate-y-1/2 left-3 text-ink-muted">
                  <circle cx="8" cy="8" r="5.5" /><path d="m12 12 5 5" />
                </svg>
                <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por nombre" aria-label="Buscar proyecto por nombre" className="w-full h-11 pl-10 pr-3 rounded-lg text-sm border border-editor-border bg-editor-surface focus-ring" />
              </label>
              <div role="group" aria-label="Vista de proyectos" className="flex rounded-lg bg-editor-surface border border-editor-border">
                {[false, true].map((list) => (
                  <button key={String(list)} type="button" title={list ? 'Lista' : 'Cuadrícula'} aria-label={list ? 'Ver como lista' : 'Ver como cuadrícula'} aria-pressed={list === listView} onClick={() => setListView(list)}
                    className={`h-11 w-11 grid place-items-center rounded-md focus-ring ${list === listView ? 'text-signal bg-accent/15' : 'text-ink-muted hover:text-ink'}`}>
                    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                      {list ? <path d="M1 3h2m3 0h11M1 9h2m3 0h11M1 15h2m3 0h11" /> : <path d="M2 2h5v5H2zM11 2h5v5h-5zM2 11h5v5H2zM11 11h5v5h-5z" />}
                    </svg>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        {projects.length > 0 && (filter !== 'all' || projects.some((item) => item.kind === 'external')) && (
          <div className="flex mb-4 gap-1 border-b border-editor-border" role="group" aria-label="Filtrar proyectos">
            {filters.map(({ id, label }) => (
              <button type="button" key={id} onClick={() => setFilter(id)} aria-pressed={id === filter} className={`min-h-11 px-3 text-sm font-medium border-b-2 focus-ring ${filter === id ? 'border-accent text-signal' : 'border-transparent text-ink-muted hover:text-ink'}`}>{label}</button>
            ))}
          </div>
        )}
        {filtered.length === 0 ? (
          <div role="status" className="py-10 sm:py-16 px-3 text-center rounded-xl border border-dashed border-editor-border">
            <span aria-hidden="true" className="font-mono text-2xl text-signal">[ / ]</span>
            <p className="mt-3 font-semibold text-base">{loading ? 'Cargando proyectos…' : projects.length ? 'No encontramos proyectos' : 'Aquí verás tus proyectos guardados'}</p>
            {!loading && (projects.length ? (
              <button type="button" onClick={() => { setQuery(''); setFilter('all'); }} className="min-h-11 text-sm text-signal focus-ring">Limpiar búsqueda y filtros</button>
            ) : (
              <p className="mt-1.5 text-sm text-ink-muted">Crea un proyecto o abre un archivo .siwocut para continuar editando.</p>
            ))}
          </div>
        ) : (
          <div className={listView ? 'grid gap-2' : 'grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-x-3 gap-y-5 sm:gap-5'}>
            {filtered.map((item) => {
              const isActive = currentProjectPath
                ? item.kind === 'external' && item.filePath === currentProjectPath
                : item.kind === 'library' && currentProjectId === item.id;
              const available = item.fileExists && (item.kind === 'library' || Boolean(item.filePath));
              return (
                <article key={`${item.kind}:${item.id}:${item.filePath ?? ''}`} className={`relative min-w-0 rounded-lg border bg-editor-surface transition-colors ${isActive ? 'border-signal' : 'border-editor-border hover:border-glass-border-strong'}`}>
                  <button type="button" disabled={!available}
                    aria-label={available ? `Abrir proyecto ${item.name}` : `${item.name}, archivo no encontrado`}
                    title={item.filePath || item.name} onClick={() => onOpenProject(item)}
                    className={`group w-full min-w-0 rounded-lg text-left focus-ring ${listView ? 'flex items-center gap-3 p-2 pr-12 sm:gap-5' : 'block'}`}>
                    <span className={`relative block overflow-hidden ${listView ? 'shrink-0 w-24 sm:w-36 aspect-video rounded-md' : 'aspect-video rounded-t-lg'}`}>
                      <ProjectCover src={item.coverDataUrl} duration={item.durationSec} />
                      {available && (
                        <span className="absolute inset-0 hidden md:grid place-items-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 bg-black/40 transition-opacity">
                          <span className="primary-action rounded-lg px-4 py-2 text-sm">Abrir</span>
                        </span>
                      )}
                    </span>
                    <span className={`block min-w-0 ${listView ? 'flex-1' : 'px-2.5 py-3 sm:px-3.5'}`}>
                      <span className={`line-clamp-2 break-words text-sm sm:text-base font-semibold group-hover:text-signal ${listView ? '' : 'pr-8 min-h-10 sm:min-h-12'}`}>{item.name}</span>
                      <span className="mt-1 block text-xs text-ink-muted">
                        {available ? (
                          <>
                            <span className={isActive ? 'text-signal' : ''}>{isActive ? 'En edición' : item.kind === 'library' ? 'Biblioteca' : 'Archivo'}</span>
                            <span> · {item.clipCount} {item.clipCount === 1 ? 'clip' : 'clips'}</span>
                          </>
                        ) : <span className="text-flare-soft">Archivo no encontrado</span>}
                      </span>
                      {item.updatedAt > 0 && <span className="block text-xs text-ink-subtle mt-1">{formatUpdatedDate(item.updatedAt)}</span>}
                    </span>
                    {listView && available && <span className="hidden sm:inline-flex px-4 h-10 items-center text-sm text-signal bg-accent/10 rounded-md">Abrir</span>}
                  </button>
                  <button type="button" onClick={() => setOptions(item)} aria-label={`Opciones de ${item.name}`} title="Opciones del proyecto"
                    className={`absolute right-0 w-11 h-11 grid place-items-center rounded-md focus-ring text-ink-muted hover:text-ink hover:bg-editor-hover ${listView ? 'top-1/2 -translate-y-1/2' : 'top-0 mt-[56.25%]'}`}>
                    <svg width="20" height="16" viewBox="0 0 20 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.7" /><circle cx="10" cy="8" r="1.7" /><circle cx="17" cy="8" r="1.7" /></svg>
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>
      {options && <ProjectOptions item={options} onClose={() => setOptions(null)} onRenameProject={props.onRenameProject} onDuplicateProject={props.onDuplicateProject} onDeleteProject={props.onDeleteProject} />}
    </>
  );
}

export default function ProjectsModal({ open, onClose, ...props }: ProjectBrowserProps & { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <ProjectDialog title="Mis proyectos" onClose={onClose} library>
      <ProjectBrowser {...props} />
    </ProjectDialog>
  );
}
