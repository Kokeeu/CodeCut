import { memo } from 'react';
import FilePool from './FilePool.jsx';
import TemplatesPanel from './TemplatesPanel.jsx';
import VideoUploader from './VideoUploader.jsx';
import YouTubeImporter from './YouTubeImporter.jsx';
import { MAX_MEDIA_FILES } from '../lib/mediaImport.js';
import { TEXT_PRESETS } from '../lib/textPresets.js';
import { FONT_CSS } from '../lib/fonts.js';

const TABS = [
  { id: 'media', label: 'Medios' },
  { id: 'text', label: 'Texto' },
  { id: 'templates', label: 'Plantillas' },
];

function MediaIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <rect x="2" y="3" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2 11l4-3 3 2 3-2 4 3" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="12" cy="7" r="1" fill="currentColor" />
    </svg>
  );
}

function TextIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <path d="M3 4h12M3 9h12M3 14h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function TemplateIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <rect x="2" y="2" width="6" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
      <rect x="10" y="2" width="6" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
      <rect x="2" y="10" width="6" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
      <rect x="10" y="10" width="6" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function CollapseIcon({ collapsed }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" style={{ transform: collapsed ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
      <path d="M9 3L4 7l5 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
      <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function LayerArrow({ direction }) {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path
        d={direction > 0 ? 'M2 6.5L5 3.5l3 3' : 'M2 3.5L5 6.5l3-3'}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default memo(function LeftSidebar({
  files, onAddClip, onFilesAdded, onPreviewFile, templates, onApplyTemplate,
  onApplyTheme, activeThemeId,
  hasClips, onAddText, activeClip, collapsed, onToggleCollapse, embedded,
  selectedTextId, onSelectText, onReorderText, previewPoster,
  onDeleteFile, fileUsage,
  activeTab = 'media', onTabChange, showTabs = true,
}) {
  const tabIcons = {
    media: MediaIcon,
    text: TextIcon,
    templates: TemplateIcon,
  };
  const ActiveTabIcon = tabIcons[activeTab];
  const activeTexts = activeClip?.texts || [];

  if (collapsed) {
    return (
      <div className="w-14 h-full flex flex-col items-center py-2 gap-1 studio-sidebar backdrop-blur-xl border-r border-glass-border shrink-0">
        {TABS.map((tab) => {
          const Icon = tabIcons[tab.id];
          return (
            <button
              key={tab.id}
              onClick={() => { onTabChange?.(tab.id); onToggleCollapse?.(); }}
              className={[
                'w-10 h-10 rounded-lg flex items-center justify-center transition-all duration-150',
                activeTab === tab.id
                  ? 'bg-accent/15 text-accent'
                  : 'text-neutral-500 hover:text-neutral-300 hover:bg-white/5',
              ].join(' ')}
              title={tab.label}
            >
              <Icon />
            </button>
          );
        })}
        <div className="flex-1" />
        <button
          onClick={onToggleCollapse}
          className="w-10 h-10 rounded-lg flex items-center justify-center text-neutral-500 hover:text-neutral-300 hover:bg-white/5 transition-all"
          title="Expandir panel"
        >
          <CollapseIcon collapsed />
        </button>
      </div>
    );
  }

  return (
    <aside
      className={[
        'flex flex-col studio-sidebar backdrop-blur-xl border-glass-border',
        embedded
          ? 'w-full h-full border-r-0'
          : 'w-full h-full border-r',
      ].join(' ')}
    >
      <div className="flex border-b border-glass-border shrink-0 min-h-12">
        {showTabs ? TABS.map((tab) => {
          const Icon = tabIcons[tab.id];
          return (
            <button
              key={tab.id}
              onClick={() => onTabChange?.(tab.id)}
              className={[
                'flex-1 flex items-center justify-center gap-1.5 py-3 text-[12px] font-medium transition-all duration-150 relative',
                activeTab === tab.id
                  ? 'text-neutral-100'
                  : 'text-neutral-500 hover:text-neutral-300',
              ].join(' ')}
            >
              <Icon />
              <span className="hidden sm:inline">{tab.label}</span>
              {activeTab === tab.id && (
                <span className="absolute bottom-0 left-2 right-2 h-0.5 bg-gradient-to-r from-accent-dim via-accent to-signal rounded-full" />
              )}
            </button>
          );
        }) : (
          <div className="flex-1 min-w-0 flex items-center gap-2.5 px-3.5">
            <span className="w-7 h-7 rounded-lg bg-accent/10 border border-accent/20 text-signal flex items-center justify-center">
              {ActiveTabIcon ? <ActiveTabIcon /> : null}
            </span>
            <div className="min-w-0">
              <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-neutral-600">Biblioteca</div>
              <div className="text-xs font-semibold text-neutral-200">{TABS.find((tab) => tab.id === activeTab)?.label}</div>
            </div>
          </div>
        )}
        {!embedded && onToggleCollapse && (
          <button
            onClick={onToggleCollapse}
            className="hidden md:flex w-9 items-center justify-center text-neutral-500 hover:text-neutral-300 hover:bg-white/5 transition-colors"
            title="Contraer panel"
          >
            <CollapseIcon />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2 scrollbar-thin">
        {activeTab === 'media' && (
          <div className="flex flex-col gap-2 animate-fade-in">
            <FilePool files={files} onAddClip={onAddClip} onFilesAdded={onFilesAdded} onPreviewFile={onPreviewFile} onDeleteFile={onDeleteFile} fileUsage={fileUsage} vertical />
            <VideoUploader onFilesAdded={onFilesAdded} remainingSlots={MAX_MEDIA_FILES - files.length} compact />
            <YouTubeImporter onFilesAdded={onFilesAdded} currentFileCount={files.length} compact />
          </div>
        )}

        {activeTab === 'text' && (
          <div className="flex flex-col gap-2.5 animate-fade-in">
            <div className="p-2.5 rounded-xl bg-glass-panel border border-glass-border">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-neutral-500">Presets de texto</span>
                <span className="text-[9px] text-neutral-600">1 clic</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {TEXT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onAddText?.(preset)}
                    disabled={!activeClip}
                    title={`Añadir «${preset.label}» al clip activo`}
                    className="group flex flex-col items-start gap-1 rounded-lg border border-glass-border bg-black/15 px-2 py-2 text-left hover:border-accent/30 hover:bg-accent/5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-ring"
                  >
                    <span
                      className="text-base leading-none font-bold"
                      style={{ color: preset.color, fontFamily: FONT_CSS[preset.font] || FONT_CSS.inter }}
                    >
                      Aa
                    </span>
                    <span className="text-[10px] font-semibold text-neutral-300 leading-tight">{preset.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={() => onAddText?.()}
              disabled={!activeClip}
              className="group flex items-center justify-center gap-1.5 w-full px-3 py-2.5 rounded-xl bg-gradient-accent-soft border border-accent/20 text-xs font-semibold text-accent disabled:opacity-40 disabled:cursor-not-allowed hover:border-accent/40 hover:bg-accent/15 transition-all duration-150 focus-ring"
            >
              <PlusIcon />
              Añadir texto al clip
            </button>

            {!activeClip && (
              <div className="p-3 rounded-xl bg-glass-panel border border-glass-border">
                <p className="text-[11px] text-neutral-500 text-center leading-relaxed">
                  Selecciona un clip en la línea de tiempo para añadir textos.
                </p>
              </div>
            )}

            {activeClip && activeTexts.length > 0 && (
              <div className="rounded-xl bg-glass-panel border border-glass-border overflow-hidden">
                <div className="flex items-center justify-between px-2.5 py-2 border-b border-glass-border bg-black/15">
                  <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-neutral-500">Capas del clip</span>
                  <span className="text-[9px] font-mono text-neutral-600">{activeTexts.length}</span>
                </div>
                <div className="p-1.5 flex flex-col gap-1">
                  {activeTexts.map((text, index) => {
                    const label = String(text.text || '').replace(/\s+/g, ' ').trim() || 'Texto vacío';
                    const selected = text.id === selectedTextId;
                    return (
                      <div
                        key={text.id}
                        className={[
                          'flex items-center gap-1 rounded-lg border px-1.5 py-1 transition-colors',
                          selected
                            ? 'border-accent/35 bg-accent/10'
                            : 'border-transparent hover:bg-white/[0.03]',
                        ].join(' ')}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectText?.(text.id)}
                          aria-pressed={selected}
                          title={`Texto ${index + 1}: ${label}`}
                          className="flex-1 min-w-0 flex items-center gap-1.5 text-left focus-ring rounded-md px-0.5"
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: text.color || '#ffffff', opacity: text.hidden ? 0.35 : 1 }}
                          />
                          <span className="font-mono text-[9px] text-neutral-600">{index + 1}</span>
                          <span className={[
                            'truncate text-[10px] font-medium',
                            text.hidden ? 'line-through text-neutral-600' : (selected ? 'text-signal' : 'text-neutral-300'),
                          ].join(' ')}>{label}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onReorderText?.(text.id, 1)}
                          disabled={index === activeTexts.length - 1}
                          title="Subir capa"
                          aria-label="Subir capa"
                          className="w-6 h-6 rounded-md flex items-center justify-center text-neutral-500 hover:text-neutral-200 hover:bg-white/5 disabled:opacity-25 disabled:cursor-not-allowed focus-ring"
                        >
                          <LayerArrow direction={1} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onReorderText?.(text.id, -1)}
                          disabled={index === 0}
                          title="Bajar capa"
                          aria-label="Bajar capa"
                          className="w-6 h-6 rounded-md flex items-center justify-center text-neutral-500 hover:text-neutral-200 hover:bg-white/5 disabled:opacity-25 disabled:cursor-not-allowed focus-ring"
                        >
                          <LayerArrow direction={-1} />
                        </button>
                      </div>
                    );
                  })}
                </div>
                <p className="px-2.5 pb-2 text-[9px] leading-snug text-neutral-600">
                  El último texto de la lista se dibuja encima.
                </p>
              </div>
            )}

            {activeClip && activeTexts.length === 0 && (
              <div className="p-3 rounded-xl bg-glass-panel border border-dashed border-glass-border">
                <p className="text-[11px] text-neutral-500 text-center leading-relaxed">
                  Este clip aún no tiene textos. Usa un preset o añade uno en blanco.
                </p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'templates' && (
          <TemplatesPanel
            templates={templates}
            onApply={onApplyTemplate}
            onApplyTheme={onApplyTheme}
            activeThemeId={activeThemeId}
            hasClips={hasClips}
            previewPoster={previewPoster}
            vertical
          />
        )}
      </div>
    </aside>
  );
});
