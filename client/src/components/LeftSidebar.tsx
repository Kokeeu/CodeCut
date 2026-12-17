import { memo, useEffect, useRef, useState, type ComponentType } from 'react';
import FilePool, { type FileUsageCounts } from './FilePool.tsx';
import TemplatesPanel from './TemplatesPanel.tsx';
import VideoUploader, { type VideoUploaderHandle } from './VideoUploader.tsx';
import YouTubeImporter from './YouTubeImporter.tsx';
import RangeSlider from './RangeSlider.tsx';
import ColorField from './ColorField.tsx';
import CanvasBackgroundControls from './CanvasBackgroundControls.tsx';
import { DEFAULT_META, type TemplateDef } from '../lib/projectDefaults.ts';
import { DEFAULT_BACKGROUND, resolveProjectBackground } from '../lib/colorAdjustments.ts';
import { MAX_MEDIA_FILES } from '../lib/mediaImport.ts';
import { TEXT_PRESETS } from '../lib/textPresets.ts';
import { FONT_CSS } from '../lib/fonts.ts';
import { parseTimedLyrics, type LyricsMode } from '../lib/lyricsParser.ts';
import { getPlaybackClock } from '../lib/playbackClock.ts';
import { backend } from '../lib/backend/index.ts';
import useToast from '../hooks/useToast.ts';
import type { ClipImageLayer } from '../lib/imageLayers.ts';
import type { ProjectClip, ProjectMeta, ProjectText } from '../lib/projectDocument.ts';
import type { TransitionSpec } from '../lib/transitions.ts';
import type {
  AddedMediaMeta,
  AddTextPresetInput,
  ApplyTemplateOptions,
  ProjectImageAssetSummary,
  ProjectMediaFile,
} from '../hooks/useProjectState.ts';
import type { StateUpdater } from '../hooks/useUndoableState.ts';

export type LeftSidebarTab = 'media' | 'text' | 'images' | 'templates' | 'canvas';

export interface LeftSidebarProps {
  files: ProjectMediaFile[];
  onAddClip?: (fileId: string) => void;
  onAddAudioClip?: (fileId: string) => void;
  onImportAudioFiles?: () => void;
  onFilesAdded: (metas: AddedMediaMeta[]) => { added: number; rejected: number };
  onPreviewFile?: (fileId: string) => void;
  templates: TemplateDef[];
  onApplyTemplate: (template: TemplateDef, options?: ApplyTemplateOptions) => void;
  onApplyTemplateToClip?: (template: TemplateDef, options?: ApplyTemplateOptions) => void;
  onApplyTheme?: (themeId: string) => void;
  activeThemeId?: string | null;
  hasClips: boolean;
  clips?: ProjectClip[];
  transitions?: TransitionSpec[];
  meta?: ProjectMeta | null;
  onMetaChange?: (nextMeta: StateUpdater<ProjectMeta>, tag?: string | null) => void;
  onAddText?: (preset?: AddTextPresetInput | null) => void;
  onAddTextsBatch?: (newTexts: Array<Partial<ProjectText>>) => void;
  onUpdateText?: (id: string, partial: Record<string, unknown>) => void;
  onAutoStackTexts?: () => void;
  onOpenQuickTexts?: () => void;
  onPlayStateChange?: (playing: boolean) => void;
  activeClip?: ProjectClip | null;
  onToggleCollapse?: () => void;
  embedded?: boolean;
  selectedTextId?: string | null;
  onSelectText?: (textId: string | null) => void;
  onReorderText?: (textId: string, direction: number) => void;
  projectImageAssets?: ProjectImageAssetSummary[];
  selectedImageId?: string | null;
  onSelectImage?: (imageId: string | null) => void;
  onImportImageLayers?: () => Promise<{ added: number }> | void;
  onAddImageFromAsset?: (asset: ProjectImageAssetSummary) => void;
  onUpdateImageLayer?: (imageId: string, patch: Partial<ClipImageLayer>) => void;
  onReorderImageLayer?: (imageId: string, direction: number) => void;
  onDuplicateImageLayer?: (imageId: string) => void;
  onCopyImageLayerToAll?: (imageId: string) => void;
  onDeleteImageLayer?: (imageId: string) => void;
  previewPoster?: string | null;
  onDeleteFile?: (fileId: string) => void | boolean;
  fileUsage?: Record<string, FileUsageCounts>;
  onRelinkFile?: (file: ProjectMediaFile) => Promise<boolean> | boolean | void;
  activeTab?: LeftSidebarTab | (string & {});
  onTabChange?: (tab: LeftSidebarTab) => void;
  showTabs?: boolean;
}

interface TapSyncState {
  lines: string[];
  marks: number[];
  mode: LyricsMode;
}

const TABS: Array<{ id: LeftSidebarTab; label: string }> = [
  { id: 'media', label: 'Medios' },
  { id: 'text', label: 'Texto' },
  { id: 'images', label: 'Imágenes' },
  { id: 'templates', label: 'Plantillas' },
  { id: 'canvas', label: 'Lienzo' },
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

function ImageTabIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <rect x="2.2" y="3" width="13.6" height="12" rx="2" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="6.4" cy="6.8" r="1.2" fill="currentColor" />
      <path d="M3 12.8l3.8-3.2 2.5 2 2.8-2.8 3.7 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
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

function CanvasIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <rect x="4.5" y="2" width="9" height="14" rx="1.8" stroke="currentColor" strokeWidth="1.4" />
      <path d="M4.5 5.8h9M4.5 12.2h9" stroke="currentColor" strokeWidth="1.15" opacity="0.65" />
    </svg>
  );
}

function CollapseIcon({ collapsed = false }: { collapsed?: boolean }) {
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

function LayerArrow({ direction }: { direction: number }) {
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
  files, onAddClip, onAddAudioClip, onImportAudioFiles, onFilesAdded, onPreviewFile, templates, onApplyTemplate, onApplyTemplateToClip,
  onApplyTheme, activeThemeId,
  hasClips, clips, transitions, meta, onMetaChange, onAddText, onAddTextsBatch, onUpdateText, onAutoStackTexts, onOpenQuickTexts,
  onPlayStateChange, activeClip, onToggleCollapse, embedded,
  selectedTextId, onSelectText, onReorderText,
  projectImageAssets = [], selectedImageId, onSelectImage, onImportImageLayers, onAddImageFromAsset,
  onUpdateImageLayer, onReorderImageLayer, onDuplicateImageLayer, onCopyImageLayerToAll, onDeleteImageLayer,
  previewPoster,
  onDeleteFile, fileUsage, onRelinkFile,
  activeTab = 'media', onTabChange, showTabs = true,
}: LeftSidebarProps) {
  const uploaderRef = useRef<VideoUploaderHandle>(null);
  const lyricsFileRef = useRef<HTMLInputElement>(null);
  const [showLyricsImport, setShowLyricsImport] = useState(false);
  const [lyricsDraft, setLyricsDraft] = useState('');
  const [lyricsMode, setLyricsMode] = useState<LyricsMode>('karaoke');
  const [tapSyncState, setTapSyncState] = useState<TapSyncState | null>(null);
  const toast = useToast();
  const tabIcons: Record<string, ComponentType> = {
    media: MediaIcon,
    text: TextIcon,
    images: ImageTabIcon,
    templates: TemplateIcon,
    canvas: CanvasIcon,
  };
  const ActiveTabIcon = tabIcons[activeTab];
  const activeTexts = activeClip?.texts || [];
  const activeImages: ClipImageLayer[] = activeClip?.imageLayers || [];
  const stackedImages = activeImages.map((layer, index) => ({ layer, index })).reverse();
  const quickDataTexts = activeTexts.filter((t) => Boolean(t.dataKey) && !t.autoRank && !t.autoLabel);
  const stackedTexts = activeTexts.map((text, index) => ({ text, index })).reverse();

  const markNextTapSyncLine = () => {
    setTapSyncState((current) => {
      if (!current || !activeClip) return null;
      const clock = getPlaybackClock();
      const clipDur = Math.max(0.5, (Number(activeClip.sourceEnd) || 0) - (Number(activeClip.sourceStart) || 0));
      const nowOffset = clock.clipId === activeClip.id ? Math.max(0, Math.min(clipDur - 0.1, clock.offset)) : 0;
      const nextMarks = [...current.marks, Math.round(nowOffset * 10) / 10];
      if (nextMarks.length >= current.lines.length) {
        onPlayStateChange?.(false);
        const created = current.lines.map((lineText, idx) => {
          const startOffset = nextMarks[idx];
          const rawEnd = idx + 1 < nextMarks.length ? nextMarks[idx + 1] : Math.min(clipDur, startOffset + 3.2);
          const endOffset = Math.min(clipDur, Math.max(startOffset + 0.35, rawEnd));
          const span = Math.max(0.35, endOffset - startOffset);
          return {
            text: lineText,
            x: 540,
            y: 1185,
            size: 54,
            font: 'rubik',
            fontWeight: 800,
            color: '#ffffff',
            align: 'center',
            maxWidth: 920,
            strokeEnabled: true,
            strokeColor: '#060b15',
            strokeWidth: 4,
            startOffset,
            endOffset,
            ...(current.mode === 'karaoke'
              ? {
                  animation: { type: 'karaoke', duration: Math.round(span * 0.9 * 10) / 10 },
                  karaokeColor: '#22d3ee',
                  karaokeBgEnabled: true,
                  karaokeBgColor: '#0ea5e9',
                }
              : {
                  animation: { type: 'pop', duration: Math.min(0.28, Math.round(span * 0.25 * 10) / 10) },
                  outAnimation: { type: 'fade-out', duration: Math.min(0.2, Math.round(span * 0.2 * 10) / 10) },
                }),
          };
        });
        onAddTextsBatch?.(created);
        setLyricsDraft('');
        setShowLyricsImport(false);
        toast.success(`${created.length} líneas sincronizadas al ritmo.`);
        return null;
      }
      return { ...current, marks: nextMarks };
    });
  };

  useEffect(() => {
    if (!tapSyncState) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (event.code === 'Space' && !target?.closest('input,textarea,select,[contenteditable]')) {
        event.preventDefault();
        event.stopPropagation();
        markNextTapSyncLine();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        onPlayStateChange?.(false);
        setTapSyncState(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  const startTapSync = () => {
    const lines = lyricsDraft.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 28);
    if (lines.length === 0 || !activeClip) {
      toast.error('Escribe o pega al menos una línea de letra.');
      return;
    }
    setTapSyncState({ lines, marks: [], mode: lyricsMode });
    onPlayStateChange?.(true);
    toast.info(backend.capabilities.keyboardShortcutsEnabled
      ? 'Pulsa Espacio cada vez que empiece una línea.'
      : 'Toca «Marcar línea» cada vez que empiece un verso.');
  };
  const updateCanvasMeta = <K extends keyof ProjectMeta>(key: K, value: ProjectMeta[K]) => {
    if (!onMetaChange) return;
    onMetaChange((prev) => ({ ...(prev || DEFAULT_META), [key]: value }));
  };
  const resetCanvasMeta = () => {
    if (!onMetaChange) return;
    onMetaChange((prev) => ({
      ...(prev || DEFAULT_META),
      blur: DEFAULT_META.blur,
      blurEnabled: DEFAULT_META.blurEnabled,
      background: { ...DEFAULT_BACKGROUND },
      scrimTop: DEFAULT_META.scrimTop,
      scrimBottom: DEFAULT_META.scrimBottom,
      progressBar: DEFAULT_META.progressBar,
      progressBarColor: DEFAULT_META.progressBarColor,
      frameBorder: DEFAULT_META.frameBorder,
      frameBorderColor: DEFAULT_META.frameBorderColor,
    }));
  };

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
              type="button"
              onClick={() => onTabChange?.(tab.id)}
              title={tab.label}
              aria-label={tab.label}
              aria-pressed={activeTab === tab.id}
              className={[
                'flex-1 flex items-center justify-center gap-1.5 py-3 text-[12px] font-medium transition-all duration-150 relative focus-ring',
                activeTab === tab.id
                  ? 'text-ink'
                  : 'text-ink-muted hover:text-ink',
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
              <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink-muted">Biblioteca</div>
              <div className="text-xs font-semibold text-ink">{TABS.find((tab) => tab.id === activeTab)?.label}</div>
            </div>
          </div>
        )}
        {!embedded && onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden md:flex w-9 items-center justify-center text-ink-muted hover:text-ink hover:bg-white/5 transition-colors focus-ring"
            title="Contraer panel"
            aria-label="Contraer panel"
          >
            <CollapseIcon />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2 scrollbar-thin">
        {activeTab === 'media' && (
          <div className="flex flex-col gap-2 animate-fade-in rounded-xl transition-colors min-h-full">
            <div className="sticky top-0 z-10 flex flex-col gap-1.5 pb-2 border-b border-glass-border/70 bg-editor-panel/95 backdrop-blur-md -mx-2 px-2 pt-0.5">
              <VideoUploader
                ref={uploaderRef}
                onFilesAdded={onFilesAdded}
                remainingSlots={MAX_MEDIA_FILES - files.filter((f) => f.mediaType !== 'audio').length}
                totalMediaBytes={files.reduce((sum, file) => sum + (file.mediaFingerprint?.size || 0), 0)}
                compact
              />
              {onImportAudioFiles && (
                <button
                  type="button"
                  onClick={onImportAudioFiles}
                  className="inline-flex items-center justify-center gap-1.5 w-full px-3 py-1.5 rounded-xl border border-glass-border bg-glass-panel hover:border-signal/40 hover:bg-signal/10 text-[11px] font-medium text-ink-muted hover:text-signal transition-colors focus-ring"
                  title="Importar música, efectos o voz en off (.mp3, .wav, .m4a, .ogg, .flac)"
                >
                  <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                    <path d="M4.5 9.2V3.2l5-1v6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="3.3" cy="9.4" r="1.3" stroke="currentColor" strokeWidth="1.1" />
                    <circle cx="8.3" cy="8.4" r="1.3" stroke="currentColor" strokeWidth="1.1" />
                  </svg>
                  Añadir audio (BGM / SFX)
                </button>
              )}
              {backend.capabilities.youtubeEnabled && (
                <YouTubeImporter onFilesAdded={onFilesAdded} currentFileCount={files.length} compact />
              )}
            </div>
            <FilePool
              files={files}
              onAddClip={onAddClip}
              onAddAudioClip={onAddAudioClip}
              onPreviewFile={onPreviewFile}
              onDeleteFile={onDeleteFile}
              onRequestRelink={(file) => {
                if (onRelinkFile) {
                  void onRelinkFile(file);
                } else {
                  uploaderRef.current?.openFilePicker();
                }
              }}
              fileUsage={fileUsage}
            />
          </div>
        )}

        {activeTab === 'text' && (
          <div className="flex flex-col gap-2.5 animate-fade-in">
            {activeClip && (quickDataTexts.length > 0 || (clips && clips.length > 1)) && (
              <div className="p-2.5 rounded-xl bg-glass-panel border border-glass-border flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">Campos rápidos</span>
                  {onOpenQuickTexts && clips && clips.length > 0 && (
                    <button
                      type="button"
                      onClick={onOpenQuickTexts}
                      className="text-[10px] font-semibold text-signal hover:text-ink focus-ring rounded px-1"
                    >
                      Todos los clips…
                    </button>
                  )}
                </div>
                {quickDataTexts.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    {quickDataTexts.map((item) => (
                      <label key={item.id} className="flex flex-col gap-0.5">
                        <span className="text-[10px] font-medium text-ink-muted">{item.dataLabel || item.dataKey}</span>
                        <input
                          type="text"
                          value={item.text || ''}
                          onFocus={() => onSelectText?.(item.id)}
                          onChange={(e) => onUpdateText?.(item.id, { text: e.target.value })}
                          className="w-full h-7 !px-2 !py-0 !text-[11px]"
                        />
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-ink-muted leading-snug">
                    Edita todos los textos del proyecto desde la tabla rápida.
                  </p>
                )}
              </div>
            )}

            <div className="p-2.5 rounded-xl bg-glass-panel border border-glass-border">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">Presets de texto</span>
                <span className="text-[10px] font-mono text-ink-subtle">1 clic</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {TEXT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onAddText?.(preset as unknown as AddTextPresetInput)}
                    disabled={!activeClip}
                    title={`Añadir «${preset.label}» al clip activo`}
                    className="group flex flex-col items-start gap-1 rounded-lg border border-glass-border bg-black/15 px-2 py-2 text-left hover:border-accent/35 hover:bg-accent/5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-ring"
                  >
                    <span
                      className="text-base leading-none font-bold"
                      style={{ color: preset.color, fontFamily: FONT_CSS[preset.font] || FONT_CSS.inter }}
                    >
                      Aa
                    </span>
                    <span className="text-[10px] font-semibold text-ink leading-tight">{preset.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onAddText?.()}
              disabled={!activeClip}
              className="group flex items-center justify-center gap-1.5 w-full px-3 py-2.5 rounded-xl bg-accent/15 border border-accent/30 text-xs font-semibold text-signal disabled:opacity-40 disabled:cursor-not-allowed hover:border-accent/45 hover:bg-accent/25 transition-all duration-150 focus-ring"
            >
              <PlusIcon />
              Añadir texto al clip
            </button>

            {onAddTextsBatch && (
              <div className="rounded-xl bg-glass-panel border border-glass-border overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowLyricsImport((prev) => !prev)}
                  disabled={!activeClip}
                  aria-expanded={showLyricsImport}
                  className="w-full px-2.5 py-2 flex items-center justify-between text-[11px] font-semibold text-ink hover:bg-white/[0.03] disabled:opacity-40 focus-ring"
                >
                  <span>Importar letra (.lrc / .srt)</span>
                  <span className="text-[10px] font-mono text-signal">{showLyricsImport ? '−' : '+'}</span>
                </button>
                {showLyricsImport && activeClip && (
                  <div className="p-2.5 pt-1 border-t border-glass-border/70 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setLyricsMode('karaoke')}
                          aria-pressed={lyricsMode === 'karaoke'}
                          className={[
                            'h-6 px-2 rounded-md border text-[10px] font-semibold focus-ring',
                            lyricsMode === 'karaoke'
                              ? 'bg-accent/15 border-accent/40 text-signal'
                              : 'bg-black/15 border-glass-border text-ink-muted hover:text-ink',
                          ].join(' ')}
                        >
                          Karaoke
                        </button>
                        <button
                          type="button"
                          onClick={() => setLyricsMode('subtitle')}
                          aria-pressed={lyricsMode === 'subtitle'}
                          className={[
                            'h-6 px-2 rounded-md border text-[10px] font-semibold focus-ring',
                            lyricsMode === 'subtitle'
                              ? 'bg-accent/15 border-accent/40 text-signal'
                              : 'bg-black/15 border-glass-border text-ink-muted hover:text-ink',
                          ].join(' ')}
                        >
                          Subtítulo
                        </button>
                      </div>
                      <input
                        ref={lyricsFileRef}
                        type="file"
                        accept=".lrc,.srt,.txt,text/plain"
                        className="hidden"
                        onChange={async (event) => {
                          const f = event.target.files?.[0];
                          event.target.value = '';
                          if (!f) return;
                          try {
                            setLyricsDraft(await f.text());
                          } catch {
                            toast.error('No se pudo leer el archivo de letras.');
                          }
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => lyricsFileRef.current?.click()}
                        className="h-6 px-2 rounded-md border border-glass-border bg-black/15 text-[10px] font-semibold text-ink-muted hover:text-ink focus-ring"
                      >
                        Archivo…
                      </button>
                    </div>
                    <textarea
                      value={lyricsDraft}
                      onChange={(e) => setLyricsDraft(e.target.value)}
                      rows={4}
                      placeholder={'[00:01.00] Primera línea\n[00:04.20] Segunda línea\no pega líneas sin tiempos…'}
                      className="w-full text-[11px] font-mono leading-snug resize-y"
                    />
                    {tapSyncState ? (
                      <div className="p-2 rounded-lg bg-signal/10 border border-signal/35 flex flex-col gap-2">
                        <div className="flex items-center justify-between text-[10px] font-mono text-signal">
                          <span>Línea {tapSyncState.marks.length + 1} / {tapSyncState.lines.length}</span>
                          <span>{backend.capabilities.keyboardShortcutsEnabled ? 'Pulsa Espacio' : 'Toca para marcar'}</span>
                        </div>
                        <div className="text-xs font-semibold text-ink truncate">
                          {tapSyncState.lines[tapSyncState.marks.length]}
                        </div>
                        <div className="grid grid-cols-[1fr_auto] gap-1.5">
                          <button
                            type="button"
                            onClick={markNextTapSyncLine}
                            className="h-7 max-md:min-h-[44px] rounded-lg bg-accent hover:bg-accent-hover text-[10px] font-semibold text-[#071006] focus-ring"
                          >
                            Marcar línea ({tapSyncState.marks.length + 1})
                          </button>
                          <button
                            type="button"
                            onClick={() => { onPlayStateChange?.(false); setTapSyncState(null); }}
                            className="h-7 px-2 rounded-lg border border-glass-border text-[10px] font-semibold text-ink-muted hover:text-ink focus-ring"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={!lyricsDraft.trim()}
                          onClick={() => {
                            const clipDur = Math.max(0.5, (Number(activeClip.sourceEnd) || 0) - (Number(activeClip.sourceStart) || 0));
                            const parsed = parseTimedLyrics(lyricsDraft, clipDur, { mode: lyricsMode });
                            if (parsed.length === 0) {
                              toast.error('No se encontraron líneas válidas.');
                              return;
                            }
                            onAddTextsBatch(parsed as unknown as Array<Partial<ProjectText>>);
                            setLyricsDraft('');
                            setShowLyricsImport(false);
                            toast.success(`${parsed.length} líneas añadidas al clip.`);
                          }}
                          className="h-7 rounded-lg bg-accent/15 border border-accent/35 hover:bg-accent/25 text-[10px] font-semibold text-signal disabled:opacity-40 focus-ring"
                        >
                          Importar ahora
                        </button>
                        <button
                          type="button"
                          disabled={!lyricsDraft.trim()}
                          onClick={startTapSync}
                          title={backend.capabilities.keyboardShortcutsEnabled
                            ? 'Reproduce el clip y marca el inicio de cada verso pulsando Espacio'
                            : 'Reproduce el clip y marca el inicio de cada verso tocando el botón'}
                          className="h-7 rounded-lg border border-signal/35 bg-signal/10 hover:bg-signal/20 text-[10px] font-semibold text-signal disabled:opacity-40 focus-ring"
                        >
                          {backend.capabilities.keyboardShortcutsEnabled ? 'Al ritmo (Espacio)' : 'Al ritmo (Tocar)'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {!activeClip && (
              <div className="p-3 rounded-xl bg-glass-panel border border-glass-border">
                <p className="text-[11px] text-ink-muted text-center leading-relaxed">
                  Selecciona un clip en la línea de tiempo para añadir textos.
                </p>
              </div>
            )}

            {activeClip && activeTexts.length > 0 && (
              <div className="rounded-xl bg-glass-panel border border-glass-border overflow-hidden">
                <div className="flex items-center justify-between px-2.5 py-2 border-b border-glass-border bg-black/15">
                  <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-ink-muted">Capas del clip</span>
                  <div className="flex items-center gap-2">
                    {activeTexts.length >= 2 && onAutoStackTexts && (
                      <button
                        type="button"
                        onClick={onAutoStackTexts}
                        title="Separa verticalmente los textos que se solapan en el lienzo"
                        className="text-[10px] font-semibold text-signal hover:text-ink focus-ring rounded px-1"
                      >
                        Espaciar
                      </button>
                    )}
                    <span className="text-[10px] font-mono text-ink-muted">{activeTexts.length}</span>
                  </div>
                </div>
                <div className="p-1.5 flex flex-col gap-1">
                  {stackedTexts.map(({ text, index }) => {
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
                          title={`Capa ${index + 1}: ${label}`}
                          className="flex-1 min-w-0 flex items-center gap-1.5 text-left focus-ring rounded-md px-0.5"
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: text.color || '#ffffff', opacity: text.hidden ? 0.35 : 1 }}
                          />
                          <span className="font-mono text-[10px] text-ink-muted">{index + 1}</span>
                          <span className={[
                            'truncate text-[11px] font-medium',
                            text.hidden ? 'line-through text-ink-subtle' : (selected ? 'text-signal' : 'text-ink'),
                          ].join(' ')}>{label}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onReorderText?.(text.id, 1)}
                          disabled={index === activeTexts.length - 1}
                          title="Subir capa"
                          aria-label="Subir capa"
                          className="w-6 h-6 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-white/5 disabled:opacity-25 disabled:cursor-not-allowed focus-ring"
                        >
                          <LayerArrow direction={1} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onReorderText?.(text.id, -1)}
                          disabled={index === 0}
                          title="Bajar capa"
                          aria-label="Bajar capa"
                          className="w-6 h-6 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-white/5 disabled:opacity-25 disabled:cursor-not-allowed focus-ring"
                        >
                          <LayerArrow direction={-1} />
                        </button>
                      </div>
                    );
                  })}
                </div>
                <p className="px-2.5 pb-2 text-[10px] leading-snug text-ink-muted">
                  Las capas superiores se dibujan encima.
                </p>
              </div>
            )}

            {activeClip && activeTexts.length === 0 && (
              <div className="p-3 rounded-xl bg-glass-panel border border-dashed border-glass-border">
                <p className="text-[11px] text-ink-muted text-center leading-relaxed">
                  Este clip aún no tiene textos. Usa un preset o añade uno en blanco.
                </p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'images' && (
          <div className="flex flex-col gap-2.5 animate-fade-in">
            <div className="p-2.5 rounded-xl bg-glass-panel border border-glass-border flex flex-col gap-2">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-ink-muted">Imágenes y stickers</div>
              <button
                type="button"
                disabled={!activeClip || !onImportImageLayers}
                onClick={() => { void onImportImageLayers?.(); }}
                className="w-full h-9 px-3 rounded-xl border border-dashed border-accent/45 bg-accent/10 hover:bg-accent/20 text-xs font-semibold text-signal disabled:opacity-45 transition-colors focus-ring inline-flex items-center justify-center gap-1.5"
                title="Importar PNG, JPG o WebP (máx. 15 MB)"
              >
                <PlusIcon />
                Añadir imagen / sticker
              </button>
              <p className="text-[10px] text-ink-muted leading-snug">
                PNG transparente, portadas o logos (máx. 15 MB). Arrastra o redimensiona directo en el lienzo.
              </p>
            </div>

            {projectImageAssets.length > 0 && activeClip && onAddImageFromAsset && (
              <div className="p-2.5 rounded-xl bg-glass-panel border border-glass-border flex flex-col gap-2">
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-ink-muted">Usadas en el proyecto</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {projectImageAssets.map((asset) => (
                    <button
                      key={asset.assetId}
                      type="button"
                      onClick={() => onAddImageFromAsset(asset)}
                      title={`Añadir «${asset.name}» al clip activo`}
                      className="group relative aspect-square rounded-lg overflow-hidden bg-black/35 border border-glass-border hover:border-signal/60 transition-colors focus-ring"
                    >
                      <img src={asset.src} alt={asset.name} className="w-full h-full object-contain p-1" />
                      <span className="absolute inset-x-0 bottom-0 px-1 py-0.5 bg-black/75 text-[9px] text-ink truncate opacity-0 group-hover:opacity-100 transition-opacity">
                        {asset.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeClip && stackedImages.length > 0 && (
              <div className="rounded-xl bg-glass-panel border border-glass-border overflow-hidden">
                <div className="flex items-center justify-between px-2.5 py-2 border-b border-glass-border bg-black/15">
                  <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-ink-muted">Capas de imagen</span>
                  <span className="text-[10px] font-mono text-ink-subtle">{stackedImages.length}</span>
                </div>
                <div className="p-1.5 flex flex-col gap-1">
                  {stackedImages.map(({ layer, index }) => {
                    const selected = layer.id === selectedImageId;
                    return (
                      <div
                        key={layer.id}
                        className={[
                          'flex items-center gap-1.5 rounded-lg border px-1.5 py-1 transition-colors',
                          selected ? 'bg-accent/15 border-accent/40' : 'bg-black/15 border-glass-border/70',
                        ].join(' ')}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectImage?.(layer.id)}
                          aria-pressed={selected}
                          className="flex-1 min-w-0 flex items-center gap-1.5 text-left focus-ring rounded"
                        >
                          <img src={layer.src} alt="" className="w-6 h-6 rounded object-cover bg-black/40 shrink-0" />
                          <span className={[
                            'truncate text-[11px] font-medium',
                            layer.hidden ? 'line-through text-ink-subtle' : (selected ? 'text-signal' : 'text-ink'),
                          ].join(' ')}>
                            {layer.name}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateImageLayer?.(layer.id, { hidden: !layer.hidden })}
                          title={layer.hidden ? 'Mostrar imagen' : 'Ocultar imagen'}
                          aria-label={layer.hidden ? 'Mostrar imagen' : 'Ocultar imagen'}
                          className="w-6 h-6 rounded flex items-center justify-center text-ink-muted hover:text-ink hover:bg-white/5 focus-ring text-[10px]"
                        >
                          {layer.hidden ? '○' : '●'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onReorderImageLayer?.(layer.id, 1)}
                          disabled={index === activeImages.length - 1}
                          title="Subir capa"
                          aria-label="Subir capa"
                          className="w-6 h-6 rounded flex items-center justify-center text-ink-muted hover:text-ink disabled:opacity-25 focus-ring"
                        >
                          <LayerArrow direction={1} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onReorderImageLayer?.(layer.id, -1)}
                          disabled={index === 0}
                          title="Bajar capa"
                          aria-label="Bajar capa"
                          className="w-6 h-6 rounded flex items-center justify-center text-ink-muted hover:text-ink disabled:opacity-25 focus-ring"
                        >
                          <LayerArrow direction={-1} />
                        </button>
                        {clips && clips.length > 1 && onCopyImageLayerToAll && (
                          <button
                            type="button"
                            onClick={() => onCopyImageLayerToAll(layer.id)}
                            title="Copiar a todos los clips"
                            aria-label="Copiar imagen a todos los clips"
                            className="w-6 h-6 rounded flex items-center justify-center text-ink-muted hover:text-signal hover:bg-white/5 focus-ring text-[10px]"
                          >
                            ⧉
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDuplicateImageLayer?.(layer.id)}
                          title="Duplicar"
                          aria-label="Duplicar imagen"
                          className="w-6 h-6 rounded flex items-center justify-center text-ink-muted hover:text-ink hover:bg-white/5 focus-ring text-[10px]"
                        >
                          +
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteImageLayer?.(layer.id)}
                          title="Eliminar"
                          aria-label="Eliminar imagen"
                          className="w-6 h-6 rounded flex items-center justify-center text-ink-muted hover:text-flare-soft hover:bg-flare/15 focus-ring text-[11px]"
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeClip && activeImages.length === 0 && (
              <div className="p-3 rounded-xl bg-glass-panel border border-dashed border-glass-border">
                <p className="text-[11px] text-ink-muted text-center leading-relaxed">
                  Este clip aún no tiene imágenes ni stickers. Importa una con el botón de arriba para añadir la primera.
                </p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'templates' && (
          <TemplatesPanel
            templates={templates}
            onApply={onApplyTemplate}
            onApplyToClip={onApplyTemplateToClip}
            onApplyTheme={onApplyTheme}
            activeThemeId={activeThemeId}
            hasClips={hasClips}
            clips={clips}
            transitions={transitions}
            meta={meta}
            previewPoster={previewPoster}
          />
        )}

        {activeTab === 'canvas' && (
          <div className="flex flex-col gap-2.5 animate-fade-in">
            <div className="p-2.5 rounded-xl bg-glass-panel border border-glass-border flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-signal">Global · Todo el video</div>
                  <p className="text-[10px] text-ink-muted mt-0.5 leading-snug">
                    Estos ajustes se aplican al lienzo 9:16 de todos los clips.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetCanvasMeta}
                  disabled={!onMetaChange}
                  className="h-6 px-2 rounded-md border border-glass-border bg-black/15 text-[10px] font-semibold text-ink-muted hover:text-ink disabled:opacity-40 focus-ring shrink-0"
                  title="Restablecer ajustes del lienzo"
                >
                  Restablecer
                </button>
              </div>

              <div className="pt-2 border-t border-glass-border/70 flex flex-col gap-2">
                <CanvasBackgroundControls
                  meta={meta}
                  onChangeBackground={(background, extra) => {
                    onMetaChange?.((prev) => ({
                      ...(prev || DEFAULT_META),
                      background,
                      ...(extra?.blurEnabled !== undefined ? { blurEnabled: extra.blurEnabled } : {}),
                    }));
                  }}
                  onChangeBlur={(blur) => updateCanvasMeta('blur', blur)}
                />
              </div>

              <div className="pt-2 border-t border-glass-border/70 flex flex-col gap-2">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">Legibilidad y overlays</span>
                <div className="flex items-center gap-2">
                  <span className="control-label w-16 shrink-0">Sombra sup.</span>
                  <RangeSlider
                    min="0"
                    max="0.85"
                    step="0.05"
                    value={meta?.scrimTop ?? 0}
                    onChange={(event) => updateCanvasMeta('scrimTop', Number(event.target.value))}
                    className="flex-1 min-w-0"
                    aria-label="Degradado oscuro superior"
                  />
                  <span className="control-value">{Math.round((meta?.scrimTop ?? 0) * 100)}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="control-label w-16 shrink-0">Sombra inf.</span>
                  <RangeSlider
                    min="0"
                    max="0.85"
                    step="0.05"
                    value={meta?.scrimBottom ?? 0}
                    onChange={(event) => updateCanvasMeta('scrimBottom', Number(event.target.value))}
                    className="flex-1 min-w-0"
                    aria-label="Degradado oscuro inferior"
                  />
                  <span className="control-value">{Math.round((meta?.scrimBottom ?? 0) * 100)}%</span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      checked={Boolean(meta?.progressBar)}
                      onChange={(event) => updateCanvasMeta('progressBar', event.target.checked)}
                    />
                    Barra de progreso
                  </label>
                  {meta?.progressBar && (
                    <ColorField
                      size="sm"
                      value={meta?.progressBarColor || '#22d3ee'}
                      onChange={(color) => updateCanvasMeta('progressBarColor', color)}
                      themeId={meta?.themeId}
                      ariaLabel="Color de la barra de progreso"
                      title="Color de la barra de progreso"
                    />
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="toggle-row opacity-100">
                    <input
                      type="checkbox"
                      checked={Boolean(meta?.frameBorder)}
                      disabled={resolveProjectBackground(meta).mode === 'cover'}
                      onChange={(event) => updateCanvasMeta('frameBorder', event.target.checked)}
                    />
                    Marco editorial 16:9
                  </label>
                  {meta?.frameBorder && (
                    <ColorField
                      size="sm"
                      value={meta?.frameBorderColor || '#ffffff'}
                      onChange={(color) => updateCanvasMeta('frameBorderColor', color)}
                      themeId={meta?.themeId}
                      ariaLabel="Color del marco editorial"
                      title="Color del marco editorial"
                      onReset={meta?.frameBorderColor ? () => updateCanvasMeta('frameBorderColor', null) : undefined}
                      resetLabel="Auto"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});
