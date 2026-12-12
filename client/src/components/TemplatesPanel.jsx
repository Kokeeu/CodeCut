import { useEffect, useRef, useState } from 'react';
import CardTemplate from './CardTemplate.jsx';
import {
  DEFAULT_THEME_ID,
  TEMPLATE_THEMES,
  resolveTemplateWithTheme,
} from '../lib/templateThemes.js';
import {
  createCustomTemplateFromProject,
  loadCustomTemplates,
  parseImportedTemplates,
  saveCustomTemplates,
} from '../lib/customTemplates.js';
import useToast from '../hooks/useToast.js';

const SAMPLE_PARTICIPANTS = [
  { id: 'sample-1', name: 'Ana', accent: '#fb7185' },
  { id: 'sample-2', name: 'Mateo', accent: '#22d3ee' },
];

const SAMPLE_RATING = {
  enabled: true,
  scores: { 'sample-1': '8.5', 'sample-2': '9.0' },
};

function TemplatePreview({ template, height, includeIntro, themeId, previewImage }) {
  const resolved = resolveTemplateWithTheme(template, themeId);
  const sequence = resolved.clipSequence;
  const phases = sequence
    ? (includeIntro ? sequence : [sequence.find((phase) => phase !== 'intro') || sequence[sequence.length - 1]])
    : [null];

  return (
    <div className="flex justify-center gap-2.5">
      {phases.map((phase) => {
        const isIntro = phase === 'intro';
        const showCollaborative = Boolean(resolved.collaborativeRanking) && !isIntro;
        const placeholder = isIntro ? 'cover' : (resolved.mainVideoLayout || 'card');
        const label = isIntro
          ? 'Clip 1 · Intro'
          : phase
            ? (includeIntro
                ? (resolved.mainVideoLayout === 'cover' ? 'Clip 2+ · Letra' : 'Clip 2+ · Tarjeta')
                : 'Todos los clips')
            : null;
        return (
          <div key={phase || 'card'} className="flex flex-col items-center gap-1">
            <CardTemplate
              texts={phase ? resolved.texts.filter((text) => text.phase === phase) : resolved.texts}
              previewImage={previewImage}
              font={resolved.font}
              color={resolved.color}
              blur={resolved.blur}
              blurEnabled={resolved.blurEnabled}
              height={height}
              showPlaceholder={false}
              videoPlaceholder={placeholder}
              participants={showCollaborative ? SAMPLE_PARTICIPANTS : undefined}
              collaborativeRating={showCollaborative ? SAMPLE_RATING : undefined}
              themeId={themeId}
            />
            {label && <span className="text-[9px] font-medium text-neutral-400">{label}</span>}
          </div>
        );
      })}
    </div>
  );
}

function SparkleIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
      <path d="M5 1v3M5 6v3M1 5h3M6 5h3M2 2l2 2M6 6l2 2M8 2L6 4M4 6L2 8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function PaletteIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 14 14" fill="none">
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
  onApplyTheme,
  activeThemeId = DEFAULT_THEME_ID,
  hasClips,
  clips = [],
  transitions = [],
  meta = null,
  previewPoster,
}) {
  const [includeIntro, setIncludeIntro] = useState(true);
  const [includeOutro, setIncludeOutro] = useState(false);
  const [selectedThemeId, setSelectedThemeId] = useState(activeThemeId || DEFAULT_THEME_ID);
  const [customTemplates, setCustomTemplates] = useState(() => loadCustomTemplates());
  const [customName, setCustomName] = useState('');
  const [showSaveForm, setShowSaveForm] = useState(false);
  const importInputRef = useRef(null);
  const toast = useToast();

  useEffect(() => {
    setSelectedThemeId(activeThemeId || DEFAULT_THEME_ID);
  }, [activeThemeId]);

  const currentTheme = TEMPLATE_THEMES.find((theme) => theme.id === selectedThemeId) || TEMPLATE_THEMES[0];
  const canApplySelectedTheme = hasClips && onApplyTheme
    && (selectedThemeId !== DEFAULT_THEME_ID || (activeThemeId && activeThemeId !== DEFAULT_THEME_ID));

  const handleApplyThemeOnly = () => {
    if (!canApplySelectedTheme) return;
    onApplyTheme(selectedThemeId);
    toast.success(
      selectedThemeId === DEFAULT_THEME_ID
        ? 'Tema original restaurado conservando tus textos.'
        : `Tema «${currentTheme.name}» aplicado conservando tus textos.`
    );
  };

  const handleSaveCustomTemplate = (event) => {
    event.preventDefault();
    if (!hasClips) return;
    const tpl = createCustomTemplateFromProject({
      name: customName.trim() || `Mi plantilla ${customTemplates.length + 1}`,
      clips,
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

  const handleDeleteCustomTemplate = (id) => {
    const next = customTemplates.filter((item) => item.id !== id);
    setCustomTemplates(next);
    saveCustomTemplates(next);
    toast.info('Plantilla personalizada eliminada.');
  };

  const handleExportCustomTemplate = (tpl) => {
    const blob = new Blob([JSON.stringify(tpl, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tpl.name.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'plantilla'}.codecut-template.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCustomTemplates = async (event) => {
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
        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-400">
          <PaletteIcon />
          Tema visual
        </span>
        <span className="text-[10px] font-semibold text-signal truncate">{currentTheme.name}</span>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {TEMPLATE_THEMES.map((theme) => {
          const isSelected = theme.id === selectedThemeId;
          return (
            <button
              key={theme.id}
              type="button"
              aria-pressed={isSelected}
              title={theme.description}
              onClick={() => setSelectedThemeId(theme.id)}
              className={[
                'h-8 px-2 rounded-lg border flex items-center gap-1.5 text-left transition-colors focus-ring',
                isSelected
                  ? 'bg-accent/15 border-accent/40 text-neutral-100'
                  : 'bg-black/15 border-glass-border text-neutral-400 hover:text-neutral-200 hover:border-glass-border-strong',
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
          );
        })}
      </div>
      {canApplySelectedTheme && (
        <button
          type="button"
          onClick={handleApplyThemeOnly}
          className="w-full h-7 px-2 rounded-lg border border-signal/30 bg-signal/10 hover:bg-signal/20 text-signal text-[10px] font-semibold transition-colors focus-ring"
          title="Actualiza colores, tipografías y fondo en todos los clips actuales sin borrar tus textos"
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

  const customSection = (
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
            className="flex-1 min-w-0 h-7 px-2 rounded-lg text-[11px]"
          />
          <button
            type="submit"
            className="h-7 px-2.5 rounded-lg bg-accent hover:bg-accent-hover text-[10px] font-semibold text-white shrink-0 focus-ring"
          >
            Guardar
          </button>
        </form>
      )}

      {customTemplates.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {customTemplates.map((tpl) => (
            <div key={tpl.id} className="p-2 rounded-lg bg-black/20 border border-glass-border flex items-center justify-between gap-1.5">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-ink truncate">{tpl.name}</div>
                <div className="text-[10px] text-ink-muted truncate">{tpl.description}</div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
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
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-2.5">
      {themePicker}
      {sequenceToggles}
      {customSection}
      {templates.map((tpl) => (
        <div
          key={tpl.id}
          className="group rounded-xl bg-glass-panel border border-glass-border overflow-hidden card-hover"
        >
          <div className="pointer-events-none flex justify-center py-2.5 px-2 bg-gradient-to-b from-white/[0.03] to-transparent">
            <TemplatePreview template={tpl} height={156} includeIntro={includeIntro} themeId={selectedThemeId} previewImage={previewPoster} />
          </div>
          <div className="px-2.5 pb-2">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-[11px] font-semibold text-ink truncate">{tpl.name}</span>
              {tpl.badge && (
                <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-white/[0.04] border border-glass-border text-[10px] font-medium text-signal">
                  {tpl.badge}
                </span>
              )}
            </div>
            {tpl.description && (
              <p className="text-[10px] text-ink-muted leading-relaxed">{tpl.description}</p>
            )}
          </div>
          <div className="flex items-center justify-end px-2.5 py-2 border-t border-glass-border bg-black/15">
            <button
              type="button"
              onClick={() => onApply(tpl, { includeIntro, includeOutro, themeId: selectedThemeId })}
              disabled={!hasClips}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-accent/15 border border-accent/25 text-signal text-[11px] font-semibold hover:bg-accent/25 hover:border-accent/45 disabled:bg-glass-panel disabled:border-glass-border disabled:text-ink-subtle disabled:cursor-not-allowed transition-all duration-150 focus-ring"
            >
              <SparkleIcon />
              Aplicar plantilla
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
