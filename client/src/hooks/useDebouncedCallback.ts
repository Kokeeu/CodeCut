import { useRef, useCallback, useEffect } from 'react';

export interface DebouncedCallback<Args extends unknown[]> {
  (...args: Args): void;
  flush: () => void;
  cancel: () => void;
}

export default function useDebouncedCallback<Args extends unknown[]>(
  callback: (...args: Args) => void,
  delay: number,
): DebouncedCallback<Args> {
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callbackRef = useRef(callback);
  const pendingArgsRef = useRef<Args | null>(null);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  const cancel = useCallback(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    pendingArgsRef.current = null;
  }, []);

  const flush = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    if (!pendingArgsRef.current) return;
    const args = pendingArgsRef.current;
    pendingArgsRef.current = null;
    callbackRef.current(...args);
  }, []);

  const debouncedFn = useCallback((...args: Args) => {
    pendingArgsRef.current = args;
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
    timeoutRef.current = setTimeout(() => {
      timeoutRef.current = null;
      const pending = pendingArgsRef.current;
      pendingArgsRef.current = null;
      if (pending) callbackRef.current(...pending);
    }, delay);
  }, [delay]);

  useEffect(() => () => {
    if (pendingArgsRef.current) {
      const pending = pendingArgsRef.current;
      pendingArgsRef.current = null;
      callbackRef.current(...pending);
    }
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
  }, []);

  const debouncedCallback = debouncedFn as DebouncedCallback<Args>;
  debouncedCallback.flush = flush;
  debouncedCallback.cancel = cancel;
  return debouncedCallback;
}
