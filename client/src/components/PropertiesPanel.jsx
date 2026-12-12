import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import SpeedPicker from './SpeedPicker.jsx';
import AudioPanel from './AudioPanel.jsx';
import PipPicker from './PipPicker.jsx';
import ClipTrim from './ClipTrim.jsx';
import ClipTransformControls from './ClipTransformControls.jsx';
import ClipCropControls from './ClipCropControls.jsx';
import TextContentInput from './TextContentInput.jsx';
import { FONT_CSS, FONT_OPTIONS } from '../lib/fonts.js';
import { getAnimationTypes, OUT_ANIMATION_TYPES } from '../lib/textAnimations.js';
import CollaborativeRankingPanel from './CollaborativeRankingPanel.jsx';
import RangeSlider from './RangeSlider.jsx';
import { getPlaybackClock, subscribePlaybackClock } from '../lib/playbackClock.js';

function ChevronIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
      <path d="M3 4.5L6 7.5l3-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function EyeIcon({ off }) {
  return (
    <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M1.5 7s2-4 5.5-4 5.5 4 5.5 4-2 4-5.5 4S1.5 7 1.5 7Z" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="7" cy="7" r="1.7" stroke="currentColor" strokeWidth="1.3" />
      {off && <path d="M2 12L12 2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />}
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path d="M3 1.8L8.2 5 3 8.2V1.8Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="6" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
      <path d="M8 4V2.8A0.8 0.8 0 0 0 7.2 2H2.8A0.8 0.8 0 0 0 2 2.8v4.4c0 .44.36.8.8.8H4" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function InspectorSection({ title, eyebrow, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details
      className="inspector-section group rounded-xl bg-glass-panel border border-glass-border shadow-inset-glass overflow-hidden"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="h-10 px-3 flex items-center gap-2 cursor-pointer select-none list-none text-neutral-300 hover:bg-white/[0.025] transition-colors focus-ring">
        <span className="w-1 h-1 rounded-full bg-signal/75 shadow-[0_0_7px_rgba(34,211,238,0.55)]" />
        <span className="flex-1 min-w-0">
          {eyebrow && <span className="mr-2 text-[8px] font-mono text-neutral-600 uppercase tracking-[0.14em]">{eyebrow}</span>}
          <span className="text-[10px] font-bold uppercase tracking-[0.12em]">{title}</span>
        </span>
        <span className="text-neutral-600 transition-transform duration-200 group-open:rotate-180"><ChevronIcon /></span>
      </summary>
      <div className="px-3 pb-3 pt-1 border-t border-glass-border/70">{children}</div>
    </details>
  );
}

function DualRangeSlider({ min, max, step, valueStart, valueEnd, onChange }) {
  const safeMax = Math.max(max, step * 2);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const startPct = safeMax > 0 ? (valueStart / safeMax) * 100 : 0;
  const endPct = safeMax > 0 ? (valueEnd / safeMax) * 100 : 100;

  return (
    <div className="flex flex-col gap-1">
      <div className="relative h-5 flex items-center">
        <div className="absolute left-0 right-0 h-1 rounded-full bg-glass-strong" />
        <div className="absolute h-1 rounded-full bg-gradient-to-r from-accent to-signal shadow-glow-accent-sm" style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }} />
        <input
          aria-label="Inicio del texto"
          type="range"
          min={min}
          max={safeMax}
          step={step}
          value={valueStart}
          onChange={(event) => onChange(clamp(Number(event.target.value), 0, valueEnd - step), valueEnd)}
          className="absolute w-full h-5 appearance-none bg-transparent pointer-events-none z-20 [&::-webkit-slider-thumb]:pointer-events-auto [&::-moz-range-thumb]:pointer-events-auto [&::-webkit-slider-runnable-track]:bg-transparent [&::-moz-range-track]:bg-transparent [&::-moz-range-progress]:bg-transparent"
        />
        <input
          aria-label="Final del texto"
          type="range"
          min={min}
          max={safeMax}
          step={step}
          value={valueEnd}
          onChange={(event) => onChange(valueStart, clamp(Number(event.target.value), valueStart + step, safeMax))}
          className="absolute w-full h-5 appearance-none bg-transparent pointer-events-none z-30 [&::-webkit-slider-thumb]:pointer-events-auto [&::-moz-range-thumb]:pointer-events-auto [&::-webkit-slider-runnable-track]:bg-transparent [&::-moz-range-track]:bg-transparent [&::-moz-range-progress]:bg-transparent"
        />
      </div>
      <div className="flex justify-between text-[9px] font-mono text-neutral-500">
        <span>{valueStart.toFixed(1)} s</span>
        <span>{valueEnd.toFixed(1)} s</span>
      </div>
    </div>
  );
}

const TextTimeDot = memo(function TextTimeDot({ clipId, startOffset, endOffset, color, hidden }) {
  const inRange = useSyncExternalStore(
    subscribePlaybackClock,
    () => {
      if (hidden) return false;
      const clock = getPlaybackClock();
      return clock.clipId === clipId && clock.offset >= startOffset && clock.offset <= endOffset;
    }
  );
  return (
    <span
      aria-hidden="true"
      className="w-1.5 h-1.5 rounded-full shrink-0"
      style={hidden
        ? { backgroundColor: 'var(--color-muted)', opacity: 0.4 }
        : {
            backgroundColor: color || '#ffffff',
            opacity: inRange ? 1 : 0.45,
            boxShadow: inRange ? `0 0 6px ${color || '#ffffff'}` : 'none',
          }}
    />
  );
});

function TextPicker({ clipId, texts, selectedTextId, onSelectText, onAddText, onToggleHidden }) {
  return (
    <div className="flex items-stretch gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
      {texts.map((text, index) => {
        const label = String(text.text || '').replace(/\s+/g, ' ').trim() || 'Texto vacío';
        const selected = selectedTextId === text.id;
        return (
          <div
            key={text.id}
            className={[
              'shrink-0 flex items-stretch rounded-lg border transition-colors',
              selected
                ? 'bg-accent/15 border-accent/35'
                : 'bg-glass-panel border-glass-border hover:border-glass-border-strong',
            ].join(' ')}
          >
            <button
              type="button"
              onClick={() => onSelectText(text.id)}
              aria-pressed={selected}
              title={`Texto ${index + 1}: ${label}`}
              className="h-8 pl-2 pr-2.5 flex items-center gap-1.5 min-w-0 focus-ring rounded-l-lg"
            >
              <TextTimeDot
                clipId={clipId}
                startOffset={Number(text.startOffset) || 0}
                endOffset={text.endOffset == null ? Number.MAX_SAFE_INTEGER : Number(text.endOffset)}
                color={text.color}
                hidden={text.hidden}
              />
              <span className="font-mono text-[9px] text-neutral-500">{index + 1}</span>
              <span className={[
                'max-w-[88px] truncate text-[10px] font-semibold',
                selected ? 'text-signal' : 'text-neutral-300',
                text.hidden ? 'line-through opacity-60' : '',
              ].join(' ')}>{label}</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleHidden(text)}
              aria-label={text.hidden ? 'Mostrar texto' : 'Ocultar texto'}
              title={text.hidden ? 'Mostrar texto en el video' : 'Ocultar texto del video'}
              className="w-7 flex items-center justify-center text-neutral-500 hover:text-neutral-200 border-l border-glass-border/70 focus-ring rounded-r-lg"
            >
              <EyeIcon off={text.hidden} />
            </button>
          </div>
        );
      })}
      <button type="button" onClick={() => onAddText()} className="shrink-0 h-8 px-2.5 rounded-lg border border-dashed border-accent/30 text-accent text-[10px] font-semibold hover:bg-accent/10 focus-ring">
        + Texto
      </button>
    </div>
  );
}

function VisualFontSelect({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const current = FONT_OPTIONS.find((f) => f.value === value) || FONT_OPTIONS[0];

  useEffect(() => {
    if (!open) return undefined;
    const onDocClick = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Fuente del texto"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full h-8 px-2.5 rounded-lg border border-glass-border bg-glass-panel hover:border-glass-border-strong text-left flex items-center justify-between gap-2 text-xs text-ink transition-colors focus-ring"
      >
        <span className="truncate" style={{ fontFamily: FONT_CSS[current.value] || FONT_CSS.inter }}>
          {current.label}
        </span>
        <span className={['text-ink-muted transition-transform', open ? 'rotate-180' : ''].join(' ')}>
          <ChevronIcon />
        </span>
      </button>
      {open && (
        <div
          role="listbox"
          aria-label="Seleccionar tipografía"
          className="absolute left-0 right-0 top-full mt-1 z-50 max-h-56 overflow-y-auto rounded-xl glass-floating p-1 shadow-panel-lg scrollbar-thin"
        >
          {FONT_OPTIONS.map((font) => {
            const active = font.value === current.value;
            return (
              <button
                key={font.value}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(font.value);
                  setOpen(false);
                }}
                className={[
                  'w-full px-2.5 py-1.5 rounded-lg text-left text-xs flex items-center justify-between gap-2 transition-colors focus-ring',
                  active
                    ? 'bg-accent/20 text-signal'
                    : 'text-ink hover:bg-white/[0.06]',
                ].join(' ')}
              >
                <span className="truncate text-[13px]" style={{ fontFamily: FONT_CSS[font.value] || FONT_CSS.inter }}>
                  {font.label}
                </span>
                <span className="text-[9px] font-mono text-ink-muted shrink-0">Aa</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SelectedTextEditor({
  clipId,
  text,
  clipDuration,
  animationTypes,
  onUpdate,
  onDelete,
  onDuplicate,
  onPlayAnimation,
  onApplyStyleToAll,
  canApplyStyleToAll,
}) {
  const startOffset = Number(text.startOffset) || 0;
  const endOffset = text.endOffset == null ? clipDuration : Number(text.endOffset);
  const padX = text.bgPaddingX ?? text.bgPadding ?? 12;
  const padY = text.bgPaddingY ?? text.bgPadding ?? 12;

  const setStartAtPlayhead = () => {
    const clock = getPlaybackClock();
    if (clock.clipId !== clipId) return;
    const nextStart = Math.max(0, Math.min(endOffset - 0.1, Math.round(clock.offset * 10) / 10));
    onUpdate({ startOffset: nextStart });
  };

  const setEndAtPlayhead = () => {
    const clock = getPlaybackClock();
    if (clock.clipId !== clipId) return;
    const nextEnd = Math.max(startOffset + 0.1, Math.min(clipDuration, Math.round(clock.offset * 10) / 10));
    onUpdate({ endOffset: nextEnd });
  };

  return (
    <div className="flex flex-col gap-2.5 animate-fade-in">
      <InspectorSection title="Contenido" eyebrow={text.dataLabel || 'Texto'} defaultOpen>
        <TextContentInput
          key={text.id}
          value={text.text}
          onChange={(value) => onUpdate({ text: value })}
          placeholder="Escribe el texto"
          maxLength={280}
          className="w-full px-2.5 py-2 rounded-lg text-xs"
        />
        <div className="flex items-center justify-between gap-2 mt-2">
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={!text.hidden}
              onChange={(event) => onUpdate({ hidden: !event.target.checked })}
            />
            Visible en el video
          </label>
          <button
            type="button"
            aria-pressed={Boolean(text.uppercase)}
            onClick={() => onUpdate({ uppercase: !text.uppercase })}
            title="Mostrar texto en mayúsculas"
            className={[
              'h-7 px-2 rounded-lg border text-[10px] font-bold tracking-wider transition-colors focus-ring',
              text.uppercase
                ? 'bg-accent/15 border-accent/35 text-signal'
                : 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink',
            ].join(' ')}
          >
            AA
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5 mt-2.5">
          <button
            type="button"
            onClick={() => onDuplicate()}
            className="h-8 rounded-lg border border-glass-border bg-glass-panel text-neutral-300 text-[10px] font-semibold hover:text-neutral-100 hover:bg-glass-strong transition-colors focus-ring inline-flex items-center justify-center gap-1.5"
          >
            <CopyIcon />
            Duplicar
          </button>
          <button
            type="button"
            onClick={() => onPlayAnimation()}
            disabled={!text.animation?.type && !text.outAnimation?.type}
            title={text.animation?.type || text.outAnimation?.type ? 'Salta al inicio del texto y reproduce 1,5 s' : 'Añade una animación para previsualizarla'}
            className="h-8 rounded-lg border border-signal/30 bg-signal/10 text-signal text-[10px] font-semibold hover:bg-signal/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-ring inline-flex items-center justify-center gap-1.5"
          >
            <PlayIcon />
            Reproducir animación
          </button>
        </div>
      </InspectorSection>

      <InspectorSection title="Tipografía y color" defaultOpen>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <VisualFontSelect value={text.font || 'inter'} onChange={(font) => onUpdate({ font })} />
          <input type="color" value={text.color || '#ffffff'} onChange={(event) => onUpdate({ color: event.target.value })} className="w-9 h-8 rounded-lg border border-glass-border cursor-pointer bg-transparent focus-ring" aria-label="Color del texto" />
        </div>
        <div className="flex items-center gap-2 mt-2.5">
          <span className="control-label w-14">Tamaño</span>
          <RangeSlider min="12" max="200" step="1" value={text.size || 60} onChange={(event) => onUpdate({ size: Number(event.target.value) })} className="flex-1" aria-label="Tamaño del texto" />
          <span className="control-value">{Math.round(text.size || 60)}</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 mt-2.5">
          {['left', 'center', 'right'].map((align) => (
            <button
              key={align}
              type="button"
              onClick={() => onUpdate({ align })}
              className={[
                'h-8 rounded-lg border text-[10px] font-semibold transition-colors focus-ring',
                (text.align || 'left') === align
                  ? 'bg-accent/15 border-accent/35 text-signal'
                  : 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink',
              ].join(' ')}
            >
              {align === 'left' ? 'Izquierda' : align === 'right' ? 'Derecha' : 'Centro'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 mt-2.5">
          <span className="control-label w-14">Rotación</span>
          <RangeSlider min="-180" max="180" step="1" value={text.rotation || 0} onChange={(event) => onUpdate({ rotation: Number(event.target.value) })} className="flex-1" aria-label="Rotación del texto" />
          <span className="control-value">{text.rotation || 0}°</span>
        </div>
        <div className="flex items-center gap-2 mt-2">
          <span className="control-label w-14">Espaciado</span>
          <RangeSlider min="-2" max="20" step="0.5" value={text.letterSpacing || 0} onChange={(event) => onUpdate({ letterSpacing: Number(event.target.value) })} className="flex-1" aria-label="Espaciado entre letras" />
          <span className="control-value">{Number(text.letterSpacing || 0).toFixed(1)}</span>
        </div>
        <div className="flex items-center gap-2 mt-2">
          <span className="control-label w-14">Interlin.</span>
          <RangeSlider min="0.9" max="2.2" step="0.05" value={text.lineHeight || 1.2} onChange={(event) => onUpdate({ lineHeight: Number(event.target.value) })} className="flex-1" aria-label="Interlineado" />
          <span className="control-value">{Number(text.lineHeight || 1.2).toFixed(2)}</span>
        </div>
        <div className="flex items-center gap-2 mt-2">
          <span className="control-label w-14">Ancho máx.</span>
          <RangeSlider min="0" max="1020" step="20" value={text.maxWidth || 0} onChange={(event) => onUpdate({ maxWidth: Number(event.target.value) })} className="flex-1" aria-label="Ancho máximo con salto automático" />
          <span className="control-value">{text.maxWidth > 0 ? `${text.maxWidth}` : 'Libre'}</span>
        </div>
      </InspectorSection>

      <InspectorSection title="Tiempo y animación" defaultOpen>
        <DualRangeSlider min={0} max={clipDuration} step={0.1} valueStart={startOffset} valueEnd={endOffset} onChange={(start, end) => onUpdate({ startOffset: start, endOffset: end })} />
        <div className="grid grid-cols-2 gap-1.5 mt-1.5">
          <button
            type="button"
            onClick={setStartAtPlayhead}
            title="Ajusta el inicio del texto al punto actual del cabezal"
            className="h-7 px-2 rounded-lg border border-glass-border bg-glass-panel hover:border-signal/40 hover:text-signal text-[10px] font-semibold text-ink-muted transition-colors focus-ring"
          >
            Iniciar en playhead
          </button>
          <button
            type="button"
            onClick={setEndAtPlayhead}
            title="Ajusta el final del texto al punto actual del cabezal"
            className="h-7 px-2 rounded-lg border border-glass-border bg-glass-panel hover:border-signal/40 hover:text-signal text-[10px] font-semibold text-ink-muted transition-colors focus-ring"
          >
            Terminar en playhead
          </button>
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-2 mt-2.5">
          <select
            aria-label="Animación de entrada"
            value={text.animation?.type || ''}
            onChange={(event) => onUpdate({ animation: event.target.value ? { type: event.target.value, duration: text.animation?.duration || 0.5 } : null })}
            className="text-[11px]"
          >
            <option value="">Entrada: Ninguna</option>
            {animationTypes.map((animation) => <option key={animation.value} value={animation.value}>{animation.label}</option>)}
          </select>
          {text.animation?.type && <span className="control-value self-center">{(text.animation.duration || 0.5).toFixed(1)} s</span>}
        </div>
        {text.animation?.type && (
          <RangeSlider min="0.1" max="4" step="0.1" value={text.animation.duration || 0.5} onChange={(event) => onUpdate({ animation: { ...text.animation, duration: Number(event.target.value) } })} className="w-full mt-1" aria-label="Duración de la animación de entrada" />
        )}
        {text.animation?.type === 'karaoke' && (
          <div className="flex items-center justify-between gap-2 mt-2">
            <span className="control-label">Color palabra activa</span>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={text.karaokeColor || text.color || '#22d3ee'}
                onChange={(event) => onUpdate({ karaokeColor: event.target.value })}
                className="w-8 h-7 rounded-md border border-glass-border bg-transparent cursor-pointer focus-ring"
                aria-label="Color de la palabra activa en karaoke"
              />
              {text.karaokeColor && (
                <button
                  type="button"
                  onClick={() => onUpdate({ karaokeColor: null })}
                  className="text-[10px] text-ink-muted hover:text-ink focus-ring rounded px-1"
                  title="Usar color principal del texto"
                >
                  Auto
                </button>
              )}
            </div>
          </div>
        )}
        {text.animation?.type !== 'karaoke' && text.animation?.type !== 'typewriter' && (
          <>
            <div className="grid grid-cols-[1fr_auto] gap-2 mt-2.5">
              <select
                aria-label="Animación de salida"
                value={text.outAnimation?.type || ''}
                onChange={(event) => onUpdate({ outAnimation: event.target.value ? { type: event.target.value, duration: text.outAnimation?.duration || 0.35 } : null })}
                className="text-[11px]"
              >
                <option value="">Salida: Ninguna</option>
                {OUT_ANIMATION_TYPES.map((animation) => <option key={animation.value} value={animation.value}>{animation.label}</option>)}
              </select>
              {text.outAnimation?.type && <span className="control-value self-center">{(text.outAnimation.duration || 0.35).toFixed(2)} s</span>}
            </div>
            {text.outAnimation?.type && (
              <RangeSlider min="0.1" max="2" step="0.05" value={text.outAnimation.duration || 0.35} onChange={(event) => onUpdate({ outAnimation: { ...text.outAnimation, duration: Number(event.target.value) } })} className="w-full mt-1" aria-label="Duración de la animación de salida" />
            )}
          </>
        )}
      </InspectorSection>

      <InspectorSection title="Fondo, contorno y sombra">
        <label className="toggle-row">
          <input type="checkbox" checked={text.bgEnabled || false} onChange={(event) => onUpdate({ bgEnabled: event.target.checked })} />
          Fondo del texto
        </label>
        {text.bgEnabled && (
          <div className="mt-2 space-y-2">
            <div className="flex items-center gap-2">
              <input type="color" value={text.bgColor || '#000000'} onChange={(event) => onUpdate({ bgColor: event.target.value })} className="w-8 h-7 rounded-md bg-transparent focus-ring" aria-label="Color de fondo" />
              <span className="control-label w-14">Opacidad</span>
              <RangeSlider min="0" max="1" step="0.05" value={text.bgOpacity ?? 0.7} onChange={(event) => onUpdate({ bgOpacity: Number(event.target.value) })} className="flex-1" aria-label="Opacidad del fondo" />
              <span className="control-value">{Math.round((text.bgOpacity ?? 0.7) * 100)}%</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="control-label w-14">Margen H</span>
              <RangeSlider min="0" max="48" step="1" value={padX} onChange={(event) => onUpdate({ bgPaddingX: Number(event.target.value) })} className="flex-1" aria-label="Margen horizontal del fondo" />
              <span className="control-value">{padX}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="control-label w-14">Margen V</span>
              <RangeSlider min="0" max="48" step="1" value={padY} onChange={(event) => onUpdate({ bgPaddingY: Number(event.target.value) })} className="flex-1" aria-label="Margen vertical del fondo" />
              <span className="control-value">{padY}</span>
            </div>
            <div className="flex items-center gap-2"><span className="control-label w-14">Radio</span><RangeSlider min="0" max="30" step="1" value={text.bgRadius ?? 8} onChange={(event) => onUpdate({ bgRadius: Number(event.target.value) })} className="flex-1" aria-label="Radio del fondo" /><span className="control-value">{text.bgRadius ?? 8}</span></div>
          </div>
        )}
        <label className="toggle-row mt-3">
          <input type="checkbox" checked={text.strokeEnabled || false} onChange={(event) => onUpdate({ strokeEnabled: event.target.checked })} />
          Contorno
        </label>
        {text.strokeEnabled && (
          <div className="flex items-center gap-2 mt-2">
            <input type="color" value={text.strokeColor || '#000000'} onChange={(event) => onUpdate({ strokeColor: event.target.value })} className="w-8 h-7 rounded-md bg-transparent focus-ring" aria-label="Color del contorno" />
            <span className="control-label w-12">Grosor</span>
            <RangeSlider min="1" max="8" step="1" value={text.strokeWidth || 2} onChange={(event) => onUpdate({ strokeWidth: Number(event.target.value) })} className="flex-1" aria-label="Grosor del contorno" />
            <span className="control-value">{text.strokeWidth || 2} px</span>
          </div>
        )}
        <label className="toggle-row mt-3">
          <input type="checkbox" checked={text.shadowEnabled || false} onChange={(event) => onUpdate({ shadowEnabled: event.target.checked })} />
          Sombra / brillo
        </label>
        {text.shadowEnabled && (
          <div className="flex items-center gap-2 mt-2">
            <input type="color" value={text.shadowColor || '#000000'} onChange={(event) => onUpdate({ shadowColor: event.target.value })} className="w-8 h-7 rounded-md bg-transparent focus-ring" aria-label="Color de la sombra" />
            <span className="control-label w-12">Difum.</span>
            <RangeSlider min="0" max="40" step="1" value={text.shadowBlur ?? 12} onChange={(event) => onUpdate({ shadowBlur: Number(event.target.value) })} className="flex-1" aria-label="Difuminado de la sombra" />
            <span className="control-value">{text.shadowBlur ?? 12} px</span>
          </div>
        )}
      </InspectorSection>

      {canApplyStyleToAll && (
        <button
          type="button"
          onClick={() => onApplyStyleToAll()}
          title="Copia posición, fuente, color, fondo, contorno y animación a los textos con la misma función en todos los clips"
          className="w-full min-h-9 px-2 rounded-lg border border-accent/25 bg-accent/10 text-[10px] font-semibold text-accent hover:bg-accent/20 transition-colors focus-ring"
        >
          Aplicar estilo a todos los clips
        </button>
      )}

      <button type="button" onClick={onDelete} className="w-full h-9 rounded-lg border border-flare/30 bg-flare/10 text-[11px] font-semibold text-flare-soft hover:bg-flare/20 transition-colors focus-ring">
        Eliminar texto
      </button>
    </div>
  );
}

export default memo(function PropertiesPanel({
  meta,
  onMetaChange,
  activeClip,
  activeFile,
  activeClipIndex = -1,
  selectedTextId,
  onSelectText,
  onAddText,
  onUpdateText,
  onDeleteText,
  onDuplicateText,
  onPlayTextAnimation,
  onApplyTextStyleToAll,
  onSpeedChange,
  onAudioChange,
  onPipChange,
  onCollaborativeRatingChange,
  onOpenTopData,
  onTrimChange,
  onTransformChange,
  onCropChange,
  onApplyCropsBatch,
  onSeek,
  clips = [],
  fileById = {},
  files,
  onClose,
  embedded,
}) {
  const texts = activeClip?.texts || [];
  const selectedText = texts.find((text) => text.id === selectedTextId) || null;
  const clipDuration = activeClip ? Math.max(0, activeClip.sourceEnd - activeClip.sourceStart) : 0;
  const animationTypes = useMemo(() => getAnimationTypes(), []);
  const rankingEnabled = meta?.collaborativeRanking?.enabled === true;
  const updateBlur = (key, value) => onMetaChange({ ...meta, [key]: value });

  return (
    <aside className="w-full h-full flex flex-col studio-sidebar backdrop-blur-xl border-l border-glass-border shrink-0">
      <div className="h-14 px-3.5 flex items-center gap-3 border-b border-glass-border shrink-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-accent-soft border border-accent/20 flex items-center justify-center text-signal font-mono text-[10px] font-bold">
          {selectedText ? 'TXT' : activeClip ? String(activeClipIndex + 1).padStart(2, '0') : '--'}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink-muted">Inspector</div>
          <div className="text-xs font-semibold text-ink truncate">
            {selectedText ? 'Texto seleccionado' : activeClip ? `Clip ${activeClipIndex + 1}` : 'Sin selección'}
          </div>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg text-ink-muted hover:text-ink hover:bg-white/5 focus-ring" title="Cerrar inspector" aria-label="Cerrar inspector">×</button>
        )}
      </div>

      {activeClip && (
        <div className="px-3 py-2 border-b border-glass-border bg-black/10 shrink-0">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[10px] text-ink-muted truncate" title={activeFile?.name || ''}>{activeFile?.name || 'Clip sin medio'}</span>
            {selectedText && <button type="button" onClick={() => onSelectText(null)} className="text-[10px] font-semibold text-signal hover:text-ink focus-ring rounded px-1">Volver al clip</button>}
          </div>
          <TextPicker
            clipId={activeClip.id}
            texts={texts}
            selectedTextId={selectedTextId}
            onSelectText={onSelectText}
            onAddText={onAddText}
            onToggleHidden={(text) => onUpdateText(text.id, { hidden: !text.hidden })}
          />
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-3 scrollbar-thin">
        {rankingEnabled && (
          <div className="mb-3 rounded-xl border border-accent/20 bg-accent/5 p-3">
            <button type="button" onClick={onOpenTopData} className="w-full rounded-lg bg-accent/15 px-3 py-2 text-xs font-semibold text-accent hover:bg-accent/25 focus-ring">Datos del Top · editar todas las canciones</button>
            <p className="mt-2 text-[10px] text-neutral-400">Título, participantes, autocompletado y notas en una sola tabla.</p>
            {selectedText?.collaborativeField === 'heading' && <p className="mt-2 text-[10px] text-signal">El contenido de este título se comparte entre todas las canciones.</p>}
            {selectedText?.collaborativeField === 'position' && <p className="mt-2 text-[10px] text-signal">Editar este puesto activa la numeración manual. Puedes volver al modo automático en Datos del Top.</p>}
          </div>
        )}
        {!activeClip ? (
          <div className="h-full min-h-44 flex items-center justify-center text-center px-6">
            <div>
              <div className="w-10 h-10 mx-auto rounded-xl border border-dashed border-accent/30 bg-accent/[0.06] flex items-center justify-center text-accent mb-3">◇</div>
              <p className="text-xs font-semibold text-ink">Selecciona un clip</p>
              <p className="text-[11px] text-ink-muted mt-1 leading-relaxed">Sus propiedades aparecerán aquí automáticamente.</p>
            </div>
          </div>
        ) : selectedText ? (
          <SelectedTextEditor
            clipId={activeClip.id}
            text={selectedText}
            clipDuration={clipDuration}
            animationTypes={animationTypes}
            onUpdate={(patch) => onUpdateText(selectedText.id, patch)}
            onDelete={() => onDeleteText(selectedText.id)}
            onDuplicate={() => onDuplicateText(selectedText.id)}
            onPlayAnimation={() => onPlayTextAnimation(selectedText)}
            onApplyStyleToAll={() => onApplyTextStyleToAll(selectedText.id)}
            canApplyStyleToAll={Boolean(selectedText.dataKey)}
          />
        ) : (
          <div className="flex flex-col gap-2.5 animate-fade-in">
            <InspectorSection title="Lienzo" eyebrow="9:16" defaultOpen>
              <label className="toggle-row">
                <input type="checkbox" checked={meta.blurEnabled !== false} onChange={(event) => updateBlur('blurEnabled', event.target.checked)} />
                Fondo desenfocado
              </label>
              {meta.blurEnabled !== false && (
                <div className="flex items-center gap-2 mt-2.5">
                  <span className="control-label w-14">Intensidad</span>
                  <RangeSlider min="0" max="120" step="5" value={meta.blur ?? 30} onChange={(event) => updateBlur('blur', Number(event.target.value))} className="flex-1" aria-label="Intensidad del desenfoque" />
                  <span className="control-value">{meta.blur ?? 30}</span>
                </div>
              )}
              <div className="mt-3 pt-2.5 border-t border-glass-border/60 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="control-label w-14">Sombra sup.</span>
                  <RangeSlider min="0" max="0.85" step="0.05" value={meta.scrimTop ?? 0} onChange={(event) => updateBlur('scrimTop', Number(event.target.value))} className="flex-1" aria-label="Degradado oscuro superior" />
                  <span className="control-value">{Math.round((meta.scrimTop ?? 0) * 100)}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="control-label w-14">Sombra inf.</span>
                  <RangeSlider min="0" max="0.85" step="0.05" value={meta.scrimBottom ?? 0} onChange={(event) => updateBlur('scrimBottom', Number(event.target.value))} className="flex-1" aria-label="Degradado oscuro inferior" />
                  <span className="control-value">{Math.round((meta.scrimBottom ?? 0) * 100)}%</span>
                </div>
                <label className="toggle-row pt-1">
                  <input type="checkbox" checked={Boolean(meta.progressBar)} onChange={(event) => updateBlur('progressBar', event.target.checked)} />
                  Barra de progreso del clip
                </label>
                <label className="toggle-row">
                  <input type="checkbox" checked={Boolean(meta.frameBorder)} onChange={(event) => updateBlur('frameBorder', event.target.checked)} />
                  Marco editorial en video 16:9
                </label>
              </div>
            </InspectorSection>

            <InspectorSection title="Transformación" defaultOpen>
              <ClipTransformControls transform={activeClip.transform || { x: 0, y: 0, scale: 1 }} onTransformChange={onTransformChange} />
            </InspectorSection>

            <InspectorSection title="Recorte de encuadre" eyebrow="Bordes" defaultOpen>
              <ClipCropControls
                clip={activeClip}
                file={activeFile}
                clips={clips}
                fileById={fileById}
                onCropChange={onCropChange}
                onApplyCropsBatch={onApplyCropsBatch}
              />
            </InspectorSection>

            <InspectorSection title="Recorte temporal" eyebrow="Tiempo" defaultOpen>
              {activeFile ? <ClipTrim clip={activeClip} file={activeFile} onChange={onTrimChange} onSeek={onSeek} /> : <p className="text-[10px] text-ink-muted">El archivo de este clip no está disponible.</p>}
            </InspectorSection>

            <InspectorSection title="Velocidad">
              <SpeedPicker speed={activeClip.speed || 1} onChange={onSpeedChange} />
            </InspectorSection>

            <InspectorSection title="Audio">
              <AudioPanel audio={activeClip.audio || { volume: 1, mute: false, fadeIn: 0, fadeOut: 0 }} onChange={onAudioChange} />
            </InspectorSection>

            <InspectorSection title="Imagen sobre imagen" eyebrow="PIP">
              <PipPicker pip={activeClip.pip || { enabled: false, fileId: null, position: 'bottom-right', size: 30, opacity: 1, border: true, borderWidth: 4, borderRadius: 8 }} files={files} onChange={onPipChange} />
            </InspectorSection>

            {rankingEnabled && (
              <InspectorSection title="Ranking colaborativo">
                <CollaborativeRankingPanel meta={meta} activeClip={activeClip} onMetaChange={onMetaChange} onRatingChange={onCollaborativeRatingChange} />
              </InspectorSection>
            )}
          </div>
        )}
      </div>
      {!embedded && <div className="h-0.5 bg-gradient-to-r from-transparent via-flare/60 to-transparent shrink-0" />}
    </aside>
  );
});
