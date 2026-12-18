import { useState, type ReactNode } from 'react';
import BottomSheet from './BottomSheet.tsx';

export type MobileDockContext = 'root' | 'clip' | 'text' | 'image' | 'audio';
export type MobileRootToolId = 'edit' | 'audio' | 'text' | 'stickers' | 'overlay' | 'templates' | 'adjust' | 'canvas' | 'media';
export type MobileContextActionId = 'split' | 'duplicate' | 'delete' | 'adjust' | 'inspector' | 'front' | 'back';

export interface MobileToolDockProps {
  context: MobileDockContext;
  onRootTool: (toolId: MobileRootToolId) => void;
  onContextAction: (actionId: MobileContextActionId) => void;
  onBack: () => void;
}

interface DockItem {
  id: string;
  label: string;
  icon: ReactNode;
  danger?: boolean;
}

function icon(path: ReactNode) {
  return (
    <svg width="21" height="21" viewBox="0 0 20 20" fill="none" aria-hidden="true">{path}</svg>
  );
}

const ROOT_TOOLS: Array<{ id: MobileRootToolId; label: string; icon: ReactNode }> = [
  { id: 'edit', label: 'Editar', icon: icon(<><circle cx="5" cy="6" r="2" stroke="currentColor" strokeWidth="1.4" /><circle cx="5" cy="14" r="2" stroke="currentColor" strokeWidth="1.4" /><path d="M6.8 7.3L16 10M6.8 12.7L16 10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></>) },
  { id: 'audio', label: 'Audio', icon: icon(<><path d="M7 15V6l8-1.5V13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /><circle cx="5" cy="15" r="2" stroke="currentColor" strokeWidth="1.4" /><circle cx="13" cy="13" r="2" stroke="currentColor" strokeWidth="1.4" /></>) },
  { id: 'text', label: 'Texto', icon: icon(<path d="M4 4.5h12M10 4.5v11M7.5 15.5h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />) },
  { id: 'stickers', label: 'Stickers', icon: icon(<><rect x="2.5" y="3.5" width="15" height="13" rx="2.2" stroke="currentColor" strokeWidth="1.4" /><circle cx="7" cy="7.5" r="1.4" fill="currentColor" /><path d="M3.5 14l4.2-3.5 2.8 2.2 3-3 4 4.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></>) },
  { id: 'overlay', label: 'Superponer', icon: icon(<><rect x="2.5" y="2.5" width="11" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" /><rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="#161618" stroke="currentColor" strokeWidth="1.4" /></>) },
  { id: 'templates', label: 'Plantillas', icon: icon(<><rect x="2.5" y="2.5" width="6" height="6" rx="1.4" stroke="currentColor" strokeWidth="1.4" /><rect x="11.5" y="2.5" width="6" height="6" rx="1.4" stroke="currentColor" strokeWidth="1.4" /><rect x="2.5" y="11.5" width="6" height="6" rx="1.4" stroke="currentColor" strokeWidth="1.4" /><path d="M14.5 11.5v6M11.5 14.5h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></>) },
  { id: 'adjust', label: 'Ajustar', icon: icon(<><path d="M3 6h9M16 6h1M3 10h3M10 10h7M3 14h11M18 14h-1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /><circle cx="14" cy="6" r="2" stroke="currentColor" strokeWidth="1.4" /><circle cx="8" cy="10" r="2" stroke="currentColor" strokeWidth="1.4" /><circle cx="16" cy="14" r="2" stroke="currentColor" strokeWidth="1.4" /></>) },
  { id: 'canvas', label: 'Lienzo', icon: icon(<><rect x="5" y="2.5" width="10" height="15" rx="2" stroke="currentColor" strokeWidth="1.4" /><path d="M5 6.5h10M5 13.5h10" stroke="currentColor" strokeWidth="1.2" opacity="0.65" /></>) },
  { id: 'media', label: 'Medios', icon: icon(<><rect x="2.5" y="4" width="15" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" /><path d="M2.5 13l4-3 3 2 3-2 5 3" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /><circle cx="13.5" cy="8" r="1.25" fill="currentColor" /></>) },
];

const CONTEXT_LABELS: Record<Exclude<MobileDockContext, 'root'>, string> = {
  clip: 'Clip',
  text: 'Texto',
  image: 'Imagen',
  audio: 'Audio',
};

function contextItems(context: Exclude<MobileDockContext, 'root'>): DockItem[] {
  const adjustItem: DockItem = {
    id: 'adjust',
    label: context === 'clip' ? 'Ajustar' : 'Editar',
    icon: icon(<><path d="M3 6h9M16 6h1M3 10h3M10 10h7M3 14h11M18 14h-1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /><circle cx="14" cy="6" r="2" stroke="currentColor" strokeWidth="1.4" /><circle cx="8" cy="10" r="2" stroke="currentColor" strokeWidth="1.4" /><circle cx="16" cy="14" r="2" stroke="currentColor" strokeWidth="1.4" /></>),
  };
  const duplicateItem: DockItem = {
    id: 'duplicate',
    label: 'Duplicar',
    icon: icon(<><rect x="6" y="6" width="11" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" /><path d="M13 6V4.5A1.5 1.5 0 0 0 11.5 3h-7A1.5 1.5 0 0 0 3 4.5v7A1.5 1.5 0 0 0 4.5 13H6" stroke="currentColor" strokeWidth="1.4" /></>),
  };
  const deleteItem: DockItem = {
    id: 'delete',
    label: 'Eliminar',
    danger: true,
    icon: icon(<path d="M3.5 5h13M8 5V3.5h4V5M5 5l.8 11h8.4L15 5M8.5 8.5v5M11.5 8.5v5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />),
  };
  if (context === 'clip') {
    return [
      { id: 'split', label: 'Dividir', icon: icon(<><circle cx="5" cy="6" r="2" stroke="currentColor" strokeWidth="1.4" /><circle cx="5" cy="14" r="2" stroke="currentColor" strokeWidth="1.4" /><path d="M6.8 7.3L16 10M6.8 12.7L16 10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></>) },
      duplicateItem,
      adjustItem,
      deleteItem,
    ];
  }
  if (context === 'image') {
    return [
      adjustItem,
      duplicateItem,
      { id: 'front', label: 'Frente', icon: icon(<path d="M10 3v10M5 8l5-5 5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />) },
      { id: 'back', label: 'Atrás', icon: icon(<path d="M10 17V7M5 12l5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />) },
      deleteItem,
    ];
  }
  if (context === 'audio') return [adjustItem, deleteItem];
  return [adjustItem, duplicateItem, deleteItem];
}

function DockButton({ item, onClick }: { item: DockItem; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={item.label}
      aria-label={item.label}
      className={[
        'touch-target-dock shrink-0 min-w-[66px] w-max min-h-[56px] px-2 py-1.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors focus-ring',
        item.danger ? 'text-flare-soft hover:bg-flare/10' : 'text-white/80 hover:text-white hover:bg-white/[0.07]',
      ].join(' ')}
    >
      {item.icon}
      <span className="whitespace-nowrap text-xs font-medium leading-none">{item.label}</span>
    </button>
  );
}

export default function MobileToolDock({ context, onRootTool, onContextAction, onBack }: MobileToolDockProps) {
  const isRoot = context === 'root';
  const [showAll, setShowAll] = useState(false);
  return (
    <nav className="flex shrink-0 bg-editor-panel border-t border-editor-border" aria-label={isRoot ? 'Herramientas de edición' : `Herramientas de ${CONTEXT_LABELS[context]}`}>
      <div key={context} className={`flex flex-1 items-stretch overflow-x-auto no-scrollbar py-1 ${isRoot ? 'mobile-tools' : ''}`}>
        {!isRoot && (
          <div className="sticky left-0 z-10 shrink-0 bg-editor-panel pr-1 mr-1 border-r border-white/10 flex">
            <button
              type="button"
              onClick={onBack}
              title="Volver a las herramientas"
              aria-label="Volver a las herramientas"
              className="touch-target-dock shrink-0 w-[52px] min-h-[56px] rounded-xl flex flex-col items-center justify-center gap-1 text-signal hover:bg-white/[0.07] transition-colors focus-ring"
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M12.5 4L7 10l5.5 6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="text-[11px] font-medium leading-none">Volver</span>
            </button>
          </div>
        )}
        {isRoot
          ? ROOT_TOOLS.map((tool) => (
            <DockButton key={tool.id} item={tool} onClick={() => onRootTool(tool.id)} />
          ))
          : contextItems(context).map((item) => (
            <DockButton key={item.id} item={item} onClick={() => onContextAction(item.id as MobileContextActionId)} />
          ))}
      </div>
      {isRoot && (
        <>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={showAll}
            aria-label="Más herramientas"
            onClick={() => setShowAll(true)}
            className="flex w-14 shrink-0 flex-col items-center justify-center gap-1 border-l border-editor-border text-signal focus-ring"
          >
            <span aria-hidden="true" className="font-mono text-sm leading-[21px]">[...]</span>
            <span className="text-xs font-medium leading-none">Más</span>
          </button>
          <BottomSheet open={showAll} onClose={() => setShowAll(false)} title="Todas las herramientas">
            <div className="grid grid-cols-3 justify-items-center gap-y-3 px-1 pt-3">
              {ROOT_TOOLS.map((tool) => (
                <DockButton key={tool.id} item={tool} onClick={() => {
                  setShowAll(false);
                  onRootTool(tool.id);
                }} />
              ))}
            </div>
          </BottomSheet>
        </>
      )}
    </nav>
  );
}
