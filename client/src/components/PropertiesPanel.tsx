import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import SpeedPicker from './SpeedPicker.tsx';
import AudioPanel from './AudioPanel.tsx';
import AudioTrackInspector from './AudioTrackInspector.tsx';
import CanvasBackgroundControls from './CanvasBackgroundControls.tsx';
import ClipColorPanel from './ClipColorPanel.tsx';
import ImageLayerInspector from './ImageLayerInspector.tsx';
import PipPicker from './PipPicker.tsx';
import ClipTrim from './ClipTrim.tsx';
import ClipTransformControls from './ClipTransformControls.tsx';
import ClipCropControls from './ClipCropControls.tsx';
import TextContentInput from './TextContentInput.tsx';
import ColorField from './ColorField.tsx';
import { hasCrop, normalizeCrop, type Crop } from '../lib/crop.ts';
import { FONT_CSS, FONT_OPTIONS, getGroupedFontOptions } from '../lib/fonts.ts';
import { BADGE_STYLE_OPTIONS, resolveEffectiveBadgeStyle } from '../lib/badgeDrawers.ts';
import { TEXT_STYLE_CHIPS } from '../lib/textPresets.ts';
import { getAnimationTypes, OUT_ANIMATION_TYPES } from '../lib/textAnimations.ts';
import CollaborativeRankingPanel from './CollaborativeRankingPanel.tsx';
import RangeSlider from './RangeSlider.tsx';
import { getPlaybackClock, subscribePlaybackClock } from '../lib/playbackClock.ts';
import type { AudioTrackClip } from '../lib/audioTracks.ts';
import {
  CLIP_COLOR_PRESETS,
  hasClipColorAdjustment,
  resolveProjectBackground,
  type ClipColor,
} from '../lib/colorAdjustments.ts';
import type { ClipImageLayer } from '../lib/imageLayers.ts';
import type { AudioSpec, PipSpec, TextStyleDefaults, TransformSpec } from '../lib/projectDefaults.ts';
import type { ProjectClip, ProjectMeta, ProjectText } from '../lib/projectDocument.ts';
import type { AddTextPresetInput, ProjectMediaFile } from '../hooks/useProjectState.ts';
import type { StateUpdater } from '../hooks/useUndoableState.ts';

type StyledProjectText = ProjectText & Partial<TextStyleDefaults>;

export interface PropertiesPanelProps {
  meta: ProjectMeta;
  onMetaChange: (nextMeta: StateUpdater<ProjectMeta>, tag?: string | null) => void;
  activeClip: ProjectClip | null;
  activeFile: ProjectMediaFile | null;
  activeClipIndex?: number;
  selectedTextId: string | null;
  onSelectText: (textId: string | null) => void;
  onAddText: (preset?: AddTextPresetInput | null) => void;
  onUpdateText: (id: string, partial: Record<string, unknown>) => void;
  onDeleteText: (id: string) => void;
  onDuplicateText: (id: string) => void;
  onPlayTextAnimation: (text: ProjectText) => void;
  onApplyTextStyleToAll: (textId: string) => void;
  onCopyTextToAll?: (textId: string) => void;
  onSyncTextContentToAll?: (textId: string) => void;
  onChangeClipPhase?: (clipId: string, phase: string) => void;
  onOpenQuickTexts?: () => void;
  onSpeedChange: (speed: number) => void;
  onAudioChange: (audio: AudioSpec) => void;
  onApplyAudioNormalizeAll?: (normalize: boolean) => void;
  onColorChange?: (color: ClipColor) => void;
  onApplyColorAll?: (color: ClipColor) => void;
  selectedAudioClip?: AudioTrackClip | null;
  totalTimelineDuration?: number;
  onUpdateAudioClip?: (clipId: string, patch: Partial<AudioTrackClip>) => void;
  onTrimAudioClip?: (clipId: string, range: { sourceStart: number; sourceEnd: number }) => void;
  onDeleteAudioClip?: (clipId: string) => void;
  onClearSelectedAudio?: () => void;
  selectedImageId?: string | null;
  onSelectImage?: (imageId: string | null) => void;
  onUpdateImageLayer?: (imageId: string, patch: Partial<ClipImageLayer>) => void;
  onReorderImageLayer?: (imageId: string, direction: number) => void;
  onDuplicateImageLayer?: (imageId: string) => void;
  onCopyImageLayerToAll?: (imageId: string) => void;
  onDeleteImageLayer?: (imageId: string) => void;
  onPipChange: (pip: PipSpec) => void;
  onCollaborativeRatingChange: (partial: Record<string, unknown>) => void;
  onOpenTopData?: () => void;
  onTrimChange: (range: { sourceStart: number; sourceEnd: number }) => void;
  onTransformChange: (transform: TransformSpec) => void;
  onCropChange: (crop: Crop) => void;
  onApplyCropsBatch?: (cropsById: Record<string, Crop>) => void;
  onSeek: (offsetWithinClip: number) => void;
  clips?: ProjectClip[];
  fileById?: Record<string, ProjectMediaFile>;
  files: ProjectMediaFile[];
  onClose?: () => void;
  embedded?: boolean;
  clipTool?: 'audio' | 'overlay' | null;
  onImportAudio?: () => void;
}

function ChevronIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
      <path d="M3 4.5L6 7.5l3-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function EyeIcon({ off }: { off?: boolean }) {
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

interface InspectorSectionProps {
  title: string;
  eyebrow?: string;
  badge?: string;
  children: ReactNode;
  defaultOpen?: boolean;
}

function InspectorSection({ title, eyebrow, badge, children, defaultOpen = false }: InspectorSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details
      className="inspector-section rounded-md bg-glass-panel border border-editor-border overflow-hidden"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="min-h-11 px-3 flex items-center gap-2 cursor-pointer select-none list-none text-ink hover:bg-white/[0.04] transition-colors focus-ring">
        <span aria-hidden="true" className="font-mono text-xs text-signal shrink-0">{open ? '[-]' : '[+]'}</span>
        <span className="flex-1 min-w-0 flex flex-wrap items-center gap-x-1.5 py-1">
          <span className="text-[13px] font-semibold">{title}</span>
          {eyebrow && (
            <span className="text-[11px] font-mono text-ink-muted truncate">
              · {eyebrow}
            </span>
          )}
        </span>
        {badge && (
          <span className="max-w-[42%] truncate px-1.5 py-0.5 rounded bg-accent/15 border border-accent/25 text-[11px] font-mono font-semibold text-signal shrink-0">
            {badge}
          </span>
        )}
      </summary>
      <div className="px-3 pb-3 pt-1.5 border-t border-glass-border/70">{children}</div>
    </details>
  );
}

interface DualRangeSliderProps {
  min: number;
  max: number;
  step: number;
  valueStart: number;
  valueEnd: number;
  onChange: (start: number, end: number) => void;
}

function DualRangeSlider({ min, max, step, valueStart, valueEnd, onChange }: DualRangeSliderProps) {
  const safeMax = Math.max(max, step * 2);
  const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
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
      <div className="flex justify-between text-[10px] font-mono text-ink-muted">
        <span>{valueStart.toFixed(1)} s</span>
        <span>{valueEnd.toFixed(1)} s</span>
      </div>
    </div>
  );
}

interface TextTimeDotProps {
  clipId: string;
  startOffset: number;
  endOffset: number;
  color?: string;
  hidden?: boolean;
}

const TextTimeDot = memo(function TextTimeDot({ clipId, startOffset, endOffset, color, hidden }: TextTimeDotProps) {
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

interface TextPickerProps {
  clipId: string;
  texts: ProjectText[];
  selectedTextId: string | null;
  onSelectText: (textId: string | null) => void;
  onAddText: (preset?: AddTextPresetInput | null) => void;
  onToggleHidden: (text: ProjectText) => void;
}

function TextPicker({ clipId, texts, selectedTextId, onSelectText, onAddText, onToggleHidden }: TextPickerProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });

  const updateScrollEdges = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setScrollEdges({
      left: el.scrollLeft > 4,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    updateScrollEdges();
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(updateScrollEdges);
    ro.observe(el);
    return () => ro.disconnect();
  }, [texts.length, updateScrollEdges]);

  const scrollByStep = (delta: number) => {
    scrollerRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <div className="relative flex items-center gap-1">
      {scrollEdges.left && (
        <button
          type="button"
          onClick={() => scrollByStep(-140)}
          aria-label="Desplazar lista de textos a la izquierda"
          className="shrink-0 w-6 h-8 rounded-lg border border-glass-border bg-editor-panel/90 text-ink-muted hover:text-ink hover:border-glass-border-strong flex items-center justify-center focus-ring"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path d="M6.5 2L3.5 5l3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
      <div
        ref={scrollerRef}
        onScroll={updateScrollEdges}
        className="flex-1 min-w-0 flex items-stretch gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
      >
        {texts.map((text, index) => {
          const label = String(text.text || '').replace(/\s+/g, ' ').trim() || 'Texto vacío';
          const selected = selectedTextId === text.id;
          return (
            <div
              key={text.id}
              className={[
                'shrink-0 flex items-stretch rounded-lg border transition-colors',
                selected
                  ? 'bg-accent/15 border-accent/40'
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
                <span className="font-mono text-[10px] text-ink-muted">{index + 1}</span>
                <span className={[
                  'max-w-[92px] truncate text-[10px] font-semibold',
                  selected ? 'text-signal' : 'text-ink',
                  text.hidden ? 'line-through opacity-60' : '',
                ].join(' ')}>{label}</span>
              </button>
              <button
                type="button"
                onClick={() => onToggleHidden(text)}
                aria-label={text.hidden ? 'Mostrar texto' : 'Ocultar texto'}
                title={text.hidden ? 'Mostrar texto en el video' : 'Ocultar texto del video'}
                className="w-7 flex items-center justify-center text-ink-muted hover:text-ink border-l border-glass-border/70 focus-ring rounded-r-lg"
              >
                <EyeIcon off={text.hidden} />
              </button>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => onAddText()}
          className="shrink-0 h-8 px-2.5 rounded-lg border border-dashed border-accent/35 text-signal text-[10px] font-semibold hover:bg-accent/15 focus-ring"
        >
          + Texto
        </button>
      </div>
      {scrollEdges.right && (
        <button
          type="button"
          onClick={() => scrollByStep(140)}
          aria-label="Desplazar lista de textos a la derecha"
          className="shrink-0 w-6 h-8 rounded-lg border border-glass-border bg-editor-panel/90 text-ink-muted hover:text-ink hover:border-glass-border-strong flex items-center justify-center focus-ring"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path d="M3.5 2l3 3-3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
    </div>
  );
}

interface VisualFontSelectProps {
  value: string;
  onChange: (font: string) => void;
}

interface FontMenuPos {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
}

function VisualFontSelect({ value, onChange }: VisualFontSelectProps) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<FontMenuPos | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const current = FONT_OPTIONS.find((f) => f.value === value) || FONT_OPTIONS[0];

  useEffect(() => {
    if (!open) return undefined;
    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const maxH = 240;
      const spaceBelow = window.innerHeight - rect.bottom - 10;
      const spaceAbove = rect.top - 10;
      const openAbove = spaceBelow < 160 && spaceAbove > spaceBelow;
      const available = Math.max(120, Math.min(maxH, openAbove ? spaceAbove : spaceBelow));
      setMenuPos({
        left: Math.max(8, Math.min(window.innerWidth - rect.width - 8, rect.left)),
        width: rect.width,
        maxHeight: available,
        ...(openAbove
          ? { bottom: window.innerHeight - rect.top + 4 }
          : { top: rect.bottom + 4 }),
      });
    };
    updatePosition();
    const onDocPointer = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('pointerdown', onDocPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('pointerdown', onDocPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const groupedFonts = useMemo(() => getGroupedFontOptions(), []);
  return (
    <div className="relative min-w-0">
      <button
        ref={triggerRef}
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
        <span className={['text-ink-muted transition-transform shrink-0', open ? 'rotate-180' : ''].join(' ')}>
          <ChevronIcon />
        </span>
      </button>
      {open && menuPos && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          role="listbox"
          aria-label="Seleccionar tipografía"
          className="fixed z-[160] overflow-y-auto rounded-xl glass-floating p-1.5 shadow-panel-lg scrollbar-thin animate-fade-in"
          style={menuPos}
        >
          {groupedFonts.map((group) => (
            <div key={group.id} className="mb-1.5 last:mb-0">
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-ink-subtle">
                {group.label}
              </div>
              {group.fonts.map((font) => {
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
                    <span className="text-[10px] font-mono text-ink-muted shrink-0">Aa</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

const STEP_MINI_CLASS = 'w-6 h-6 shrink-0 rounded-md border border-glass-border bg-glass-panel hover:bg-white/[0.07] text-ink-muted hover:text-ink text-[11px] font-mono inline-flex items-center justify-center transition-colors focus-ring';

const FONT_WEIGHTS = [
  { value: 400, label: 'Reg' },
  { value: 600, label: 'Semi' },
  { value: 700, label: 'Bold' },
  { value: 800, label: 'Extra' },
  { value: 900, label: 'Black' },
];

interface AnimationOption {
  value: string;
  label: string;
}

interface SelectedTextEditorProps {
  clipId: string;
  clipsCount?: number;
  themeId?: string | null;
  text: ProjectText;
  clipDuration: number;
  animationTypes: AnimationOption[];
  onUpdate: (patch: Record<string, unknown>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onPlayAnimation: () => void;
  onApplyStyleToAll: () => void;
  onCopyToAll?: () => void;
  onSyncContentToAll?: () => void;
  canApplyStyleToAll: boolean;
}

function SelectedTextEditor({
  clipId,
  clipsCount = 1,
  themeId,
  text: rawText,
  clipDuration,
  animationTypes,
  onUpdate,
  onDelete,
  onDuplicate,
  onPlayAnimation,
  onApplyStyleToAll,
  onCopyToAll,
  onSyncContentToAll,
  canApplyStyleToAll,
}: SelectedTextEditorProps) {
  const text = rawText as StyledProjectText;
  const startOffset = Number(text.startOffset) || 0;
  const endOffset = text.endOffset == null ? clipDuration : Number(text.endOffset);
  const padX = text.bgPaddingX ?? text.bgPadding ?? 12;
  const padY = text.bgPaddingY ?? text.bgPadding ?? 12;
  const currentSize = Math.round(text.size || 60);
  const currentRot = Math.round(text.rotation || 0);
  const currentSpacing = Number(text.letterSpacing || 0);
  const currentLineHeight = Number(text.lineHeight || 1.2);
  const selectedBadgeStyle = text.badgeStyle || 'classic';
  const effectiveBadgeStyle = resolveEffectiveBadgeStyle(text, themeId);
  const effectiveBadgeLabel = BADGE_STYLE_OPTIONS.find((opt) => opt.value === effectiveBadgeStyle)?.label || null;
  const decorationBadges = [
    text.bgEnabled ? (effectiveBadgeLabel ? `Badge · ${effectiveBadgeLabel}` : 'Fondo') : null,
    text.strokeEnabled ? 'Borde' : null,
    text.shadowEnabled ? 'Sombra' : null,
  ].filter((item): item is string => Boolean(item));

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
    <div className="flex flex-col gap-1.5 animate-fade-in">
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
            className="h-8 rounded-lg border border-glass-border bg-glass-panel text-ink text-[10px] font-semibold hover:bg-glass-strong transition-colors focus-ring inline-flex items-center justify-center gap-1.5"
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
            Previsualizar
          </button>
        </div>
      </InspectorSection>

      <InspectorSection title="Tipografía y color" defaultOpen>
        <div className="mb-2.5">
          <div className="text-[10px] font-semibold text-ink-muted mb-1.5">Estilos rápidos (1 clic)</div>
          <div className="grid grid-cols-3 gap-1">
            {TEXT_STYLE_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => onUpdate(chip.patch)}
                title={`Aplicar estilo «${chip.label}» conservando el texto`}
                className="h-7 px-1.5 rounded-lg border border-glass-border hover:border-signal/50 transition-colors focus-ring flex items-center justify-center gap-1 text-[10px] font-semibold truncate"
                style={{ backgroundColor: chip.previewBg, color: chip.previewColor }}
              >
                <span className="truncate">{chip.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <VisualFontSelect value={text.font || 'inter'} onChange={(font) => onUpdate({ font })} />
          <ColorField
            value={text.color || '#ffffff'}
            onChange={(color) => onUpdate({ color })}
            themeId={themeId}
            ariaLabel="Color del texto"
            title="Color del texto"
          />
        </div>
        <div className="flex items-center justify-between gap-2 mt-2">
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={Boolean(text.gradientEnabled)}
              onChange={(event) => onUpdate({ gradientEnabled: event.target.checked })}
            />
            Degradado de color
          </label>
          {text.gradientEnabled && (
            <ColorField
              size="sm"
              value={text.gradientColor || '#22d3ee'}
              onChange={(gradientColor) => onUpdate({ gradientColor })}
              themeId={themeId}
              ariaLabel="Segundo color del degradado"
              title="Color final del degradado"
            />
          )}
        </div>
        <div className="grid grid-cols-5 gap-1 mt-2">
          {FONT_WEIGHTS.map((w) => {
            const active = (Number(text.fontWeight) || 700) === w.value;
            return (
              <button
                key={w.value}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdate({ fontWeight: w.value })}
                className={[
                  'h-6 rounded-md border text-[10px] font-semibold transition-colors focus-ring',
                  active
                    ? 'bg-accent/15 border-accent/40 text-signal'
                    : 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink',
                ].join(' ')}
              >
                {w.label}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-4 gap-1 mt-2">
          <button
            type="button"
            onClick={() => onUpdate({ x: 540, align: 'center' })}
            title="Centrar horizontalmente en el lienzo"
            className="h-7 rounded-lg border border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:border-glass-border-strong text-[10px] font-semibold transition-colors focus-ring"
          >
            Centro H
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ y: 165 })}
            title="Mover a zona segura superior"
            className="h-7 rounded-lg border border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:border-glass-border-strong text-[10px] font-semibold transition-colors focus-ring"
          >
            Superior
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ y: 880 })}
            title="Mover al centro vertical"
            className="h-7 rounded-lg border border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:border-glass-border-strong text-[10px] font-semibold transition-colors focus-ring"
          >
            Centro V
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ y: 1260 })}
            title="Mover a zona segura inferior (encima de TikTok)"
            className="h-7 rounded-lg border border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:border-glass-border-strong text-[10px] font-semibold transition-colors focus-ring"
          >
            Inferior
          </button>
        </div>
        <div className="flex items-center gap-1.5 mt-2.5">
          <span className="control-label w-14 shrink-0">Tamaño</span>
          <button
            type="button"
            onClick={() => onUpdate({ size: Math.max(12, currentSize - 2) })}
            aria-label="Reducir tamaño"
            title="Reducir tamaño (−2)"
            className={STEP_MINI_CLASS}
          >
            −
          </button>
          <RangeSlider min="12" max="200" step="1" value={currentSize} onChange={(event) => onUpdate({ size: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Tamaño del texto" />
          <button
            type="button"
            onClick={() => onUpdate({ size: Math.min(200, currentSize + 2) })}
            aria-label="Aumentar tamaño"
            title="Aumentar tamaño (+2)"
            className={STEP_MINI_CLASS}
          >
            +
          </button>
          <span className="control-value">{currentSize}</span>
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
        <div className="grid grid-cols-4 gap-1 mt-2">
          <button
            type="button"
            onClick={() => onUpdate({ x: 540, align: 'center' })}
            title="Centrar horizontalmente en el lienzo"
            className="h-7 rounded-lg border border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:border-glass-border-strong text-[10px] font-semibold transition-colors focus-ring"
          >
            Centro H
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ y: 165 })}
            title="Mover a zona segura superior"
            className="h-7 rounded-lg border border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:border-glass-border-strong text-[10px] font-semibold transition-colors focus-ring"
          >
            Superior
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ y: 880 })}
            title="Mover al centro vertical"
            className="h-7 rounded-lg border border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:border-glass-border-strong text-[10px] font-semibold transition-colors focus-ring"
          >
            Centro V
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ y: 1260 })}
            title="Mover a zona segura inferior (encima de TikTok)"
            className="h-7 rounded-lg border border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:border-glass-border-strong text-[10px] font-semibold transition-colors focus-ring"
          >
            Inferior
          </button>
        </div>
        <div className="flex items-center gap-1.5 mt-2.5">
          <span className="control-label w-14 shrink-0">Rotación</span>
          <button
            type="button"
            onClick={() => onUpdate({ rotation: Math.max(-180, currentRot - 5) })}
            aria-label="Rotar −5 grados"
            title="Rotar −5°"
            className={STEP_MINI_CLASS}
          >
            −
          </button>
          <RangeSlider min="-180" max="180" step="1" value={currentRot} onChange={(event) => onUpdate({ rotation: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Rotación del texto" />
          <button
            type="button"
            onClick={() => onUpdate({ rotation: Math.min(180, currentRot + 5) })}
            aria-label="Rotar +5 grados"
            title="Rotar +5°"
            className={STEP_MINI_CLASS}
          >
            +
          </button>
          {currentRot !== 0 ? (
            <button
              type="button"
              onClick={() => onUpdate({ rotation: 0 })}
              title="Restablecer rotación a 0°"
              className="control-value text-signal hover:text-ink focus-ring rounded"
            >
              {currentRot}°
            </button>
          ) : (
            <span className="control-value">0°</span>
          )}
        </div>
        <div className="flex items-center gap-2 mt-2">
          <span className="control-label w-14 shrink-0">Espaciado</span>
          <RangeSlider min="-2" max="20" step="0.5" value={currentSpacing} onChange={(event) => onUpdate({ letterSpacing: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Espaciado entre letras" />
          {Math.abs(currentSpacing) > 0.01 ? (
            <button
              type="button"
              onClick={() => onUpdate({ letterSpacing: 0 })}
              title="Restablecer espaciado a 0"
              className="control-value text-signal hover:text-ink focus-ring rounded"
            >
              {currentSpacing.toFixed(1)}
            </button>
          ) : (
            <span className="control-value">0.0</span>
          )}
        </div>
        <div className="flex items-center gap-2 mt-2">
          <span className="control-label w-14 shrink-0">Interlin.</span>
          <RangeSlider min="0.9" max="2.2" step="0.05" value={currentLineHeight} onChange={(event) => onUpdate({ lineHeight: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Interlineado" />
          {Math.abs(currentLineHeight - 1.2) > 0.01 ? (
            <button
              type="button"
              onClick={() => onUpdate({ lineHeight: 1.2 })}
              title="Restablecer interlineado a 1.20"
              className="control-value text-signal hover:text-ink focus-ring rounded"
            >
              {currentLineHeight.toFixed(2)}
            </button>
          ) : (
            <span className="control-value">1.20</span>
          )}
        </div>
        <div className="flex items-center gap-2 mt-2">
          <span className="control-label w-14 shrink-0">Ancho máx.</span>
          <RangeSlider min="0" max="1020" step="20" value={text.maxWidth || 0} onChange={(event) => onUpdate({ maxWidth: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Ancho máximo con salto automático" />
          {(text.maxWidth ?? 0) > 0 ? (
            <button
              type="button"
              onClick={() => onUpdate({ maxWidth: 0 })}
              title="Quitar límite de ancho"
              className="control-value text-signal hover:text-ink focus-ring rounded"
            >
              {text.maxWidth}
            </button>
          ) : (
            <span className="control-value">Libre</span>
          )}
        </div>
        <label className="toggle-row mt-2">
          <input
            type="checkbox"
            checked={Boolean(text.autoFit)}
            onChange={(event) => onUpdate({ autoFit: event.target.checked, ...(event.target.checked && !text.maxWidth ? { maxWidth: 920 } : {}) })}
          />
          Auto-ajustar tamaño si el texto es largo
        </label>
      </InspectorSection>

      <InspectorSection title="Tiempo y animación" badge={text.animation?.type || undefined} defaultOpen>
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
          <div className="mt-2 space-y-2 pt-2 border-t border-glass-border/60">
            <div className="flex items-center justify-between gap-2">
              <span className="control-label">Color palabra activa</span>
              <ColorField
                size="sm"
                value={text.karaokeColor || text.color || '#22d3ee'}
                onChange={(karaokeColor) => onUpdate({ karaokeColor })}
                themeId={themeId}
                ariaLabel="Color de la palabra activa en karaoke"
                title="Color de palabra activa"
                onReset={text.karaokeColor ? () => onUpdate({ karaokeColor: null }) : undefined}
                resetLabel="Auto"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={Boolean(text.karaokeBgEnabled)}
                  onChange={(event) => onUpdate({ karaokeBgEnabled: event.target.checked })}
                />
                Resaltado pill en palabra activa
              </label>
              {text.karaokeBgEnabled && (
                <ColorField
                  size="sm"
                  value={text.karaokeBgColor || text.karaokeColor || '#22d3ee'}
                  onChange={(karaokeBgColor) => onUpdate({ karaokeBgColor })}
                  themeId={themeId}
                  ariaLabel="Color de fondo de palabra activa"
                  title="Color del pill de palabra activa"
                />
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

      <InspectorSection
        title="Fondo, contorno y sombra"
        badge={decorationBadges.length > 0 ? decorationBadges.join(' · ') : undefined}
        defaultOpen={decorationBadges.length > 0}
      >
        <label className="toggle-row">
          <input type="checkbox" checked={text.bgEnabled || false} onChange={(event) => onUpdate({ bgEnabled: event.target.checked })} />
          Fondo del texto
        </label>
        {text.bgEnabled && (
          <div className="mt-2 space-y-2">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="control-label">Estilo de badge</span>
                {selectedBadgeStyle === 'auto' && effectiveBadgeLabel && (
                  <span className="text-[10px] font-mono text-signal">{effectiveBadgeLabel}</span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1" role="group" aria-label="Estilo de badge">
                {BADGE_STYLE_OPTIONS.map((option) => {
                  const active = selectedBadgeStyle === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdate({ badgeStyle: option.value })}
                      className={[
                        'h-6 px-1.5 rounded-md border text-[10px] font-semibold transition-colors focus-ring truncate',
                        active
                          ? 'bg-accent/15 border-accent/40 text-signal'
                          : 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink',
                      ].join(' ')}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
            {effectiveBadgeStyle && (
              <div className="space-y-1.5 pt-1 border-t border-glass-border/60">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="badge-subtitle-input" className="control-label">Subtítulo de badge</label>
                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-md bg-black/25 border border-glass-border" role="group" aria-label="Posición del subtítulo de badge">
                    {[
                      { value: 'bottom', label: 'Abajo' },
                      { value: 'top', label: 'Arriba' },
                    ].map((pos) => {
                      const active = (text.badgeSubtitlePosition || 'bottom') === pos.value;
                      return (
                        <button
                          key={pos.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => onUpdate({ badgeSubtitlePosition: pos.value })}
                          className={[
                            'h-5 px-1.5 rounded text-[10px] font-semibold transition-colors focus-ring',
                            active ? 'bg-accent/20 text-signal' : 'text-ink-muted hover:text-ink',
                          ].join(' ')}
                        >
                          {pos.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <input
                  id="badge-subtitle-input"
                  type="text"
                  value={text.badgeSubtitle || ''}
                  maxLength={48}
                  placeholder="Ej. 音楽発見 · NOW PLAYING"
                  onChange={(event) => onUpdate({ badgeSubtitle: event.target.value })}
                  className="w-full h-7 !px-2 !py-0 !text-[11px]"
                />
              </div>
            )}
            <div className="flex items-center gap-2">
              <ColorField
                size="sm"
                value={text.bgColor || '#000000'}
                onChange={(bgColor) => onUpdate({ bgColor })}
                themeId={themeId}
                ariaLabel="Color de fondo"
                title="Color de fondo"
              />
              <span className="control-label w-14 shrink-0">Opacidad</span>
              <RangeSlider min="0" max="1" step="0.05" value={text.bgOpacity ?? 0.7} onChange={(event) => onUpdate({ bgOpacity: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Opacidad del fondo" />
              <span className="control-value">{Math.round((text.bgOpacity ?? 0.7) * 100)}%</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="control-label w-14 shrink-0">Margen H</span>
              <RangeSlider min="0" max="48" step="1" value={padX} onChange={(event) => onUpdate({ bgPaddingX: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Margen horizontal del fondo" />
              <span className="control-value">{padX}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="control-label w-14 shrink-0">Margen V</span>
              <RangeSlider min="0" max="48" step="1" value={padY} onChange={(event) => onUpdate({ bgPaddingY: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Margen vertical del fondo" />
              <span className="control-value">{padY}</span>
            </div>
            {!effectiveBadgeStyle && (
              <div className="flex items-center gap-2">
                <span className="control-label w-14 shrink-0">Radio</span>
                <RangeSlider min="0" max="40" step="1" value={Math.min(40, text.bgRadius ?? 8)} onChange={(event) => onUpdate({ bgRadius: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Radio del fondo" />
                <span className="control-value">{(text.bgRadius ?? 8) >= 40 ? 'Pill' : (text.bgRadius ?? 8)}</span>
              </div>
            )}
            <div className="flex items-center gap-2">
              <ColorField
                size="sm"
                value={text.bgBorderColor || '#22d3ee'}
                onChange={(bgBorderColor) => onUpdate({ bgBorderColor })}
                themeId={themeId}
                ariaLabel="Color del borde del fondo"
                title="Color del borde"
              />
              <span className="control-label w-14 shrink-0">Borde</span>
              <RangeSlider min="0" max="6" step="0.5" value={Number(text.bgBorderWidth) || 0} onChange={(event) => onUpdate({ bgBorderWidth: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Grosor del borde del fondo" />
              <span className="control-value">{Number(text.bgBorderWidth || 0).toFixed(1)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={Boolean(text.bgAccentBar)}
                  onChange={(event) => onUpdate({ bgAccentBar: event.target.checked })}
                />
                Barra de acento lateral
              </label>
              {text.bgAccentBar && (
                <ColorField
                  size="sm"
                  value={text.bgAccentColor || text.bgBorderColor || '#22d3ee'}
                  onChange={(bgAccentColor) => onUpdate({ bgAccentColor })}
                  themeId={themeId}
                  ariaLabel="Color de barra lateral"
                  title="Color de barra de acento"
                />
              )}
            </div>
          </div>
        )}
        <label className="toggle-row mt-3">
          <input type="checkbox" checked={text.strokeEnabled || false} onChange={(event) => onUpdate({ strokeEnabled: event.target.checked })} />
          Contorno
        </label>
        {text.strokeEnabled && (
          <div className="flex items-center gap-2 mt-2">
            <ColorField
              size="sm"
              value={text.strokeColor || '#000000'}
              onChange={(strokeColor) => onUpdate({ strokeColor })}
              themeId={themeId}
              ariaLabel="Color del contorno"
              title="Color del contorno"
            />
            <span className="control-label w-12 shrink-0">Grosor</span>
            <RangeSlider min="1" max="8" step="1" value={text.strokeWidth || 2} onChange={(event) => onUpdate({ strokeWidth: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Grosor del contorno" />
            <span className="control-value">{text.strokeWidth || 2} px</span>
          </div>
        )}
        <label className="toggle-row mt-3">
          <input type="checkbox" checked={text.shadowEnabled || false} onChange={(event) => onUpdate({ shadowEnabled: event.target.checked })} />
          Sombra / brillo
        </label>
        {text.shadowEnabled && (
          <div className="mt-2 space-y-2">
            <div className="flex items-center gap-2">
              <ColorField
                size="sm"
                value={text.shadowColor || '#000000'}
                onChange={(shadowColor) => onUpdate({ shadowColor })}
                themeId={themeId}
                ariaLabel="Color de la sombra"
                title="Color de la sombra"
              />
              <span className="control-label w-12 shrink-0">Difum.</span>
              <RangeSlider min="0" max="40" step="1" value={text.shadowBlur ?? 12} onChange={(event) => onUpdate({ shadowBlur: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Difuminado de la sombra" />
              <span className="control-value">{text.shadowBlur ?? 12} px</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex items-center gap-1.5">
                <span className="control-label shrink-0">X</span>
                <RangeSlider min="-12" max="12" step="1" value={Number(text.shadowOffsetX) || 0} onChange={(event) => onUpdate({ shadowOffsetX: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Desplazamiento horizontal de sombra" />
                <span className="control-value !min-w-[24px]">{Number(text.shadowOffsetX) || 0}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="control-label shrink-0">Y</span>
                <RangeSlider min="-12" max="12" step="1" value={Number.isFinite(Number(text.shadowOffsetY)) ? Number(text.shadowOffsetY) : 3} onChange={(event) => onUpdate({ shadowOffsetY: Number(event.target.value) })} className="flex-1 min-w-0" aria-label="Desplazamiento vertical de sombra" />
                <span className="control-value !min-w-[24px]">{Number.isFinite(Number(text.shadowOffsetY)) ? Number(text.shadowOffsetY) : 3}</span>
              </div>
            </div>
          </div>
        )}
      </InspectorSection>

      {clipsCount > 1 && (
        <div className="flex flex-col gap-1.5">
          {canApplyStyleToAll && (
            <button
              type="button"
              onClick={() => onApplyStyleToAll()}
              title="Copia posición, fuente, color, fondo, contorno y animación a los textos equivalentes en todos los clips"
              className="w-full min-h-8 px-2 rounded-lg border border-accent/30 bg-accent/15 text-[10px] font-semibold text-signal hover:bg-accent/25 transition-colors focus-ring"
            >
              Aplicar estilo a todos los clips
            </button>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            {text.dataKey && onSyncContentToAll && (
              <button
                type="button"
                onClick={() => onSyncContentToAll()}
                title="Copia este mismo texto escrito a todos los clips con la misma etiqueta"
                className="h-8 px-2 rounded-lg border border-glass-border bg-glass-panel hover:border-signal/40 hover:text-signal text-[10px] font-semibold text-ink-muted transition-colors focus-ring truncate"
              >
                Sincronizar texto
              </button>
            )}
            {onCopyToAll && (
              <button
                type="button"
                onClick={() => onCopyToAll()}
                title="Copia este texto (ej. @usuario o etiqueta) a todos los clips del proyecto"
                className={[
                  'h-8 px-2 rounded-lg border border-glass-border bg-glass-panel hover:border-signal/40 hover:text-signal text-[10px] font-semibold text-ink-muted transition-colors focus-ring truncate',
                  text.dataKey && onSyncContentToAll ? '' : 'col-span-2',
                ].join(' ')}
              >
                Copiar a todos los clips
              </button>
            )}
          </div>
        </div>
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
  onCopyTextToAll,
  onSyncTextContentToAll,
  onChangeClipPhase,
  onOpenQuickTexts,
  onSpeedChange,
  onAudioChange,
  onApplyAudioNormalizeAll,
  onColorChange,
  onApplyColorAll,
  selectedAudioClip = null,
  totalTimelineDuration = 10,
  onUpdateAudioClip,
  onTrimAudioClip,
  onDeleteAudioClip,
  onClearSelectedAudio,
  selectedImageId = null,
  onSelectImage,
  onUpdateImageLayer,
  onReorderImageLayer,
  onDuplicateImageLayer,
  onCopyImageLayerToAll,
  onDeleteImageLayer,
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
  clipTool,
  onImportAudio,
}: PropertiesPanelProps) {
  const texts = activeClip?.texts || [];
  const imageLayers = activeClip?.imageLayers || [];
  const selectedText = texts.find((text) => text.id === selectedTextId) || null;
  const selectedImageIndex = selectedImageId ? imageLayers.findIndex((layer) => layer.id === selectedImageId) : -1;
  const selectedImage = selectedImageIndex >= 0 ? imageLayers[selectedImageIndex] : null;
  const clipDuration = activeClip ? Math.max(0, (activeClip.sourceEnd ?? 0) - (activeClip.sourceStart ?? 0)) : 0;
  const animationTypes = useMemo(() => getAnimationTypes(), []);
  const rankingEnabled = meta?.collaborativeRanking?.enabled === true;
  const updateBlur = <K extends keyof ProjectMeta>(key: K, value: ProjectMeta[K]) => (
    onMetaChange((prev) => ({ ...prev, [key]: value }))
  );

  const audioControls = activeClip && (
    <AudioPanel
      audio={activeClip.audio || { volume: 1, mute: false, fadeIn: 0, fadeOut: 0, normalize: false }}
      onChange={onAudioChange}
      onApplyNormalizeAll={onApplyAudioNormalizeAll}
      canApplyAll={clips.length > 1}
    />
  );
  const overlayControls = activeClip && (
    <PipPicker
      pip={activeClip.pip || { enabled: false, fileId: null, position: 'bottom-right', size: 30, opacity: 1, border: true, borderWidth: 4, borderRadius: 8 }}
      files={files}
      onChange={onPipChange}
    />
  );

  return (
    <aside className={`w-full h-full flex flex-col studio-sidebar ${embedded ? '' : 'border-l border-editor-border'}`}>
      <div className="h-12 px-3.5 hidden md:flex items-center gap-3 border-b border-editor-border shrink-0">
        <div aria-hidden="true" className="text-signal font-mono text-xs font-bold">
          [{selectedText ? 'TXT' : selectedImage ? 'IMG' : selectedAudioClip ? 'AUD' : activeClip ? String(activeClipIndex + 1).padStart(2, '0') : '--'}]
        </div>
        <div className="flex-1 min-w-0">
          <div className="panel-label">Inspector</div>
          <div className="text-xs font-semibold text-ink truncate">
            {selectedText ? 'Texto seleccionado' : selectedImage ? 'Imagen / sticker' : selectedAudioClip ? 'Pista de audio' : activeClip ? `Clip ${activeClipIndex + 1}` : 'Sin selección'}
          </div>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg text-ink-muted hover:text-ink hover:bg-white/5 focus-ring" title="Cerrar inspector" aria-label="Cerrar inspector">×</button>
        )}
      </div>

      {activeClip && !clipTool && !selectedAudioClip && !selectedImage && (
        <div className="px-3 py-2 border-b border-glass-border bg-black/10 shrink-0">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs text-ink-muted truncate" title={activeFile?.name || ''}>{activeFile?.name || 'Clip sin medio'}</span>
            {selectedText && <button type="button" onClick={() => onSelectText(null)} className="shrink-0 text-xs font-semibold text-signal hover:text-ink focus-ring rounded px-1">Volver al clip</button>}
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
        {rankingEnabled && !clipTool && (
          <div className="mb-3 rounded-xl border border-accent/25 bg-accent/[0.07] p-3">
            <button type="button" onClick={onOpenTopData} className="w-full rounded-lg border border-accent/30 bg-accent/15 px-3 py-2 text-xs font-semibold text-signal hover:bg-accent/25 focus-ring">Datos del Top · editar todas las canciones</button>
            <p className="mt-2 text-[10px] text-ink-muted">Título, participantes, autocompletado y notas en una sola tabla.</p>
            {selectedText?.collaborativeField === 'heading' && <p className="mt-2 text-[10px] text-signal">El contenido de este título se comparte entre todas las canciones.</p>}
            {selectedText?.collaborativeField === 'position' && <p className="mt-2 text-[10px] text-signal">Editar este puesto activa la numeración manual. Puedes volver al modo automático en Datos del Top.</p>}
          </div>
        )}
        {selectedAudioClip && !selectedText && !selectedImage ? (
          <AudioTrackInspector
            clip={selectedAudioClip}
            file={fileById[selectedAudioClip.fileId] || null}
            totalTimelineDuration={totalTimelineDuration}
            onUpdate={(id, patch) => onUpdateAudioClip?.(id, patch)}
            onTrim={(id, range) => onTrimAudioClip?.(id, range)}
            onDelete={(id) => onDeleteAudioClip?.(id)}
            onBack={() => onClearSelectedAudio?.()}
          />
        ) : selectedImage && activeClip && !selectedText ? (
          <ImageLayerInspector
            layer={selectedImage}
            clipDuration={clipDuration}
            clipsCount={clips.length}
            layerIndex={selectedImageIndex}
            totalLayers={imageLayers.length}
            currentClipOffset={getPlaybackClock().clipId === activeClip.id ? getPlaybackClock().offset : 0}
            themeId={meta?.themeId}
            onUpdate={(patch) => onUpdateImageLayer?.(selectedImage.id, patch)}
            onReorder={(dir) => onReorderImageLayer?.(selectedImage.id, dir)}
            onDuplicate={() => onDuplicateImageLayer?.(selectedImage.id)}
            onCopyToAll={onCopyImageLayerToAll ? () => onCopyImageLayerToAll(selectedImage.id) : undefined}
            onDelete={() => onDeleteImageLayer?.(selectedImage.id)}
            onBack={() => onSelectImage?.(null)}
          />
        ) : !activeClip ? (
          <div className="h-full min-h-44 flex items-center justify-center text-center px-6">
            <div>
              <div className="w-10 h-10 mx-auto rounded-xl border border-dashed border-accent/30 bg-accent/[0.06] flex items-center justify-center text-accent mb-3">◇</div>
              <p className="text-xs font-semibold text-ink">Selecciona un clip</p>
              <p className="text-[11px] text-ink-muted mt-1 leading-relaxed">Sus propiedades aparecerán aquí automáticamente.</p>
            </div>
          </div>
        ) : selectedText ? (
          <SelectedTextEditor
            key={selectedText.id}
            clipId={activeClip.id}
            clipsCount={clips.length}
            themeId={meta?.themeId}
            text={selectedText}
            clipDuration={clipDuration}
            animationTypes={animationTypes}
            onUpdate={(patch) => onUpdateText(selectedText.id, patch)}
            onDelete={() => onDeleteText(selectedText.id)}
            onDuplicate={() => onDuplicateText(selectedText.id)}
            onPlayAnimation={() => onPlayTextAnimation(selectedText)}
            onApplyStyleToAll={() => onApplyTextStyleToAll(selectedText.id)}
            onCopyToAll={onCopyTextToAll ? () => onCopyTextToAll(selectedText.id) : undefined}
            onSyncContentToAll={onSyncTextContentToAll ? () => onSyncTextContentToAll(selectedText.id) : undefined}
            canApplyStyleToAll={Boolean(selectedText.dataKey || selectedText.copyGroupId || selectedText.themeRole)}
          />
        ) : clipTool === 'audio' ? (
          <div className="space-y-3">
            {onImportAudio && (
              <button type="button" onClick={onImportAudio} className="primary-action w-full min-h-11 rounded-md text-sm font-semibold focus-ring">
                <span aria-hidden="true" className="font-mono">[+] </span>Añadir música o sonido
              </button>
            )}
            <h3 className="text-sm font-semibold text-ink">Audio del video</h3>
            {audioControls}
          </div>
        ) : clipTool === 'overlay' ? (
          <div className="space-y-3">
            <p className="text-sm text-ink-muted">Coloca otro video encima del clip actual y ajusta su tamaño y posición.</p>
            {overlayControls}
          </div>
        ) : (() => {
          const clipCropped = hasCrop(normalizeCrop(activeClip.crop));
          const clipSpeed = Number(activeClip.speed) || 1;
          const clipMuted = Boolean(activeClip.audio?.mute);
          const clipVol = Math.round((activeClip.audio?.volume ?? 1) * 100);
          const clipNormalize = Boolean(activeClip.audio?.normalize);
          const audioBadge = clipMuted
            ? 'Silencio'
            : clipNormalize
              ? 'LUFS'
              : clipVol !== 100
                ? `${clipVol}%`
                : undefined;
          const trimMinutes = Math.floor(clipDuration / 60);
          const trimSeconds = (clipDuration % 60).toFixed(1).padStart(4, '0');
          const trimBadge = `${trimMinutes}:${trimSeconds}`;
          const bgSpec = resolveProjectBackground(meta);
          const canvasBadge = bgSpec.mode === 'blur'
            ? `Desenfoque ${meta.blur ?? 30}`
            : bgSpec.mode === 'solid'
              ? 'Sólido'
              : bgSpec.mode === 'gradient'
                ? 'Degradado'
                : 'Cubrir';
          const clipColorAdjusted = hasClipColorAdjustment(activeClip.color);
          const activeColorPreset = activeClip.color?.preset && activeClip.color.preset !== 'original'
            ? CLIP_COLOR_PRESETS.find((item) => item.id === activeClip.color?.preset)?.label
            : undefined;
          const colorBadge = activeColorPreset || (clipColorAdjusted ? 'Activo' : undefined);
          const currentPhase = activeClip.templatePhase || 'main';

          return (
            <div className="flex flex-col gap-1.5 animate-fade-in">
              {(meta?.templateId || activeClip.templatePhase) && onChangeClipPhase && (
                <div className="p-2.5 rounded-xl bg-glass-panel border border-glass-border flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">Fase de plantilla</span>
                    {onOpenQuickTexts && (
                      <button
                        type="button"
                        onClick={onOpenQuickTexts}
                        className="text-[10px] font-semibold text-signal hover:text-ink focus-ring rounded px-1"
                      >
                        Textos de todos →
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {[
                      { id: 'intro', label: 'Intro' },
                      { id: 'main', label: 'Tarjeta' },
                      { id: 'outro', label: 'Cierre' },
                    ].map((phase) => (
                      <button
                        key={phase.id}
                        type="button"
                        aria-pressed={currentPhase === phase.id}
                        onClick={() => onChangeClipPhase(activeClip.id, phase.id)}
                        className={[
                          'h-7 rounded-lg border text-[10px] font-semibold transition-colors focus-ring',
                          currentPhase === phase.id
                            ? 'bg-accent/15 border-accent/40 text-signal'
                            : 'bg-black/15 border-glass-border text-ink-muted hover:text-ink',
                        ].join(' ')}
                      >
                        {phase.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <InspectorSection title="Transformación" defaultOpen>
                <ClipTransformControls transform={activeClip.transform || { x: 0, y: 0, scale: 1 }} onTransformChange={onTransformChange} />
              </InspectorSection>

              {onColorChange && (
                <InspectorSection title="Color y apariencia" badge={colorBadge}>
                  <ClipColorPanel
                    color={activeClip.color}
                    onChange={onColorChange}
                    onApplyAll={onApplyColorAll}
                    canApplyAll={clips.length > 1}
                  />
                </InspectorSection>
              )}

              <InspectorSection title="Audio" badge={audioBadge} defaultOpen>
                {audioControls}
              </InspectorSection>

              <InspectorSection title="Velocidad" badge={clipSpeed !== 1 ? `${clipSpeed}×` : undefined}>
                <SpeedPicker speed={clipSpeed} onChange={onSpeedChange} />
              </InspectorSection>

              <InspectorSection title="Recortar bordes" badge={clipCropped ? 'Activo' : undefined}>
                <ClipCropControls
                  clip={activeClip}
                  file={activeFile}
                  clips={clips}
                  fileById={fileById}
                  onCropChange={onCropChange}
                  onApplyCropsBatch={onApplyCropsBatch}
                />
              </InspectorSection>

              <InspectorSection title="Inicio y fin del clip" badge={trimBadge}>
                {activeFile ? <ClipTrim clip={activeClip} file={activeFile} onChange={onTrimChange} onSeek={onSeek} /> : <p className="text-[10px] text-ink-muted">El archivo de este clip no está disponible.</p>}
              </InspectorSection>

              <InspectorSection title="Superponer video" badge={activeClip.pip?.enabled ? 'Activo' : undefined}>
                {overlayControls}
              </InspectorSection>

              {rankingEnabled && (
                <InspectorSection title="Ranking colaborativo" badge={activeClip.collaborativeRating?.enabled ? 'Activo' : undefined}>
                  <CollaborativeRankingPanel meta={meta} activeClip={activeClip} onMetaChange={onMetaChange} onRatingChange={onCollaborativeRatingChange} />
                </InspectorSection>
              )}

              <InspectorSection title="Lienzo" eyebrow="Global" badge={canvasBadge}>
                <p className="text-[10px] text-ink-muted mb-2 leading-snug">
                  Afecta a todos los clips. También disponible en la herramienta <strong className="text-ink">Lienzo</strong> del rail izquierdo.
                </p>
                <CanvasBackgroundControls
                  meta={meta}
                  onChangeBackground={(background, extra) => {
                    onMetaChange((prev) => ({
                      ...prev,
                      background,
                      ...(extra?.blurEnabled !== undefined ? { blurEnabled: extra.blurEnabled } : {}),
                    }));
                  }}
                  onChangeBlur={(blur) => updateBlur('blur', blur)}
                />
                <div className="mt-3 pt-2.5 border-t border-glass-border/60 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="control-label w-14 shrink-0">Sombra sup.</span>
                    <RangeSlider min="0" max="0.85" step="0.05" value={meta.scrimTop ?? 0} onChange={(event) => updateBlur('scrimTop', Number(event.target.value))} className="flex-1 min-w-0" aria-label="Degradado oscuro superior" />
                    <span className="control-value">{Math.round((meta.scrimTop ?? 0) * 100)}%</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="control-label w-14 shrink-0">Sombra inf.</span>
                    <RangeSlider min="0" max="0.85" step="0.05" value={meta.scrimBottom ?? 0} onChange={(event) => updateBlur('scrimBottom', Number(event.target.value))} className="flex-1 min-w-0" aria-label="Degradado oscuro inferior" />
                    <span className="control-value">{Math.round((meta.scrimBottom ?? 0) * 100)}%</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <label className="toggle-row">
                      <input type="checkbox" checked={Boolean(meta.progressBar)} onChange={(event) => updateBlur('progressBar', event.target.checked)} />
                      Barra de progreso
                    </label>
                    {meta.progressBar && (
                      <ColorField
                        size="sm"
                        value={meta.progressBarColor || '#22d3ee'}
                        onChange={(progressBarColor) => updateBlur('progressBarColor', progressBarColor)}
                        themeId={meta?.themeId}
                        ariaLabel="Color de la barra de progreso"
                        title="Color de la barra de progreso"
                      />
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="toggle-row">
                      <input type="checkbox" checked={Boolean(meta.frameBorder)} disabled={bgSpec.mode === 'cover'} onChange={(event) => updateBlur('frameBorder', event.target.checked)} />
                      Marco editorial 16:9
                    </label>
                    {meta.frameBorder && (
                      <ColorField
                        size="sm"
                        value={meta.frameBorderColor || '#ffffff'}
                        onChange={(frameBorderColor) => updateBlur('frameBorderColor', frameBorderColor)}
                        themeId={meta?.themeId}
                        ariaLabel="Color del marco editorial"
                        title="Color del marco editorial"
                        onReset={meta.frameBorderColor ? () => updateBlur('frameBorderColor', null) : undefined}
                        resetLabel="Auto"
                      />
                    )}
                  </div>
                </div>
              </InspectorSection>
            </div>
          );
        })()}
      </div>
    </aside>
  );
});
