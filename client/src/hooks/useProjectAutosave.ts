import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { backend } from '../lib/backend/index.ts';
import { packProjectImages, unpackProjectImages } from '../lib/projectImages.ts';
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
  imageAssets?: string[];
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
  lastSavedAt?: number | null;
  exportConfig?: ExportConfig;
  files: AutosaveFileEntry[];
  clips: ProjectClip[];
  audioTrack?: AudioTrackClip[];
  transitions: TransitionSpec[];
  meta: ProjectMeta;
}

export interface ProjectAutosaveController {
  recovery: AutosavePayload | null;
  status: AutosaveStatus;
  dismiss: () => void;
  markClean: () => Promise<void>;
}

function parseBackup(raw: string | null): AutosavePayload | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as AutosavePayload;
    if (!Array.isArray(data?.clips) || !data.clips.length || !Array.isArray(data.files)) return null;
    return unpackProjectImages(data);
  } catch {
    return null;
  }
}

export default function useProjectAutosave({
  projectId,
  projectName,
  createdAt,
  storageKind = 'library',
  currentProjectPath = null,
  isDirty = true,
  lastSavedAt = null,
  exportConfig,
  files,
  clips,
  audioTrack,
  transitions,
  meta,
}: UseProjectAutosaveInput): ProjectAutosaveController {
  const [recovery, setRecovery] = useState<AutosavePayload | null>(null);
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingWrites = useRef(Promise.resolve());
  const hasClips = clips.length > 0;

  useEffect(() => {
    setRecovery(null);
    if (isDirty || (hasClips && lastSavedAt === null)) return;
    let cancelled = false;
    (async () => {
      await pendingWrites.current;
      if (cancelled) return;
      const saved = hasClips
        ? await backend.project.loadProjectAutosave(projectId)
        : await backend.project.loadAutosave();
      if (cancelled) return;
      const data = parseBackup(saved);
      if (!data) return;
      if (hasClips) {
        if (data.projectId !== projectId || (data.savedAt ?? 0) <= (lastSavedAt ?? 0)) return;
        if ((data.storageKind ?? 'library') !== storageKind) return;
        if ((data.filePath ?? null) !== currentProjectPath) return;
      }
      setRecovery(data);
    })().catch(() => { if (!cancelled) setStatus('error'); });
    return () => { cancelled = true; };
  }, [projectId, hasClips, lastSavedAt, isDirty, storageKind, currentProjectPath]);

  useEffect(() => {
    setStatus('idle');
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [projectId]);

  useEffect(() => {
    if (clips.length === 0 || !isDirty) return undefined;

    let cancelled = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      const payload = packProjectImages<AutosavePayload>({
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
        ...(audioTrack?.length ? { audioTrack } : {}),
        transitions,
        meta,
      });
      const now = Date.now();
      const markSaved = () => {
        setStatus('saved');
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        idleTimerRef.current = setTimeout(() => {
          setStatus('idle');
          idleTimerRef.current = null;
        }, 1500);
      };
      pendingWrites.current = pendingWrites.current.then(async () => {
        if (cancelled) return;
        const withStamp = JSON.stringify({ ...payload, updatedAt: now, savedAt: now });
        const results = await Promise.allSettled([
          backend.project.saveProjectAutosave(projectId, withStamp),
          backend.project.saveAutosave(withStamp),
        ]);
        if (cancelled) return;
        if (results.some((result) => result.status === 'rejected')) setStatus('error');
        else markSaved();
      }).catch(() => { if (!cancelled) setStatus('error'); });
    }, DEBOUNCE_MS);

    return () => {
      cancelled = true;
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
    audioTrack,
    transitions,
    meta,
  ]);

  const clearBackup = useCallback((target: Pick<AutosavePayload, 'projectId' | 'savedAt' | 'storageKind' | 'filePath'>) => {
    const id = target.projectId;
    const matches = (backup: AutosavePayload | null) => backup && backup.projectId === id
      && (backup.storageKind ?? 'library') === (target.storageKind ?? 'library')
      && (backup.filePath ?? null) === (target.filePath ?? null)
      && (target.savedAt === undefined || backup.savedAt === target.savedAt);
    pendingWrites.current = pendingWrites.current.then(async () => {
      const global = parseBackup(await backend.project.loadAutosave());
      if (matches(global)) await backend.project.clearAutosave();
      if (id && matches(parseBackup(await backend.project.loadProjectAutosave(id)))) {
        await backend.project.clearProjectAutosave(id);
      }
    }).catch(() => setStatus('error'));
    return pendingWrites.current;
  }, []);

  const markClean = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRecovery((current) => current?.projectId === projectId ? null : current);
    return clearBackup({ projectId, storageKind, filePath: currentProjectPath });
  }, [projectId, storageKind, currentProjectPath, clearBackup]);

  const dismiss = useCallback(() => {
    if (!recovery) return;
    setRecovery(null);
    void clearBackup(recovery);
  }, [recovery, clearBackup]);

  return useMemo(() => ({
    recovery,
    status,
    dismiss,
    markClean,
  }), [recovery, status, dismiss, markClean]);
}
