import { useCallback, useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';

export type ResizeOrientation = 'vertical' | 'horizontal';

export interface ResizeHandleProps {
  orientation: ResizeOrientation;
  value: number;
  min: number;
  max: number;
  onChange: (nextValue: number) => void;
  onReset?: () => void;
  label: string;
  reverse?: boolean;
  mobilePercent?: boolean;
}

interface DragState {
  start: number;
  value: number;
  pointerId: number;
}

export default function ResizeHandle({
  orientation,
  value,
  min,
  max,
  onChange,
  onReset,
  label,
  reverse = false,
  mobilePercent = false,
}: ResizeHandleProps) {
  const dragRef = useRef<DragState | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingValueRef = useRef<number | null>(null);
  const vertical = orientation === 'vertical';

  const clamp = useCallback((nextValue: number) => {
    return Math.min(max, Math.max(min, nextValue));
  }, [max, min]);

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  const handlePointerDown = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || dragRef.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      start: vertical ? event.clientX : event.clientY,
      value,
      pointerId: event.pointerId,
    };
  }, [value, vertical]);

  const handlePointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    const position = vertical ? event.clientX : event.clientY;
    const delta = (position - dragRef.current.start) * (reverse ? -1 : 1);
    const step = mobilePercent ? delta * 100 / Math.max(1, window.innerHeight) : delta;
    pendingValueRef.current = clamp(dragRef.current.value + step);
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      if (pendingValueRef.current !== null) {
        onChange(pendingValueRef.current);
      }
    });
  }, [clamp, onChange, reverse, vertical, mobilePercent]);

  const handlePointerUp = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      if (pendingValueRef.current !== null) onChange(pendingValueRef.current);
    }
    pendingValueRef.current = null;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, [onChange]);

  const handleKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const step = mobilePercent ? 5 : event.shiftKey ? 24 : 8;
    let direction = 0;
    if (vertical && event.key === 'ArrowLeft') direction = -1;
    if (vertical && event.key === 'ArrowRight') direction = 1;
    if (!vertical && event.key === 'ArrowUp') direction = 1;
    if (!vertical && event.key === 'ArrowDown') direction = -1;
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    onChange(clamp(value + direction * step));
  }, [clamp, onChange, value, vertical, mobilePercent]);

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      aria-valuetext={mobilePercent ? Math.round(value) + '%' : undefined}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={[
        'group relative z-40 shrink-0 touch-none outline-none',
        mobilePercent ? 'flex-1 h-full cursor-row-resize' : vertical ? 'w-1 cursor-col-resize' : 'h-1 cursor-row-resize',
      ].join(' ')}
    >
      <span className={[
        'absolute group-hover:bg-accent/70 group-focus-visible:bg-signal transition-colors',
        mobilePercent ? 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-ink-muted w-14 h-1 rounded-full'
          : vertical ? 'inset-y-0 -left-0.5 w-1.5' : 'inset-x-0 -top-0.5 h-1.5',
      ].join(' ')} />
    </div>
  );
}
