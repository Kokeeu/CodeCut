import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { MAX_MEDIA_FILES, PERSISTENT_MEDIA_MAX_BYTES, probeMediaUrl } from '../lib/mediaImport.ts';
import { extractWaveform } from '../lib/waveform.ts';
import { invalidateFrameCache } from '../lib/timelineThumbnails.ts';
import { getPlaybackClock, setPlaybackClock } from '../lib/playbackClock.ts';
import {
  blobToFile,
  clearMediaStore,
  deleteMediaFile,
  getMediaFile,
  getMediaFileByName,
  putMediaFile,
  type StoredMediaRecord,
} from '../lib/mediaStore.ts';
import { backend } from '../lib/backend/index.ts';
import type { MediaFileMeta, MissingMediaEntry } from '../lib/backend/adapter.ts';
import type { TransitionSpec } from '../lib/transitions.ts';

export interface ProjectMediaFile {
  id: string;
  file: File | null;
  url: string | null;
  name: string;
  duration: number;
  thumbnail: string | null;
  waveform: number[] | null;
  filmstrip?: string | null;
  filmstripBase64?: string | null;
  mediaId?: string;
  sourcePath?: string;
  sourceUri?: string;
  mediaFingerprint?: MediaFileMeta['mediaFingerprint'];
  _pending?: boolean;
}

export interface AddedMediaMeta {
  file?: File | null;
  url: string;
  name?: string;
  duration?: number;
  thumbnail?: string | null;
  waveform?: number[] | null;
  filmstrip?: string | null;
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
  waveform?: number[] | null;
  filmstripBase64?: string | null;
  sourcePath?: string;
  sourceUri?: string;
  mediaFingerprint?: MediaFileMeta['mediaFingerprint'];
}

export interface SavedProjectClip {
  fileName: string;
  sourceStart?: number;
  sourceEnd?: number;
  introEnd?: number;
  templatePhase?: string;
  videoLayout?: string;
  speed?: number;
  transform?: TransformSpec;
  crop?: unknown;
  audio?: AudioSpec;
  pip?: (PipSpec & { fileName?: string }) | null;
  collaborativeRating?: CollaborativeRatingState | null;
  texts?: Array<Record<string, unknown>>;
}

export interface SavedProjectData {
  version?: string;
  files?: SavedProjectFileEntry[];
  meta?: ProjectMeta;
  clips?: SavedProjectClip[];
  transitions?: TransitionSpec[];
}

export interface RestoreProjectData {
  files?: SavedProjectFileEntry[];
  meta?: ProjectMeta;
  clips?: ProjectClip[];
  transitions?: TransitionSpec[];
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

interface HydratedMediaRecord extends ProjectMediaFile {
  file: File;
  url: string;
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

function base64ToBlobUrl(base64: string | null | undefined): string | null {
  if (!base64) return null;
  try {
    const byteString = atob(base64.split(',')[1]);
    const mimeString = base64.split(',')[0].split(':')[1].split(';')[0];
    const ab = new ArrayBuffer(byteString.length);
    const ia = new Uint8Array(ab);
    for (let i = 0; i < byteString.length; i++) {
      ia[i] = byteString.charCodeAt(i);
    }
    return URL.createObjectURL(new Blob([ab], { type: mimeString }));
  } catch (err) {
    console.error('Error converting base64 to blob:', err);
    return null;
  }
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

function revokeMediaUrls(file: { url?: string | null; filmstrip?: string | null } | null | undefined): void {
  if (!file) return;
  if (file.url && file.url.startsWith('blob:')) {
    invalidateFrameCache(file.url);
    URL.revokeObjectURL(file.url);
  }
  if (file.filmstrip && file.filmstrip.startsWith('blob:')) {
    URL.revokeObjectURL(file.filmstrip);
  }
}

function releaseNative(file: { mediaId?: string } | null | undefined): void {
  if (file?.mediaId && backend.media.releaseNativeMedia) {
    void backend.media.releaseNativeMedia(file.mediaId).catch(() => {});
  }
}

function hydrateMediaRecord(row: StoredMediaRecord | null | undefined, fallbackId?: string): HydratedMediaRecord | null {
  if (!row || !row.blob) return null;
  const file = blobToFile(row.blob, row.name, row.type);
  if (!file) return null;
  return {
    id: fallbackId || row.id,
    file,
    url: URL.createObjectURL(row.blob),
    name: row.name || file.name,
    duration: 0,
    thumbnail: null,
    waveform: null,
    filmstrip: null,
    filmstripBase64: null,
  };
}

export default function useProjectState() {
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
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);

  const setActiveClip = useCallback((clipId: string | null | undefined, offset = 0) => {
    const nextId = clipId || null;
    setActiveClipId(nextId);
    setPlaybackClock(nextId, offset);
  }, []);

  const setCurrentOffset = useCallback((offset: number, clipId?: string | null) => {
    const target = clipId === undefined ? activeClipId : clipId;
    setPlaybackClock(target, offset);
  }, [activeClipId]);

  useEffect(() => {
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
    if (selectedTextId && !(current.texts || []).some((text) => text.id === selectedTextId)) {
      setSelectedTextId(null);
    }
  }, [clips, activeClipId, selectedTextId, setActiveClip]);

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

  const pendingFiles = useMemo(() => files.filter((f) => f._pending || (!f.file && !f.mediaId)), [files]);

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
    const replacements = metas.filter((m) => pendingNames.has(m.file?.name || m.name || ''));
    const additions = metas.filter((m) => !pendingNames.has(m.file?.name || m.name || ''));
    const availableSlots = Math.max(0, MAX_MEDIA_FILES - currentFiles.length);
    const acceptedMetas = [...replacements, ...additions.slice(0, availableSlots)];
    const rejectedMetas = additions.slice(availableSlots);
    rejectedMetas.forEach((m) => {
      if (m.mediaId) releaseNative(m);
      else if (m.url && m.url.startsWith('blob:')) URL.revokeObjectURL(m.url);
    });

    const newFiles: ProjectMediaFile[] = acceptedMetas.map((m) => {
      const name = m.file?.name || m.name || 'video';
      const previous = currentFiles.find((f) => f.name === name);
      return {
        id: nextId('file'),
        file: m.file || null,
        url: m.url,
        name,
        duration: m.duration || 0,
        thumbnail: m.thumbnail || null,
        waveform: m.waveform || previous?.waveform || null,
        filmstrip: m.filmstrip ? base64ToBlobUrl(m.filmstrip) : null,
        filmstripBase64: m.filmstrip || null,
        ...(m.mediaId ? { mediaId: m.mediaId } : {}),
        ...(m.sourcePath ? { sourcePath: m.sourcePath } : {}),
        ...(m.sourceUri ? { sourceUri: m.sourceUri } : {}),
        ...(m.mediaFingerprint ? { mediaFingerprint: m.mediaFingerprint } : {}),
      };
    });
    if (newFiles.length === 0) return { added: 0, rejected: rejectedMetas.length };

    newFiles.forEach((f) => {
      if (f.file && !pendingNames.has(f.name)) void putMediaFile(f.id, f.file);
    });

    const pending = currentFiles.filter((f) => f._pending);
    const regular = currentFiles.filter((f) => !f._pending);
    const updatedPending = pending.map((pf) => {
      const match = newFiles.find((nf) => nf.name === pf.name);
      if (match) {
        if (pf.url && pf.url.startsWith('blob:')) URL.revokeObjectURL(pf.url);
        if (match.file) void putMediaFile(pf.id, match.file);
        return { ...match, id: pf.id, _pending: false };
      }
      return pf;
    });
    const unmatchedNew = newFiles.filter((nf) => !pending.some((pf) => pf.name === nf.name));
    const nextFiles = [...regular, ...updatedPending, ...unmatchedNew];
    filesRef.current = nextFiles;
    setFiles(nextFiles);

    const first = newFiles.find((file) => file.duration > 0);
    if (clips.length === 0 && first) {
      const clip = makeClip(first.id, first.duration);
      dispatchDocument({ type: 'clip/first-added', clip }, 'add-first-clip');
      setActiveClip(clip.id, 0);
    }

    const newNames = new Set(newFiles.map((file) => file.name));
    const waveformTargets = nextFiles.filter((file): file is ProjectMediaFile & { url: string; file: File } => (
      newNames.has(file.name)
      && Boolean(file.url)
      && !file.waveform
      && Boolean(file.file)
      && (file.file?.size ?? Infinity) <= PERSISTENT_MEDIA_MAX_BYTES
    ));
    if (waveformTargets.length > 0) {
      void (async () => {
        for (const target of waveformTargets) {
          const waveform = await extractWaveform(target.url, 200);
          if (!waveform) continue;
          setFiles((current) => {
            const next = current.map((file) => (file.id === target.id ? { ...file, waveform } : file));
            filesRef.current = next;
            return next;
          });
        }
      })();
    }

    const thumbnailTargets = nextFiles.filter((file): file is ProjectMediaFile & { url: string } => (
      Boolean(file.mediaId && file.url && !file.thumbnail)
    ));
    if (thumbnailTargets.length > 0) {
      void (async () => {
        for (const target of thumbnailTargets) {
          const probed = await probeMediaUrl(target.url);
          if (!probed.thumbnail && !probed.duration) continue;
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
    const cut = sourceStart + Math.min(currentOffset, clipDur - 0.1);
    const splitOffset = cut - sourceStart;
    const leftClip: ProjectClip = {
      ...activeClip,
      sourceEnd: cut,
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
  }, [setActiveClip]);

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
    if (clips.some((clip) => clip.fileId === fileId || clip.pip?.fileId === fileId)) return false;
    releaseNative(file);
    revokeMediaUrls(file);
    const next = filesRef.current.filter((candidate) => candidate.id !== fileId);
    filesRef.current = next;
    setFiles(next);
    void deleteMediaFile(fileId);
    return true;
  }, [clips]);

  const handleReset = useCallback(() => {
    files.forEach((file) => { releaseNative(file); revokeMediaUrls(file); });
    setFiles([]);
    undo.reset(createEmptyDocument());
    setActiveClip(null, 0);
    setSelectedTextId(null);
    void clearMediaStore();
  }, [files, undo, setActiveClip]);

  const handleSaveProject = useCallback((): SavedProjectData => {
    const fileNames: Record<string, string> = {};
    files.forEach((f) => { fileNames[f.id] = f.name; });
    return {
      version: PROJECT_VERSION,
      files: files.map((f) => ({
        id: f.id,
        name: f.name,
        ...(f.sourcePath ? { sourcePath: f.sourcePath } : {}),
        ...(f.sourceUri ? { sourceUri: f.sourceUri } : {}),
        ...(f.mediaFingerprint ? { mediaFingerprint: f.mediaFingerprint } : {}),
      })),
      meta,
      clips: clips.map((c) => ({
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
        pip: c.pip ? { ...c.pip, fileName: (c.pip.fileId ? fileNames[c.pip.fileId] : '') || '' } : { ...DEFAULT_PIP },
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
  }, [files, clips, transitions, meta]);

  const applyLoadedProject = useCallback((data: SavedProjectData, loadedFiles: ProjectMediaFile[]) => {
    const newClips: ProjectClip[] = (data.clips || []).map((c) => {
      const fileId = loadedFiles.find((f) => f.name === c.fileName)?.id;
      const pipFileId = c.pip?.fileName
        ? loadedFiles.find((f) => f.name === c.pip?.fileName)?.id
        : (c.pip?.fileId || null);
      return {
        id: nextId('clip'),
        fileId: fileId || nextId('file'),
        sourceStart: c.sourceStart,
        sourceEnd: c.sourceEnd,
        introEnd: c.introEnd,
        templatePhase: c.templatePhase,
        videoLayout: c.videoLayout,
        speed: c.speed || 1,
        transform: c.transform || { ...DEFAULT_TRANSFORM },
        crop: normalizeCrop(c.crop),
        audio: c.audio || { ...DEFAULT_AUDIO },
        pip: {
          ...(c.pip || DEFAULT_PIP),
          fileId: pipFileId || null,
        },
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
    undo.reset(reduceProjectDocument(createEmptyDocument(), { type: 'document/replaced', document: {
      clips: newClips,
      transitions: newTransitions,
      meta: data.meta || { ...DEFAULT_META },
    } }));
    setActiveClip(newClips.length > 0 ? newClips[0].id : null, 0);
    setSelectedTextId(null);
  }, [undo, setActiveClip]);

  const resolveNativeFiles = useCallback(async (
    entries: NativeResolveEntry[] | null | undefined,
  ): Promise<Map<string, ResolvedNativeMedia> | null> => {
    if (!backend.project?.checkMissingMedia || !backend.media?.registerNativePaths) return null;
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
    const isAndroid = backend.capabilities.platform === 'android';
    const requestPaths = available
      .map((entry) => (isAndroid && entry.sourceUri ? entry.sourceUri : (entry.sourcePath || entry.sourceUri || '')))
      .filter(Boolean);
    if (requestPaths.length === 0) return new Map();
    let metas: MediaFileMeta[] = [];
    try {
      metas = await backend.media.registerNativePaths(requestPaths);
    } catch {
      return new Map();
    }
    const bySource = new Map<string, MediaFileMeta>();
    (metas || []).forEach((metaItem) => {
      if (metaItem.sourceUri) bySource.set(`uri:${metaItem.sourceUri}`, metaItem);
      if (metaItem.sourcePath) bySource.set(metaItem.sourcePath, metaItem);
      if (metaItem.name) bySource.set(`name:${metaItem.name}`, metaItem);
    });
    const resolved = new Map<string, ResolvedNativeMedia>();
    for (const entry of available) {
      const metaItem = (entry.sourceUri ? bySource.get(`uri:${entry.sourceUri}`) : undefined)
        || (entry.sourcePath ? bySource.get(entry.sourcePath) : undefined)
        || bySource.get(`name:${entry.name}`);
      if (!metaItem?.url || !metaItem.mediaId) continue;
      let duration = metaItem.duration || entry.duration || 0;
      let thumbnail = metaItem.thumbnail || null;
      if (!duration || !thumbnail) {
        const probed = await probeMediaUrl(metaItem.url);
        duration = duration || probed.duration || 0;
        thumbnail = thumbnail || probed.thumbnail || null;
      }
      resolved.set(entry.id, { ...metaItem, duration, thumbnail });
    }
    return resolved;
  }, []);

  const handleRelinkFile = useCallback(async (fileId: string): Promise<boolean> => {
    const file = filesRef.current.find((candidate) => candidate.id === fileId);
    if (!file || !backend.project?.relinkMediaFile) return false;
    try {
      const relinked = await backend.project.relinkMediaFile(file.name);
      if (!relinked?.mediaId || !relinked.url) return false;
      const [nativeProbe, waveform, fingerprint, browserProbe] = await Promise.all([
        backend.media.probeNativeMedia
          ? backend.media.probeNativeMedia(relinked.mediaId).catch(() => null)
          : Promise.resolve(null),
        backend.media.extractNativeWaveform
          ? backend.media.extractNativeWaveform(relinked.mediaId, 200).catch(() => null)
          : Promise.resolve(null),
        backend.media.getNativeFingerprint
          ? backend.media.getNativeFingerprint(relinked.mediaId).catch(() => null)
          : Promise.resolve(null),
        probeMediaUrl(relinked.url),
      ]);
      releaseNative(file);
      revokeMediaUrls(file);
      const nextFile: ProjectMediaFile = {
        ...file,
        name: relinked.name || file.name,
        file: null,
        url: relinked.url,
        mediaId: relinked.mediaId,
        sourcePath: relinked.sourcePath,
        ...(relinked.sourceUri ? { sourceUri: relinked.sourceUri } : {}),
        duration: nativeProbe?.duration || browserProbe.duration || file.duration || 0,
        thumbnail: browserProbe.thumbnail || file.thumbnail || null,
        waveform: backend.media.extractNativeWaveform ? (waveform || null) : (file.waveform || null),
      };
      if (fingerprint) nextFile.mediaFingerprint = fingerprint;
      else delete nextFile.mediaFingerprint;
      delete nextFile._pending;
      const next = filesRef.current.map((candidate) => (candidate.id === fileId ? nextFile : candidate));
      filesRef.current = next;
      setFiles(next);
      return true;
    } catch {
      return false;
    }
  }, []);

  const handleLoadProject = useCallback(async (data: SavedProjectData | null | undefined) => {
    if (!data || !data.clips) return;

    filesRef.current.forEach((file) => {
      releaseNative(file);
      revokeMediaUrls(file);
    });

    const fileIdMap: Record<string, string> = {};
    const newFiles: ProjectMediaFile[] = [];
    const referencedNames: string[] = [];
    for (const c of data.clips || []) {
      for (const name of [c.fileName, c.pip?.fileName]) {
        if (!name || fileIdMap[name]) continue;
        fileIdMap[name] = nextId('file');
        referencedNames.push(name);
      }
    }

    const savedByName = new Map((data.files || []).map((entry) => [entry.name, entry]));
    const nativeEntries: NativeResolveEntry[] = referencedNames.map((name) => {
      const saved = savedByName.get(name);
      return {
        id: fileIdMap[name],
        name,
        sourcePath: saved?.sourcePath,
        sourceUri: saved?.sourceUri,
        mediaFingerprint: saved?.mediaFingerprint,
        duration: saved?.duration || 0,
      };
    });
    const nativeById = await resolveNativeFiles(nativeEntries);

    for (const entry of nativeEntries) {
      const { id, name } = entry;
      const native = nativeById?.get(id);
      if (native) {
        newFiles.push({
          id,
          name,
          file: null,
          url: native.url,
          duration: native.duration || 0,
          thumbnail: native.thumbnail || null,
          waveform: native.waveform || null,
          filmstrip: null,
          filmstripBase64: null,
          mediaId: native.mediaId,
          ...(native.sourcePath || entry.sourcePath ? { sourcePath: native.sourcePath || entry.sourcePath } : {}),
          ...(native.sourceUri || entry.sourceUri ? { sourceUri: native.sourceUri || entry.sourceUri } : {}),
          ...(native.mediaFingerprint || entry.mediaFingerprint
            ? { mediaFingerprint: native.mediaFingerprint || entry.mediaFingerprint }
            : {}),
        });
        continue;
      }
      const stored = await getMediaFileByName(name);
      const hydrated = hydrateMediaRecord(stored, id);
      if (hydrated) {
        const probed = await probeMediaUrl(hydrated.url);
        newFiles.push({
          ...hydrated,
          id,
          name,
          duration: probed.duration,
          thumbnail: probed.thumbnail,
          ...(entry.sourcePath ? { sourcePath: entry.sourcePath } : {}),
          ...(entry.sourceUri ? { sourceUri: entry.sourceUri } : {}),
          ...(entry.mediaFingerprint ? { mediaFingerprint: entry.mediaFingerprint } : {}),
        });
      } else {
        newFiles.push({
          id,
          name,
          file: null,
          url: null,
          duration: 0,
          thumbnail: null,
          waveform: null,
          _pending: true,
          ...(entry.sourcePath ? { sourcePath: entry.sourcePath } : {}),
          ...(entry.sourceUri ? { sourceUri: entry.sourceUri } : {}),
          ...(entry.mediaFingerprint ? { mediaFingerprint: entry.mediaFingerprint } : {}),
        });
      }
    }

    filesRef.current = newFiles;
    setFiles(newFiles);
    applyLoadedProject({
      ...data,
      clips: (data.clips || []).map((c) => ({
        ...c,
        fileName: c.fileName,
      })),
    }, newFiles);
  }, [applyLoadedProject, resolveNativeFiles]);

  const handleRestore = useCallback(async (data: RestoreProjectData | null | undefined) => {
    if (!data) return;
    filesRef.current.forEach((file) => {
      releaseNative(file);
      revokeMediaUrls(file);
    });

    const nativeById = await resolveNativeFiles(data.files || []);
    const newFiles: ProjectMediaFile[] = [];
    for (const f of data.files || []) {
      const native = nativeById?.get(f.id);
      if (native) {
        newFiles.push({
          id: f.id,
          name: f.name,
          file: null,
          url: native.url,
          duration: native.duration || f.duration || 0,
          thumbnail: native.thumbnail || null,
          waveform: f.waveform || native.waveform || null,
          filmstrip: f.filmstripBase64 ? base64ToBlobUrl(f.filmstripBase64) : null,
          filmstripBase64: f.filmstripBase64 || null,
          mediaId: native.mediaId,
          ...(native.sourcePath || f.sourcePath ? { sourcePath: native.sourcePath || f.sourcePath } : {}),
          ...(native.sourceUri || f.sourceUri ? { sourceUri: native.sourceUri || f.sourceUri } : {}),
          ...(native.mediaFingerprint || f.mediaFingerprint
            ? { mediaFingerprint: native.mediaFingerprint || f.mediaFingerprint }
            : {}),
        });
        continue;
      }
      const stored = (await getMediaFile(f.id)) || (await getMediaFileByName(f.name));
      const hydrated = hydrateMediaRecord(stored, f.id);
      if (hydrated) {
        const probed = await probeMediaUrl(hydrated.url);
        const duration = f.duration || probed.duration || 0;
        newFiles.push({
          ...hydrated,
          id: f.id,
          name: f.name,
          duration,
          thumbnail: probed.thumbnail,
          waveform: f.waveform || null,
          filmstrip: f.filmstripBase64 ? base64ToBlobUrl(f.filmstripBase64) : null,
          filmstripBase64: f.filmstripBase64 || null,
          ...(f.sourcePath ? { sourcePath: f.sourcePath } : {}),
          ...(f.sourceUri ? { sourceUri: f.sourceUri } : {}),
          ...(f.mediaFingerprint ? { mediaFingerprint: f.mediaFingerprint } : {}),
        });
      } else {
        newFiles.push({
          id: f.id,
          name: f.name,
          duration: f.duration || 0,
          waveform: f.waveform || null,
          filmstrip: f.filmstripBase64 ? base64ToBlobUrl(f.filmstripBase64) : null,
          filmstripBase64: f.filmstripBase64 || null,
          file: null,
          url: null,
          thumbnail: null,
          _pending: true,
          ...(f.sourcePath ? { sourcePath: f.sourcePath } : {}),
          ...(f.sourceUri ? { sourceUri: f.sourceUri } : {}),
          ...(f.mediaFingerprint ? { mediaFingerprint: f.mediaFingerprint } : {}),
        });
      }
    }

    filesRef.current = newFiles;
    setFiles(newFiles);
    const restoredClips = data.clips || [];
    const restoredTransitions = normalizeTransitions(data.transitions, restoredClips.length);
    undo.reset(reduceProjectDocument(createEmptyDocument(), { type: 'document/replaced', document: {
      clips: restoredClips,
      transitions: restoredTransitions,
      meta: data.meta || { ...DEFAULT_META },
    } }));
    setActiveClip(restoredClips.length > 0 ? restoredClips[0].id : null, 0);
    setSelectedTextId(null);
  }, [undo, setActiveClip, resolveNativeFiles]);

  return {
    files,
    clips,
    transitions,
    meta,
    setMeta,
    activeClipId,
    setActiveClipId,
    setCurrentOffset,
    selectedTextId,
    setSelectedTextId,
    fileById,
    activeClip,
    activeFile,
    activeClipDuration,
    activeTemplate,
    pendingFiles,
    undo,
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
    handleLoadProject,
    handleRestore,
    handleRelinkFile,
  };
}
