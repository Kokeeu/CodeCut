function getRangePercent(value, min, max) {
  const low = Number(min);
  const high = Number(max);
  const current = Number(value);
  if (!Number.isFinite(low) || !Number.isFinite(high) || !Number.isFinite(current) || high <= low) return 0;
  return Math.min(100, Math.max(0, ((current - low) / (high - low)) * 100));
}

export default function RangeSlider({ value, min = 0, max = 100, style, ...props }) {
  const percent = getRangePercent(value, min, max);
  return (
    <input
      {...props}
      type="range"
      min={min}
      max={max}
      value={value}
      style={{ ...style, '--range-pct': `${percent}%` }}
    />
  );
}
