import { SPEED_OPTIONS, SPEED_LABELS } from '../lib/speed.js';

export default function SpeedPicker({ speed, onChange }) {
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
              : 'bg-glass-panel border-glass-border text-neutral-400 hover:text-neutral-200',
          ].join(' ')}
        >
          {SPEED_LABELS[s] || `${s}x`}
        </button>
      ))}
    </div>
  );
}
