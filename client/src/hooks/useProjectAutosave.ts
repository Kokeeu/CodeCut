import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { backend } from '../lib/backend/index.ts';
import type { MediaFileMeta, ProjectStorageKind } from '../lib/backend/adapter.ts';
import type { ExportConfig } from '../lib/exportSettings.ts';
import type { AudioTrackClip } from '../lib/audioTracks.ts';
import type { ProjectClip, ProjectMeta } from '../lib/projectDocument.ts';
import type { TransitionSpec } from '../lib/transitions.ts';

const DEBOUNCE_MS = 2000;

export type AutosaveStatus = 'idle' | 'saved' | 'error';

export interface AutosaveFileEntry {
  id: string;
  name: string;
  duration: number;
  mediaType?: 'video' | 'audio';
  hasAudio?: boolean;
  sourcePath?: string | null;
  sourceUri?: string | null;
  mediaFingerprint?: MediaFileMeta['mediaFingerprint'] | null;
}

export interface AutosavePayload {
  projectId?: string;
  name?: string;
  createdAt?: number;
  updatedAt?: number;
  storageKind?: ProjectStorageKind;
  filePath?: string | null;
  exportConfig?: Partial<ExportConfig>;
  files: AutosaveFileEntry[];
  clips: ProjectClip[];
  audioTrack?: AudioTrackClip[];
  transitions: TransitionSpec[];
  meta: ProjectMeta;
  savedAt?: number;
}

export interface UseProjectAutosaveInput {
  projectId: string;
  projectName?: string;
  createdAt?: number;
  storageKind?: ProjectStorageKind;
  currentProjectPath?: string | null;
  isDirty?: boolean;
  exportConfig?: ExportConfig;
  files: AutosaveFileEntry[];
  clips: ProjectClip[];
  audioTrack?: AudioTrackClip[];
  transitions: TransitionSpec[];
  meta: ProjectMeta;
}

export interface ProjectAutosaveController {
  hasSavedData: boolean;
  status: AutosaveStatus;
  restore: () => Promise<AutosavePayload | null>;
  dismiss: () => void;
  markClean: (projectIdToClear?: string) => void;
}

function hasClips(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const clips = (data as { clips?: unknown }).clips;
  return Array.isArray(clips) && clips.length > 0;
}

export default function useProjectAutosave({
  projectId,
  projectName,
  createdAt,
  storageKind = 'library',
  currentProjectPath = null,
  isDirty = true,
  exportConfig,
  files,
  clips,
  audioTrack = [],
  transitions,
  meta,
}: UseProjectAutosaveInput): ProjectAutosaveController {
  const [hasSavedData, setHasSavedData] = useState(false);
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const saved = await backend.project.loadAutosave();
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
    lastSavedRef.current = null;
  }, [projectId]);

  useEffect(() => {
    if (clips.length === 0 || !isDirty) return undefined;

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      const payload: AutosavePayload = {
        projectId,
        ...(projectName ? { name: projectName } : {}),
        ...(createdAt ? { createdAt } : {}),
        storageKind,
        ...(currentProjectPath ? { filePath: currentProjectPath } : {}),
        ...(exportConfig ? { exportConfig } : {}),
        files: (files || []).map((f) => ({
          id: f.id,
          name: f.name,
          duration: f.duration,
          ...(f.mediaType ? { mediaType: f.mediaType } : {}),
          ...(f.hasAudio === false ? { hasAudio: false } : {}),
          ...(f.sourcePath ? { sourcePath: f.sourcePath } : {}),
          ...(f.sourceUri ? { sourceUri: f.sourceUri } : {}),
          ...(f.mediaFingerprint ? { mediaFingerprint: f.mediaFingerprint } : {}),
        })),
        clips,
        ...(audioTrack.length > 0 ? { audioTrack } : {}),
        transitions,
        meta,
      };
      const serializedPayload = JSON.stringify(payload);
      if (serializedPayload === lastSavedRef.current) return;
      const now = Date.now();
      const withStamp = JSON.stringify({ ...payload, updatedAt: now, savedAt: now });
      const markSaved = () => {
        lastSavedRef.current = serializedPayload;
        setStatus('saved');
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        idleTimerRef.current = setTimeout(() => {
          setStatus('idle');
          idleTimerRef.current = null;
        }, 1500);
      };
      Promise.all([
        backend.project.saveProjectAutosave(projectId, withStamp),
        backend.project.saveAutosave(withStamp),
      ])
        .then(markSaved)
        .catch(() => setStatus('error'));
    }, DEBOUNCE_MS);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [
    projectId,
    projectName,
    createdAt,
    storageKind,
    currentProjectPath,
    isDirty,
    exportConfig,
    files,
    clips,
    transitions,
    meta,
  ]);

  const restore = useCallback(async (): Promise<AutosavePayload | null> => {
    try {
      const saved = await backend.project.loadAutosave();
      return saved ? (JSON.parse(saved) as AutosavePayload) : null;
    } catch {
      return null;
    }
  }, []);

  const markClean = useCallback((projectIdToClear?: string) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const targetId = projectIdToClear || projectId;
    if (targetId) {
      void backend.project.clearProjectAutosave(targetId).catch(() => {});
    }
    void backend.project.clearAutosave().catch(() => {});
    setHasSavedData(false);
    lastSavedRef.current = null;
  }, [projectId]);

  const dismiss = useCallback(() => {
    markClean(projectId);
  }, [markClean, projectId]);

  return useMemo(() => ({
    hasSavedData,
    status,
    restore,
    dismiss,
    markClean,
  }), [hasSavedData, status, restore, dismiss, markClean]);
}
