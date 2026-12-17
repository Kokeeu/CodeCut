import { memo, type ReactNode } from 'react';

export type ToolRailId = 'media' | 'text' | 'images' | 'templates' | 'canvas';

export interface ToolRailProps {
  activeTool: string;
  panelOpen: boolean;
  onSelect: (toolId: ToolRailId) => void;
  variant?: 'rail' | 'bottom';
}

interface ToolRailItem {
  id: ToolRailId;
  label: string;
  icon: ReactNode;
}

const TOOLS: ReadonlyArray<ToolRailItem> = [
  {
    id: 'media',
    label: 'Medios',
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <rect x="2.5" y="4" width="15" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" />
        <path d="M2.5 13l4-3 3 2 3-2 5 3" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <circle cx="13.5" cy="8" r="1.25" fill="currentColor" />
      </svg>
    ),
  },
  {
    id: 'text',
    label: 'Texto',
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <path d="M4 4.5h12M10 4.5v11M7.5 15.5h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'images',
    label: 'Imágenes',
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <rect x="2.5" y="3.5" width="15" height="13" rx="2.2" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="7" cy="7.5" r="1.4" fill="currentColor" />
        <path d="M3.5 14l4.2-3.5 2.8 2.2 3-3 4 4.3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'templates',
    label: 'Plantillas',
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <rect x="2.5" y="2.5" width="6" height="6" rx="1.4" stroke="currentColor" strokeWidth="1.4" />
        <rect x="11.5" y="2.5" width="6" height="6" rx="1.4" stroke="currentColor" strokeWidth="1.4" />
        <rect x="2.5" y="11.5" width="6" height="6" rx="1.4" stroke="currentColor" strokeWidth="1.4" />
        <path d="M14.5 11.5v6M11.5 14.5h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'canvas',
    label: 'Lienzo',
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <rect x="5" y="2.5" width="10" height="15" rx="2" stroke="currentColor" strokeWidth="1.4" />
        <path d="M5 6.5h10M5 13.5h10" stroke="currentColor" strokeWidth="1.2" opacity="0.65" />
      </svg>
    ),
  },
];

export default memo(function ToolRail({ activeTool, panelOpen, onSelect, variant = 'rail' }: ToolRailProps) {
  if (variant === 'bottom') {
    return (
      <nav className="tool-rail pb-safe shrink-0 flex items-stretch border-t border-glass-border md:hidden" aria-label="Herramientas del editor">
        {TOOLS.map((tool) => {
          const active = activeTool === tool.id && panelOpen;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelect(tool.id)}
              aria-pressed={active}
              aria-label={tool.label}
              className={[
                'flex-1 min-h-[56px] py-1.5 flex flex-col items-center justify-center gap-1 transition-colors focus-ring',
                active ? 'text-accent bg-accent/[0.12]' : 'text-ink-muted hover:text-ink hover:bg-white/[0.045]',
              ].join(' ')}
            >
              {tool.icon}
              <span className="text-[11px] font-semibold leading-none">{tool.label}</span>
            </button>
          );
        })}
      </nav>
    );
  }
  return (
    <nav className="tool-rail h-full w-[64px] flex flex-col items-center py-3 border-r border-glass-border shrink-0" aria-label="Herramientas del editor">
      <div className="w-8 h-px bg-gradient-to-r from-transparent via-signal/60 to-transparent mb-3" />
      <div className="flex flex-col gap-2">
        {TOOLS.map((tool) => {
          const active = activeTool === tool.id && panelOpen;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelect(tool.id)}
              aria-pressed={active}
              title={tool.label}
              className={[
                'group relative w-[52px] h-[52px] py-1 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-200 focus-ring',
                active
                  ? 'bg-accent/[0.14] text-signal border border-accent/30 shadow-glow-accent-sm'
                  : 'text-ink-muted border border-transparent hover:text-ink hover:bg-white/[0.045]',
              ].join(' ')}
            >
              {tool.icon}
              <span className="text-[10px] font-semibold tracking-tight leading-none">{tool.label}</span>
              {active && <span className="absolute -left-[9px] top-2 bottom-2 w-0.5 bg-gradient-to-b from-signal via-accent to-flare rounded-full animate-rail-scan" />}
            </button>
          );
        })}
      </div>
      <div className="flex-1" />
      <div className="flex flex-col items-center gap-1.5 text-[10px] font-mono text-ink-subtle uppercase tracking-[0.14em] [writing-mode:vertical-rl] rotate-180 select-none">
        <span>Estudio</span>
        <span className="h-5 w-px bg-flare/50" />
        <span>9:16</span>
      </div>
    </nav>
  );
});
