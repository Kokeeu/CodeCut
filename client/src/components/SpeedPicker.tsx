import { SPEED_OPTIONS, SPEED_LABELS, type SpeedValue } from '../lib/speed.ts';

export interface SpeedPickerProps {
  speed: number;
  onChange: (speed: SpeedValue) => void;
}

export default function SpeedPicker({ speed, onChange }: SpeedPickerProps) {
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {SPEED_OPTIONS.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => onChange(s)}
          aria-pressed={speed === s}
          className={[
            'h-7 rounded-lg border text-[10px] font-mono font-semibold transition-colors focus-ring',
            speed === s
              ? 'bg-accent/15 border-accent/35 text-signal'
              : 'bg-glass-panel border-glass-border text-ink-muted hover:text-ink',
          ].join(' ')}
        >
          {SPEED_LABELS[s] || `${s}x`}
        </button>
      ))}
    </div>
  );
}
