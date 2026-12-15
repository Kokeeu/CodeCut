import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { backend } from '../lib/backend/index.ts';

const STORAGE_KEY = 'codecut-autosave';
const DEBOUNCE_MS = 2000;

function hasClips(data) {
  return Boolean(data && data.clips && data.clips.length > 0);
}

export default function useProjectAutosave({ files, clips, transitions, meta }) {
  const [hasSavedData, setHasSavedData] = useState(false);
  const [status, setStatus] = useState('idle');
  const timerRef = useRef(null);
  const idleTimerRef = useRef(null);
  const lastSavedRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (backend.project?.loadAutosave) {
        try {
          const saved = await backend.project.loadAutosave();
          if (!cancelled && saved && hasClips(JSON.parse(saved))) setHasSavedData(true);
          return;
        } catch {
          // ignore
        }
      }
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (!cancelled && saved && hasClips(JSON.parse(saved))) setHasSavedData(true);
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (clips.length === 0) return;

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      const payload = {
        files: (files || []).map((f) => ({
          id: f.id,
          name: f.name,
          duration: f.duration,
          waveform: f.waveform,
          filmstripBase64: f.filmstripBase64 || null,
          ...(f.sourcePath ? { sourcePath: f.sourcePath } : {}),
          ...(f.sourceUri ? { sourceUri: f.sourceUri } : {}),
          ...(f.mediaFingerprint ? { mediaFingerprint: f.mediaFingerprint } : {}),
        })),
        clips,
        transitions,
        meta,
      };
      const serializedPayload = JSON.stringify(payload);
      if (serializedPayload === lastSavedRef.current) return;
      const withStamp = JSON.stringify({ ...payload, savedAt: Date.now() });
      const markSaved = () => {
        lastSavedRef.current = serializedPayload;
        setStatus('saved');
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        idleTimerRef.current = setTimeout(() => {
          setStatus('idle');
          idleTimerRef.current = null;
        }, 1500);
      };
      if (backend.project?.saveAutosave) {
        backend.project.saveAutosave(withStamp).then(markSaved).catch(() => setStatus('error'));
        return;
      }
      try {
        localStorage.setItem(STORAGE_KEY, withStamp);
        markSaved();
      } catch {
        setStatus('error');
      }
    }, DEBOUNCE_MS);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [files, clips, transitions, meta]);

  const restore = useCallback(async () => {
    if (backend.project?.loadAutosave) {
      try {
        const saved = await backend.project.loadAutosave();
        return saved ? JSON.parse(saved) : null;
      } catch {
        return null;
      }
    }
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return null;
      return JSON.parse(saved);
    } catch {
      return null;
    }
  }, []);

  const dismiss = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (backend.project?.clearAutosave) {
      void backend.project.clearAutosave().catch(() => {});
    }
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
