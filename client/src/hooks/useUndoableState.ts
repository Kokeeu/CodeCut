import { useCallback, useMemo, useRef, useState } from 'react';

const BATCH_WINDOW_MS = 500;
const MAX_HISTORY = 80;

export type StateUpdater<T> = T | ((prev: T) => T);

interface UndoableStore<T> {
  present: T;
  past: T[];
  future: T[];
}

export interface UndoableControls<T> {
  undo: () => void;
  redo: () => void;
  reset: (next: StateUpdater<T>) => void;
  canUndo: boolean;
  canRedo: boolean;
}

function isUpdaterFn<T>(value: StateUpdater<T>): value is (prev: T) => T {
  return typeof value === 'function';
}

export default function useUndoableState<T>(
  initialValue: T,
): [T, (updater: StateUpdater<T>, tag?: string | null) => void, UndoableControls<T>] {
  const [store, setStore] = useState<UndoableStore<T>>({
    present: initialValue,
    past: [],
    future: [],
  });
  const lastTagRef = useRef<string | null>(null);
  const lastTimeRef = useRef(0);

  const set = useCallback((updater: StateUpdater<T>, tag?: string | null) => {
    const now = Date.now();
    const shouldBatch = Boolean(tag && tag === lastTagRef.current && (now - lastTimeRef.current) < BATCH_WINDOW_MS);
    lastTagRef.current = tag || null;
    lastTimeRef.current = now;

    setStore((s) => {
      const next = isUpdaterFn(updater) ? updater(s.present) : updater;
      if (Object.is(next, s.present)) return s;
      if (shouldBatch) {
        return { present: next, past: s.past, future: [] };
      }
      return { present: next, past: [...s.past, s.present].slice(-MAX_HISTORY), future: [] };
    });
  }, []);

  const undo = useCallback(() => {
    setStore((s) => {
      if (s.past.length === 0) return s;
      const previous = s.past[s.past.length - 1];
      lastTagRef.current = null;
      return {
        present: previous,
        past: s.past.slice(0, -1),
        future: [s.present, ...s.future].slice(0, MAX_HISTORY),
      };
    });
  }, []);

  const redo = useCallback(() => {
    setStore((s) => {
      if (s.future.length === 0) return s;
      const next = s.future[0];
      lastTagRef.current = null;
      return {
        present: next,
        past: [...s.past, s.present].slice(-MAX_HISTORY),
        future: s.future.slice(1),
      };
    });
  }, []);

  const reset = useCallback((next: StateUpdater<T>) => {
    lastTagRef.current = null;
    lastTimeRef.current = 0;
    setStore((s) => ({
      present: isUpdaterFn(next) ? next(s.present) : next,
      past: [],
      future: [],
    }));
  }, []);

  const canUndo = store.past.length > 0;
  const canRedo = store.future.length > 0;

  const controls = useMemo<UndoableControls<T>>(() => ({
    undo,
    redo,
    reset,
    canUndo,
    canRedo,
  }), [undo, redo, reset, canUndo, canRedo]);

  return [store.present, set, controls];
}
