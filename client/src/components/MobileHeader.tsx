import type { ReactNode } from 'react';

export interface MobileHeaderProps {
  projectName: string;
  isDirty: boolean;
  onOpenProjectMenu: () => void;
  exportButton: ReactNode;
}

function MenuIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export default function MobileHeader({ projectName, isDirty, onOpenProjectMenu, exportButton }: MobileHeaderProps) {
  return (
    <header className="h-14 shrink-0 relative z-30 flex items-center gap-1.5 px-2 bg-black border-b border-white/10">
      <button
        type="button"
        onClick={onOpenProjectMenu}
        title="Menú del proyecto"
        aria-label="Abrir menú del proyecto"
        className="relative shrink-0 w-11 h-11 rounded-full inline-flex items-center justify-center text-white hover:bg-white/10 transition-colors focus-ring"
      >
        <MenuIcon />
        {isDirty && (
          <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-accent" title="Cambios sin guardar" aria-label="Cambios sin guardar" />
        )}
      </button>
      <button
        type="button"
        onClick={onOpenProjectMenu}
        title={projectName}
        aria-label={`Proyecto ${projectName}. Abrir menú del proyecto`}
        className="flex-1 min-w-0 h-11 px-1 rounded-lg text-left text-[13px] font-semibold text-white truncate hover:bg-white/5 transition-colors focus-ring"
      >
        <span className="block truncate">{projectName}</span>
      </button>
      <div className="shrink-0 flex items-center">{exportButton}</div>
    </header>
  );
}
