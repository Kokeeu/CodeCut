import { useState } from 'react';
import CardTemplate from './CardTemplate.jsx';

const SAMPLE_PARTICIPANTS = [
  { id: 'sample-1', name: 'Ana', accent: '#fb7185' },
  { id: 'sample-2', name: 'Mateo', accent: '#22d3ee' },
];

const SAMPLE_RATING = {
  enabled: true,
  scores: { 'sample-1': '8.5', 'sample-2': '9.0' },
};

function TemplatePreview({ template, height, includeIntro }) {
  const sequence = template.clipSequence;
  const phases = sequence
    ? (includeIntro ? sequence : [sequence.find((phase) => phase !== 'intro') || sequence[sequence.length - 1]])
    : [null];

  return (
    <div className="flex justify-center gap-2.5">
      {phases.map((phase) => {
        const isIntro = phase === 'intro';
        const showCollaborative = Boolean(template.collaborativeRanking) && !isIntro;
        const placeholder = isIntro ? 'cover' : (template.mainVideoLayout || 'card');
        const label = isIntro
          ? 'Clip 1 · Intro'
          : phase
            ? (includeIntro
                ? (template.mainVideoLayout === 'cover' ? 'Clip 2+ · Letra' : 'Clip 2+ · Tarjeta')
                : 'Todos los clips')
            : null;
        return (
          <div key={phase || 'card'} className="flex flex-col items-center gap-1">
            <CardTemplate
              texts={phase ? template.texts.filter((text) => text.phase === phase) : template.texts}
              font={template.font}
              color={template.color}
              blur={template.blur}
              blurEnabled={template.blurEnabled}
              height={height}
              showPlaceholder={false}
              videoPlaceholder={placeholder}
              participants={showCollaborative ? SAMPLE_PARTICIPANTS : undefined}
              collaborativeRating={showCollaborative ? SAMPLE_RATING : undefined}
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

export default function TemplatesPanel({ templates, onApply, hasClips, vertical }) {
  const [includeIntro, setIncludeIntro] = useState(true);

  const introToggle = (
    <label className="flex items-start gap-2 p-2.5 rounded-xl bg-glass-panel border border-glass-border cursor-pointer select-none hover:border-glass-border-strong transition-colors">
      <input
        type="checkbox"
        checked={includeIntro}
        onChange={(event) => setIncludeIntro(event.target.checked)}
        className="mt-0.5 shrink-0"
      />
      <div className="min-w-0">
        <div className="text-[11px] font-semibold text-neutral-200 leading-tight">Usar Clip 1 como intro</div>
        <p className="text-[10px] text-neutral-500 mt-0.5 leading-snug">
          El primer clip va a pantalla completa y los siguientes con la tarjeta.
        </p>
      </div>
    </label>
  );

  if (vertical) {
    return (
      <div className="flex flex-col gap-2.5">
        {introToggle}
        {templates.map((tpl) => (
          <div
            key={tpl.id}
            className="group rounded-xl bg-glass-panel border border-glass-border overflow-hidden card-hover"
          >
            <div className="pointer-events-none flex justify-center py-2.5 px-2 bg-gradient-to-b from-white/[0.03] to-transparent">
              <TemplatePreview template={tpl} height={156} includeIntro={includeIntro} />
            </div>
            <div className="px-2.5 pb-2">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[11px] font-semibold text-neutral-100 truncate">{tpl.name}</span>
                {tpl.badge && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-white/[0.04] border border-glass-border text-[9px] font-medium text-signal">
                    {tpl.badge}
                  </span>
                )}
              </div>
              {tpl.description && (
                <p className="text-[10px] text-neutral-400 leading-relaxed">{tpl.description}</p>
              )}
            </div>
            <div className="flex items-center justify-end px-2.5 py-2 border-t border-glass-border bg-black/15">
              <button
                type="button"
                onClick={() => onApply(tpl, { includeIntro })}
                disabled={!hasClips}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-accent/15 border border-accent/25 text-accent text-[11px] font-semibold hover:bg-accent/25 hover:border-accent/45 disabled:bg-glass-panel disabled:border-glass-border disabled:text-neutral-600 disabled:cursor-not-allowed transition-all duration-150 focus-ring"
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

  return (
    <div className="p-3 rounded-xl bg-glass-panel border border-glass-border">
      <div className="flex items-center justify-between mb-2.5">
        <h2 className="text-xs font-semibold text-neutral-200">Plantillas</h2>
        <span className="text-[10px] text-neutral-500">
          {hasClips ? 'Aplica a todos los clips' : 'Sube videos primero'}
        </span>
      </div>
      <div className="mb-2.5">{introToggle}</div>
      <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-thin">
        {templates.map((tpl) => (
          <div key={tpl.id} className="flex flex-col items-center gap-1.5 shrink-0">
            <div className="pointer-events-none rounded-xl overflow-hidden ring-1 ring-glass-border hover:ring-white/20 transition-all p-1.5 bg-black/20">
              <TemplatePreview template={tpl} height={210} includeIntro={includeIntro} />
            </div>
            {tpl.description && <p className="text-[10px] text-neutral-400 max-w-[220px] text-center">{tpl.description}</p>}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-semibold text-neutral-200">{tpl.name}</span>
              <button
                type="button"
                onClick={() => onApply(tpl, { includeIntro })}
                disabled={!hasClips}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-accent/15 border border-accent/20 text-accent text-[10px] font-semibold hover:bg-accent/25 hover:border-accent/40 disabled:bg-glass-panel disabled:border-glass-border disabled:text-neutral-600 disabled:cursor-not-allowed transition-all duration-150 focus-ring"
              >
                <SparkleIcon />
                Aplicar
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
