import { useCallback, useMemo, useRef, useState } from 'react';
import useUndoableState from './useUndoableState.js';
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
} from '../lib/projectDefaults.js';
import { normalizeCrop } from '../lib/crop.js';
import { DEFAULT_THEME_ID, resolveTemplateWithTheme } from '../lib/templateThemes.js';
import { applyClipTemplate, sliceClipTexts } from '../lib/clipTemplates.js';
import { copyCollaborativeStyle, getCollaborativeFields } from '../lib/collaborativeProject.js';
import {
  createEmptyDocument,
  normalizeTransitions,
  reduceProjectDocument,
} from '../lib/projectDocument.js';
import { MAX_MEDIA_FILES } from '../lib/mediaImport.js';
import {
  blobToFile,
  clearMediaStore,
  getMediaFile,
  getMediaFileByName,
  putMediaFile,
} from '../lib/mediaStore.js';

function base64ToBlobUrl(base64) {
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

function probeDuration(url) {
  return new Promise((resolve) => {
    if (!url) {
      resolve(0);
      return;
    }
    const v = document.createElement('video');
    v.preload = 'metadata';
    const done = (value) => {
      v.removeAttribute('src');
      v.load();
      resolve(value);
    };
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : 0);
    v.onerror = () => done(0);
    v.src = url;
  });
}

function hydrateMediaRecord(row, fallbackId) {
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
  const [files, setFiles] = useState([]);
  const filesRef = useRef(files);
  filesRef.current = files;
  const [doc, setDoc, undo] = useUndoableState(createEmptyDocument());
  const { clips, transitions, meta } = doc;
  const [activeClipId, setActiveClipId] = useState(null);
  const [currentOffset, setCurrentOffset] = useState(0);
  const [selectedTextId, setSelectedTextId] = useState(null);

  const fileById = useMemo(() => {
    const m = {};
    files.forEach((f) => { m[f.id] = f; });
    return m;
  }, [files]);

  const activeClip = useMemo(
    () => clips.find((c) => c.id === activeClipId) || null,
    [clips, activeClipId]
  );
  const activeFile = activeClip ? fileById[activeClip.fileId] : null;

  const activeClipDuration = useMemo(() => {
    if (!activeClip) return 0;
    return Math.max(0, activeClip.sourceEnd - activeClip.sourceStart);
  }, [activeClip]);

  const pendingFiles = useMemo(() => files.filter((f) => f._pending || !f.file), [files]);

  const dispatchDocument = useCallback((action, tag) => {
    setDoc((previous) => reduceProjectDocument(previous, typeof action === 'function' ? action(previous) : action), tag);
  }, [setDoc]);

  const setMeta = useCallback((nextMeta, tag) => {
    dispatchDocument((previous) => ({
      type: 'meta/replaced',
      meta: typeof nextMeta === 'function' ? nextMeta(previous.meta) : nextMeta,
    }), tag);
  }, [dispatchDocument]);

  const handleFilesAdded = useCallback((metas) => {
    const currentFiles = filesRef.current;
    const pendingNames = new Set(currentFiles.filter((f) => f._pending).map((f) => f.name));
    const replacements = metas.filter((m) => pendingNames.has(m.file?.name));
    const additions = metas.filter((m) => !pendingNames.has(m.file?.name));
    const availableSlots = Math.max(0, MAX_MEDIA_FILES - currentFiles.length);
    const acceptedMetas = [...replacements, ...additions.slice(0, availableSlots)];
    const rejectedMetas = additions.slice(availableSlots);
    rejectedMetas.forEach((m) => {
      if (m.url) URL.revokeObjectURL(m.url);
    });

    const newFiles = acceptedMetas.map((m) => ({
      id: nextId('file'),
      file: m.file,
      url: m.url,
      name: m.file.name,
      duration: m.duration || 0,
      thumbnail: m.thumbnail || null,
      waveform: m.waveform || null,
      filmstrip: m.filmstrip ? base64ToBlobUrl(m.filmstrip) : null,
      filmstripBase64: m.filmstrip || null,
    }));
    if (newFiles.length === 0) return { added: 0, rejected: rejectedMetas.length };

    newFiles.forEach((f) => {
      if (f.file) putMediaFile(f.id, f.file);
    });

    const pending = currentFiles.filter((f) => f._pending);
    const regular = currentFiles.filter((f) => !f._pending);
    const updatedPending = pending.map((pf) => {
      const match = newFiles.find((nf) => nf.name === pf.name);
      if (match) {
        if (pf.url) URL.revokeObjectURL(pf.url);
        if (match.file) putMediaFile(pf.id, match.file);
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
      setActiveClipId(clip.id);
    }
    return { added: newFiles.length, rejected: rejectedMetas.length };
  }, [clips.length, dispatchDocument]);

  const prepareCollaborativeClip = useCallback((clip) => {
    const ranking = meta.collaborativeRanking;
    if (!ranking?.enabled) return clip;
    const template = TEMPLATES.find((item) => item.collaborativeRanking);
    const prepared = applyClipTemplate(clip, template, clips.length, ranking.participants || [], {
      includeIntro: false,
      themeId: meta.themeId,
      title: ranking.title,
      fileName: fileById[clip.fileId]?.name,
      filenameFormat: ranking.filenameFormat,
      defaultArtist: ranking.defaultArtist,
    });
    const source = clips.find((item) => item.collaborativeRating);
    return source ? copyCollaborativeStyle(prepared, source) : prepared;
  }, [meta, clips, fileById]);

  const handleAddClip = useCallback((fileId) => {
    const f = fileById[fileId];
    if (!f || !f.duration || f._pending) return;
    const clip = prepareCollaborativeClip(makeClip(fileId, f.duration - 0.01));
    dispatchDocument({ type: 'clip/added', clip }, 'add-clip');
    setActiveClipId(clip.id);
    setCurrentOffset(0);
  }, [fileById, prepareCollaborativeClip, dispatchDocument]);

  const handlePrepareCollaborativeClips = useCallback(() => {
    if (!meta.collaborativeRanking?.enabled) return;
    const nextClips = clips.map((clip) => (
      clip.collaborativeRating || clip.templatePhase === 'intro' ? clip : prepareCollaborativeClip(clip)
    ));
    dispatchDocument({ type: 'template/applied', clips: nextClips, meta });
  }, [meta, clips, prepareCollaborativeClip, dispatchDocument]);

  const handleDeleteClip = useCallback((clipId) => {
    const index = clips.findIndex((clip) => clip.id === clipId);
    if (index < 0 || clips.length <= 1) return;
    const nextClips = clips.filter((clip) => clip.id !== clipId);
    const nextActive = nextClips[Math.min(index, nextClips.length - 1)] || null;
    dispatchDocument({ type: 'clip/deleted', clipId }, 'delete-clip');
    setActiveClipId(nextActive?.id || null);
    setCurrentOffset(0);
  }, [clips, dispatchDocument]);

  const handleDuplicateClip = useCallback((clipId) => {
    const source = clips.find((clip) => clip.id === clipId);
    if (!source) return;
    const duplicate = {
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
    setActiveClipId(duplicate.id);
  }, [clips, dispatchDocument]);

  const handleReorder = useCallback((newClips) => {
    dispatchDocument({ type: 'clips/reordered', clips: newClips }, 'reorder');
  }, [dispatchDocument]);

  const handleTrimClipById = useCallback((clipId, { sourceStart, sourceEnd }) => {
    if (!clipId) return;
    const clip = clips.find((candidate) => candidate.id === clipId);
    const file = clip ? fileById[clip.fileId] : null;
    dispatchDocument({
      type: 'clip/trimmed',
      clipId,
      sourceStart,
      sourceEnd,
      maxDuration: file?.duration ? file.duration - 0.01 : sourceEnd,
    }, 'trim');
  }, [clips, fileById, dispatchDocument]);

  const handleTrimChange = useCallback(({ sourceStart, sourceEnd }) => {
    handleTrimClipById(activeClipId, { sourceStart, sourceEnd });
  }, [activeClipId, handleTrimClipById]);

  const handleTransformChange = useCallback((transform) => {
    dispatchDocument({ type: 'clip/updated', clipId: activeClipId, patch: { transform } }, 'transform');
  }, [activeClipId, dispatchDocument]);

  const handleCropChange = useCallback((crop) => {
    if (!activeClipId) return;
    dispatchDocument({ type: 'clip/updated', clipId: activeClipId, patch: { crop: normalizeCrop(crop) } }, 'crop');
  }, [activeClipId, dispatchDocument]);

  const handleApplyCropsBatch = useCallback((cropsById) => {
    if (!cropsById || Object.keys(cropsById).length === 0) return;
    dispatchDocument({ type: 'clips/crops-updated', cropsById }, 'crop-batch');
  }, [dispatchDocument]);

  const handleSpeedChange = useCallback((speed) => {
    dispatchDocument({ type: 'clip/updated', clipId: activeClipId, patch: { speed } }, 'speed');
  }, [activeClipId, dispatchDocument]);

  const handleAudioChange = useCallback((audio) => {
    dispatchDocument({ type: 'clip/updated', clipId: activeClipId, patch: { audio } }, 'audio');
  }, [activeClipId, dispatchDocument]);

  const handlePipChange = useCallback((pip) => {
    dispatchDocument({ type: 'clip/updated', clipId: activeClipId, patch: { pip } }, 'pip');
  }, [activeClipId, dispatchDocument]);

  const handleCollaborativeRatingChange = useCallback((partial) => {
    dispatchDocument({
      type: 'clip/rating-updated',
      clipId: activeClipId,
      patch: partial,
    }, 'collaborative-rating');
  }, [activeClipId, dispatchDocument]);

  const handleAddText = useCallback(() => {
    if (!activeClipId) return;
    const id = nextId('text');
    const t = {
      id, text: 'New text', x: 540, y: 920, size: 60,
      font: 'inter', color: '#ffffff', align: 'center',
      startOffset: 0,
      endOffset: activeClipDuration,
      animation: null,
      ...DEFAULT_TEXT_STYLE,
    };
    dispatchDocument({ type: 'text/added', clipId: activeClipId, text: t }, 'add-text');
    setSelectedTextId(id);
  }, [activeClipId, activeClipDuration, dispatchDocument]);

  const handleUpdateText = useCallback((id, partial) => {
    dispatchDocument({
      type: 'text/updated',
      clipId: activeClipId,
      textId: id,
      patch: partial,
    }, 'text-update');
  }, [activeClipId, dispatchDocument]);

  const handleDeleteText = useCallback((id) => {
    dispatchDocument({ type: 'text/deleted', clipId: activeClipId, textId: id }, 'delete-text');
    setSelectedTextId((sel) => (sel === id ? null : sel));
  }, [activeClipId, dispatchDocument]);

  const handleSplit = useCallback(() => {
    if (!activeClip) return;
    const clipDur = activeClip.sourceEnd - activeClip.sourceStart;
    if (currentOffset <= 0.05 || currentOffset >= clipDur - 0.05) return;
    const cut = activeClip.sourceStart + Math.min(currentOffset, clipDur - 0.1);
    const splitOffset = cut - activeClip.sourceStart;
    const leftClip = {
      ...activeClip,
      sourceEnd: cut,
      texts: sliceClipTexts(activeClip.texts, 0, splitOffset),
    };
    const rightClip = {
      id: nextId('clip'),
      fileId: activeClip.fileId,
      sourceStart: cut,
      sourceEnd: activeClip.sourceEnd,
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
      texts: sliceClipTexts(activeClip.texts, splitOffset, activeClip.sourceEnd - activeClip.sourceStart),
    };
    dispatchDocument({
      type: 'clip/split',
      clipId: activeClip.id,
      leftClip,
      rightClip,
    }, 'split');
    setActiveClipId(rightClip.id);
    setCurrentOffset(0);
  }, [activeClip, currentOffset, dispatchDocument]);

  const handleTransitionChange = useCallback((index, value) => {
    dispatchDocument({ type: 'transition/updated', index, transition: value }, 'transition');
  }, [dispatchDocument]);

  const handleApplyTransitionToAll = useCallback((value) => {
    dispatchDocument({ type: 'transitions/all-updated', transition: value }, 'transitions-all');
  }, [dispatchDocument]);

  const handleSelectClip = useCallback((clipId, sourceOffset = 0) => {
    setActiveClipId(clipId);
    setCurrentOffset(typeof sourceOffset === 'number' ? Math.max(0, sourceOffset) : 0);
    setSelectedTextId(null);
  }, []);

  const handleApplyTemplate = useCallback((template, options = {}) => {
    if (!template) return;
    if (clips.length === 0) return;
    const themeId = options.themeId || DEFAULT_THEME_ID;
    const themedTemplate = resolveTemplateWithTheme(template, themeId);
    const requestedIntro = options.includeIntro !== false;
    const hasIntroPhase = Boolean(themedTemplate.clipSequence?.includes('intro'));
    const useIntro = hasIntroPhase && requestedIntro && (!themedTemplate.collaborativeRanking || clips.length > 1);
    const mainCount = useIntro ? Math.max(1, clips.length - 1) : clips.length;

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
    const nextClips = clips.map((clip, index) => applyClipTemplate(clip, themedTemplate, index, participants, {
      includeIntro: useIntro,
      mainIndex: useIntro ? Math.max(0, index - 1) : index,
      mainCount,
      title: collaborativeRanking?.title,
      fileName: fileById[clip.fileId]?.name,
      filenameFormat: collaborativeRanking?.filenameFormat,
      defaultArtist: collaborativeRanking?.defaultArtist,
    }));
    const nextMeta = {
      ...meta,
      themeId,
      blur: themedTemplate.blur,
      blurEnabled: themedTemplate.blurEnabled,
      ...(collaborativeRanking ? { collaborativeRanking } : {}),
    };
    const nextTransitions = themedTemplate.defaultTransition && clips.length > 1
      ? normalizeTransitions(transitions, clips.length).map((tr) => (
          tr.type === 'none' ? { ...themedTemplate.defaultTransition } : tr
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

  const handleApplyTheme = useCallback((themeId) => {
    if (clips.length === 0) return;
    dispatchDocument({ type: 'theme/applied', themeId }, 'apply-theme');
  }, [clips.length, dispatchDocument]);

  const handleUpdateCollaborativeTop = useCallback((patch, tag) => {
    dispatchDocument({ type: 'ranking/updated', patch }, tag);
  }, [dispatchDocument]);

  const handleReset = useCallback(() => {
    files.forEach((f) => { if (f.url) URL.revokeObjectURL(f.url); });
    setFiles([]);
    undo.reset(createEmptyDocument());
    setActiveClipId(null);
    setCurrentOffset(0);
    setSelectedTextId(null);
    clearMediaStore();
  }, [files, undo]);

  const handleSaveProject = useCallback(() => {
    const fileNames = {};
    files.forEach((f) => { fileNames[f.id] = f.name; });
    return {
      version: PROJECT_VERSION,
      meta,
      clips: clips.map((c) => ({
        fileName: fileNames[c.fileId] || '',
        sourceStart: c.sourceStart,
        sourceEnd: c.sourceEnd,
        introEnd: c.introEnd,
        templatePhase: c.templatePhase,
        videoLayout: c.videoLayout,
        speed: c.speed || 1,
        transform: c.transform || { ...DEFAULT_TRANSFORM },
        crop: normalizeCrop(c.crop),
        audio: c.audio || { ...DEFAULT_AUDIO },
        pip: c.pip ? { ...c.pip, fileName: fileNames[c.pip.fileId] || '' } : { ...DEFAULT_PIP },
        collaborativeRating: c.collaborativeRating
          ? { ...c.collaborativeRating, scores: { ...(c.collaborativeRating.scores || {}) } }
          : null,
        texts: (c.texts || []).map((t) => ({
          text: t.text,
          ...(t.collaborativeField ? { collaborativeField: t.collaborativeField } : {}),
          ...(t.themeRole ? { themeRole: t.themeRole } : {}),
          x: t.x,
          y: t.y,
          size: t.size,
          font: t.font,
          color: t.color,
          align: t.align,
          startOffset: t.startOffset,
          endOffset: t.endOffset,
          animation: t.animation || null,
          bgEnabled: t.bgEnabled,
          bgColor: t.bgColor,
          bgPadding: t.bgPadding,
          bgRadius: t.bgRadius,
          bgOpacity: t.bgOpacity,
          strokeEnabled: t.strokeEnabled,
          strokeColor: t.strokeColor,
          strokeWidth: t.strokeWidth,
          rotation: t.rotation,
        })),
      })),
      transitions: transitions.map((t) => ({ type: t.type, durationSec: t.durationSec })),
    };
  }, [files, clips, transitions, meta]);

  const applyLoadedProject = useCallback((data, loadedFiles) => {
    const newClips = (data.clips || []).map((c) => {
      const fileId = loadedFiles.find((f) => f.name === c.fileName)?.id;
      const pipFileId = c.pip?.fileName
        ? loadedFiles.find((f) => f.name === c.pip.fileName)?.id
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
        texts: (c.texts || []).map((t) => ({
          id: nextId('text'),
          text: t.text,
          ...(t.collaborativeField ? { collaborativeField: t.collaborativeField } : {}),
          ...(t.themeRole ? { themeRole: t.themeRole } : {}),
          x: t.x,
          y: t.y,
          size: t.size,
          font: t.font || 'inter',
          color: t.color || '#ffffff',
          align: t.align || 'left',
          startOffset: t.startOffset,
          endOffset: t.endOffset,
          animation: t.animation || null,
          ...DEFAULT_TEXT_STYLE,
          bgEnabled: t.bgEnabled,
          bgColor: t.bgColor,
          bgPadding: t.bgPadding,
          bgRadius: t.bgRadius,
          bgOpacity: t.bgOpacity,
          strokeEnabled: t.strokeEnabled,
          strokeColor: t.strokeColor,
          strokeWidth: t.strokeWidth,
          rotation: t.rotation,
        })),
      };
    });
    const newTransitions = normalizeTransitions(data.transitions, newClips.length);
    undo.reset(reduceProjectDocument(createEmptyDocument(), { type: 'document/replaced', document: {
      clips: newClips,
      transitions: newTransitions,
      meta: data.meta || { ...DEFAULT_META },
    } }));
    if (newClips.length > 0) setActiveClipId(newClips[0].id);
    else setActiveClipId(null);
    setCurrentOffset(0);
    setSelectedTextId(null);
  }, [undo]);

  const handleLoadProject = useCallback(async (data) => {
    if (!data || !data.clips) return;

    files.forEach((f) => { if (f.url) URL.revokeObjectURL(f.url); });

    const fileIdMap = {};
    const newFiles = [];
    for (const c of data.clips || []) {
      if (!c.fileName || fileIdMap[c.fileName]) continue;
      const id = nextId('file');
      fileIdMap[c.fileName] = id;
      const stored = await getMediaFileByName(c.fileName);
      const hydrated = hydrateMediaRecord(stored, id);
      if (hydrated) {
        const duration = await probeDuration(hydrated.url);
        newFiles.push({ ...hydrated, id, name: c.fileName, duration });
      } else {
        newFiles.push({
          id,
          name: c.fileName,
          file: null,
          url: null,
          duration: 0,
          thumbnail: null,
          waveform: null,
          _pending: true,
        });
      }
    }

    setFiles(newFiles);
    applyLoadedProject({
      ...data,
      clips: (data.clips || []).map((c) => ({
        ...c,
        fileName: c.fileName,
      })),
    }, newFiles);
  }, [files, applyLoadedProject]);

  const handleRestore = useCallback(async (data) => {
    if (!data) return;
    files.forEach((f) => { if (f.url) URL.revokeObjectURL(f.url); });

    const newFiles = [];
    for (const f of data.files || []) {
      const stored = (await getMediaFile(f.id)) || (await getMediaFileByName(f.name));
      const hydrated = hydrateMediaRecord(stored, f.id);
      if (hydrated) {
        const duration = f.duration || (await probeDuration(hydrated.url)) || 0;
        newFiles.push({
          ...hydrated,
          id: f.id,
          name: f.name,
          duration,
          waveform: f.waveform || null,
          filmstrip: f.filmstripBase64 ? base64ToBlobUrl(f.filmstripBase64) : null,
          filmstripBase64: f.filmstripBase64 || null,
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
        });
      }
    }

    setFiles(newFiles);
    const restoredClips = data.clips || [];
    const restoredTransitions = normalizeTransitions(data.transitions, restoredClips.length);
    undo.reset(reduceProjectDocument(createEmptyDocument(), { type: 'document/replaced', document: {
      clips: restoredClips,
      transitions: restoredTransitions,
      meta: data.meta || { ...DEFAULT_META },
    } }));
    if ((data.clips || []).length > 0) setActiveClipId(data.clips[0].id);
    setCurrentOffset(0);
    setSelectedTextId(null);
  }, [files, undo]);

  return {
    files,
    clips,
    transitions,
    meta,
    setMeta,
    activeClipId,
    setActiveClipId,
    currentOffset,
    setCurrentOffset,
    selectedTextId,
    setSelectedTextId,
    fileById,
    activeClip,
    activeFile,
    activeClipDuration,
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
    handleUpdateText,
    handleDeleteText,
    handleSplit,
    handleTransitionChange,
    handleApplyTransitionToAll,
    handleSelectClip,
    handleApplyTemplate,
    handleApplyTheme,
    handleUpdateCollaborativeTop,
    handlePrepareCollaborativeClips,
    handleReset,
    handleSaveProject,
    handleLoadProject,
    handleRestore,
  };
}
