import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import CardTemplate from './CardTemplate.tsx';
import ColorField from './ColorField.tsx';
import { TEMPLATE_CATEGORIES, type TemplateDef } from '../lib/projectDefaults.ts';
import { THEME_BADGE_STYLE_OPTIONS } from '../lib/badgeDrawers.ts';
import { DEFAULT_OUTRO_TEXTS } from '../lib/clipTemplates.ts';
import {
  DEFAULT_THEME_ID,
  TEMPLATE_THEMES,
  createCustomTheme,
  loadCustomThemes,
  resolveTemplateWithTheme,
  saveCustomThemes,
  subscribeCustomThemes,
  type ActiveTemplateTheme,
  type TemplateTheme,
  type ThemeBadgeStyle,
} from '../lib/templateThemes.ts';
import {
  createCustomTemplateFromProject,
  loadCustomTemplates,
  parseImportedTemplates,
  renameCustomTemplate,
  saveCustomTemplates,
  subscribeCustomTemplates,
  updateCustomTemplateFromProject,
  type CustomTemplate,
  type CustomTemplateSourceClip,
} from '../lib/customTemplates.ts';
import useToast from '../hooks/useToast.ts';
import type { ProjectClip, ProjectMeta } from '../lib/projectDocument.ts';
import type { TransitionSpec } from '../lib/transitions.ts';
import type { ApplyTemplateOptions } from '../hooks/useProjectState.ts';
import type { CollaborativeParticipantLike } from '../lib/collaborativeRanking.ts';
import type { CollaborativeRatingState } from '../lib/collaborativeProject.ts';

export interface TemplatesPanelProps {
  templates: TemplateDef[];
  onApply: (template: TemplateDef, options?: ApplyTemplateOptions) => void;
  onApplyToClip?: (template: TemplateDef, options?: ApplyTemplateOptions) => void;
  onApplyTheme?: (themeId: string) => void;
  activeThemeId?: string | null;
  hasClips: boolean;
  clips?: ProjectClip[];
  transitions?: TransitionSpec[];
  meta?: ProjectMeta | null;
  previewPoster?: string | null;
}

const SAMPLE_PARTICIPANTS: CollaborativeParticipantLike[] = [
  { id: 'sample-1', name: 'Ana', accent: '#fb7185' },
  { id: 'sample-2', name: 'Mateo', accent: '#22d3ee' },
];

const SAMPLE_RATING: CollaborativeRatingState = {
  enabled: true,
  scores: { 'sample-1': '8.5', 'sample-2': '9.0' },
};

const CUSTOM_THEME_FONTS = [
  { value: 'anton', label: 'Anton (Impacto)' },
  { value: 'syne', label: 'Syne (Moderna)' },
  { value: 'playfair', label: 'Playfair (Editorial)' },
  { value: 'bangers', label: 'Bangers (Manga)' },
  { value: 'orbitron', label: 'Orbitron (Cyber)' },
  { value: 'cinzel', label: 'Cinzel (Épica)' },
  { value: 'rubik', label: 'Rubik (Viral)' },
  { value: 'spacegrotesk', label: 'Space Grotesk' },
];

interface TemplatePreviewProps {
  template: TemplateDef;
  height?: number;
  includeIntro: boolean;
  includeOutro: boolean;
  themeId: string;
  previewImage?: string | null;
}

function TemplatePreview({ template, height = 228, includeIntro, includeOutro, themeId, previewImage }: TemplatePreviewProps) {
  const resolved = resolveTemplateWithTheme(template, themeId);
  const availablePhases = useMemo<string[]>(() => {
    const seq = resolved.clipSequence || ['main'];
    const list: string[] = [];
    if (includeIntro && seq.includes('intro')) list.push('intro');
    if (seq.includes('main')) list.push('main');
    if (list.length === 0) list.push(seq[0] || 'main');
    if (includeOutro) list.push('outro');
    return list;
  }, [resolved.clipSequence, includeIntro, includeOutro]);

  const [selectedPhase, setSelectedPhase] = useState<string>(availablePhases[0]);

  useEffect(() => {
    if (!availablePhases.includes(selectedPhase)) {
      setSelectedPhase(availablePhases[0]);
    }
  }, [availablePhases, selectedPhase]);

  const activePhase = availablePhases.includes(selectedPhase) ? selectedPhase : availablePhases[0];
  const isIntro = activePhase === 'intro';
  const isOutro = activePhase === 'outro';
  const showCollaborative = Boolean(resolved.collaborativeRanking) && !isIntro && !isOutro;
  const placeholder = isIntro || isOutro ? 'cover' : (resolved.mainVideoLayout || 'card');
  const rawOutro = resolved.outroTexts?.length ? resolved.outroTexts : DEFAULT_OUTRO_TEXTS;
  const phaseTexts = isOutro
    ? resolveTemplateWithTheme({ ...resolved, texts: rawOutro }, themeId).texts
    : (resolved.texts || []).filter((text) => !text.phase || text.phase === activePhase);

  const phaseLabel = (phase: string): string => {
    if (phase === 'intro') return 'Intro';
    if (phase === 'outro') return 'Cierre';
    return resolved.mainVideoLayout === 'cover' ? 'Clip' : 'Tarjeta';
  };

  return (
    <div className="flex flex-col items-center gap-2 w-full">
      {availablePhases.length > 1 && (
        <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-black/30 border border-glass-border">
          {availablePhases.map((phase) => {
            const active = phase === activePhase;
            return (
              <button
                key={phase}
                type="button"
                onClick={() => setSelectedPhase(phase)}
                aria-pressed={active}
                className={[
                  'px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors focus-ring',
                  active ? 'bg-accent/20 text-signal' : 'text-ink-muted hover:text-ink',
                ].join(' ')}
              >
                {phaseLabel(phase)}
              </button>
            );
          })}
        </div>
      )}
      <div className="pointer-events-none">
        <CardTemplate
          texts={phaseTexts}
          previewImage={previewImage}
          font={resolved.font}
          color={resolved.color}
          blur={resolved.blur}
          blurEnabled={resolved.blurEnabled}
          background={resolved.background}
          scrimTop={resolved.scrimTop}
          scrimBottom={resolved.scrimBottom}
          progressBar={resolved.progressBar}
          progressBarColor={resolved.progressBarColor}
          frameBorder={resolved.frameBorder}
          frameBorderColor={resolved.frameBorderColor}
          height={height}
          showPlaceholder={false}
          videoPlaceholder={placeholder}
          participants={showCollaborative ? SAMPLE_PARTICIPANTS : undefined}
          collaborativeRating={showCollaborative ? SAMPLE_RATING : undefined}
          themeId={themeId}
        />
      </div>
    </div>
  );
}

function SparkleIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path d="M5 1v3M5 6v3M1 5h3M6 5h3M2 2l2 2M6 6l2 2M8 2L6 4M4 6L2 8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function PaletteIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M7 1.5A5.5 5.5 0 1 0 12.5 7c0-1-.7-1.5-1.5-1.5H9.6a1.1 1.1 0 0 1-1.1-1.1c0-.5.2-.9.3-1.2.2-.5 0-1.7-1.8-1.7Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <circle cx="4.5" cy="5.5" r="0.8" fill="currentColor" />
      <circle cx="4.5" cy="8.5" r="0.8" fill="currentColor" />
      <circle cx="6.8" cy="4.1" r="0.8" fill="currentColor" />
    </svg>
  );
}

export default function TemplatesPanel({
  templates,
  onApply,
  onApplyToClip,
  onApplyTheme,
  activeThemeId = DEFAULT_THEME_ID,
  hasClips,
  clips = [],
  transitions = [],
  meta = null,
  previewPoster,
}: TemplatesPanelProps) {
  const [includeIntro, setIncludeIntro] = useState(true);
  const [includeOutro, setIncludeOutro] = useState(false);
  const [selectedThemeId, setSelectedThemeId] = useState<string>(activeThemeId || DEFAULT_THEME_ID);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [customThemes, setCustomThemes] = useState<ActiveTemplateTheme[]>(() => loadCustomThemes());
  const [showThemeForm, setShowThemeForm] = useState(false);
  const [themeDraftName, setThemeDraftName] = useState('');
  const [themeDraftAccent, setThemeDraftAccent] = useState('#22d3ee');
  const [themeDraftMode, setThemeDraftMode] = useState<'dark' | 'light'>('dark');
  const [themeDraftFont, setThemeDraftFont] = useState('syne');
  const [themeDraftBadgeStyle, setThemeDraftBadgeStyle] = useState<ThemeBadgeStyle>('doodle');
  const [customTemplates, setCustomTemplates] = useState<CustomTemplate[]>(() => loadCustomTemplates());
  const [customName, setCustomName] = useState('');
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const importInputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useEffect(() => {
    setSelectedThemeId(activeThemeId || DEFAULT_THEME_ID);
  }, [activeThemeId]);

  useEffect(() => {
    const unsubThemes = subscribeCustomThemes(() => setCustomThemes(loadCustomThemes()));
    const unsubTemplates = subscribeCustomTemplates(() => setCustomTemplates(loadCustomTemplates()));
    return () => {
      unsubThemes();
      unsubTemplates();
    };
  }, []);

  const allThemes = useMemo<TemplateTheme[]>(() => [...TEMPLATE_THEMES, ...customThemes], [customThemes]);
  const currentTheme = allThemes.find((theme) => theme.id === selectedThemeId) || TEMPLATE_THEMES[0];
  const canApplySelectedTheme = Boolean(
    hasClips && onApplyTheme
    && (selectedThemeId !== DEFAULT_THEME_ID || (activeThemeId && activeThemeId !== DEFAULT_THEME_ID))
  );

  const activeTemplateId = meta?.templateId || null;

  const filteredTemplates = useMemo(() => {
    if (selectedCategory === 'custom') return [];
    if (selectedCategory === 'all') return templates;
    return templates.filter((tpl) => tpl.category === selectedCategory);
  }, [templates, selectedCategory]);

  const handleApplyThemeOnly = () => {
    if (!canApplySelectedTheme || !onApplyTheme) return;
    onApplyTheme(selectedThemeId);
    toast.success(
      selectedThemeId === DEFAULT_THEME_ID
        ? 'Tema original restaurado conservando tus textos.'
        : `Tema «${currentTheme.name}» aplicado conservando tus textos.`
    );
  };

  const handleCreateCustomTheme = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const theme = createCustomTheme({
      name: themeDraftName.trim() || `Mi tema ${customThemes.length + 1}`,
      accent: themeDraftAccent,
      mode: themeDraftMode,
      displayFont: themeDraftFont,
      badgeStyle: themeDraftBadgeStyle,
    });
    const next = [...customThemes, theme];
    setCustomThemes(next);
    saveCustomThemes(next);
    setSelectedThemeId(theme.id);
    setThemeDraftName('');
    setShowThemeForm(false);
    toast.success(`Tema «${theme.name}» guardado.`);
  };

  const handleDeleteCustomTheme = (id: string) => {
    const next = customThemes.filter((item) => item.id !== id);
    setCustomThemes(next);
    saveCustomThemes(next);
    if (selectedThemeId === id) setSelectedThemeId(DEFAULT_THEME_ID);
    toast.info('Tema personalizado eliminado.');
  };

  const handleSaveCustomTemplate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hasClips) return;
    const tpl = createCustomTemplateFromProject({
      name: customName.trim() || `Mi plantilla ${customTemplates.length + 1}`,
      clips: clips as unknown as CustomTemplateSourceClip[],
      transitions,
      meta,
    });
    const next = [tpl, ...customTemplates];
    setCustomTemplates(next);
    saveCustomTemplates(next);
    setCustomName('');
    setShowSaveForm(false);
    toast.success(`Plantilla «${tpl.name}» guardada.`);
  };

  const handleCommitRename = (id: string) => {
    const trimmed = renameDraft.trim();
    setRenamingId(null);
    if (!trimmed) return;
    const next = renameCustomTemplate(customTemplates, id, trimmed);
    setCustomTemplates(next);
    saveCustomTemplates(next);
    toast.success('Plantilla renombrada.');
  };

  const handleOverwriteCustomTemplate = (tpl: CustomTemplate) => {
    if (!hasClips) return;
    const next = updateCustomTemplateFromProject(customTemplates, tpl.id, {
      clips: clips as unknown as CustomTemplateSourceClip[],
      transitions,
      meta,
    });
    setCustomTemplates(next);
    saveCustomTemplates(next);
    toast.success(`Plantilla «${tpl.name}» actualizada con tu diseño actual.`);
  };

  const handleDeleteCustomTemplate = (id: string) => {
    const next = customTemplates.filter((item) => item.id !== id);
    setCustomTemplates(next);
    saveCustomTemplates(next);
    toast.info('Plantilla personalizada eliminada.');
  };

  const handleExportCustomTemplate = (tpl: CustomTemplate) => {
    const blob = new Blob([JSON.stringify(tpl, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tpl.name.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'plantilla'}.codecut-template.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCustomTemplates = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const imported = parseImportedTemplates(raw);
      if (imported.length === 0) {
        toast.error('El archivo no contiene una plantilla válida.');
        return;
      }
      const next = [...imported, ...customTemplates];
      setCustomTemplates(next);
      saveCustomTemplates(next);
      toast.success(`${imported.length} plantilla(s) importada(s).`);
    } catch {
      toast.error('No se pudo leer el archivo de plantilla.');
    }
  };

  const themePicker = (
    <div className="p-2.5 rounded-xl bg-glass-panel border border-glass-border flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">
          <PaletteIcon />
          Tema visual
        </span>
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[10px] font-semibold text-signal truncate max-w-[100px]">{currentTheme.name}</span>
          <button
            type="button"
            onClick={() => setShowThemeForm((prev) => !prev)}
            className="h-5 px-1.5 rounded border border-glass-border bg-black/20 text-[10px] font-semibold text-ink-muted hover:text-ink hover:border-accent/40 focus-ring shrink-0"
            title="Crear tema rápido con tu color"
          >
            {showThemeForm ? '−' : '+ Propio'}
          </button>
        </div>
      </div>

      {showThemeForm && (
        <form onSubmit={handleCreateCustomTheme} className="p-2 rounded-lg bg-black/25 border border-glass-border flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={themeDraftName}
              onChange={(e) => setThemeDraftName(e.target.value)}
              placeholder="Nombre del tema…"
              maxLength={32}
              className="flex-1 min-w-0 h-7 !px-2 !py-0 !text-[11px]"
            />
            <ColorField
              size="sm"
              value={themeDraftAccent}
              onChange={setThemeDraftAccent}
              ariaLabel="Color de acento del tema"
              title="Color de acento"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setThemeDraftMode('dark')}
              aria-pressed={themeDraftMode === 'dark'}
              className={[
                'h-6 rounded-md border text-[10px] font-semibold focus-ring',
                themeDraftMode === 'dark' ? 'bg-accent/15 border-accent/40 text-signal' : 'bg-black/20 border-glass-border text-ink-muted',
              ].join(' ')}
            >
              Pastillas oscuras
            </button>
            <button
              type="button"
              onClick={() => setThemeDraftMode('light')}
              aria-pressed={themeDraftMode === 'light'}
              className={[
                'h-6 rounded-md border text-[10px] font-semibold focus-ring',
                themeDraftMode === 'light' ? 'bg-accent/15 border-accent/40 text-signal' : 'bg-black/20 border-glass-border text-ink-muted',
              ].join(' ')}
            >
              Pastillas claras
            </button>
          </div>
          <select
            aria-label="Fuente principal del tema"
            value={themeDraftFont}
            onChange={(e) => setThemeDraftFont(e.target.value)}
            className="w-full text-[11px]"
          >
            {CUSTOM_THEME_FONTS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
          <div>
            <div className="text-[10px] text-ink-muted mb-1">Estilo de badge</div>
            <div className="grid grid-cols-4 gap-1" role="group" aria-label="Estilo de badge del tema">
              {THEME_BADGE_STYLE_OPTIONS.map((opt) => {
                const active = themeDraftBadgeStyle === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setThemeDraftBadgeStyle(opt.value)}
                    className={[
                      'h-6 rounded-md border text-[10px] font-semibold focus-ring transition-colors truncate',
                      active
                        ? 'bg-accent/15 border-accent/40 text-signal'
                        : 'bg-black/20 border-glass-border text-ink-muted hover:text-ink',
                    ].join(' ')}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          <button
            type="submit"
            className="w-full h-7 rounded-lg bg-accent/15 border border-accent/35 hover:bg-accent/25 text-[10px] font-semibold text-signal focus-ring"
          >
            Guardar tema
          </button>
        </form>
      )}

      <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto scrollbar-thin pr-0.5">
        {allThemes.map((theme) => {
          const isSelected = theme.id === selectedThemeId;
          return (
            <div key={theme.id} className="relative group/theme">
              <button
                type="button"
                aria-pressed={isSelected}
                title={theme.description}
                onClick={() => setSelectedThemeId(theme.id)}
                className={[
                  'w-full h-8 px-2 rounded-lg border flex items-center gap-1.5 text-left transition-colors focus-ring',
                  isSelected
                    ? 'bg-accent/15 border-accent/40 text-ink'
                    : 'bg-black/15 border-glass-border text-ink-muted hover:text-ink hover:border-glass-border-strong',
                ].join(' ')}
              >
                <span className="flex items-center -space-x-1 shrink-0" aria-hidden="true">
                  {theme.swatches.map((hex, index) => (
                    <span
                      key={`${theme.id}-${index}`}
                      className="w-2.5 h-2.5 rounded-full ring-1 ring-black/70"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </span>
                <span className="text-[10px] font-semibold truncate">{theme.name}</span>
              </button>
              {theme.isCustom && (
                <button
                  type="button"
                  onClick={() => handleDeleteCustomTheme(theme.id)}
                  aria-label={`Eliminar tema ${theme.name}`}
                  title="Eliminar tema personalizado"
                  className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-editor-panel border border-glass-border text-[10px] text-ink-muted hover:text-flare-soft hover:border-flare/45 opacity-0 group-hover/theme:opacity-100 focus:opacity-100 flex items-center justify-center focus-ring"
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
      </div>
      {canApplySelectedTheme && (
        <button
          type="button"
          onClick={handleApplyThemeOnly}
          className="w-full h-7 px-2 rounded-lg border border-signal/30 bg-signal/10 hover:bg-signal/20 text-signal text-[10px] font-semibold transition-colors focus-ring"
          title="Actualiza colores, tipografías, sombras, barra de progreso y marco en todos los clips sin borrar tus textos"
        >
          {selectedThemeId === DEFAULT_THEME_ID
            ? 'Volver al tema Original'
            : 'Aplicar solo tema a mis clips'}
        </button>
      )}
    </div>
  );

  const sequenceToggles = (
    <div className="flex flex-col gap-1.5">
      <label className="flex items-start gap-2 p-2.5 rounded-xl bg-glass-panel border border-glass-border cursor-pointer select-none hover:border-glass-border-strong transition-colors">
        <input
          type="checkbox"
          checked={includeIntro}
          onChange={(event) => setIncludeIntro(event.target.checked)}
          className="mt-0.5 shrink-0"
        />
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-ink leading-tight">Usar Clip 1 como intro</div>
          <p className="text-[10px] text-ink-muted mt-0.5 leading-snug">
            El primer clip va a pantalla completa y los siguientes con la tarjeta.
          </p>
        </div>
      </label>
      <label className="flex items-start gap-2 p-2.5 rounded-xl bg-glass-panel border border-glass-border cursor-pointer select-none hover:border-glass-border-strong transition-colors">
        <input
          type="checkbox"
          checked={includeOutro}
          onChange={(event) => setIncludeOutro(event.target.checked)}
          className="mt-0.5 shrink-0"
        />
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-ink leading-tight">Añadir cierre (CTA) al final</div>
          <p className="text-[10px] text-ink-muted mt-0.5 leading-snug">
            Convierte el último clip en tarjeta final con llamada a la acción.
          </p>
        </div>
      </label>
    </div>
  );

  const categoryBar = (
    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
      {[...TEMPLATE_CATEGORIES, { id: 'custom', label: `Mías (${customTemplates.length})` }].map((cat) => {
        const active = selectedCategory === cat.id;
        return (
          <button
            key={cat.id}
            type="button"
            onClick={() => setSelectedCategory(cat.id)}
            aria-pressed={active}
            className={[
              'shrink-0 h-7 px-2.5 rounded-lg border text-[10px] font-semibold transition-colors focus-ring',
              active
                ? 'bg-accent/15 border-accent/40 text-signal'
                : 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink',
            ].join(' ')}
          >
            {cat.label}
          </button>
        );
      })}
    </div>
  );

  const customSection = (selectedCategory === 'all' || selectedCategory === 'custom') && (
    <div className="p-2.5 rounded-xl bg-glass-panel border border-glass-border flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">Mis plantillas</span>
        <div className="flex items-center gap-1">
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportCustomTemplates}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="h-6 px-2 rounded-md border border-glass-border bg-black/15 hover:text-ink text-[10px] font-semibold text-ink-muted transition-colors focus-ring"
            title="Importar plantilla desde archivo JSON"
          >
            Importar
          </button>
          <button
            type="button"
            onClick={() => setShowSaveForm((prev) => !prev)}
            disabled={!hasClips}
            className="h-6 px-2 rounded-md border border-accent/30 bg-accent/15 hover:bg-accent/25 text-[10px] font-semibold text-signal disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-ring"
            title="Guardar diseño actual como plantilla reutilizable"
          >
            + Guardar
          </button>
        </div>
      </div>

      {showSaveForm && (
        <form onSubmit={handleSaveCustomTemplate} className="flex gap-1.5">
          <input
            type="text"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="Nombre de la plantilla…"
            maxLength={48}
            className="flex-1 min-w-0 h-7 !px-2 !py-0 !text-[11px]"
          />
          <button
            type="submit"
            className="h-7 px-2.5 rounded-lg bg-accent/20 border border-accent/40 hover:bg-accent/30 text-[10px] font-semibold text-signal shrink-0 focus-ring"
          >
            Guardar
          </button>
        </form>
      )}

      {customTemplates.length === 0 && selectedCategory === 'custom' && (
        <p className="text-[10px] text-ink-muted leading-relaxed">
          Guarda tu diseño actual con «+ Guardar» para reutilizarlo en futuros videos.
        </p>
      )}

      {customTemplates.length > 0 && (
        <div className="flex flex-col gap-2">
          {customTemplates.map((tpl) => {
            const isActiveTpl = activeTemplateId === tpl.id;
            const mainTexts = (tpl.texts || []).filter((t) => !t.phase || t.phase === 'main');
            const isRenaming = renamingId === tpl.id;
            return (
              <div
                key={tpl.id}
                className={[
                  'p-2 rounded-xl bg-black/20 border flex flex-col gap-2',
                  isActiveTpl ? 'border-accent/45 bg-accent/[0.06]' : 'border-glass-border',
                ].join(' ')}
              >
                <div className="flex items-start gap-2">
                  <div className="pointer-events-none shrink-0">
                    <CardTemplate
                      texts={mainTexts.length ? mainTexts : tpl.texts}
                      previewImage={previewPoster}
                      font={tpl.font}
                      color={tpl.color}
                      blur={tpl.blur}
                      blurEnabled={tpl.blurEnabled}
                      background={tpl.background}
                      scrimTop={tpl.scrimTop}
                      scrimBottom={tpl.scrimBottom}
                      progressBar={tpl.progressBar}
                      progressBarColor={tpl.progressBarColor}
                      frameBorder={tpl.frameBorder}
                      frameBorderColor={tpl.frameBorderColor}
                      height={84}
                      showPlaceholder={false}
                      videoPlaceholder={tpl.mainVideoLayout || 'card'}
                      themeId={selectedThemeId}
                    />
                  </div>
                  <div className="min-w-0 flex-1 flex flex-col gap-1">
                    {isRenaming ? (
                      <form
                        onSubmit={(e) => { e.preventDefault(); handleCommitRename(tpl.id); }}
                        className="flex gap-1"
                      >
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => handleCommitRename(tpl.id)}
                          autoFocus
                          maxLength={48}
                          className="flex-1 min-w-0 h-6 !px-1.5 !py-0 !text-[11px]"
                        />
                      </form>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-ink truncate">{tpl.name}</span>
                        {isActiveTpl && (
                          <span className="px-1.5 py-0.5 rounded bg-accent/20 text-[10px] font-semibold text-signal shrink-0">Activa</span>
                        )}
                      </div>
                    )}
                    <div className="text-[10px] text-ink-muted leading-snug">{tpl.description}</div>
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <button
                        type="button"
                        onClick={() => onApply(tpl, { includeIntro, includeOutro, themeId: selectedThemeId })}
                        disabled={!hasClips}
                        className="h-6 px-2 rounded-md bg-accent/15 border border-accent/30 text-[10px] font-semibold text-signal hover:bg-accent/25 disabled:opacity-40 focus-ring"
                      >
                        Usar
                      </button>
                      <button
                        type="button"
                        onClick={() => { setRenamingId(tpl.id); setRenameDraft(tpl.name); }}
                        title="Renombrar plantilla"
                        className="h-6 px-1.5 rounded-md border border-glass-border text-[10px] text-ink-muted hover:text-ink focus-ring"
                      >
                        Renom.
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOverwriteCustomTemplate(tpl)}
                        disabled={!hasClips}
                        title="Actualizar esta plantilla con tu diseño actual"
                        className="h-6 px-1.5 rounded-md border border-glass-border text-[10px] text-ink-muted hover:text-ink disabled:opacity-40 focus-ring"
                      >
                        Act.
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportCustomTemplate(tpl)}
                        title="Exportar plantilla JSON"
                        aria-label={`Exportar ${tpl.name}`}
                        className="h-6 px-1.5 rounded-md border border-glass-border text-[10px] text-ink-muted hover:text-ink focus-ring"
                      >
                        JSON
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomTemplate(tpl.id)}
                        title="Eliminar plantilla"
                        aria-label={`Eliminar ${tpl.name}`}
                        className="h-6 w-6 rounded-md border border-glass-border text-[11px] text-ink-muted hover:text-flare-soft hover:border-flare/40 focus-ring inline-flex items-center justify-center"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-2.5">
      {themePicker}
      {sequenceToggles}
      {categoryBar}
      {customSection}
      {filteredTemplates.map((tpl) => {
        const isActiveTpl = activeTemplateId === tpl.id;
        return (
          <div
            key={tpl.id}
            className={[
              'group rounded-xl bg-glass-panel border overflow-hidden card-hover',
              isActiveTpl ? 'border-accent/50 ring-1 ring-accent/25' : 'border-glass-border',
            ].join(' ')}
          >
            <div className="flex justify-center py-2.5 px-2 bg-gradient-to-b from-white/[0.03] to-transparent">
              <TemplatePreview
                template={tpl}
                height={224}
                includeIntro={includeIntro}
                includeOutro={includeOutro}
                themeId={selectedThemeId}
                previewImage={previewPoster}
              />
            </div>
            <div className="px-2.5 pb-2">
              <div className="flex items-center justify-between gap-1.5 mb-1">
                <span className="text-[11px] font-semibold text-ink truncate">{tpl.name}</span>
                <div className="flex items-center gap-1 shrink-0">
                  {isActiveTpl && (
                    <span className="px-1.5 py-0.5 rounded-md bg-accent/20 border border-accent/35 text-[10px] font-semibold text-signal">
                      Activa
                    </span>
                  )}
                  {tpl.badge && (
                    <span className="px-1.5 py-0.5 rounded-md bg-white/[0.04] border border-glass-border text-[10px] font-medium text-ink-muted">
                      {tpl.badge}
                    </span>
                  )}
                </div>
              </div>
              {tpl.description && (
                <p className="text-[10px] text-ink-muted leading-relaxed">{tpl.description}</p>
              )}
            </div>
            <div className="flex items-center gap-1.5 px-2.5 py-2 border-t border-glass-border bg-black/15">
              <button
                type="button"
                onClick={() => onApply(tpl, { includeIntro, includeOutro, themeId: selectedThemeId })}
                disabled={!hasClips}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-accent/15 border border-accent/30 text-signal text-[11px] font-semibold hover:bg-accent/25 hover:border-accent/45 disabled:bg-glass-panel disabled:border-glass-border disabled:text-ink-subtle disabled:cursor-not-allowed transition-all duration-150 focus-ring"
              >
                <SparkleIcon />
                Aplicar a todo
              </button>
              {onApplyToClip && !tpl.collaborativeRanking && (
                <button
                  type="button"
                  onClick={() => onApplyToClip(tpl, { themeId: selectedThemeId })}
                  disabled={!hasClips}
                  title="Aplicar la tarjeta de esta plantilla únicamente al clip activo"
                  className="px-2 py-1.5 rounded-lg border border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:border-glass-border-strong text-[10px] font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-ring shrink-0"
                >
                  Solo clip
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
