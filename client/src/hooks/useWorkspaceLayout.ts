import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  WORKSPACE_LAYOUT_DEFAULTS,
  WORKSPACE_LAYOUT_STORAGE_KEY,
  clampLayoutValue,
  sanitizeWorkspaceLayout,
  type WorkspaceLayout,
  type WorkspaceLayoutDimension,
} from '../lib/workspaceLayout.ts';
import { hydrateOrMigrateJsonPref, writeAppPref } from '../lib/prefsStorage.ts';
import { EMPTY_TIMELINE_PREFS, type TimelinePrefs } from '../lib/timelineTools.ts';

type WorkspacePanelKey = 'leftOpen' | 'rightOpen';

let cachedWorkspaceLayout: WorkspaceLayout = { ...WORKSPACE_LAYOUT_DEFAULTS };
let workspaceLayoutHydrated = false;
const workspaceLayoutListeners = new Set<() => void>();

export async function hydrateWorkspaceLayout(): Promise<WorkspaceLayout> {
  const loaded = await hydrateOrMigrateJsonPref<WorkspaceLayout>({
    key: 'workspace-layout',
    legacyStorageKey: WORKSPACE_LAYOUT_STORAGE_KEY,
    parse: (raw) => (raw && typeof raw === 'object' ? sanitizeWorkspaceLayout(raw) : null),
    fallback: { ...WORKSPACE_LAYOUT_DEFAULTS },
  });
  cachedWorkspaceLayout = loaded;
  workspaceLayoutHydrated = true;
  workspaceLayoutListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore
    }
  });
  return { ...cachedWorkspaceLayout };
}

export interface WorkspaceLayoutController extends WorkspaceLayout {
  setLeftWidth: (value: number) => void;
  setRightWidth: (value: number) => void;
  setTimelineHeight: (value: number) => void;
  setMobileTimelinePercent: (value: number) => void;
  updateTimeline: (key: string, update: (previous: TimelinePrefs) => TimelinePrefs) => void;
  setLeftOpen: (open: boolean) => void;
  setRightOpen: (open: boolean) => void;
  toggleLeft: () => void;
  toggleRight: () => void;
  resetLeftWidth: () => void;
  resetRightWidth: () => void;
  resetTimelineHeight: () => void;
}

export default function useWorkspaceLayout(): WorkspaceLayoutController {
  const [layout, setLayout] = useState<WorkspaceLayout>(() => ({ ...cachedWorkspaceLayout }));
  const skipNextWriteRef = useRef(true);

  useEffect(() => {
    const sync = () => {
      skipNextWriteRef.current = true;
      setLayout({ ...cachedWorkspaceLayout });
    };
    workspaceLayoutListeners.add(sync);
    if (!workspaceLayoutHydrated) {
      void hydrateWorkspaceLayout();
    }
    return () => {
      workspaceLayoutListeners.delete(sync);
    };
  }, []);

  useEffect(() => {
    if (skipNextWriteRef.current) {
      skipNextWriteRef.current = false;
      return undefined;
    }
    const normalized = sanitizeWorkspaceLayout(layout);
    cachedWorkspaceLayout = normalized;
    const timer = setTimeout(() => {
      void writeAppPref('workspace-layout', JSON.stringify(normalized)).catch((error) => {
        console.warn('[prefs] No se pudo guardar el layout del workspace:', error);
      });
    }, 120);
    return () => clearTimeout(timer);
  }, [layout]);

  const setDimension = useCallback((key: WorkspaceLayoutDimension, value: number) => {
    setLayout((current) => ({ ...current, [key]: clampLayoutValue(key, value) }));
  }, []);

  const setPanelOpen = useCallback((key: WorkspacePanelKey, open: boolean) => {
    setLayout((current) => ({ ...current, [key]: Boolean(open) }));
  }, []);

  const togglePanel = useCallback((key: WorkspacePanelKey) => {
    setLayout((current) => ({ ...current, [key]: !current[key] }));
  }, []);

  const resetDimension = useCallback((key: WorkspaceLayoutDimension) => {
    setLayout((current) => ({ ...current, [key]: WORKSPACE_LAYOUT_DEFAULTS[key] }));
  }, []);

  const setLeftWidth = useCallback((value: number) => setDimension('leftWidth', value), [setDimension]);
  const setRightWidth = useCallback((value: number) => setDimension('rightWidth', value), [setDimension]);
  const setTimelineHeight = useCallback((value: number) => setDimension('timelineHeight', value), [setDimension]);
  const setMobileTimelinePercent = useCallback((value: number) => setDimension('mobileTimelinePercent', value), [setDimension]);
  const updateTimeline = useCallback((key: string, update: (previous: TimelinePrefs) => TimelinePrefs) => {
    setLayout((current) => ({
      ...current,
      timelines: { ...current.timelines, [key]: update(current.timelines[key] ?? EMPTY_TIMELINE_PREFS) },
    }));
  }, []);
  const setLeftOpen = useCallback((open: boolean) => setPanelOpen('leftOpen', open), [setPanelOpen]);
  const setRightOpen = useCallback((open: boolean) => setPanelOpen('rightOpen', open), [setPanelOpen]);
  const toggleLeft = useCallback(() => togglePanel('leftOpen'), [togglePanel]);
  const toggleRight = useCallback(() => togglePanel('rightOpen'), [togglePanel]);
  const resetLeftWidth = useCallback(() => resetDimension('leftWidth'), [resetDimension]);
  const resetRightWidth = useCallback(() => resetDimension('rightWidth'), [resetDimension]);
  const resetTimelineHeight = useCallback(() => resetDimension('timelineHeight'), [resetDimension]);

  return useMemo(() => ({
    ...layout,
    setLeftWidth,
    setRightWidth,
    setTimelineHeight,
    setMobileTimelinePercent,
    updateTimeline,
    setLeftOpen,
    setRightOpen,
    toggleLeft,
    toggleRight,
    resetLeftWidth,
    resetRightWidth,
    resetTimelineHeight,
  }), [
    layout,
    resetLeftWidth,
    resetRightWidth,
    resetTimelineHeight,
    setLeftOpen,
    setLeftWidth,
    setRightOpen,
    setRightWidth,
    setTimelineHeight,
    setMobileTimelinePercent,
    updateTimeline,
    toggleLeft,
    toggleRight,
  ]);
}
