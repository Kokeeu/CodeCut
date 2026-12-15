import { useRef, useCallback, useEffect } from 'react';

export interface ThrottledCallback<Args extends unknown[]> {
  (...args: Args): void;
  cancel: () => void;
}

export default function useThrottledCallback<Args extends unknown[]>(
  callback: (...args: Args) => void,
  delay: number,
): ThrottledCallback<Args> {
  const lastCallRef = useRef(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  const cancel = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const throttledFn = useCallback((...args: Args) => {
    const now = Date.now();
    const timeSinceLastCall = now - lastCallRef.current;

    if (timeSinceLastCall >= delay) {
      lastCallRef.current = now;
      callbackRef.current(...args);
    } else {
      cancel();
      timeoutRef.current = setTimeout(() => {
        timeoutRef.current = null;
        lastCallRef.current = Date.now();
        callbackRef.current(...args);
      }, delay - timeSinceLastCall);
    }
  }, [delay, cancel]);

  const throttledCallback = throttledFn as ThrottledCallback<Args>;
  throttledCallback.cancel = cancel;

  useEffect(() => cancel, [cancel]);

  return throttledCallback;
}
