import { useEffect, useState } from 'react';

export type ToastType = 'info' | 'success' | 'error' | 'warning';

export interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

export interface ToastActions {
  readonly addToast: (message: string, type?: ToastType, duration?: number) => number;
  readonly removeToast: (id: number) => void;
  readonly success: (message: string, duration?: number) => number;
  readonly error: (message: string, duration?: number) => number;
  readonly info: (message: string, duration?: number) => number;
  readonly warning: (message: string, duration?: number) => number;
}

let toasts: ToastItem[] = [];
const listeners = new Set<(next: ToastItem[]) => void>();

function emit(): void {
  listeners.forEach((fn) => fn(toasts));
}

function addToast(message: string, type: ToastType = 'info', duration = 3000): number {
  const id = Date.now() + Math.random();
  toasts = [...toasts, { id, message, type }];
  emit();
  if (duration > 0) {
    setTimeout(() => {
      toasts = toasts.filter((t) => t.id !== id);
      emit();
    }, duration);
  }
  return id;
}

function removeToast(id: number): void {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

const TOAST_ACTIONS: ToastActions = Object.freeze({
  addToast,
  removeToast,
  success: (message: string, duration?: number) => addToast(message, 'success', duration),
  error: (message: string, duration?: number) => addToast(message, 'error', duration || 5000),
  info: (message: string, duration?: number) => addToast(message, 'info', duration),
  warning: (message: string, duration?: number) => addToast(message, 'warning', duration || 4000),
});

export function useToastList(): { toasts: ToastItem[]; removeToast: (id: number) => void } {
  const [list, setList] = useState<ToastItem[]>(toasts);

  useEffect(() => {
    const onChange = (next: ToastItem[]) => setList(next);
    listeners.add(onChange);
    setList(toasts);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  return { toasts: list, removeToast };
}

// Callers that only dispatch notifications do not subscribe to toast list updates.
export default function useToast(): ToastActions {
  return TOAST_ACTIONS;
}
