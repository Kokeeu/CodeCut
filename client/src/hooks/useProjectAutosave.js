import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const STORAGE_KEY = 'codecut-autosave';
const DEBOUNCE_MS = 2000;

export default function useProjectAutosave({ files, clips, transitions, meta }) {
  const [hasSavedData, setHasSavedData] = useState(false);
  const [status, setStatus] = useState('idle');
  const timerRef = useRef(null);
  const idleTimerRef = useRef(null);
  const lastSavedRef = useRef(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const data = JSON.parse(saved);
        if (data && data.clips && data.clips.length > 0) {
          setHasSavedData(true);
        }
      }
    } catch {
      // ignore
    }
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (clips.length === 0) return;

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      try {
        const payload = {
          files: (files || []).map((f) => ({
            id: f.id,
            name: f.name,
            duration: f.duration,
            waveform: f.waveform,
            filmstripBase64: f.filmstripBase64 || null,
          })),
          clips,
          transitions,
          meta,
        };
        const serializedPayload = JSON.stringify(payload);
        if (serializedPayload !== lastSavedRef.current) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...payload, savedAt: Date.now() }));
          lastSavedRef.current = serializedPayload;
          setStatus('saved');
          if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
          idleTimerRef.current = setTimeout(() => {
            setStatus('idle');
            idleTimerRef.current = null;
          }, 1500);
        }
      } catch {
        setStatus('error');
      }
    }, DEBOUNCE_MS);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [files, clips, transitions, meta]);

  const restore = useCallback(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return null;
      return JSON.parse(saved);
    } catch {
      return null;
    }
  }, []);

  const dismiss = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setHasSavedData(false);
    lastSavedRef.current = null;
  }, []);

  return useMemo(() => ({
    hasSavedData,
    status,
    restore,
    dismiss,
  }), [hasSavedData, status, restore, dismiss]);
}
