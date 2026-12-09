import { useRef, useCallback, useEffect } from 'react';

export default function useDebouncedCallback(callback, delay) {
  const timeoutRef = useRef(null);
  const callbackRef = useRef(callback);
  const pendingArgsRef = useRef(null);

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

  const debouncedCallback = useCallback((...args) => {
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

  debouncedCallback.flush = flush;
  debouncedCallback.cancel = cancel;
  return debouncedCallback;
}
