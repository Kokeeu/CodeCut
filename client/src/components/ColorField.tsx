import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getTemplateTheme } from '../lib/templateThemes.ts';

export type ColorFieldSize = 'sm' | 'md';

export interface ColorFieldProps {
  value?: string | null;
  onChange?: (color: string) => void;
  themeId?: string | null;
  swatches?: readonly string[];
  ariaLabel?: string;
  title?: string;
  size?: ColorFieldSize;
  onReset?: () => void;
  resetLabel?: string;
}

interface PopoverPosition {
  left: number;
  top: number;
  width: number;
}

const BASE_SWATCHES: readonly string[] = ['#ffffff', '#060b15', '#22d3ee', '#1688ff', '#ff2d78', '#fbbf24', '#34d399', '#cbd5e1'];

function normalizeHex(raw: unknown): string | null {
  const cleaned = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) return cleaned.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return `#${cleaned.toLowerCase()}`;
  if (/^#[0-9a-fA-F]{3}$/.test(cleaned)) {
    const [, r, g, b] = cleaned;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return null;
}

export function getThemeSwatches(themeId?: string | null): string[] {
  const theme = getTemplateTheme(themeId);
  const list: Array<string | undefined> = theme
    ? [
        theme.colors?.primary,
        theme.colors?.accent,
        theme.colors?.secondary,
        theme.colors?.muted,
        theme.colors?.surface,
        ...BASE_SWATCHES,
      ]
    : [...BASE_SWATCHES];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const hex = normalizeHex(item);
    if (!hex || seen.has(hex)) continue;
    seen.add(hex);
    out.push(hex);
    if (out.length >= 10) break;
  }
  return out;
}

export default function ColorField({
  value = '#ffffff',
  onChange,
  themeId,
  swatches,
  ariaLabel = 'Color',
  title = 'Seleccionar color',
  size = 'md',
  onReset,
  resetLabel = 'Auto',
}: ColorFieldProps) {
  const [open, setOpen] = useState(false);
  const [hexDraft, setHexDraft] = useState('');
  const [pos, setPos] = useState<PopoverPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const nativeInputRef = useRef<HTMLInputElement>(null);

  const safeColor = normalizeHex(value) || '#ffffff';
  const palette = useMemo<readonly string[]>(
    () => (Array.isArray(swatches) && swatches.length > 0 ? swatches : getThemeSwatches(themeId)),
    [swatches, themeId]
  );

  useEffect(() => {
    setHexDraft(safeColor.toUpperCase());
  }, [safeColor, open]);

  useEffect(() => {
    if (!open) return undefined;
    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const popWidth = 224;
      const popHeight = 166;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const left = Math.max(8, Math.min(vw - popWidth - 8, rect.right - popWidth));
      const openAbove = rect.bottom + popHeight + 12 > vh && rect.top > popHeight + 12;
      setPos({
        left,
        top: openAbove ? Math.max(8, rect.top - popHeight - 6) : Math.min(vh - popHeight - 8, rect.bottom + 6),
        width: popWidth,
      });
    };
    updatePosition();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const commitHex = (raw: string) => {
    const normalized = normalizeHex(raw);
    if (normalized) {
      onChange?.(normalized);
      setHexDraft(normalized.toUpperCase());
    } else {
      setHexDraft(safeColor.toUpperCase());
    }
  };

  const sizeClass = size === 'sm' ? 'w-7 h-7 rounded-md' : 'w-9 h-8 rounded-lg';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={`${title} (${safeColor.toUpperCase()})`}
        className={[
          sizeClass,
          'shrink-0 p-1 border border-glass-border-strong bg-glass-panel hover:border-signal/60 transition-colors focus-ring inline-flex items-center justify-center',
        ].join(' ')}
      >
        <span
          className="w-full h-full rounded-[4px] ring-1 ring-inset ring-white/15"
          style={{ backgroundColor: safeColor }}
        />
      </button>

      {open && pos && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={ariaLabel}
          className="fixed z-[160] p-2.5 rounded-xl glass-floating shadow-panel-lg flex flex-col gap-2 animate-fade-in"
          style={{ left: pos.left, top: pos.top, width: pos.width }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-muted">Paleta rápida</span>
            {onReset && (
              <button
                type="button"
                onClick={() => { onReset(); setOpen(false); }}
                className="text-[10px] font-semibold text-signal hover:text-ink focus-ring rounded px-1"
              >
                {resetLabel}
              </button>
            )}
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {palette.map((hex) => {
              const active = hex === safeColor;
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onChange?.(hex)}
                  aria-label={`Color ${hex.toUpperCase()}`}
                  aria-pressed={active}
                  title={hex.toUpperCase()}
                  className={[
                    'h-6 rounded-md border transition-transform hover:scale-105 focus-ring',
                    active ? 'border-signal ring-2 ring-signal/40 scale-105' : 'border-white/15',
                  ].join(' ')}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 pt-1 border-t border-glass-border">
            <label
              className="relative w-7 h-7 shrink-0 rounded-md border border-glass-border-strong bg-glass-panel p-0.5 cursor-pointer hover:border-signal/60 focus-within:ring-2 focus-within:ring-accent/60"
              title="Abrir selector libre de color"
            >
              <span
                className="block w-full h-full rounded-[4px] ring-1 ring-inset ring-white/15"
                style={{ backgroundColor: safeColor }}
              />
              <input
                ref={nativeInputRef}
                type="color"
                value={safeColor}
                onChange={(event) => onChange?.(event.target.value)}
                aria-label="Selector libre de color"
                className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
              />
            </label>
            <input
              type="text"
              value={hexDraft}
              maxLength={7}
              aria-label="Código hexadecimal de color"
              onChange={(event) => {
                const next = event.target.value;
                setHexDraft(next);
                const valid = normalizeHex(next);
                if (valid && next.trim().length >= 6) onChange?.(valid);
              }}
              onBlur={() => commitHex(hexDraft)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitHex(hexDraft);
                  setOpen(false);
                }
              }}
              className="flex-1 min-w-0 h-7 !px-2 !py-0 !text-[11px] font-mono uppercase"
            />
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
