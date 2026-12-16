import { useEffect, useRef, useState, useLayoutEffect, useCallback, memo, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import type { TransitionSpec } from '../lib/transitions.ts';
import RangeSlider from './RangeSlider.tsx';

export type TransitionOptionType =
  | 'none'
  | 'fade'
  | 'fadeblack'
  | 'fadewhite'
  | 'wipeleft'
  | 'wiperight'
  | 'slideleft'
  | 'slideright'
  | 'circleopen'
  | 'circleclose';

export interface TransitionTypeOption {
  value: TransitionOptionType;
  label: string;
}

export interface TransitionPickerProps {
  value: TransitionSpec;
  maxDuration: number;
  onChange: (next: TransitionSpec) => void;
  onApplyAll?: (next: TransitionSpec) => void;
  onPreview?: () => void;
  canApplyAll?: boolean;
}

interface PopoverRect {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
  arrowLeft: number;
}

export const TRANSITION_TYPES: TransitionTypeOption[] = [
  { value: 'none', label: 'Corte (ninguna)' },
  { value: 'fade', label: 'Fundido' },
  { value: 'fadeblack', label: 'Fundido a negro' },
  { value: 'fadewhite', label: 'Fundido a blanco' },
  { value: 'wipeleft', label: 'Barrido a la izquierda' },
  { value: 'wiperight', label: 'Barrido a la derecha' },
  { value: 'slideleft', label: 'Deslizamiento a la izquierda' },
  { value: 'slideright', label: 'Deslizamiento a la derecha' },
  { value: 'circleopen', label: 'Círculo abierto' },
  { value: 'circleclose', label: 'Círculo cerrado' },
];

function TransitionGlyph({ type }: { type: string }) {
  switch (type) {
    case 'slideleft':
      return (
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
          <path d="M9.5 6H2.5M5.5 3L2.5 6l3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'slideright':
      return (
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
          <path d="M2.5 6h7M6.5 3l3 3-3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'wipeleft':
      return (
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
          <path d="M3 2v8M9.5 6H5.2M7 4L5 6l2 2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'wiperight':
      return (
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
          <path d="M9 2v8M2.5 6h4.3M5 4l2 2-2 2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'circleopen':
      return (
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
          <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="6" cy="6" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'circleclose':
      return (
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
          <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 1.5" />
          <circle cx="6" cy="6" r="1.5" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      );
    case 'fadeblack':
      return (
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
          <rect x="2" y="2" width="8" height="8" rx="2" stroke="currentColor" strokeWidth="1.3" />
          <path d="M6 2v8H4a2 2 0 01-2-2V4a2 2 0 012-2h2z" fill="currentColor" opacity="0.65" />
        </svg>
      );
    case 'fadewhite':
      return (
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
          <circle cx="6" cy="6" r="3.5" fill="currentColor" opacity="0.85" />
          <circle cx="6" cy="6" r="4.8" stroke="currentColor" strokeWidth="1" opacity="0.45" />
        </svg>
      );
    case 'fade':
    default:
      return (
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
          <path d="M2 2.5L9.5 9.5M9.5 2.5L2 9.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
  }
}

function TransitionPreview({ type, isHover }: { type: string; isHover: boolean }) {
  const isPlaying = isHover;
  const baseStyle = 'absolute inset-0';
  const speed = '1.6s';

  return (
    <div className={['relative w-12 h-8 rounded-md overflow-hidden bg-glass-strong ring-1 ring-glass-border', isPlaying ? 'shadow-glow-accent-sm' : ''].join(' ')}>
      <div className={['absolute left-0 top-0 bottom-0 w-1/2 bg-gradient-to-br from-signal/80 to-accent-dim/80', baseStyle].join(' ')} />
      <div className={['absolute right-0 top-0 bottom-0 w-1/2 bg-gradient-to-br from-cyan-500/80 to-blue-700/80', baseStyle].join(' ')} />

      {type === 'fade' && (
        <div
          className="absolute inset-0 bg-black"
          style={{ animation: isPlaying ? `tpFade ${speed} ease-in-out infinite` : 'none', opacity: 0 }}
        />
      )}
      {type === 'fadeblack' && (
        <div
          className="absolute inset-0 bg-black"
          style={{ animation: isPlaying ? `tpFadeFull ${speed} ease-in-out infinite` : 'none' }}
        />
      )}
      {type === 'fadewhite' && (
        <div
          className="absolute inset-0 bg-white"
          style={{ animation: isPlaying ? `tpFadeFull ${speed} ease-in-out infinite` : 'none' }}
        />
      )}
      {type === 'wipeleft' && (
        <div
          className="absolute inset-y-0 right-0 bg-gradient-to-r from-transparent to-cyan-400/90"
          style={{
            animation: isPlaying ? `tpWipeLeft ${speed} ease-in-out infinite` : 'none',
            width: '0%',
            transformOrigin: 'right',
          }}
        />
      )}
      {type === 'wiperight' && (
        <div
          className="absolute inset-y-0 left-0 bg-gradient-to-l from-transparent to-cyan-400/90"
          style={{
            animation: isPlaying ? `tpWipeRight ${speed} ease-in-out infinite` : 'none',
            width: '0%',
            transformOrigin: 'left',
          }}
        />
      )}
      {type === 'slideleft' && (
        <>
          <div
            className="absolute inset-y-0 right-0 w-1/2 bg-gradient-to-br from-cyan-500/80 to-blue-700/80"
            style={{ animation: isPlaying ? `tpSlideLeftOut ${speed} ease-in-out infinite` : 'none' }}
          />
          <div
            className="absolute inset-y-0 left-0 w-1/2 bg-gradient-to-br from-signal/80 to-accent-dim/80"
            style={{ animation: isPlaying ? `tpSlideLeftIn ${speed} ease-in-out infinite` : 'none' }}
          />
        </>
      )}
      {type === 'slideright' && (
        <>
          <div
            className="absolute inset-y-0 left-0 w-1/2 bg-gradient-to-br from-signal/80 to-accent-dim/80"
            style={{ animation: isPlaying ? `tpSlideRightOut ${speed} ease-in-out infinite` : 'none' }}
          />
          <div
            className="absolute inset-y-0 right-0 w-1/2 bg-gradient-to-br from-cyan-500/80 to-blue-700/80"
            style={{ animation: isPlaying ? `tpSlideRightIn ${speed} ease-in-out infinite` : 'none' }}
          />
        </>
      )}
      {type === 'circleopen' && (
        <div
          className="absolute inset-0"
          style={{
            background: 'radial-gradient(circle at center, transparent 0%, transparent 30%, rgba(22,136,255,0.65) 31%, rgba(22,136,255,0.65) 100%)',
            animation: isPlaying ? `tpCircleOpen ${speed} ease-in-out infinite` : 'none',
          }}
        />
      )}
      {type === 'circleclose' && (
        <div
          className="absolute inset-0"
          style={{
            background: 'radial-gradient(circle at center, rgba(22,136,255,0.65) 0%, rgba(22,136,255,0.65) 100%, transparent 100%)',
            animation: isPlaying ? `tpCircleClose ${speed} ease-in-out infinite` : 'none',
          }}
        />
      )}
    </div>
  );
}

const SHORT_LABELS: Record<string, string> = {
  none: 'Ninguna',
  fade: 'Fundido',
  fadeblack: 'A negro',
  fadewhite: 'A blanco',
  wipeleft: 'Barrido ←',
  wiperight: 'Barrido →',
  slideleft: 'Deslizar ←',
  slideright: 'Deslizar →',
  circleopen: 'Círculo ⊕',
  circleclose: 'Círculo ⊖',
};

const POPOVER_WIDTH = 288;
const POPOVER_MAX_HEIGHT = 400;
const VIEWPORT_PADDING = 8;

const TransitionPicker = memo(function TransitionPicker({
  value,
  maxDuration,
  onChange,
  onApplyAll,
  onPreview,
  canApplyAll = false,
}: TransitionPickerProps) {
  const [open, setOpen] = useState(false);
  const [hoveredType, setHoveredType] = useState<string | null>(null);
  const [popoverRect, setPopoverRect] = useState<PopoverRect | null>(null);
  const [popoverPlacement, setPopoverPlacement] = useState<'top' | 'bottom'>('top');
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();

    const desiredLeft = rect.left + rect.width / 2 - POPOVER_WIDTH / 2;
    const left = Math.max(
      VIEWPORT_PADDING,
      Math.min(window.innerWidth - POPOVER_WIDTH - VIEWPORT_PADDING, desiredLeft)
    );

    const spaceAbove = rect.top - VIEWPORT_PADDING;
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_PADDING;
    const placement = spaceBelow >= Math.min(POPOVER_MAX_HEIGHT, spaceAbove) && spaceBelow > spaceAbove
      ? 'bottom'
      : 'top';
    setPopoverPlacement(placement);

    const gap = 8;
    const arrowLeft = rect.left + rect.width / 2 - left;
    if (placement === 'top') {
      setPopoverRect({
        left,
        bottom: window.innerHeight - rect.top + gap,
        maxHeight: Math.max(160, Math.min(POPOVER_MAX_HEIGHT, spaceAbove - gap)),
        arrowLeft,
      });
    } else {
      setPopoverRect({
        left,
        top: rect.bottom + gap,
        maxHeight: Math.max(160, Math.min(POPOVER_MAX_HEIGHT, spaceBelow - gap)),
        arrowLeft,
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPopoverRect(null);
      return undefined;
    }
    updatePosition();
    const onScroll = () => updatePosition();
    const onResize = () => updatePosition();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e: MouseEvent) => {
      const target = e.target instanceof Node ? e.target : null;
      const inRoot = Boolean(rootRef.current && target && rootRef.current.contains(target));
      const inPopover = Boolean(popoverRef.current && target && popoverRef.current.contains(target));
      if (!inRoot && !inPopover) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const isNone = !value || value.type === 'none';
  const dur = Math.min(Number(value?.durationSec) || 0, maxDuration);
  const currentType = isNone ? 'none' : value.type;

  const setType = (type: string) => {
    if (type === 'none' || maxDuration < 0.05) {
      onChange({ type: 'none', durationSec: 0 });
    } else {
      onChange({ type, durationSec: dur > 0 ? Math.min(dur, maxDuration) : Math.min(0.4, maxDuration) });
    }
  };

  const setDuration = (d: number) => {
    const safeDuration = Math.max(0.05, Math.min(maxDuration, d));
    onChange({ type: value.type, durationSec: safeDuration });
  };

  const popover = open && popoverRect ? (
    <div
      ref={popoverRef}
      className={[
        'fixed z-[60] w-72 glass-floating rounded-2xl shadow-panel-lg',
        popoverPlacement === 'top' ? 'animate-slide-up' : 'animate-slide-down',
      ].join(' ')}
      style={{
        left: popoverRect.left,
        ...(popoverPlacement === 'top'
          ? { bottom: popoverRect.bottom }
          : { top: popoverRect.top }),
      }}
      onWheel={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="absolute w-2.5 h-2.5 rotate-45 bg-editor-panel border-glass-border pointer-events-none"
        style={{
          left: popoverRect.arrowLeft,
          marginLeft: -5,
          ...(popoverPlacement === 'top'
            ? { bottom: '-5px', borderRightWidth: '1px', borderBottomWidth: '1px', borderStyle: 'solid' }
            : { top: '-5px', borderLeftWidth: '1px', borderTopWidth: '1px', borderStyle: 'solid' }),
        }}
      />
      <div
        className="p-3 overflow-y-auto scrollbar-thin rounded-2xl"
        style={{ maxHeight: popoverRect.maxHeight }}
      >

      <div className="flex items-center justify-between mb-2.5">
        <div className="text-[11px] font-semibold text-ink">Transición</div>
        <div className="text-[10px] font-mono text-signal tracking-tight">{SHORT_LABELS[currentType]}</div>
      </div>

      <div className="grid grid-cols-3 gap-1.5 mb-3">
        {TRANSITION_TYPES.filter((t) => t.value !== 'none').map((t) => {
          const active = currentType === t.value;
          return (
            <button
              key={t.value}
              type="button"
              aria-pressed={active}
              onClick={() => setType(t.value)}
              onMouseEnter={() => setHoveredType(t.value)}
              onMouseLeave={() => setHoveredType(null)}
              onFocus={() => setHoveredType(t.value)}
              onBlur={() => setHoveredType(null)}
              className={[
                'group flex flex-col items-center gap-1 p-1.5 rounded-lg transition-all duration-150 focus-ring',
                active
                  ? 'bg-accent/15 border border-accent/40 shadow-glow-accent-sm'
                  : 'bg-glass-panel border border-glass-border hover:border-white/20 hover:bg-glass-strong',
              ].join(' ')}
              title={t.label}
            >
              <TransitionPreview type={t.value} isHover={hoveredType === t.value} />
              <span className={['text-[10px] font-medium leading-none tracking-tight truncate w-full text-center', active ? 'text-signal' : 'text-ink-muted group-hover:text-ink'].join(' ')}>
                {SHORT_LABELS[t.value]}
              </span>
            </button>
          );
        })}
      </div>

      {!isNone && (
        <div className="pt-2.5 border-t border-glass-border space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-[10px] font-medium text-ink-muted">Duración</label>
            <span className="text-[10px] font-mono text-signal font-semibold">{dur.toFixed(1)}s</span>
          </div>
          <RangeSlider
            aria-label="Duración de la transición"
            min="0.05"
            max={Math.max(0.05, maxDuration).toFixed(2)}
            step="0.05"
            value={dur || 0.05}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setDuration(Number(e.target.value))}
            className="w-full"
          />
          <div className="flex justify-between text-[10px] font-mono text-ink-muted">
            <span>0.05s</span>
            <span>máx. {maxDuration.toFixed(1)}s</span>
          </div>
          {onPreview && (
            <button
              type="button"
              onClick={() => {
                onPreview();
                setOpen(false);
              }}
              className="w-full px-2 py-1.5 rounded-lg border border-signal/35 bg-signal/10 hover:bg-signal/20 text-[10px] font-semibold text-signal transition-colors focus-ring inline-flex items-center justify-center gap-1.5"
            >
              <svg width="9" height="9" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <path d="M2.5 1.5L8.2 5 2.5 8.5V1.5Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
              </svg>
              Previsualizar transición
            </button>
          )}
          <div className="flex gap-1.5 pt-0.5">
            {canApplyAll && onApplyAll && (
              <button
                type="button"
                onClick={() => {
                  onApplyAll({ type: value.type, durationSec: dur || 0.35 });
                  setOpen(false);
                }}
                className="flex-1 px-2 py-1.5 rounded-lg border border-accent/30 bg-accent/10 hover:bg-accent/20 text-[10px] font-semibold text-signal transition-colors focus-ring"
              >
                Aplicar a todas
              </button>
            )}
            <button
              type="button"
              onClick={() => setType('none')}
              className="flex-1 px-2 py-1.5 rounded-lg text-[10px] font-medium text-ink-muted hover:text-flare-soft hover:bg-flare/10 border border-transparent hover:border-flare/25 transition-colors focus-ring"
            >
              Quitar
            </button>
          </div>
        </div>
      )}
      </div>
    </div>
  ) : null;

  return (
    <div ref={rootRef} className="relative flex items-center shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
        onPointerDown={(e) => e.stopPropagation()}
        className={[
          'group relative inline-flex items-center justify-center gap-1 rounded-full transition-all duration-150 focus-ring',
          isNone
            ? 'w-6 h-6 bg-editor-panel/90 border border-dashed border-white/20 text-ink-muted hover:border-signal hover:text-signal hover:bg-editor-surface shadow-panel'
            : 'h-6 px-2 bg-editor-surface/95 border border-signal/70 text-ink hover:border-signal hover:bg-editor-hover shadow-glow-accent-sm',
        ].join(' ')}
        aria-label={isNone ? 'Añadir transición' : `Transición: ${SHORT_LABELS[value.type] || value.type}, ${dur.toFixed(1)} segundos`}
        title={isNone ? 'Añadir transición' : `${SHORT_LABELS[value.type] || value.type} · ${dur.toFixed(1)}s`}
      >
        {isNone ? (
          <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
            <path d="M6 2.2v7.6M2.2 6h7.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        ) : (
          <>
            <span className="text-signal shrink-0">
              <TransitionGlyph type={value.type} />
            </span>
            <span className="text-[9px] font-mono font-semibold leading-none whitespace-nowrap">
              {dur.toFixed(1)}s
            </span>
          </>
        )}
      </button>
      {popover && createPortal(popover, document.body)}
    </div>
  );
});

export default TransitionPicker;
