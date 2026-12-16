import type { CSSProperties, InputHTMLAttributes } from 'react';

export interface RangeSliderProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {}

type RangeSliderStyle = CSSProperties & { '--range-pct'?: string };

function getRangePercent(value: unknown, min: number | string, max: number | string): number {
  const low = Number(min);
  const high = Number(max);
  const current = Number(value);
  if (!Number.isFinite(low) || !Number.isFinite(high) || !Number.isFinite(current) || high <= low) return 0;
  return Math.min(100, Math.max(0, ((current - low) / (high - low)) * 100));
}

export default function RangeSlider({ value, min = 0, max = 100, style, ...props }: RangeSliderProps) {
  const percent = getRangePercent(value, min, max);
  const mergedStyle: RangeSliderStyle = { ...style, '--range-pct': `${percent}%` };
  return (
    <input
      {...props}
      type="range"
      min={min}
      max={max}
      value={value}
      style={mergedStyle}
    />
  );
}
