import { memo, useEffect, useRef } from 'react';

interface ShortcutEntry {
  keys: string[];
  action: string;
}

interface ShortcutCategory {
  category: string;
  shortcuts: ShortcutEntry[];
}

export interface ShortcutOverlayProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUTS: ShortcutCategory[] = [
  { category: 'Reproducción', shortcuts: [
    { keys: ['Espacio'], action: 'Reproducir / Pausar' },
    { keys: ['J'], action: 'Retroceder más rápido' },
    { keys: ['K'], action: 'Detener reproducción / retroceso' },
    { keys: ['L'], action: 'Reproducir más rápido' },
    { keys: ['←'], action: 'Retroceder 1 fotograma' },
    { keys: ['→'], action: 'Avanzar 1 fotograma' },
    { keys: ['Shift', '← / →'], action: 'Saltar 10 fotogramas' },
    { keys: ['[ / ]'], action: 'Clip anterior / siguiente' },
  ]},
  { category: 'Edición', shortcuts: [
    { keys: ['S'], action: 'Dividir en el cabezal' },
    { keys: ['I'], action: 'Marcar inicio del clip' },
    { keys: ['O'], action: 'Marcar fin del clip' },
    { keys: ['Supr'], action: 'Eliminar texto o clip activo' },
    { keys: ['Ctrl', 'D'], action: 'Duplicar texto o clip' },
    { keys: ['M'], action: 'Silenciar / activar audio' },
    { keys: ['Ctrl', 'Z'], action: 'Deshacer' },
    { keys: ['Ctrl', 'Y'], action: 'Rehacer' },
    { keys: ['Ctrl', 'Shift', 'Z'], action: 'Rehacer' },
  ]},
  { category: 'Lienzo y texto', shortcuts: [
    { keys: ['Doble clic'], action: 'Editar texto en el lienzo' },
    { keys: ['Alt', 'Arrastrar'], action: 'Mover texto sin imán' },
    { keys: ['Rueda'], action: 'Escalar video en el lienzo' },
    { keys: ['← ↑ → ↓'], action: 'Mover texto 2 px' },
    { keys: ['Shift', '← ↑ → ↓'], action: 'Mover texto 20 px' },
    { keys: ['Supr'], action: 'Eliminar el texto' },
  ]},
  { category: 'Navegación', shortcuts: [
    { keys: ['Ctrl', 'S'], action: 'Guardar proyecto' },
    { keys: ['Ctrl', 'Shift', 'S'], action: 'Guardar como .siwocut…' },
    { keys: ['Alt / ⌥', 'Rueda ↑'], action: 'Ampliar línea de tiempo' },
    { keys: ['Alt / ⌥', 'Rueda ↓'], action: 'Reducir línea de tiempo' },
    { keys: ['Doble clic'], action: 'Restaurar tamaño de separador' },
    { keys: ['?'], action: 'Mostrar esta ayuda' },
    { keys: ['Esc'], action: 'Cerrar diálogos' },
  ]},
];

function KbdGroup({ keys }: { keys: string[] }) {
  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      {keys.map((k, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          <kbd className="kbd">{k}</kbd>
          {i < keys.length - 1 && <span className="text-ink-subtle text-[10px]">+</span>}
        </span>
      ))}
    </span>
  );
}

const ShortcutOverlay = memo(function ShortcutOverlay({ isOpen, onClose }: ShortcutOverlayProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div data-modal-open="true" className="fixed inset-0 z-[220] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-dialog-title"
        tabIndex={-1}
        className="relative glass-floating rounded-2xl p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto scrollbar-thin mx-4 outline-none animate-scale-in shadow-panel-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 id="shortcuts-dialog-title" className="text-base font-bold text-ink">Atajos de teclado</h2>
            <p className="text-[11px] text-ink-muted mt-0.5">Pulsa <kbd className="kbd">?</kbd> en cualquier momento para verlos</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg text-ink-muted hover:text-ink hover:bg-white/5 transition-all duration-150 focus-ring inline-flex items-center justify-center"
            aria-label="Cerrar"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {SHORTCUTS.map((category) => (
            <div key={category.category}>
              <h3 className="text-[10px] font-semibold text-gradient-accent uppercase tracking-wider mb-2.5">
                {category.category}
              </h3>
              <div className="flex flex-col gap-1">
                {category.shortcuts.map((shortcut, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.03] transition-colors"
                  >
                    <span className="text-[11px] text-ink">{shortcut.action}</span>
                    <KbdGroup keys={shortcut.keys} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

export default ShortcutOverlay;
