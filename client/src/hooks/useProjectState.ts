import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type SetStateAction } from 'react';
import useUndoableState, { type StateUpdater } from './useUndoableState.ts';
import {
  DEFAULT_AUDIO,
  DEFAULT_META,
  DEFAULT_PIP,
  DEFAULT_TEXT_STYLE,
  DEFAULT_TRANSFORM,
  PROJECT_VERSION,
  TEMPLATES,
  makeDefaultParticipants,
  makeClip,
  nextId,
  type AudioSpec,
  type PipSpec,
  type TemplateDef,
  type TextAnimationSpec,
  type TransformSpec,
} from '../lib/projectDefaults.ts';
import { normalizeCrop } from '../lib/crop.ts';
import {
  DEFAULT_BACKGROUND,
  hasClipColorAdjustment,
  normalizeClipColor,
  resolveProjectBackground,
  type ClipColor,
} from '../lib/colorAdjustments.ts';
import { DEFAULT_THEME_ID, resolveTemplateWithTheme } from '../lib/templateThemes.ts';
import { findCustomTemplateById } from '../lib/customTemplates.ts';
import { applyClipTemplate, sliceClipTexts } from '../lib/clipTemplates.ts';
import { estimateTextBoxHeight } from '../lib/textBadgeOverlay.ts';
import {
  copyCollaborativeStyle,
  getCollaborativeFields,
  parseSongFilename,
  type CollaborativeRatingState,
  type CollaborativeUpdatePatch,
} from '../lib/collaborativeProject.ts';
import { collectClipData, isPlaceholderDataText } from '../lib/templateData.ts';
import {
  createEmptyDocument,
  normalizeTransitions,
  reduceProjectDocument,
  type ProjectAction,
  type ProjectClip,
  type ProjectDocument,
  type ProjectMeta,
  type ProjectText,
} from '../lib/projectDocument.ts';
import { MAX_MEDIA_FILES, isAudioFileName, probeMediaUrl } from '../lib/mediaImport.ts';
import {
  DEFAULT_DUCKING_AMOUNT,
  MAX_AUDIO_TRACK_CLIPS,
  normalizeAudioTrack,
  type AudioTrackClip,
} from '../lib/audioTracks.ts';
import {
  DEFAULT_IMAGE_LAYER_STYLE,
  fitImageDimensions,
  normalizeImageLayers,
  sliceClipImageLayers,
  type ClipImageLayer,
} from '../lib/imageLayers.ts';
import { measureImageDimensions } from '../lib/imageLayerOverlay.ts';
import { packProjectImages, unpackProjectImages } from '../lib/projectImages.ts';
import type { ExportConfig } from '../lib/exportSettings.ts';
import { invalidateFrameCache, registerTimelineMediaCache } from '../lib/timelineThumbnails.ts';
import { getPlaybackClock, setPlaybackClock } from '../lib/playbackClock.ts';
import { backend } from '../lib/backend/index.ts';
import type {
  MediaCacheKeyInput,
  MediaFileMeta,
  MissingMediaEntry,
  ProjectFilePayload,
  ProjectStorageKind,
  RelinkedMedia,
} from '../lib/backend/adapter.ts';
import type { TransitionSpec } from '../lib/transitions.ts';

export interface ProjectDocumentInfo {
  projectId: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectSessionState {
  currentProjectId: string;
  currentProjectName: string;
  currentProjectPath: string | null;
  storageKind: ProjectStorageKind;
  isDirty: boolean;
  lastSavedAt: number | null;
}

export interface ProjectMediaFile {
  id: string;
  url: string | null;
  name: string;
  duration: number;
  thumbnail: string | null;
  waveform: number[] | null;
  mediaType?: 'video' | 'audio';
  hasAudio?: boolean;
  mediaId?: string;
  sourcePath?: string;
  sourceUri?: string;
  mediaFingerprint?: MediaFileMeta['mediaFingerprint'];
  _pending?: boolean;
}

export interface AddedMediaMeta {
  url: string;
  name?: string;
  duration?: number;
  thumbnail?: string | null;
  waveform?: number[] | null;
  cachedFrames?: Record<string, string>;
  mediaType?: 'video' | 'audio';
  hasAudio?: boolean;
  mediaId?: string;
  sourcePath?: string;
  sourceUri?: string;
  mediaFingerprint?: MediaFileMeta['mediaFingerprint'];
}

export interface ApplyTemplateOptions {
  themeId?: string;
  includeIntro?: boolean;
  includeOutro?: boolean;
}

export interface AddTextPresetInput {
  id?: string;
  label?: string;
  text?: string;
  nativeEvent?: unknown;
  type?: unknown;
  [key: string]: unknown;
}

export interface SavedProjectFileEntry {
  id: string;
  name: string;
  duration?: number;
  mediaType?: 'video' | 'audio';
  hasAudio?: boolean;
  sourcePath?: string;
  sourceUri?: string;
  mediaFingerprint?: MediaFileMeta['mediaFingerprint'];
}

export interface SavedProjectClip {
  fileId?: string;
  fileName?: string;
  sourceStart?: number;
  sourceEnd?: number;
  introEnd?: number;
  templatePhase?: string;
  videoLayout?: string;
  speed?: number;
  transform?: TransformSpec;
  crop?: unknown;
  audio?: AudioSpec;
  color?: ClipColor;
  pip?: (PipSpec & { fileName?: string }) | null;
  imageLayers?: ClipImageLayer[];
  collaborativeRating?: CollaborativeRatingState | null;
  texts?: Array<Record<string, unknown>>;
}

export interface ProjectImageAssetSummary {
  assetId: string;
  name: string;
  src: string;
  naturalWidth?: number;
  naturalHeight?: number;
}

export interface SavedProjectData {
  version?: string;
  imageAssets?: string[];
  projectId?: string;
  name?: string;
  createdAt?: number;
  updatedAt?: number;
  exportConfig?: Partial<ExportConfig>;
  files?: SavedProjectFileEntry[];
  meta?: ProjectMeta;
  clips?: SavedProjectClip[];
  audioTrack?: AudioTrackClip[];
  transitions?: TransitionSpec[];
}

export interface RestoreProjectData {
  projectId?: string;
  name?: string;
  createdAt?: number;
  updatedAt?: number;
  storageKind?: ProjectStorageKind;
  filePath?: string | null;
  exportConfig?: Partial<ExportConfig>;
  files?: Array<SavedProjectFileEntry & { waveform?: number[] | null }>;
  meta?: ProjectMeta;
  clips?: ProjectClip[];
  audioTrack?: AudioTrackClip[];
  transitions?: TransitionSpec[];
}

export interface LoadProjectOptions {
  fileName?: string;
  filePath?: string | null;
  storageKind?: ProjectStorageKind;
  onExportConfigLoaded?: (config: Partial<ExportConfig>) => void;
}

export interface RestoreProjectOptions {
  onExportConfigLoaded?: (config: Partial<ExportConfig>) => void;
}

interface NativeResolveEntry {
  id: string;
  name: string;
  sourcePath?: string;
  sourceUri?: string;
  mediaFingerprint?: MediaFileMeta['mediaFingerprint'];
  duration?: number;
}

interface ResolvedNativeMedia extends MediaFileMeta {
  duration: number;
  thumbnail: string | null;
}

const TEXT_STYLE_KEYS = [
  'x', 'y', 'size', 'font', 'fontWeight', 'color', 'align', 'animation', 'outAnimation',
  'bgEnabled', 'bgColor', 'bgPadding', 'bgPaddingX', 'bgPaddingY', 'bgRadius', 'bgOpacity',
  'bgBorderWidth', 'bgBorderColor', 'bgAccentBar', 'bgAccentColor',
  'badgeStyle', 'badgeSubtitlePosition',
  'strokeEnabled', 'strokeColor', 'strokeWidth',
  'shadowEnabled', 'shadowColor', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY',
  'gradientEnabled', 'gradientColor',
  'rotation', 'uppercase', 'letterSpacing', 'lineHeight', 'maxWidth', 'autoFit',
  'karaokeColor', 'karaokeBgEnabled', 'karaokeBgColor',
] as const;

function createProjectId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return nextId('proj');
}

function createDefaultProjectInfo(name = 'Proyecto sin título'): ProjectDocumentInfo {
  const now = Date.now();
  return {
    projectId: createProjectId(),
    name,
    createdAt: now,
    updatedAt: now,
  };
}

function projectNameFromFileName(fileName?: string): string | null {
  if (!fileName) return null;
  const trimmed = fileName.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\.(siwocut|codecut|json)$/i, '') || trimmed;
}

function mediaCacheKeyForFile(file: {
  name?: string;
  sourcePath?: string;
  sourceUri?: string;
  mediaFingerprint?: { size: number; mtimeMs?: number };
}): MediaCacheKeyInput | null {
  const size = file.mediaFingerprint?.size;
  if (!size || !Number.isFinite(size) || size <= 0) return null;
  return {
    name: file.name,
    sourcePath: file.sourcePath,
    sourceUri: file.sourceUri,
    size,
    mtimeMs: file.mediaFingerprint?.mtimeMs,
  };
}

function pickDefined(source: Record<string, unknown> | null | undefined, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!source || typeof source !== 'object') return out;
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

const DEFAULT_TEXT_STYLE_KEYS = Object.keys(DEFAULT_TEXT_STYLE);

function revokeMediaUrls(file: { url?: string | null } | null | undefined): void {
  if (!file) return;
  if (file.url) {
    invalidateFrameCache(file.url);
    if (file.url.startsWith('blob:')) {
      URL.revokeObjectURL(file.url);
    }
  }
}

function releaseNative(file: { mediaId?: string } | null | undefined): void {
  if (file?.mediaId) {
    void backend.media.releaseNativeMedia(file.mediaId).catch(() => {});
  }
}

async function hydrateRegisteredMedia(
  registered: RelinkedMedia,
  fallback: { name: string; duration: number; thumbnail: string | null },
): Promise<Partial<ProjectMediaFile> & { url: string; mediaId: string; sourcePath: string }> {
  const fingerprint = await backend.media.getNativeFingerprint(registered.mediaId).catch(() => null);
  const cacheKey = fingerprint
    ? {
        name: registered.name || fallback.name,
        sourcePath: registered.sourcePath,
        sourceUri: registered.sourceUri,
        size: fingerprint.size,
        mtimeMs: fingerprint.mtimeMs,
      }
    : null;
  const cached = cacheKey ? await backend.media.getMediaCache(cacheKey).catch(() => null) : null;
  const hasCachedWaveform = Array.isArray(cached?.waveform) && cached.waveform.length > 0;
  const [nativeProbe, waveform, browserProbe] = await Promise.all([
    typeof cached?.duration === 'number' && cached.duration > 0
      ? Promise.resolve<{ duration: number; hasAudio?: boolean; width?: number; height?: number }>({ duration: cached.duration })
      : backend.media.probeNativeMedia(registered.mediaId).catch(() => null),
    hasCachedWaveform
      ? Promise.resolve(cached?.waveform || null)
      : backend.media.extractNativeWaveform(registered.mediaId, 200).catch(() => null),
    cached?.thumbnail || isAudioFileName(registered.name || fallback.name)
      ? Promise.resolve({ duration: cached?.duration || 0, thumbnail: cached?.thumbnail || null, failed: false })
      : probeMediaUrl(registered.url),
  ]);
  const nextDuration = nativeProbe?.duration || browserProbe.duration || fallback.duration || 0;
  const nextThumbnail = browserProbe.thumbnail || cached?.thumbnail || fallback.thumbnail || null;
  const isAudio = isAudioFileName(registered.name || fallback.name)
    || ((nativeProbe?.width ?? 0) === 0 && (nativeProbe?.height ?? 0) === 0 && Boolean(nativeProbe?.hasAudio));
  if (cacheKey) {
    registerTimelineMediaCache(registered.url, cacheKey, cached?.frames);
    if (!cached?.thumbnail || !cached?.waveform || !cached?.duration) {
      void backend.media.putMediaCache(cacheKey, {
        ...(nextDuration > 0 ? { duration: nextDuration } : {}),
        ...(nextThumbnail ? { thumbnail: nextThumbnail } : {}),
        ...(waveform && waveform.length > 0 ? { waveform } : {}),
      });
    }
  }
  return {
    name: registered.name || fallback.name,
    url: registered.url,
    mediaId: registered.mediaId,
    sourcePath: registered.sourcePath,
    ...(registered.sourceUri ? { sourceUri: registered.sourceUri } : {}),
    mediaType: isAudio ? 'audio' : 'video',
    hasAudio: nativeProbe?.hasAudio ?? true,
    duration: nextDuration,
    thumbnail: nextThumbnail,
    waveform: waveform || null,
    mediaFingerprint: fingerprint ?? undefined,
  };
}

function buildLibraryAssetId(participantId: string): string {
  const clean = String(participantId || 'participant').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'participant';
  return `avatar-${clean}.img`;
}

async function offloadCollaborativeAssets(projectId: string, data: SavedProjectData): Promise<SavedProjectData> {
  const participants = data.meta?.collaborativeRanking?.participants;
  if (!Array.isArray(participants) || participants.length === 0) return data;
  let changed = false;
  const nextParticipants = await Promise.all(participants.map(async (participant) => {
    if (typeof participant.image === 'string' && participant.image.startsWith('data:image/')) {
      const assetId = buildLibraryAssetId(participant.id);
      try {
        await backend.project.saveProjectAsset(projectId, assetId, participant.image);
        changed = true;
        return { ...participant, image: `asset:${assetId}` };
      } catch {
        return participant;
      }
    }
    return participant;
  }));
  if (!changed) return data;
  return {
    ...data,
    meta: {
      ...(data.meta || {}),
      collaborativeRanking: {
        ...data.meta?.collaborativeRanking,
        participants: nextParticipants,
      },
    },
  };
}

async function hydrateCollaborativeAssets(projectId: string, data: SavedProjectData): Promise<SavedProjectData> {
  const participants = data.meta?.collaborativeRanking?.participants;
  let nextMeta = data.meta;
  let changedMeta = false;
  if (Array.isArray(participants) && participants.length > 0) {
    const nextParticipants = await Promise.all(participants.map(async (participant) => {
      if (typeof participant.image === 'string' && participant.image.startsWith('asset:')) {
        const assetId = participant.image.slice('asset:'.length);
        try {
          const restored = await backend.project.loadProjectAsset(projectId, assetId);
          changedMeta = true;
          return { ...participant, image: restored || null };
        } catch {
          return { ...participant, image: null };
        }
      }
      return participant;
    }));
    if (changedMeta) {
      nextMeta = {
        ...(data.meta || {}),
        collaborativeRanking: {
          ...data.meta?.collaborativeRanking,
          participants: nextParticipants,
        },
      };
    }
  }

  const assetCache = new Map<string, Promise<string | null>>();
  let changedClips = false;
  const nextClips = await Promise.all((data.clips || []).map(async (clip) => {
    const layers = clip.imageLayers;
    if (!Array.isArray(layers) || layers.length === 0) return clip;
    let clipChanged = false;
    const nextLayers = await Promise.all(layers.map(async (layer) => {
      if (typeof layer.src === 'string' && layer.src.startsWith('asset:')) {
        const fileAssetId = layer.src.slice('asset:'.length);
        let pending = assetCache.get(fileAssetId);
        if (!pending) {
          pending = backend.project.loadProjectAsset(projectId, fileAssetId).catch(() => null);
          assetCache.set(fileAssetId, pending);
        }
        const restored = await pending;
        if (restored) {
          clipChanged = true;
          return { ...layer, src: restored };
        }
      }
      return layer;
    }));
    if (clipChanged) {
      changedClips = true;
      return { ...clip, imageLayers: nextLayers };
    }
    return clip;
  }));

  if (!changedMeta && !changedClips) return data;
  return {
    ...data,
    ...(changedMeta ? { meta: nextMeta } : {}),
    ...(changedClips ? { clips: nextClips } : {}),
  };
}

function buildImageLayerAssetFileId(assetId: string): string {
  const clean = String(assetId || 'image').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'image';
  return `img-${clean}.img`;
}

async function offloadImageLayerAssets(projectId: string, data: SavedProjectData): Promise<SavedProjectData> {
  if (!Array.isArray(data.clips) || data.clips.length === 0) return data;
  const savedRefs = new Map<string, Promise<string | null>>();
  let changed = false;
  const nextClips = await Promise.all(data.clips.map(async (clip) => {
    const layers = clip.imageLayers;
    if (!Array.isArray(layers) || layers.length === 0) return clip;
    let clipChanged = false;
    const nextLayers = await Promise.all(layers.map(async (layer) => {
      if (typeof layer.src === 'string' && layer.src.startsWith('data:image/')) {
        const fileAssetId = buildImageLayerAssetFileId(layer.assetId || layer.id);
        let pending = savedRefs.get(fileAssetId);
        if (!pending) {
          pending = backend.project.saveProjectAsset(projectId, fileAssetId, layer.src)
            .then(() => `asset:${fileAssetId}`, () => null);
          savedRefs.set(fileAssetId, pending);
        }
        const ref = await pending;
        if (!ref) return layer;
        clipChanged = true;
        return { ...layer, src: ref };
      }
      return layer;
    }));
    if (clipChanged) {
      changed = true;
      return { ...clip, imageLayers: nextLayers };
    }
    return clip;
  }));
  return changed ? { ...data, clips: nextClips } : data;
}

function isValidProjectData(data: unknown): data is SavedProjectData {
  return Boolean(data && typeof data === 'object' && Array.isArray((data as SavedProjectData).clips));
}

export default function useProjectState() {
  const [projectInfo, setProjectInfo] = useState<ProjectDocumentInfo>(() => createDefaultProjectInfo());
  const projectInfoRef = useRef<ProjectDocumentInfo>(projectInfo);
  projectInfoRef.current = projectInfo;
  const [currentProjectPath, setCurrentProjectPath] = useState<string | null>(null);
  const currentProjectPathRef = useRef<string | null>(currentProjectPath);
  currentProjectPathRef.current = currentProjectPath;
  const [storageKind, setStorageKind] = useState<ProjectStorageKind>('library');
  const storageKindRef = useRef<ProjectStorageKind>(storageKind);
  storageKindRef.current = storageKind;
  const [isDirty, setIsDirty] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [files, setFiles] = useState<ProjectMediaFile[]>([]);
  const filesRef = useRef<ProjectMediaFile[]>(files);
  filesRef.current = files;

  useEffect(() => () => {
    filesRef.current.forEach((file) => {
      releaseNative(file);
      revokeMediaUrls(file);
    });
  }, []);
  const [doc, setDoc, undo] = useUndoableState<ProjectDocument>(createEmptyDocument());
  const { clips, transitions, meta } = doc;
  const audioTrack = useMemo(() => normalizeAudioTrack(doc.audioTrack), [doc.audioTrack]);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [selectedTextId, setSelectedTextIdState] = useState<string | null>(null);
  const [selectedAudioClipId, setSelectedAudioClipIdState] = useState<string | null>(null);
  const [selectedImageId, setSelectedImageIdState] = useState<string | null>(null);

  const setSelectedTextId = useCallback((value: SetStateAction<string | null>) => {
    setSelectedTextIdState((prev) => {
      const next = typeof value === 'function' ? value(prev) : value;
      if (next) {
        setSelectedAudioClipIdState(null);
        setSelectedImageIdState(null);
      }
      return next;
    });
  }, []);

  const setSelectedAudioClipId = useCallback((audioClipId: string | null) => {
    setSelectedAudioClipIdState(audioClipId);
    if (audioClipId) {
      setSelectedTextIdState(null);
      setSelectedImageIdState(null);
    }
  }, []);

  const setSelectedImageId = useCallback((imageId: string | null) => {
    setSelectedImageIdState(imageId);
    if (imageId) {
      setSelectedTextIdState(null);
      setSelectedAudioClipIdState(null);
    }
  }, []);

  const projectSession = useMemo<ProjectSessionState>(() => ({
    currentProjectId: projectInfo.projectId,
    currentProjectName: projectInfo.name,
    currentProjectPath,
    storageKind,
    isDirty,
    lastSavedAt,
  }), [projectInfo.projectId, projectInfo.name, currentProjectPath, storageKind, isDirty, lastSavedAt]);

  const setProjectName = useCallback((nextName: string, options?: { saved: boolean }) => {
    const trimmed = nextName.trim() || 'Proyecto sin título';
    setProjectInfo((current) => {
      const next = { ...current, name: trimmed, updatedAt: Date.now() };
      projectInfoRef.current = next;
      return next;
    });
    if (!options?.saved) setIsDirty(true);
  }, []);

  const markDirty = useCallback(() => {
    setIsDirty(true);
  }, []);

  const setActiveClip = useCallback((clipId: string | null | undefined, offset = 0) => {
    const nextId = clipId || null;
    setActiveClipId(nextId);
    setPlaybackClock(nextId, offset);
  }, []);

  const setCurrentOffset = useCallback((offset: number, clipId?: string | null) => {
    const target = clipId === undefined ? activeClipId : clipId;
    setPlaybackClock(target, offset);
  }, [activeClipId]);

  useLayoutEffect(() => {
    if (clips.length === 0) {
      if (activeClipId !== null) setActiveClip(null, 0);
      if (selectedTextId !== null) setSelectedTextId(null);
      return;
    }
    const current = clips.find((clip) => clip.id === activeClipId);
    if (!current) {
      setActiveClip(clips[0].id, 0);
      setSelectedTextId(null);
      return;
    }
    const clock = getPlaybackClock();
    const lastOffset = Math.max(0, (current.sourceEnd ?? 0) - (current.sourceStart ?? 0) - 0.01);
    if (clock.clipId === current.id && clock.offset > lastOffset) {
      setPlaybackClock(current.id, lastOffset);
    }
    if (selectedTextId && !(current.texts || []).some((text) => text.id === selectedTextId)) {
      setSelectedTextId(null);
    }
    if (selectedAudioClipId && !audioTrack.some((item) => item.id === selectedAudioClipId)) {
      setSelectedAudioClipId(null);
    }
    if (selectedImageId && !(current.imageLayers || []).some((layer) => layer.id === selectedImageId)) {
      setSelectedImageId(null);
    }
  }, [clips, audioTrack, activeClipId, selectedTextId, selectedAudioClipId, selectedImageId, setActiveClip, setSelectedTextId, setSelectedAudioClipId, setSelectedImageId]);

  const fileById = useMemo(() => {
    const m: Record<string, ProjectMediaFile> = {};
    files.forEach((f) => { m[f.id] = f; });
    return m;
  }, [files]);

  const activeClip = useMemo<ProjectClip | null>(
    () => clips.find((c) => c.id === activeClipId) || null,
    [clips, activeClipId]
  );
  const activeFile: ProjectMediaFile | null = activeClip?.fileId ? (fileById[activeClip.fileId] || null) : null;

  const activeClipDuration = useMemo(() => {
    if (!activeClip) return 0;
    return Math.max(0, (activeClip.sourceEnd ?? 0) - (activeClip.sourceStart ?? 0));
  }, [activeClip]);

  const pendingFiles = useMemo(() => files.filter((f) => f._pending || !f.mediaId), [files]);

  const activeTemplate = useMemo<TemplateDef | null>(() => {
    const templateId = meta.templateId
      || (meta.collaborativeRanking?.enabled ? 'tpl-top-musical-colaborativo' : null);
    if (!templateId) return null;
    return TEMPLATES.find((template) => template.id === templateId) || findCustomTemplateById(templateId);
  }, [meta.templateId, meta.collaborativeRanking?.enabled]);

  const dispatchDocument = useCallback((
    action: ProjectAction | ((previous: ProjectDocument) => ProjectAction),
    tag?: string | null,
  ) => {
    setDoc((previous) => reduceProjectDocument(previous, typeof action === 'function' ? action(previous) : action), tag);
    setIsDirty(true);
  }, [setDoc]);

  const setMeta = useCallback((nextMeta: StateUpdater<ProjectMeta>, tag?: string | null) => {
    dispatchDocument((previous) => ({
      type: 'meta/replaced',
      meta: typeof nextMeta === 'function' ? nextMeta(previous.meta) : nextMeta,
    }), tag);
  }, [dispatchDocument]);

  const handleFilesAdded = useCallback((metas: AddedMediaMeta[]): { added: number; rejected: number } => {
    const currentFiles = filesRef.current;
    const pendingNames = new Set(currentFiles.filter((f) => f._pending).map((f) => f.name));
    const replacements = metas.filter((m) => pendingNames.has(m.name || ''));
    const additions = metas.filter((m) => !pendingNames.has(m.name || ''));
    const availableSlots = Math.max(0, MAX_MEDIA_FILES - currentFiles.length);
    const acceptedMetas = [...replacements, ...additions.slice(0, availableSlots)];
    const rejectedMetas = additions.slice(availableSlots);
    rejectedMetas.forEach((m) => {
      if (m.mediaId) releaseNative(m);
      else if (m.url && m.url.startsWith('blob:')) URL.revokeObjectURL(m.url);
    });

    const newFiles: ProjectMediaFile[] = acceptedMetas.map((m) => {
      const name = m.name || 'video';
      const previous = currentFiles.find((f) => f.name === name);
      if (m.url && m.mediaFingerprint?.size) {
        registerTimelineMediaCache(
          m.url,
          mediaCacheKeyForFile({
            name,
            sourcePath: m.sourcePath,
            sourceUri: m.sourceUri,
            mediaFingerprint: m.mediaFingerprint,
          }),
          m.cachedFrames,
        );
      }
      return {
        id: nextId('file'),
        url: m.url,
        name,
        duration: m.duration || 0,
        thumbnail: m.thumbnail || null,
        waveform: m.waveform || previous?.waveform || null,
        mediaType: m.mediaType || (isAudioFileName(name) ? 'audio' : 'video'),
        ...(m.hasAudio !== undefined ? { hasAudio: m.hasAudio } : {}),
        ...(m.mediaId ? { mediaId: m.mediaId } : {}),
        ...(m.sourcePath ? { sourcePath: m.sourcePath } : {}),
        ...(m.sourceUri ? { sourceUri: m.sourceUri } : {}),
        ...(m.mediaFingerprint ? { mediaFingerprint: m.mediaFingerprint } : {}),
      };
    });
    if (newFiles.length === 0) return { added: 0, rejected: rejectedMetas.length };

    const pending = currentFiles.filter((f) => f._pending);
    const regular = currentFiles.filter((f) => !f._pending);
    const updatedPending = pending.map((pf) => {
      const match = newFiles.find((nf) => nf.name === pf.name);
      if (match) {
        if (pf.url && pf.url.startsWith('blob:')) URL.revokeObjectURL(pf.url);
        return { ...match, id: pf.id, _pending: false };
      }
      return pf;
    });
    const unmatchedNew = newFiles.filter((nf) => !pending.some((pf) => pf.name === nf.name));
    const nextFiles = [...regular, ...updatedPending, ...unmatchedNew];
    filesRef.current = nextFiles;
    setFiles(nextFiles);
    setIsDirty(true);

    const first = newFiles.find((file) => file.duration > 0 && file.mediaType !== 'audio');
    if (clips.length === 0 && first) {
      const clip = makeClip(first.id, first.duration);
      dispatchDocument({ type: 'clip/first-added', clip }, 'add-first-clip');
      setActiveClip(clip.id, 0);
    }

    const thumbnailTargets = nextFiles.filter((file): file is ProjectMediaFile & { url: string } => (
      Boolean(file.mediaId && file.url && !file.thumbnail && file.mediaType !== 'audio')
    ));
    if (thumbnailTargets.length > 0) {
      void (async () => {
        for (const target of thumbnailTargets) {
          const probed = await probeMediaUrl(target.url);
          if (!probed.thumbnail && !probed.duration) continue;
          const cacheKey = mediaCacheKeyForFile(target);
          if (cacheKey) {
            void backend.media.putMediaCache(cacheKey, {
              ...(probed.thumbnail ? { thumbnail: probed.thumbnail } : {}),
              ...((target.duration || probed.duration) > 0 ? { duration: target.duration || probed.duration } : {}),
            });
          }
          setFiles((current) => {
            const next = current.map((file) => (file.id === target.id
              ? { ...file, thumbnail: file.thumbnail || probed.thumbnail, duration: file.duration || probed.duration }
              : file));
            filesRef.current = next;
            return next;
          });
        }
      })();
    }

    return { added: newFiles.length, rejected: rejectedMetas.length };
  }, [clips.length, dispatchDocument, setActiveClip]);

  const prepareCollaborativeClip = useCallback((clip: ProjectClip): ProjectClip => {
    const ranking = meta.collaborativeRanking;
    if (!ranking?.enabled) return clip;
    const template = TEMPLATES.find((item) => item.collaborativeRanking);
    if (!template) return clip;
    const prepared = applyClipTemplate(clip, template, clips.length, ranking.participants || [], {
      includeIntro: false,
      themeId: meta.themeId,
      title: ranking.title,
      fileName: clip.fileId ? fileById[clip.fileId]?.name : undefined,
      filenameFormat: ranking.filenameFormat,
      defaultArtist: ranking.defaultArtist,
    });
    const source = clips.find((item) => item.collaborativeRating);
    return source ? copyCollaborativeStyle(prepared, source) : prepared;
  }, [meta, clips, fileById]);

  const handleAddClip = useCallback((fileId: string) => {
    const f = fileById[fileId];
    if (!f || !f.duration || f._pending) return;
    const base: ProjectClip = makeClip(fileId, f.duration - 0.01);
    let clip: ProjectClip = base;
    if (activeTemplate?.collaborativeRanking) {
      clip = prepareCollaborativeClip(base);
    } else if (activeTemplate) {
      const mainCount = clips.filter((candidate) => candidate.templatePhase !== 'intro' && candidate.templatePhase !== 'outro').length + 1;
      clip = applyClipTemplate(base, activeTemplate, 0, [], {
        includeIntro: false,
        mainIndex: mainCount - 1,
        mainCount,
        themeId: meta.themeId,
        rankOrder: meta.rankOrder,
        fileName: f.name,
      });
    }
    dispatchDocument({ type: 'clip/added', clip }, 'add-clip');
    setActiveClip(clip.id, 0);
  }, [fileById, meta.themeId, meta.rankOrder, activeTemplate, clips, prepareCollaborativeClip, dispatchDocument, setActiveClip]);

  const handlePrepareCollaborativeClips = useCallback(() => {
    if (!meta.collaborativeRanking?.enabled) return;
    const nextClips = clips.map((clip) => (
      clip.collaborativeRating || clip.templatePhase === 'intro' ? clip : prepareCollaborativeClip(clip)
    ));
    dispatchDocument({ type: 'template/applied', clips: nextClips, meta });
  }, [meta, clips, prepareCollaborativeClip, dispatchDocument]);

  const handleDeleteClip = useCallback((clipId: string) => {
    const index = clips.findIndex((clip) => clip.id === clipId);
    if (index < 0 || clips.length <= 1) return;
    const nextClips = clips.filter((clip) => clip.id !== clipId);
    const nextActive = nextClips[Math.min(index, nextClips.length - 1)] || null;
    dispatchDocument({ type: 'clip/deleted', clipId }, 'delete-clip');
    setActiveClip(nextActive?.id || null, 0);
  }, [clips, dispatchDocument, setActiveClip]);

  const handleDuplicateClip = useCallback((clipId: string) => {
    const source = clips.find((clip) => clip.id === clipId);
    if (!source) return;
    const duplicate: ProjectClip = {
      ...source,
      id: nextId('clip'),
      imageLayers: (source.imageLayers || []).map((layer) => ({ ...layer, id: nextId('img') })),
      texts: (source.texts || []).map((text) => ({ ...text, id: nextId('text') })),
      transform: { ...(source.transform || DEFAULT_TRANSFORM) },
      crop: normalizeCrop(source.crop),
      audio: { ...(source.audio || DEFAULT_AUDIO) },
      pip: { ...(source.pip || DEFAULT_PIP) },
      collaborativeRating: source.collaborativeRating
        ? { ...source.collaborativeRating, scores: { ...(source.collaborativeRating.scores || {}) } }
        : null,
    };
    dispatchDocument({ type: 'clip/duplicated', sourceClipId: clipId, clip: duplicate }, 'duplicate-clip');
    setActiveClip(duplicate.id, getPlaybackClock().offset);
  }, [clips, dispatchDocument, setActiveClip]);

  const handleReorder = useCallback((newClips: ProjectClip[]) => {
    dispatchDocument({ type: 'clips/reordered', clips: newClips }, 'reorder');
  }, [dispatchDocument]);

  const handleTrimClipById = useCallback((
    clipId: string | null | undefined,
    { sourceStart, sourceEnd }: { sourceStart: number; sourceEnd: number },
  ) => {
    if (!clipId) return;
    const clip = clips.find((candidate) => candidate.id === clipId);
    const file = clip?.fileId ? fileById[clip.fileId] : null;
    dispatchDocument({
      type: 'clip/trimmed',
      clipId,
      sourceStart,
      sourceEnd,
      maxDuration: file?.duration ? file.duration - 0.01 : sourceEnd,
    }, 'trim');
  }, [clips, fileById, dispatchDocument]);

  const handleTrimChange = useCallback(({ sourceStart, sourceEnd }: { sourceStart: number; sourceEnd: number }) => {
    handleTrimClipById(activeClipId, { sourceStart, sourceEnd });
  }, [activeClipId, handleTrimClipById]);

  const handleTransformChange = useCallback((transform: TransformSpec) => {
    dispatchDocument({ type: 'clip/updated', clipId: activeClipId, patch: { transform } }, 'transform');
  }, [activeClipId, dispatchDocument]);

  const handleCropChange = useCallback((crop: unknown) => {
    if (!activeClipId) return;
    dispatchDocument({ type: 'clip/updated', clipId: activeClipId, patch: { crop: normalizeCrop(crop) } }, 'crop');
  }, [activeClipId, dispatchDocument]);

  const handleApplyCropsBatch = useCallback((cropsById: Record<string, unknown> | null | undefined) => {
    if (!cropsById || Object.keys(cropsById).length === 0) return;
    dispatchDocument({ type: 'clips/crops-updated', cropsById }, 'crop-batch');
  }, [dispatchDocument]);

  const handleSpeedChange = useCallback((speed: number) => {
    dispatchDocument({ type: 'clip/updated', clipId: activeClipId, patch: { speed } }, 'speed');
  }, [activeClipId, dispatchDocument]);

  const handleAudioChange = useCallback((audio: AudioSpec) => {
    dispatchDocument({ type: 'clip/updated', clipId: activeClipId, patch: { audio } }, 'audio');
  }, [activeClipId, dispatchDocument]);

  const handleApplyAudioNormalizeAll = useCallback((normalize: boolean) => {
    if (clips.length === 0) return;
    dispatchDocument({ type: 'clips/audio-normalize-updated', normalize }, 'audio-normalize-all');
  }, [clips.length, dispatchDocument]);

  const handleColorChange = useCallback((color: ClipColor) => {
    if (!activeClipId) return;
    dispatchDocument({ type: 'clip/color-updated', clipId: activeClipId, color }, 'color');
  }, [activeClipId, dispatchDocument]);

  const handleApplyColorAll = useCallback((color: ClipColor) => {
    if (clips.length === 0) return;
    dispatchDocument({ type: 'clips/color-applied-all', color }, 'color-all');
  }, [clips.length, dispatchDocument]);

  const handleAddAudioClip = useCallback((fileId: string, timelineStart = 0): AudioTrackClip | null => {
    const f = fileById[fileId];
    if (!f || !f.duration || f._pending || f.hasAudio === false) return null;
    if (audioTrack.length >= MAX_AUDIO_TRACK_CLIPS) return null;
    const id = nextId('aud');
    const clip: AudioTrackClip = {
      id,
      fileId,
      timelineStart: Math.max(0, Number(timelineStart) || 0),
      sourceStart: 0,
      sourceEnd: Math.max(0.1, f.duration),
      volume: 1,
      mute: false,
      fadeIn: 0,
      fadeOut: 0,
      loopEnabled: false,
      duckingEnabled: false,
      duckingAmount: DEFAULT_DUCKING_AMOUNT,
    };
    dispatchDocument({ type: 'audio-clip/added', clip }, 'audio-clip-add');
    setSelectedAudioClipId(id);
    return clip;
  }, [fileById, audioTrack.length, dispatchDocument, setSelectedAudioClipId]);

  const handleUpdateAudioClip = useCallback((clipId: string, patch: Partial<AudioTrackClip>) => {
    if (!clipId) return;
    dispatchDocument({ type: 'audio-clip/updated', clipId, patch }, 'audio-clip-update');
  }, [dispatchDocument]);

  const handleTrimAudioClip = useCallback((clipId: string, { sourceStart, sourceEnd }: { sourceStart: number; sourceEnd: number }) => {
    if (!clipId) return;
    const item = audioTrack.find((a) => a.id === clipId);
    const file = item ? fileById[item.fileId] : null;
    const maxDur = file?.duration ? file.duration : sourceEnd;
    const clampedStart = Math.max(0, Math.min(sourceStart, maxDur - 0.1));
    const clampedEnd = Math.max(clampedStart + 0.1, Math.min(sourceEnd, maxDur));
    dispatchDocument({ type: 'audio-clip/trimmed', clipId, sourceStart: clampedStart, sourceEnd: clampedEnd }, 'audio-clip-trim');
  }, [audioTrack, fileById, dispatchDocument]);

  const handleMoveAudioClip = useCallback((clipId: string, timelineStart: number) => {
    if (!clipId) return;
    dispatchDocument({ type: 'audio-clip/moved', clipId, timelineStart: Math.max(0, timelineStart) }, 'audio-clip-move');
  }, [dispatchDocument]);

  const handleDeleteAudioClip = useCallback((clipId: string) => {
    if (!clipId) return;
    dispatchDocument({ type: 'audio-clip/deleted', clipId }, 'audio-clip-delete');
    setSelectedAudioClipIdState((prev) => (prev === clipId ? null : prev));
  }, [dispatchDocument]);

  const handleImportAudioFiles = useCallback(async (timelineStart = 0): Promise<{ added: number }> => {
    if (!backend.media.pickNativeAudio) return { added: 0 };
    const remainingSlots = Math.max(0, (MAX_MEDIA_FILES + MAX_AUDIO_TRACK_CLIPS) - filesRef.current.length);
    const metas = await backend.media.pickNativeAudio({ remainingSlots });
    if (!metas || metas.length === 0) return { added: 0 };
    const beforeIds = new Set(filesRef.current.map((f) => f.id));
    const result = handleFilesAdded(metas);
    const addedFiles = filesRef.current.filter((f) => !beforeIds.has(f.id) && f.duration > 0 && f.hasAudio !== false);
    addedFiles.forEach((f, idx) => {
      if (audioTrack.length + idx >= MAX_AUDIO_TRACK_CLIPS) return;
      const id = nextId('aud');
      dispatchDocument({
        type: 'audio-clip/added',
        clip: {
          id,
          fileId: f.id,
          timelineStart: Math.max(0, timelineStart),
          sourceStart: 0,
          sourceEnd: Math.max(0.1, f.duration),
          volume: 1,
          mute: false,
          fadeIn: 0,
          fadeOut: 0,
          loopEnabled: false,
          duckingEnabled: false,
          duckingAmount: DEFAULT_DUCKING_AMOUNT,
        },
      }, 'audio-clip-add');
      if (idx === 0) setSelectedAudioClipId(id);
    });
    return { added: result.added };
  }, [handleFilesAdded, audioTrack.length, dispatchDocument, setSelectedAudioClipId]);

  const projectImageAssets = useMemo<ProjectImageAssetSummary[]>(() => {
    const byAssetId = new Map<string, ProjectImageAssetSummary>();
    for (const clip of clips) {
      for (const layer of clip.imageLayers || []) {
        if (!layer.assetId || !layer.src || byAssetId.has(layer.assetId)) continue;
        byAssetId.set(layer.assetId, {
          assetId: layer.assetId,
          name: layer.name,
          src: layer.src,
          naturalWidth: layer.naturalWidth,
          naturalHeight: layer.naturalHeight,
        });
      }
    }
    return Array.from(byAssetId.values());
  }, [clips]);

  const handleAddImageFromAsset = useCallback(async (
    asset: Pick<ProjectImageAssetSummary, 'assetId' | 'name' | 'src' | 'naturalWidth' | 'naturalHeight'>,
  ): Promise<ClipImageLayer | null> => {
    if (!activeClipId) return null;
    let naturalWidth = asset.naturalWidth;
    let naturalHeight = asset.naturalHeight;
    if (!naturalWidth || !naturalHeight) {
      const measured = await measureImageDimensions(asset.src);
      if (measured) {
        naturalWidth = measured.width;
        naturalHeight = measured.height;
      }
    }
    const fitted = fitImageDimensions(naturalWidth || 400, naturalHeight || 400, 440);
    const id = nextId('img');
    const layer: ClipImageLayer = {
      ...DEFAULT_IMAGE_LAYER_STYLE,
      id,
      assetId: asset.assetId || nextId('asset'),
      name: asset.name || 'Imagen',
      src: asset.src,
      ...(naturalWidth ? { naturalWidth } : {}),
      ...(naturalHeight ? { naturalHeight } : {}),
      x: 540,
      y: 960,
      width: fitted.width,
      height: fitted.height,
      startOffset: 0,
      endOffset: activeClipDuration > 0 ? activeClipDuration : null,
      animation: null,
      outAnimation: null,
    };
    dispatchDocument({ type: 'image/added', clipId: activeClipId, image: layer }, 'add-image');
    setSelectedImageId(id);
    return layer;
  }, [activeClipId, activeClipDuration, dispatchDocument, setSelectedImageId]);

  const handleImportImageLayers = useCallback(async (): Promise<{ added: number }> => {
    if (!activeClipId || !backend.media.pickNativeImages) return { added: 0 };
    const picked = await backend.media.pickNativeImages();
    if (!picked || picked.length === 0) return { added: 0 };
    let added = 0;
    for (const item of picked) {
      const assetId = nextId('asset');
      const created = await handleAddImageFromAsset({
        assetId,
        name: item.name,
        src: item.dataUrl,
      });
      if (created) added += 1;
    }
    return { added };
  }, [activeClipId, handleAddImageFromAsset]);

  const handleUpdateImageLayer = useCallback((imageId: string, patch: Partial<ClipImageLayer>) => {
    if (!activeClipId || !imageId) return;
    dispatchDocument({ type: 'image/updated', clipId: activeClipId, imageId, patch }, 'update-image');
  }, [activeClipId, dispatchDocument]);

  const handleUpdateImageByClip = useCallback((
    clipId: string | null | undefined,
    imageId: string | null | undefined,
    patch: Partial<ClipImageLayer>,
  ) => {
    if (!clipId || !imageId) return;
    dispatchDocument({ type: 'image/updated', clipId, imageId, patch }, 'update-image');
  }, [dispatchDocument]);

  const handleDeleteImageLayer = useCallback((imageId: string) => {
    if (!activeClipId || !imageId) return;
    dispatchDocument({ type: 'image/deleted', clipId: activeClipId, imageId }, 'delete-image');
    setSelectedImageIdState((prev) => (prev === imageId ? null : prev));
  }, [activeClipId, dispatchDocument]);

  const handleDuplicateImageLayer = useCallback((imageId: string) => {
    if (!activeClipId || !imageId) return;
    const source = (activeClip?.imageLayers || []).find((layer) => layer.id === imageId);
    if (!source) return;
    const id = nextId('img');
    const copy: ClipImageLayer = {
      ...source,
      id,
      x: Math.min(1020, (Number(source.x) || 540) + 32),
      y: Math.min(1860, (Number(source.y) || 960) + 32),
    };
    dispatchDocument({ type: 'image/duplicated', clipId: activeClipId, sourceImageId: imageId, image: copy }, 'duplicate-image');
    setSelectedImageId(id);
  }, [activeClipId, activeClip, dispatchDocument, setSelectedImageId]);

  const handleReorderImageLayer = useCallback((imageId: string, direction: number) => {
    if (!activeClipId || !activeClip?.imageLayers?.length) return;
    const fromIndex = activeClip.imageLayers.findIndex((layer) => layer.id === imageId);
    const toIndex = fromIndex + direction;
    if (fromIndex < 0 || toIndex < 0 || toIndex >= activeClip.imageLayers.length) return;
    dispatchDocument({ type: 'images/reordered', clipId: activeClipId, fromIndex, toIndex }, 'reorder-images');
  }, [activeClipId, activeClip, dispatchDocument]);

  const handleCopyImageLayerToAll = useCallback((imageId: string) => {
    if (!activeClipId || clips.length <= 1) return;
    const source = (activeClip?.imageLayers || []).find((layer) => layer.id === imageId);
    if (!source) return;
    const copiesByClipId: Record<string, ClipImageLayer> = {};
    for (const clip of clips) {
      if (clip.id === activeClipId) continue;
      const targetDur = Math.max(0.05, (clip.sourceEnd ?? 0) - (clip.sourceStart ?? 0));
      const srcStart = Math.max(0, Math.min(Number(source.startOffset) || 0, Math.max(0, targetDur - 0.05)));
      const srcEnd = source.endOffset == null ? targetDur : Math.min(targetDur, Math.max(srcStart + 0.05, Number(source.endOffset)));
      copiesByClipId[clip.id] = {
        ...source,
        id: nextId('img'),
        startOffset: srcStart,
        endOffset: srcEnd,
      };
    }
    if (Object.keys(copiesByClipId).length === 0) return;
    dispatchDocument({ type: 'image/copied-to-all', copiesByClipId }, 'copy-image-all');
  }, [activeClipId, activeClip, clips, dispatchDocument]);

  const handlePipChange = useCallback((pip: PipSpec) => {
    dispatchDocument({ type: 'clip/updated', clipId: activeClipId, patch: { pip } }, 'pip');
  }, [activeClipId, dispatchDocument]);

  const handleCollaborativeRatingChange = useCallback((partial: Record<string, unknown>) => {
    dispatchDocument({
      type: 'clip/rating-updated',
      clipId: activeClipId,
      patch: partial,
    }, 'collaborative-rating');
  }, [activeClipId, dispatchDocument]);

  const handleAddText = useCallback((preset?: AddTextPresetInput | null) => {
    if (!activeClipId) return;
    const validPreset = preset && typeof preset === 'object' && !preset.nativeEvent && !preset.type ? preset : null;
    const { id: _presetId, label: _label, text: presetText, ...styleOverrides } = validPreset || {};
    const id = nextId('text');
    const t: ProjectText = {
      id,
      text: presetText || 'Nuevo texto',
      x: 540,
      y: 920,
      size: 60,
      font: 'inter',
      color: '#ffffff',
      align: 'center',
      startOffset: 0,
      endOffset: activeClipDuration,
      animation: null,
      ...DEFAULT_TEXT_STYLE,
      ...styleOverrides,
    };
    dispatchDocument({ type: 'text/added', clipId: activeClipId, text: t }, 'add-text');
    setSelectedTextId(id);
  }, [activeClipId, activeClipDuration, dispatchDocument]);

  const handleDuplicateText = useCallback((textId: string) => {
    if (!activeClipId) return;
    const source = (activeClip?.texts || []).find((text) => text.id === textId);
    if (!source) return;
    const { autoRank: _autoRank, autoLabel: _autoLabel, dataKey: _dataKey, dataLabel: _dataLabel, collaborativeField: _collaborativeField, ...rest } = source;
    const duplicate: ProjectText = {
      ...rest,
      id: nextId('text'),
      x: (Number(source.x) || 0) + 24,
      y: (Number(source.y) || 0) + 24,
      animation: source.animation ? { ...source.animation } : null,
    };
    dispatchDocument({ type: 'text/added', clipId: activeClipId, text: duplicate }, 'duplicate-text');
    setSelectedTextId(duplicate.id);
  }, [activeClipId, activeClip, dispatchDocument]);

  const handleReorderText = useCallback((textId: string, direction: number) => {
    if (!activeClipId || !activeClip) return;
    const texts = activeClip.texts || [];
    const index = texts.findIndex((text) => text.id === textId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= texts.length) return;
    const textIds = texts.map((text) => text.id);
    [textIds[index], textIds[target]] = [textIds[target], textIds[index]];
    dispatchDocument({ type: 'texts/reordered', clipId: activeClipId, textIds }, 'reorder-text-layer');
  }, [activeClipId, activeClip, dispatchDocument]);

  const handleApplyTextStyleToAll = useCallback((textId: string) => {
    if (!activeClip) return;
    const source = (activeClip.texts || []).find((text) => text.id === textId);
    if (!source || (!source.dataKey && !source.copyGroupId && !source.themeRole)) return;
    const style = Object.fromEntries(TEXT_STYLE_KEYS
      .filter((key) => source[key] !== undefined)
      .map((key) => {
        const value = source[key];
        return [key, value && typeof value === 'object' ? { ...(value as Record<string, unknown>) } : value];
      }));
    dispatchDocument({
      type: 'texts/style-applied',
      dataKey: source.dataKey || null,
      copyGroupId: source.copyGroupId || null,
      themeRole: source.themeRole || null,
      style,
    }, 'apply-text-style');
  }, [activeClip, dispatchDocument]);

  const handleCopyTextToAll = useCallback((textId: string) => {
    if (!activeClip || clips.length <= 1) return;
    const source = (activeClip.texts || []).find((text) => text.id === textId);
    if (!source) return;
    const copyGroupId = source.copyGroupId || nextId('grp');
    const {
      id: _id,
      autoRank: _autoRank,
      autoLabel: _autoLabel,
      dataKey: _dataKey,
      dataLabel: _dataLabel,
      collaborativeField: _collaborativeField,
      ...baseProps
    } = source;
    const clonesByClipId: Record<string, ProjectText> = {};
    clips.forEach((clip) => {
      if (clip.id === activeClip.id) return;
      const dur = Math.max(0.1, (Number(clip.sourceEnd) || 0) - (Number(clip.sourceStart) || 0));
      const startOff = Math.min(Math.max(0, Number(source.startOffset) || 0), Math.max(0, dur - 0.1));
      const sourceClipDur = Math.max(0.1, (activeClip.sourceEnd ?? 0) - (activeClip.sourceStart ?? 0));
      const reachedEnd = source.endOffset == null || Number(source.endOffset) >= sourceClipDur - 0.1;
      const endOff = reachedEnd ? dur : Math.min(dur, Math.max(startOff + 0.1, Number(source.endOffset) || dur));
      clonesByClipId[clip.id] = {
        ...baseProps,
        id: nextId('text'),
        copyGroupId,
        startOffset: startOff,
        endOffset: endOff,
        animation: source.animation ? { ...source.animation } : null,
        outAnimation: source.outAnimation ? { ...source.outAnimation } : null,
      };
    });
    dispatchDocument({
      type: 'text/copied-to-all',
      sourceClipId: activeClip.id,
      sourceTextId: source.id,
      copyGroupId,
      clonesByClipId,
    }, 'copy-text-all');
  }, [activeClip, clips, dispatchDocument]);

  const handleSyncTextContentToAll = useCallback((textId: string) => {
    if (!activeClip) return;
    const source = (activeClip.texts || []).find((text) => text.id === textId);
    if (!source?.dataKey) return;
    dispatchDocument({
      type: 'texts/content-synced',
      dataKey: source.dataKey,
      text: source.text || '',
    }, 'sync-text-content');
  }, [activeClip, dispatchDocument]);

  const handleBatchUpdateTexts = useCallback((updatesByClip: Record<string, Record<string, Record<string, unknown>>> | null | undefined) => {
    if (!updatesByClip || Object.keys(updatesByClip).length === 0) return;
    dispatchDocument({ type: 'texts/batch-updated', updatesByClip }, 'batch-text-update');
  }, [dispatchDocument]);

  const handleAutofillTextsFromFiles = useCallback((format = 'artist-song', overwrite = false): number => {
    const updatesByClip: Record<string, Record<string, Record<string, unknown>>> = {};
    let changedCount = 0;
    clips.forEach((clip) => {
      if (clip.templatePhase === 'intro' || clip.templatePhase === 'outro') return;
      const file = clip.fileId ? fileById[clip.fileId] : undefined;
      if (!file?.name) return;
      const parsed = parseSongFilename(file.name, format);
      const clipUpdates: Record<string, Record<string, unknown>> = {};
      (clip.texts || []).forEach((text) => {
        if (!text.dataKey || text.autoRank || text.autoLabel) return;
        const canFill = overwrite || isPlaceholderDataText(text.dataKey, text.text);
        if (!canFill) return;
        let nextVal: string | null = null;
        if (text.dataKey === 'song' && parsed.song) nextVal = parsed.song;
        else if (text.dataKey === 'artist' && parsed.artist) nextVal = parsed.artist;
        else if (text.dataKey === 'title' && parsed.song) nextVal = parsed.song;
        else if (text.dataKey === 'header' && parsed.song) {
          nextVal = parsed.artist ? `${parsed.song} — ${parsed.artist}` : parsed.song;
        }
        if (nextVal && nextVal !== text.text) {
          clipUpdates[text.id] = { text: nextVal };
          changedCount += 1;
        }
      });
      if (Object.keys(clipUpdates).length > 0) updatesByClip[clip.id] = clipUpdates;
    });
    if (changedCount > 0) {
      dispatchDocument({ type: 'texts/batch-updated', updatesByClip }, 'autofill-texts');
    }
    return changedCount;
  }, [clips, fileById, dispatchDocument]);

  const handleAutoStackTexts = useCallback(() => {
    if (!activeClip) return;
    const visible = (activeClip.texts || [])
      .filter((t) => !t.hidden)
      .sort((a, b) => (Number(a.y) || 0) - (Number(b.y) || 0));
    if (visible.length < 2) return;
    const clipDur = Math.max(0.1, (Number(activeClip.sourceEnd) || 0) - (Number(activeClip.sourceStart) || 0));
    const minGap = 40;
    const updates: Record<string, { y: number }> = {};
    const placed: Array<{ bottom: number; start: number; end: number }> = [];
    visible.forEach((text) => {
      const y = Number(text.y) || 0;
      const estHeight = estimateTextBoxHeight(text, meta?.themeId);
      const start = Math.max(0, Number(text.startOffset) || 0);
      const end = text.endOffset == null ? clipDur : Math.min(clipDur, Math.max(start, Number(text.endOffset)));
      let minAllowedY = -Infinity;
      for (const prev of placed) {
        if (start < prev.end - 0.02 && prev.start < end - 0.02) {
          minAllowedY = Math.max(minAllowedY, prev.bottom + minGap);
        }
      }
      let nextY = y;
      if (y < minAllowedY) {
        nextY = Math.min(1620, Math.round(minAllowedY));
      }
      if (Math.abs(nextY - y) >= 2) {
        updates[text.id] = { y: nextY };
      }
      placed.push({ bottom: nextY + estHeight, start, end });
    });
    if (Object.keys(updates).length > 0) {
      dispatchDocument({ type: 'texts/batch-updated', updatesByClip: { [activeClip.id]: updates } }, 'auto-stack-texts');
    }
  }, [activeClip, meta?.themeId, dispatchDocument]);

  const handleChangeRankOrder = useCallback((rankOrder: string) => {
    dispatchDocument({ type: 'meta/rank-order-updated', rankOrder }, 'rank-order');
  }, [dispatchDocument]);

  const handleChangeClipPhase = useCallback((clipId: string, phase: string) => {
    const clipIndex = clips.findIndex((c) => c.id === clipId);
    if (clipIndex < 0) return;
    const targetClip = clips[clipIndex];
    const tpl = activeTemplate || TEMPLATES[0];
    const previousData: Record<string, string> = {};
    for (const [key, value] of Object.entries(collectClipData(targetClip))) {
      if (!isPlaceholderDataText(key, value)) previousData[key] = value;
    }
    const mainCount = Math.max(1, clips.filter((c) => c.templatePhase !== 'intro' && c.templatePhase !== 'outro').length);
    const updated = applyClipTemplate(targetClip, tpl, clipIndex, meta?.collaborativeRanking?.participants || [], {
      forcedPhase: phase,
      includeIntro: phase === 'intro',
      includeOutro: phase === 'outro',
      clipCount: clips.length,
      themeId: meta.themeId,
      rankOrder: meta.rankOrder,
      mainIndex: Math.max(0, clipIndex - (clips[0]?.templatePhase === 'intro' ? 1 : 0)),
      mainCount,
      fileName: targetClip.fileId ? fileById[targetClip.fileId]?.name : undefined,
      previousData,
    });
    dispatchDocument({ type: 'clip/updated', clipId, patch: updated }, 'clip-phase');
  }, [clips, activeTemplate, meta, fileById, dispatchDocument]);

  const handleApplyTemplateToClip = useCallback((template: TemplateDef | null | undefined, options: ApplyTemplateOptions = {}) => {
    if (!template || !activeClip) return;
    const themeId = options.themeId || meta.themeId || DEFAULT_THEME_ID;
    const themedTemplate = resolveTemplateWithTheme(template, themeId);
    const clipIndex = clips.findIndex((c) => c.id === activeClip.id);
    const previousData: Record<string, string> = {};
    for (const [key, value] of Object.entries(collectClipData(activeClip))) {
      if (!isPlaceholderDataText(key, value)) previousData[key] = value;
    }
    const mainCount = Math.max(1, clips.filter((c) => c.templatePhase !== 'intro' && c.templatePhase !== 'outro').length);
    const updated = applyClipTemplate(activeClip, themedTemplate, Math.max(0, clipIndex), [], {
      forcedPhase: 'main',
      includeIntro: false,
      includeOutro: false,
      clipCount: clips.length,
      themeId,
      rankOrder: meta.rankOrder,
      mainIndex: Math.max(0, clipIndex),
      mainCount,
      fileName: activeClip.fileId ? fileById[activeClip.fileId]?.name : undefined,
      previousData,
    });
    dispatchDocument({ type: 'clip/updated', clipId: activeClip.id, patch: updated }, 'apply-template-clip');
    setSelectedTextId(null);
  }, [activeClip, clips, meta, fileById, dispatchDocument]);

  const handleUpdateText = useCallback((id: string, partial: Record<string, unknown>) => {
    dispatchDocument({
      type: 'text/updated',
      clipId: activeClipId,
      textId: id,
      patch: partial,
    }, 'text-update');
  }, [activeClipId, dispatchDocument]);

  const handleUpdateTextByClip = useCallback((
    clipId: string | null | undefined,
    textId: string | null | undefined,
    partial: Record<string, unknown>,
  ) => {
    if (!clipId || !textId) return;
    dispatchDocument({
      type: 'text/updated',
      clipId,
      textId,
      patch: partial,
    }, 'text-update');
  }, [dispatchDocument]);

  const handleAddTextsBatch = useCallback((newTexts: Array<Partial<ProjectText>>) => {
    if (!activeClipId || !Array.isArray(newTexts) || newTexts.length === 0) return;
    const prepared: ProjectText[] = newTexts.map((item) => ({
      ...DEFAULT_TEXT_STYLE,
      x: 540,
      y: 1120,
      size: 54,
      font: 'montserrat',
      color: '#ffffff',
      align: 'center',
      ...item,
      id: nextId('text'),
    }));
    dispatchDocument((previous) => ({
      type: 'clip/updated',
      clipId: activeClipId,
      patch: {
        texts: [
          ...((previous.clips.find((c) => c.id === activeClipId)?.texts) || []),
          ...prepared,
        ],
      },
    }), 'add-texts-batch');
    setSelectedTextId(prepared[0].id);
  }, [activeClipId, dispatchDocument]);

  const handleDeleteText = useCallback((id: string) => {
    dispatchDocument({ type: 'text/deleted', clipId: activeClipId, textId: id }, 'delete-text');
    setSelectedTextId((sel) => (sel === id ? null : sel));
  }, [activeClipId, dispatchDocument]);

  const handleSplit = useCallback(() => {
    if (!activeClip) return;
    const clock = getPlaybackClock();
    const currentOffset = clock.clipId === activeClip.id ? clock.offset : 0;
    const sourceStart = activeClip.sourceStart ?? 0;
    const sourceEnd = activeClip.sourceEnd ?? 0;
    const clipDur = sourceEnd - sourceStart;
    if (currentOffset <= 0.05 || currentOffset >= clipDur - 0.05) return;
    const cut = sourceStart + currentOffset;
    const splitOffset = cut - sourceStart;
    const slicedImages = sliceClipImageLayers(activeClip.imageLayers, splitOffset, clipDur, () => nextId('img'));
    const leftClip: ProjectClip = {
      ...activeClip,
      sourceEnd: cut,
      imageLayers: slicedImages.left,
      texts: sliceClipTexts(activeClip.texts, 0, splitOffset),
    };
    const rightClip: ProjectClip = {
      id: nextId('clip'),
      fileId: activeClip.fileId,
      sourceStart: cut,
      sourceEnd,
      introEnd: activeClip.introEnd,
      templatePhase: activeClip.templatePhase,
      videoLayout: activeClip.videoLayout,
      speed: activeClip.speed || 1,
      transform: { ...(activeClip.transform || DEFAULT_TRANSFORM) },
      crop: normalizeCrop(activeClip.crop),
      audio: { ...(activeClip.audio || DEFAULT_AUDIO) },
      pip: { ...(activeClip.pip || DEFAULT_PIP) },
      imageLayers: slicedImages.right,
      collaborativeRating: activeClip.collaborativeRating
        ? { ...activeClip.collaborativeRating, scores: { ...(activeClip.collaborativeRating.scores || {}) } }
        : null,
      texts: sliceClipTexts(activeClip.texts, splitOffset, clipDur),
    };
    dispatchDocument({
      type: 'clip/split',
      clipId: activeClip.id,
      leftClip,
      rightClip,
    }, 'split');
    setActiveClip(rightClip.id, 0);
  }, [activeClip, dispatchDocument, setActiveClip]);

  const handleTransitionChange = useCallback((index: number, value: TransitionSpec) => {
    dispatchDocument({ type: 'transition/updated', index, transition: value }, 'transition');
  }, [dispatchDocument]);

  const handleApplyTransitionToAll = useCallback((value: TransitionSpec) => {
    dispatchDocument({ type: 'transitions/all-updated', transition: value }, 'transitions-all');
  }, [dispatchDocument]);

  const handleSelectClip = useCallback((clipId: string | null | undefined, sourceOffset = 0) => {
    setActiveClip(clipId, typeof sourceOffset === 'number' ? Math.max(0, sourceOffset) : 0);
    setSelectedTextId(null);
    setSelectedAudioClipId(null);
    setSelectedImageId(null);
  }, [setActiveClip, setSelectedTextId, setSelectedAudioClipId, setSelectedImageId]);

  const handleApplyTemplate = useCallback((template: TemplateDef | null | undefined, options: ApplyTemplateOptions = {}) => {
    if (!template) return;
    if (clips.length === 0) return;
    const themeId = options.themeId || DEFAULT_THEME_ID;
    const themedTemplate = resolveTemplateWithTheme(template, themeId);
    const requestedIntro = options.includeIntro !== false;
    const hasIntroPhase = Boolean(themedTemplate.clipSequence?.includes('intro'));
    const useIntro = hasIntroPhase && requestedIntro && (!themedTemplate.collaborativeRanking || clips.length > 1);
    const minClipsForOutro = useIntro ? 3 : 2;
    const useOutro = Boolean(options.includeOutro) && clips.length >= minClipsForOutro;
    const mainCount = Math.max(1, clips.length - (useIntro ? 1 : 0) - (useOutro ? 1 : 0));

    const currentParticipants = meta?.collaborativeRanking?.participants || [];
    const participants = themedTemplate.collaborativeRanking
      ? (currentParticipants.length >= 2 ? currentParticipants : makeDefaultParticipants())
      : currentParticipants;
    const headingSource = clips.find((clip) => clip.collaborativeRating) || clips[0];
    const collaborativeRanking = themedTemplate.collaborativeRanking
      ? {
          ...meta.collaborativeRanking,
          enabled: true,
          participants,
          title: meta.collaborativeRanking?.title ?? getCollaborativeFields(headingSource).heading?.text ?? 'TOP DE CANCIONES',
          rankOrder: meta.collaborativeRanking?.rankOrder || 'descending',
          filenameFormat: meta.collaborativeRanking?.filenameFormat || 'artist-song',
        }
      : meta?.collaborativeRanking
        ? { ...meta.collaborativeRanking, enabled: false }
        : undefined;
    const nextClips = clips.map((clip, index) => {
      const previousData: Record<string, string> = {};
      for (const [key, value] of Object.entries(collectClipData(clip))) {
        if (!isPlaceholderDataText(key, value)) previousData[key] = value;
      }
      return applyClipTemplate(clip, themedTemplate, index, participants, {
        includeIntro: useIntro,
        includeOutro: useOutro,
        clipCount: clips.length,
        themeId,
        rankOrder: meta.rankOrder,
        mainIndex: useIntro ? Math.max(0, index - 1) : index,
        mainCount,
        title: collaborativeRanking?.title,
        fileName: clip.fileId ? fileById[clip.fileId]?.name : undefined,
        filenameFormat: collaborativeRanking?.filenameFormat,
        defaultArtist: collaborativeRanking?.defaultArtist,
        previousData,
      });
    });
    const nextMeta: ProjectMeta = {
      ...meta,
      templateId: themedTemplate.id,
      themeId,
      blur: themedTemplate.blur,
      blurEnabled: themedTemplate.blurEnabled,
      background: themedTemplate.background ?? {
        ...DEFAULT_BACKGROUND,
        mode: themedTemplate.blurEnabled === false ? 'solid' : 'blur',
      },
      ...(themedTemplate.scrimTop !== undefined ? { scrimTop: themedTemplate.scrimTop } : { scrimTop: 0 }),
      ...(themedTemplate.scrimBottom !== undefined ? { scrimBottom: themedTemplate.scrimBottom } : { scrimBottom: 0 }),
      ...(themedTemplate.progressBar !== undefined ? { progressBar: themedTemplate.progressBar } : { progressBar: false }),
      progressBarColor: themedTemplate.progressBarColor ?? null,
      ...(themedTemplate.frameBorder !== undefined ? { frameBorder: themedTemplate.frameBorder } : { frameBorder: false }),
      frameBorderColor: themedTemplate.frameBorderColor ?? null,
      ...(collaborativeRanking ? { collaborativeRanking } : {}),
    };
    const defaultTransition = themedTemplate.defaultTransition;
    const nextTransitions = defaultTransition && clips.length > 1
      ? normalizeTransitions(transitions, clips.length).map((tr) => (
          tr.type === 'none' ? { ...defaultTransition } : tr
        ))
      : undefined;
    dispatchDocument({
      type: 'template/applied',
      clips: nextClips,
      meta: nextMeta,
      transitions: nextTransitions,
    }, 'apply-template');
    setSelectedTextId(null);
  }, [clips, transitions, meta, fileById, dispatchDocument]);

  const handleApplyTheme = useCallback((themeId: string) => {
    if (clips.length === 0) return;
    dispatchDocument({ type: 'theme/applied', themeId }, 'apply-theme');
  }, [clips.length, dispatchDocument]);

  const handleUpdateCollaborativeTop = useCallback((patch: CollaborativeUpdatePatch, tag?: string | null) => {
    dispatchDocument({ type: 'ranking/updated', patch }, tag);
  }, [dispatchDocument]);

  const handleDeleteFile = useCallback((fileId: string): boolean => {
    const file = filesRef.current.find((candidate) => candidate.id === fileId);
    if (!file) return false;
    if (
      clips.some((clip) => clip.fileId === fileId || clip.pip?.fileId === fileId)
      || audioTrack.some((item) => item.fileId === fileId)
    ) {
      return false;
    }
    releaseNative(file);
    revokeMediaUrls(file);
    const next = filesRef.current.filter((candidate) => candidate.id !== fileId);
    filesRef.current = next;
    setFiles(next);
    setIsDirty(true);
    return true;
  }, [clips, audioTrack]);

  const handleReset = useCallback(() => {
    files.forEach((file) => { releaseNative(file); revokeMediaUrls(file); });
    setFiles([]);
    const freshInfo = createDefaultProjectInfo();
    projectInfoRef.current = freshInfo;
    setProjectInfo(freshInfo);
    currentProjectPathRef.current = null;
    setCurrentProjectPath(null);
    storageKindRef.current = 'library';
    setStorageKind('library');
    setIsDirty(false);
    setLastSavedAt(null);
    undo.reset(createEmptyDocument());
    setActiveClip(null, 0);
    setSelectedTextId(null);
    setSelectedAudioClipId(null);
    setSelectedImageId(null);
  }, [files, undo, setActiveClip, setSelectedTextId, setSelectedAudioClipId, setSelectedImageId]);

  const handleSaveProject = useCallback((exportConfig?: ExportConfig, saveName?: string): SavedProjectData => {
    const fileNames: Record<string, string> = {};
    files.forEach((f) => { fileNames[f.id] = f.name; });
    const now = Date.now();
    const info = projectInfoRef.current;
    const nextInfo: ProjectDocumentInfo = { ...info, updatedAt: now };
    projectInfoRef.current = nextInfo;
    setProjectInfo(nextInfo);
    return {
      version: PROJECT_VERSION,
      projectId: nextInfo.projectId,
      name: saveName?.trim() || nextInfo.name,
      createdAt: nextInfo.createdAt,
      updatedAt: nextInfo.updatedAt,
      ...(exportConfig ? { exportConfig } : {}),
      files: files.map((f) => ({
        id: f.id,
        name: f.name,
        ...(f.duration > 0 ? { duration: f.duration } : {}),
        ...(f.mediaType ? { mediaType: f.mediaType } : {}),
        ...(f.hasAudio === false ? { hasAudio: false } : {}),
        ...(f.sourcePath ? { sourcePath: f.sourcePath } : {}),
        ...(f.sourceUri ? { sourceUri: f.sourceUri } : {}),
        ...(f.mediaFingerprint ? { mediaFingerprint: f.mediaFingerprint } : {}),
      })),
      meta,
      ...(audioTrack.length > 0 ? { audioTrack } : {}),
      clips: clips.map((c) => ({
        ...(c.fileId ? { fileId: c.fileId } : {}),
        fileName: (c.fileId ? fileNames[c.fileId] : '') || '',
        sourceStart: c.sourceStart,
        sourceEnd: c.sourceEnd,
        introEnd: c.introEnd,
        templatePhase: c.templatePhase,
        videoLayout: c.videoLayout,
        speed: c.speed || 1,
        transform: c.transform || { ...DEFAULT_TRANSFORM },
        crop: normalizeCrop(c.crop),
        audio: c.audio || { ...DEFAULT_AUDIO },
        ...(c.color && hasClipColorAdjustment(c.color) ? { color: normalizeClipColor(c.color) } : {}),
        pip: c.pip ? { ...c.pip, fileName: (c.pip.fileId ? fileNames[c.pip.fileId] : '') || '' } : { ...DEFAULT_PIP },
        ...(c.imageLayers && c.imageLayers.length > 0 ? { imageLayers: c.imageLayers } : {}),
        collaborativeRating: c.collaborativeRating
          ? { ...c.collaborativeRating, scores: { ...(c.collaborativeRating.scores || {}) } }
          : null,
        texts: (c.texts || []).map((t) => ({
          text: t.text,
          ...(t.collaborativeField ? { collaborativeField: t.collaborativeField } : {}),
          ...(t.themeRole ? { themeRole: t.themeRole } : {}),
          ...(t.dataKey ? { dataKey: t.dataKey } : {}),
          ...(t.dataLabel ? { dataLabel: t.dataLabel } : {}),
          ...(t.autoRank ? { autoRank: t.autoRank } : {}),
          ...(t.autoLabel ? { autoLabel: t.autoLabel } : {}),
          ...(t.copyGroupId ? { copyGroupId: t.copyGroupId } : {}),
          ...(t.hidden ? { hidden: true } : {}),
          x: t.x,
          y: t.y,
          size: t.size,
          font: t.font,
          color: t.color,
          align: t.align,
          startOffset: t.startOffset,
          endOffset: t.endOffset,
          animation: t.animation || null,
          ...pickDefined(t, DEFAULT_TEXT_STYLE_KEYS),
        })),
      })),
      transitions: transitions.map((t) => ({ type: t.type, durationSec: t.durationSec })),
    };
  }, [files, clips, audioTrack, transitions, meta]);

  const applyLoadedProject = useCallback((data: SavedProjectData, loadedFiles: ProjectMediaFile[]) => {
    const fileIdSet = new Set(loadedFiles.map((f) => f.id));
    const newClips: ProjectClip[] = (data.clips || []).map((c) => {
      const resolvedFileId = c.fileId && fileIdSet.has(c.fileId)
        ? c.fileId
        : loadedFiles.find((f) => f.name === c.fileName)?.id;
      const resolvedPipFileId = c.pip?.fileId && fileIdSet.has(c.pip.fileId)
        ? c.pip.fileId
        : (c.pip?.fileName ? loadedFiles.find((f) => f.name === c.pip?.fileName)?.id : null);
      return {
        id: nextId('clip'),
        fileId: resolvedFileId || nextId('file'),
        sourceStart: c.sourceStart,
        sourceEnd: c.sourceEnd,
        introEnd: c.introEnd,
        templatePhase: c.templatePhase,
        videoLayout: c.videoLayout,
        speed: c.speed || 1,
        transform: c.transform || { ...DEFAULT_TRANSFORM },
        crop: normalizeCrop(c.crop),
        audio: c.audio || { ...DEFAULT_AUDIO },
        ...(c.color ? { color: normalizeClipColor(c.color) } : {}),
        pip: {
          ...(c.pip || DEFAULT_PIP),
          fileId: resolvedPipFileId || null,
        },
        imageLayers: normalizeImageLayers(c.imageLayers, 'img'),
        collaborativeRating: c.collaborativeRating
          ? { ...c.collaborativeRating, scores: { ...(c.collaborativeRating.scores || {}) } }
          : null,
        texts: (c.texts || []).map((t): ProjectText => ({
          ...DEFAULT_TEXT_STYLE,
          ...pickDefined(t, DEFAULT_TEXT_STYLE_KEYS),
          id: nextId('text'),
          text: typeof t.text === 'string' ? t.text : '',
          ...(typeof t.collaborativeField === 'string' && t.collaborativeField ? { collaborativeField: t.collaborativeField } : {}),
          ...(typeof t.themeRole === 'string' && t.themeRole ? { themeRole: t.themeRole } : {}),
          ...(typeof t.dataKey === 'string' && t.dataKey ? { dataKey: t.dataKey } : {}),
          ...(typeof t.dataLabel === 'string' && t.dataLabel ? { dataLabel: t.dataLabel } : {}),
          ...(t.autoRank ? { autoRank: t.autoRank } : {}),
          ...(t.autoLabel ? { autoLabel: t.autoLabel } : {}),
          ...(typeof t.copyGroupId === 'string' && t.copyGroupId ? { copyGroupId: t.copyGroupId } : {}),
          ...(t.hidden ? { hidden: true } : {}),
          x: typeof t.x === 'number' ? t.x : 540,
          y: typeof t.y === 'number' ? t.y : 960,
          size: typeof t.size === 'number' ? t.size : 60,
          font: typeof t.font === 'string' && t.font ? t.font : 'inter',
          color: typeof t.color === 'string' && t.color ? t.color : '#ffffff',
          align: typeof t.align === 'string' && t.align ? t.align : 'left',
          startOffset: typeof t.startOffset === 'number' ? t.startOffset : undefined,
          endOffset: typeof t.endOffset === 'number' || t.endOffset === null ? t.endOffset : undefined,
          animation: (t.animation as TextAnimationSpec | null | undefined) || null,
        })),
      };
    });
    const newTransitions = normalizeTransitions(data.transitions, newClips.length);
    const newAudioTrack = normalizeAudioTrack(data.audioTrack);
    undo.reset(reduceProjectDocument(createEmptyDocument(), { type: 'document/replaced', document: {
      clips: newClips,
      audioTrack: newAudioTrack,
      transitions: newTransitions,
      meta: data.meta
        ? { ...data.meta, background: resolveProjectBackground(data.meta) }
        : { ...DEFAULT_META },
    } }));
    setActiveClip(newClips.length > 0 ? newClips[0].id : null, 0);
    setSelectedTextId(null);
    setSelectedAudioClipId(null);
    setSelectedImageId(null);
  }, [undo, setActiveClip, setSelectedTextId, setSelectedAudioClipId, setSelectedImageId]);

  const resolveNativeFiles = useCallback(async (
    entries: NativeResolveEntry[] | null | undefined,
  ): Promise<Map<string, ResolvedNativeMedia>> => {
    const withSource = (entries || []).filter(
      (entry): entry is NativeResolveEntry => Boolean(entry.sourcePath || entry.sourceUri)
    );
    if (withSource.length === 0) return new Map();
    let missing: MissingMediaEntry[] = [];
    try {
      missing = await backend.project.checkMissingMedia(withSource.map((entry) => ({
        name: entry.name,
        sourcePath: entry.sourcePath,
        sourceUri: entry.sourceUri,
      })));
    } catch {
      missing = [];
    }
    const missingKey = (name: string, sourcePath?: string | null, sourceUri?: string | null) =>
      `${name}\0${sourcePath || ''}\0${sourceUri || ''}`;
    const missingKeys = new Set((missing || []).map((entry) => missingKey(entry.name, entry.sourcePath, entry.sourceUri)));
    const available = withSource.filter((entry) => !missingKeys.has(missingKey(entry.name, entry.sourcePath, entry.sourceUri)));
    if (available.length === 0) return new Map();

    // Registrar por archivo priorizando sourcePath (caché local aún válida) y cayendo a sourceUri
    // (rehidratación SAF) para no tumbar todo el lote si un content:// temporal expiró.
    const resolved = new Map<string, ResolvedNativeMedia>();
    for (const entry of available) {
      const candidates: string[] = [];
      if (entry.sourcePath) candidates.push(entry.sourcePath);
      if (entry.sourceUri && entry.sourceUri !== entry.sourcePath) candidates.push(entry.sourceUri);

      let metaItem: MediaFileMeta | undefined;
      for (const candidate of candidates) {
        try {
          const registered = await backend.media.registerNativePaths([candidate]);
          if (registered?.[0]?.url && registered[0].mediaId) {
            metaItem = registered[0];
            break;
          }
        } catch {
          // Intentar con el siguiente origen (p. ej. sourceUri si expiró la caché o viceversa).
        }
      }
      if (!metaItem?.url || !metaItem.mediaId) continue;

      let duration = metaItem.duration || entry.duration || 0;
      let thumbnail = metaItem.thumbnail || null;
      const cacheKey = mediaCacheKeyForFile({
        name: metaItem.name || entry.name,
        sourcePath: metaItem.sourcePath || entry.sourcePath,
        sourceUri: metaItem.sourceUri || entry.sourceUri,
        mediaFingerprint: metaItem.mediaFingerprint || entry.mediaFingerprint,
      });
      if (metaItem.url && cacheKey) {
        registerTimelineMediaCache(metaItem.url, cacheKey, metaItem.cachedFrames);
      }
      if (!duration || (!thumbnail && !isAudioFileName(metaItem.name || entry.name))) {
        const probed = await probeMediaUrl(metaItem.url, isAudioFileName(metaItem.name || entry.name) ? 'audio' : 'video');
        duration = duration || probed.duration || 0;
        thumbnail = thumbnail || probed.thumbnail || null;
        if (cacheKey && (probed.thumbnail || probed.duration)) {
          void backend.media.putMediaCache(cacheKey, {
            ...(thumbnail ? { thumbnail } : {}),
            ...(duration > 0 ? { duration } : {}),
          });
        }
      }
      resolved.set(entry.id, {
        ...metaItem,
        ...(entry.sourceUri && !metaItem.sourceUri ? { sourceUri: entry.sourceUri } : {}),
        duration,
        thumbnail,
      });
    }
    return resolved;
  }, []);

  const handleRelinkFile = useCallback(async (fileId: string): Promise<boolean> => {
    const file = filesRef.current.find((candidate) => candidate.id === fileId);
    if (!file) return false;
    try {
      const relinked = await backend.project.relinkMediaFile(file.name);
      if (!relinked?.mediaId || !relinked.url) return false;
      const hydrated = await hydrateRegisteredMedia(relinked, {
        name: file.name,
        duration: file.duration,
        thumbnail: file.thumbnail,
      });
      releaseNative(file);
      revokeMediaUrls(file);
      const nextFile: ProjectMediaFile = {
        ...file,
        ...hydrated,
      };
      if (hydrated.mediaFingerprint) nextFile.mediaFingerprint = hydrated.mediaFingerprint;
      else delete nextFile.mediaFingerprint;
      delete nextFile._pending;
      const next = filesRef.current.map((candidate) => (candidate.id === fileId ? nextFile : candidate));
      filesRef.current = next;
      setFiles(next);
      setIsDirty(true);
      return true;
    } catch {
      return false;
    }
  }, []);

  const handleRelinkFolder = useCallback(async (): Promise<{ matched: number; remaining: number }> => {
    if (!backend.project.relinkMediaFolder) return { matched: 0, remaining: pendingFiles.length };
    const missing = filesRef.current.filter((f) => f._pending || !f.mediaId);
    if (missing.length === 0) return { matched: 0, remaining: 0 };
    const matches = await backend.project.relinkMediaFolder(
      missing.map((f) => ({
        fileId: f.id,
        name: f.name,
        expectedSize: f.mediaFingerprint?.size ?? null,
      })),
    );
    if (!matches || matches.length === 0) {
      return { matched: 0, remaining: missing.length };
    }
    const hydratedByFileId = new Map<string, Partial<ProjectMediaFile>>();
    for (const match of matches) {
      const currentFile = filesRef.current.find((candidate) => candidate.id === match.fileId);
      if (!currentFile) continue;
      const hydrated = await hydrateRegisteredMedia(match.media, {
        name: currentFile.name,
        duration: currentFile.duration,
        thumbnail: currentFile.thumbnail,
      });
      releaseNative(currentFile);
      revokeMediaUrls(currentFile);
      hydratedByFileId.set(match.fileId, hydrated);
    }
    if (hydratedByFileId.size === 0) {
      return { matched: 0, remaining: missing.length };
    }
    const next = filesRef.current.map((candidate) => {
      const patch = hydratedByFileId.get(candidate.id);
      if (!patch) return candidate;
      const updated: ProjectMediaFile = {
        ...candidate,
        ...patch,
      };
      if (patch.mediaFingerprint) updated.mediaFingerprint = patch.mediaFingerprint;
      else delete updated.mediaFingerprint;
      delete updated._pending;
      return updated;
    });
    filesRef.current = next;
    setFiles(next);
    setIsDirty(true);
    const remaining = next.filter((f) => f._pending || !f.mediaId).length;
    return { matched: hydratedByFileId.size, remaining };
  }, [pendingFiles.length]);

  const handleLoadProject = useCallback(async (
    data: SavedProjectData | null | undefined,
    options?: LoadProjectOptions,
  ) => {
    if (!data || !data.clips) return;

    filesRef.current.forEach((file) => {
      releaseNative(file);
      revokeMediaUrls(file);
    });

    const nativeEntries: NativeResolveEntry[] = [];
    const seenIds = new Set<string>();
    const byName = new Map<string, NativeResolveEntry>();

    for (const saved of data.files || []) {
      const id = saved.id && !seenIds.has(saved.id) ? saved.id : nextId('file');
      seenIds.add(id);
      const entry: NativeResolveEntry = {
        id,
        name: saved.name || 'video',
        sourcePath: saved.sourcePath,
        sourceUri: saved.sourceUri,
        mediaFingerprint: saved.mediaFingerprint,
        duration: saved.duration || 0,
      };
      nativeEntries.push(entry);
      if (entry.name && !byName.has(entry.name)) {
        byName.set(entry.name, entry);
      }
    }

    // Compatibilidad 0.17/0.18: proyectos sin files[] o clips referenciados solo por fileName.
    for (const c of data.clips || []) {
      const clipRefs: Array<{ id?: string | null; name?: string }> = [
        { id: c.fileId, name: c.fileName },
        ...(c.pip?.fileId || c.pip?.fileName ? [{ id: c.pip?.fileId, name: c.pip?.fileName }] : []),
      ];
      for (const ref of clipRefs) {
        if (ref.id && seenIds.has(ref.id)) continue;
        if (!ref.id && ref.name && byName.has(ref.name)) continue;
        if (!ref.name) continue;
        if (byName.has(ref.name) && !ref.id) continue;
        const syntheticId = ref.id && !seenIds.has(ref.id) ? ref.id : nextId('file');
        seenIds.add(syntheticId);
        const entry: NativeResolveEntry = { id: syntheticId, name: ref.name, duration: 0 };
        nativeEntries.push(entry);
        if (!byName.has(ref.name)) byName.set(ref.name, entry);
      }
    }

    const nativeById = await resolveNativeFiles(nativeEntries);
    const newFiles: ProjectMediaFile[] = nativeEntries.map((entry) => {
      const native = nativeById.get(entry.id);
      const savedEntry = (data.files || []).find((f) => f.id === entry.id);
      const resolvedType = native?.mediaType || savedEntry?.mediaType || (isAudioFileName(entry.name) ? 'audio' : 'video');
      const resolvedHasAudio = native?.hasAudio ?? savedEntry?.hasAudio;
      if (native) {
        return {
          id: entry.id,
          name: entry.name,
          url: native.url,
          duration: native.duration || entry.duration || 0,
          thumbnail: native.thumbnail || null,
          waveform: native.waveform || null,
          mediaType: resolvedType,
          ...(resolvedHasAudio !== undefined ? { hasAudio: resolvedHasAudio } : {}),
          mediaId: native.mediaId,
          ...(native.sourcePath || entry.sourcePath ? { sourcePath: native.sourcePath || entry.sourcePath } : {}),
          ...(native.sourceUri || entry.sourceUri ? { sourceUri: native.sourceUri || entry.sourceUri } : {}),
          ...(native.mediaFingerprint || entry.mediaFingerprint
            ? { mediaFingerprint: native.mediaFingerprint || entry.mediaFingerprint }
            : {}),
        };
      }
      return {
        id: entry.id,
        name: entry.name,
        url: null,
        duration: entry.duration || 0,
        thumbnail: null,
        waveform: null,
        mediaType: resolvedType,
        ...(resolvedHasAudio !== undefined ? { hasAudio: resolvedHasAudio } : {}),
        _pending: true,
        ...(entry.sourcePath ? { sourcePath: entry.sourcePath } : {}),
        ...(entry.sourceUri ? { sourceUri: entry.sourceUri } : {}),
        ...(entry.mediaFingerprint ? { mediaFingerprint: entry.mediaFingerprint } : {}),
      };
    });

    const now = Date.now();
    const loadedInfo: ProjectDocumentInfo = {
      projectId: typeof data.projectId === 'string' && data.projectId.trim() ? data.projectId.trim() : createProjectId(),
      name: (typeof data.name === 'string' && data.name.trim())
        || projectNameFromFileName(options?.fileName)
        || 'Proyecto importado',
      createdAt: typeof data.createdAt === 'number' && Number.isFinite(data.createdAt) ? data.createdAt : now,
      updatedAt: typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt) ? data.updatedAt : now,
    };
    projectInfoRef.current = loadedInfo;
    setProjectInfo(loadedInfo);
    const nextStorageKind: ProjectStorageKind = options?.storageKind ?? (options?.filePath ? 'external' : 'library');
    const nextPath = options?.filePath ?? null;
    storageKindRef.current = nextStorageKind;
    setStorageKind(nextStorageKind);
    currentProjectPathRef.current = nextPath;
    setCurrentProjectPath(nextPath);
    setIsDirty(false);
    setLastSavedAt(loadedInfo.updatedAt);

    filesRef.current = newFiles;
    setFiles(newFiles);
    applyLoadedProject(data, newFiles);
    if (data.exportConfig && typeof data.exportConfig === 'object') {
      options?.onExportConfigLoaded?.(data.exportConfig);
    }
  }, [applyLoadedProject, resolveNativeFiles]);

  const handleRestore = useCallback(async (
    data: RestoreProjectData | null | undefined,
    options?: RestoreProjectOptions,
  ) => {
    if (!data) return;
    const nativeById = await resolveNativeFiles(data.files || []);
    const newFiles: ProjectMediaFile[] = [];
    for (const f of data.files || []) {
      const native = nativeById.get(f.id);
      if (native) {
        newFiles.push({
          id: f.id,
          name: f.name,
          url: native.url,
          duration: native.duration || f.duration || 0,
          thumbnail: native.thumbnail || null,
          waveform: native.waveform || f.waveform || null,
          mediaType: native.mediaType || f.mediaType || (isAudioFileName(f.name) ? 'audio' : 'video'),
          ...((native.hasAudio ?? f.hasAudio) !== undefined ? { hasAudio: native.hasAudio ?? f.hasAudio } : {}),
          mediaId: native.mediaId,
          ...(native.sourcePath || f.sourcePath ? { sourcePath: native.sourcePath || f.sourcePath } : {}),
          ...(native.sourceUri || f.sourceUri ? { sourceUri: native.sourceUri || f.sourceUri } : {}),
          ...(native.mediaFingerprint || f.mediaFingerprint
            ? { mediaFingerprint: native.mediaFingerprint || f.mediaFingerprint }
            : {}),
        });
      } else {
        newFiles.push({
          id: f.id,
          name: f.name,
          duration: f.duration || 0,
          waveform: f.waveform || null,
          mediaType: f.mediaType || (isAudioFileName(f.name) ? 'audio' : 'video'),
          ...(f.hasAudio !== undefined ? { hasAudio: f.hasAudio } : {}),
          url: null,
          thumbnail: null,
          _pending: true,
          ...(f.sourcePath ? { sourcePath: f.sourcePath } : {}),
          ...(f.sourceUri ? { sourceUri: f.sourceUri } : {}),
          ...(f.mediaFingerprint ? { mediaFingerprint: f.mediaFingerprint } : {}),
        });
      }
    }

    const now = Date.now();
    const restoredInfo: ProjectDocumentInfo = {
      projectId: typeof data.projectId === 'string' && data.projectId.trim() ? data.projectId.trim() : createProjectId(),
      name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : 'Proyecto recuperado',
      createdAt: typeof data.createdAt === 'number' && Number.isFinite(data.createdAt) ? data.createdAt : now,
      updatedAt: typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt) ? data.updatedAt : now,
    };
    projectInfoRef.current = restoredInfo;
    setProjectInfo(restoredInfo);
    const nextStorageKind: ProjectStorageKind = data.storageKind ?? (data.filePath ? 'external' : 'library');
    const nextPath = data.filePath ?? null;
    storageKindRef.current = nextStorageKind;
    setStorageKind(nextStorageKind);
    currentProjectPathRef.current = nextPath;
    setCurrentProjectPath(nextPath);
    setIsDirty(true);
    setLastSavedAt(null);

    filesRef.current.forEach((file) => {
      releaseNative(file);
      revokeMediaUrls(file);
    });
    filesRef.current = newFiles;
    setFiles(newFiles);
    const restoredClips = (data.clips || []).map((c) => (
      c.color ? { ...c, color: normalizeClipColor(c.color) } : c
    ));
    const restoredTransitions = normalizeTransitions(data.transitions, restoredClips.length);
    const restoredAudioTrack = normalizeAudioTrack(data.audioTrack);
    undo.reset(reduceProjectDocument(createEmptyDocument(), { type: 'document/replaced', document: {
      clips: restoredClips,
      audioTrack: restoredAudioTrack,
      transitions: restoredTransitions,
      meta: data.meta
        ? { ...data.meta, background: resolveProjectBackground(data.meta) }
        : { ...DEFAULT_META },
    } }));
    setActiveClip(restoredClips.length > 0 ? restoredClips[0].id : null, 0);
    setSelectedTextId(null);
    setSelectedAudioClipId(null);
    setSelectedImageId(null);
    if (data.exportConfig && typeof data.exportConfig === 'object') {
      options?.onExportConfigLoaded?.(data.exportConfig);
    }
  }, [undo, setActiveClip, setSelectedTextId, setSelectedAudioClipId, setSelectedImageId, resolveNativeFiles]);

  const saveToLibrary = useCallback(async (
    exportConfig: ExportConfig | undefined,
    totalDuration: number,
    coverDataUrl?: string | null,
    saveName?: string,
  ) => {
    const raw = handleSaveProject(exportConfig, saveName);
    const projectId = raw.projectId || projectInfoRef.current.projectId;
    const withOffloadedAvatars = await offloadCollaborativeAssets(projectId, raw);
    const libraryDoc = await offloadImageLayerAssets(projectId, withOffloadedAvatars);
    const updatedAt = raw.updatedAt || Date.now();
    const summary = await backend.project.saveLibraryProject({
      id: projectId,
      name: raw.name || projectInfoRef.current.name,
      contents: JSON.stringify(packProjectImages(libraryDoc)),
      clipCount: clips.length,
      durationSec: Math.max(0, totalDuration),
      updatedAt,
    });
    if (coverDataUrl) {
      await backend.project.saveProjectCover(projectId, coverDataUrl).catch(() => {});
    }
    storageKindRef.current = 'library';
    setStorageKind('library');
    currentProjectPathRef.current = null;
    setCurrentProjectPath(null);
    setIsDirty(false);
    setLastSavedAt(updatedAt);
    return summary;
  }, [handleSaveProject, clips.length]);

  const saveExternal = useCallback(async (
    exportConfig: ExportConfig | undefined,
    totalDuration: number,
    forceSaveAs = false,
    saveName?: string,
  ): Promise<string | null> => {
    const raw = handleSaveProject(exportConfig, saveName);
    const json = JSON.stringify(packProjectImages(raw));
    if (new Blob([json]).size > 32 * 1024 * 1024) {
      throw new Error('El archivo supera los 32 MiB. Reduce el tamaño de las imágenes o guarda en la biblioteca.');
    }
    const updatedAt = raw.updatedAt || Date.now();
    const projectId = raw.projectId || projectInfoRef.current.projectId;
    const projectName = raw.name || projectInfoRef.current.name;
    let targetPath = !forceSaveAs ? currentProjectPathRef.current : null;

    if (targetPath && backend.capabilities.platform === 'desktop') {
      try {
        await backend.project.writeProjectPath(targetPath, json);
      } catch {
        targetPath = null;
      }
    } else {
      targetPath = null;
    }

    if (!targetPath) {
      const safeSlug = projectName.toLowerCase().replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '') || 'proyecto';
      const chosen = await backend.project.saveProjectFile(`${safeSlug}.siwocut`, json);
      if (!chosen) return null;
      targetPath = chosen;
    }

    storageKindRef.current = 'external';
    setStorageKind('external');
    if (backend.capabilities.platform === 'desktop') {
      currentProjectPathRef.current = targetPath;
      setCurrentProjectPath(targetPath);
      await backend.project.recordExternalProject({
        id: projectId,
        name: projectName,
        filePath: targetPath,
        clipCount: clips.length,
        durationSec: Math.max(0, totalDuration),
        updatedAt,
      }).catch(() => {});
    } else {
      currentProjectPathRef.current = null;
      setCurrentProjectPath(null);
    }
    setIsDirty(false);
    setLastSavedAt(updatedAt);
    return targetPath;
  }, [handleSaveProject, clips.length]);

  const openOpenedPayload = useCallback(async (
    opened: ProjectFilePayload,
    storage: ProjectStorageKind,
    options?: LoadProjectOptions,
  ) => {
    const parsed: unknown = JSON.parse(opened.contents);
    if (!isValidProjectData(parsed)) {
      throw new Error('Archivo de proyecto inválido.');
    }
    const expanded = unpackProjectImages(parsed);
    const hydrated = storage === 'library' && expanded.projectId
      ? await hydrateCollaborativeAssets(expanded.projectId, expanded)
      : expanded;
    await handleLoadProject(hydrated, {
      ...options,
      fileName: opened.name,
      filePath: opened.path ?? null,
      storageKind: storage,
    });
    if (storage === 'external' && opened.path && backend.capabilities.platform === 'desktop') {
      const now = Date.now();
      await backend.project.recordExternalProject({
        id: parsed.projectId || projectInfoRef.current.projectId,
        name: (typeof parsed.name === 'string' && parsed.name.trim())
          || projectNameFromFileName(opened.name)
          || 'Proyecto externo',
        filePath: opened.path,
        clipCount: Array.isArray(parsed.clips) ? parsed.clips.length : 0,
        durationSec: 0,
        updatedAt: parsed.updatedAt || now,
      }).catch(() => {});
    }
  }, [handleLoadProject]);

  const openFromLibrary = useCallback(async (
    projectId: string,
    options?: LoadProjectOptions,
  ) => {
    const contents = await backend.project.loadLibraryProject(projectId);
    await openOpenedPayload({ name: `${projectId}.json`, contents, path: undefined }, 'library', options);
  }, [openOpenedPayload]);

  const openFromPath = useCallback(async (
    filePath: string,
    options?: LoadProjectOptions,
  ) => {
    const opened = await backend.project.openProjectAtPath(filePath);
    await openOpenedPayload(opened, 'external', options);
  }, [openOpenedPayload]);

  const openFromFilePicker = useCallback(async (
    options?: LoadProjectOptions,
  ): Promise<boolean> => {
    const opened = await backend.project.openProjectFile();
    if (!opened) return false;
    await openOpenedPayload(opened, 'external', options);
    return true;
  }, [openOpenedPayload]);

  const undoWithDirty = useMemo(() => ({
    ...undo,
    undo: () => {
      undo.undo();
      setIsDirty(true);
    },
    redo: () => {
      undo.redo();
      setIsDirty(true);
    },
  }), [undo]);

  return {
    projectInfo,
    projectSession,
    setProjectName,
    markDirty,
    files,
    clips,
    audioTrack,
    transitions,
    meta,
    setMeta,
    activeClipId,
    setActiveClipId,
    setCurrentOffset,
    selectedTextId,
    setSelectedTextId,
    selectedAudioClipId,
    setSelectedAudioClipId,
    selectedImageId,
    setSelectedImageId,
    projectImageAssets,
    fileById,
    activeClip,
    activeFile,
    activeClipDuration,
    activeTemplate,
    pendingFiles,
    undo: undoWithDirty,
    handleFilesAdded,
    handleAddClip,
    handleDeleteClip,
    handleDuplicateClip,
    handleReorder,
    handleTrimChange,
    handleTrimClipById,
    handleTransformChange,
    handleCropChange,
    handleApplyCropsBatch,
    handleSpeedChange,
    handleAudioChange,
    handleApplyAudioNormalizeAll,
    handleColorChange,
    handleApplyColorAll,
    handleAddAudioClip,
    handleUpdateAudioClip,
    handleTrimAudioClip,
    handleMoveAudioClip,
    handleDeleteAudioClip,
    handleImportAudioFiles,
    handleAddImageFromAsset,
    handleImportImageLayers,
    handleUpdateImageLayer,
    handleUpdateImageByClip,
    handleDeleteImageLayer,
    handleDuplicateImageLayer,
    handleReorderImageLayer,
    handleCopyImageLayerToAll,
    handlePipChange,
    handleCollaborativeRatingChange,
    handleAddText,
    handleAddTextsBatch,
    handleUpdateText,
    handleUpdateTextByClip,
    handleDeleteText,
    handleDuplicateText,
    handleReorderText,
    handleApplyTextStyleToAll,
    handleCopyTextToAll,
    handleSyncTextContentToAll,
    handleBatchUpdateTexts,
    handleAutofillTextsFromFiles,
    handleAutoStackTexts,
    handleChangeRankOrder,
    handleChangeClipPhase,
    handleApplyTemplateToClip,
    handleSplit,
    handleTransitionChange,
    handleApplyTransitionToAll,
    handleSelectClip,
    handleApplyTemplate,
    handleApplyTheme,
    handleUpdateCollaborativeTop,
    handlePrepareCollaborativeClips,
    handleDeleteFile,
    handleReset,
    handleSaveProject,
    saveToLibrary,
    saveExternal,
    openFromLibrary,
    openFromPath,
    openFromFilePicker,
    openOpenedPayload,
    handleLoadProject,
    handleRestore,
    handleRelinkFile,
    handleRelinkFolder,
  };
}
