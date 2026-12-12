import { useEffect, useState } from 'react';

let toasts = [];
const listeners = new Set();

function emit() {
  listeners.forEach((fn) => fn(toasts));
}

function addToast(message, type = 'info', duration = 3000) {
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

function removeToast(id) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

const TOAST_ACTIONS = Object.freeze({
  addToast,
  removeToast,
  success: (message, duration) => addToast(message, 'success', duration),
  error: (message, duration) => addToast(message, 'error', duration || 5000),
  info: (message, duration) => addToast(message, 'info', duration),
  warning: (message, duration) => addToast(message, 'warning', duration || 4000),
});

export function useToastList() {
  const [list, setList] = useState(toasts);

  useEffect(() => {
    const onChange = (next) => setList(next);
    listeners.add(onChange);
    setList(toasts);
    return () => listeners.delete(onChange);
  }, []);

  return { toasts: list, removeToast };
}

// Callers that only dispatch notifications do not subscribe to toast list updates.
export default function useToast() {
  return TOAST_ACTIONS;
}
