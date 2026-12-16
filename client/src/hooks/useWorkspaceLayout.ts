import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  WORKSPACE_LAYOUT_DEFAULTS,
  clampLayoutValue,
  readWorkspaceLayout,
  writeWorkspaceLayout,
  type WorkspaceLayout,
  type WorkspaceLayoutDimension,
} from '../lib/workspaceLayout.ts';

type WorkspacePanelKey = 'leftOpen' | 'rightOpen';

export interface WorkspaceLayoutController extends WorkspaceLayout {
  setLeftWidth: (value: number) => void;
  setRightWidth: (value: number) => void;
  setTimelineHeight: (value: number) => void;
  setLeftOpen: (open: boolean) => void;
  setRightOpen: (open: boolean) => void;
  toggleLeft: () => void;
  toggleRight: () => void;
  resetLeftWidth: () => void;
  resetRightWidth: () => void;
  resetTimelineHeight: () => void;
}

export default function useWorkspaceLayout(): WorkspaceLayoutController {
  const [layout, setLayout] = useState<WorkspaceLayout>(() => (
    readWorkspaceLayout(typeof window === 'undefined' ? null : window.localStorage)
  ));

  useEffect(() => {
    const timer = setTimeout(() => {
      writeWorkspaceLayout(window.localStorage, layout);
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
    toggleLeft,
    toggleRight,
  ]);
}
