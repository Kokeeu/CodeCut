import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { normalizeCrop } from '../lib/crop.ts';
import { DEFAULT_THEME_ID, resolveTemplateWithTheme } from '../lib/templateThemes.js';
import { findCustomTemplateById } from '../lib/customTemplates.js';
import { applyClipTemplate, sliceClipTexts } from '../lib/clipTemplates.js';
import { estimateTextBoxHeight } from '../lib/textBadgeOverlay.js';
import { copyCollaborativeStyle, getCollaborativeFields, parseSongFilename } from '../lib/collaborativeProject.js';
import { collectClipData, isPlaceholderDataText } from '../lib/templateData.js';
import {
  createEmptyDocument,
  normalizeTransitions,
  reduceProjectDocument,
} from '../lib/projectDocument.ts';
import { MAX_MEDIA_FILES, PERSISTENT_MEDIA_MAX_BYTES, probeMediaUrl } from '../lib/mediaImport.js';
import { extractWaveform } from '../lib/waveform.js';
import { invalidateFrameCache } from '../lib/timelineThumbnails.js';
import { getPlaybackClock, setPlaybackClock } from '../lib/playbackClock.js';
import {
  blobToFile,
  clearMediaStore,
  deleteMediaFile,
  getMediaFile,
  getMediaFileByName,
  putMediaFile,
} from '../lib/mediaStore.js';
import { backend } from '../lib/backend/index.ts';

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
];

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

function pickDefined(source, keys) {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

const DEFAULT_TEXT_STYLE_KEYS = Object.keys(DEFAULT_TEXT_STYLE);

function revokeMediaUrls(file) {
  if (!file) return;
  if (file.url && file.url.startsWith('blob:')) {
    invalidateFrameCache(file.url);
    URL.revokeObjectURL(file.url);
  }
  if (file.filmstrip && file.filmstrip.startsWith('blob:')) {
    URL.revokeObjectURL(file.filmstrip);
  }
}

function releaseNative(file) {
  if (file?.mediaId && backend.media.releaseNativeMedia) {
    void backend.media.releaseNativeMedia(file.mediaId).catch(() => {});
  }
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

  useEffect(() => () => {
    filesRef.current.forEach((file) => {
      releaseNative(file);
      revokeMediaUrls(file);
    });
  }, []);
  const [doc, setDoc, undo] = useUndoableState(createEmptyDocument());
  const { clips, transitions, meta } = doc;
  const [activeClipId, setActiveClipId] = useState(null);
  const [selectedTextId, setSelectedTextId] = useState(null);

  const setActiveClip = useCallback((clipId, offset = 0) => {
    const nextId = clipId || null;
    setActiveClipId(nextId);
    setPlaybackClock(nextId, offset);
  }, []);

  const setCurrentOffset = useCallback((offset, clipId) => {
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

  const pendingFiles = useMemo(() => files.filter((f) => f._pending || (!f.file && !f.mediaId)), [files]);

  const activeTemplate = useMemo(() => {
    const templateId = meta.templateId
      || (meta.collaborativeRanking?.enabled ? 'tpl-top-musical-colaborativo' : null);
    if (!templateId) return null;
    return TEMPLATES.find((template) => template.id === templateId) || findCustomTemplateById(templateId);
  }, [meta.templateId, meta.collaborativeRanking?.enabled]);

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
    const replacements = metas.filter((m) => pendingNames.has(m.file?.name || m.name));
    const additions = metas.filter((m) => !pendingNames.has(m.file?.name || m.name));
    const availableSlots = Math.max(0, MAX_MEDIA_FILES - currentFiles.length);
    const acceptedMetas = [...replacements, ...additions.slice(0, availableSlots)];
    const rejectedMetas = additions.slice(availableSlots);
    rejectedMetas.forEach((m) => {
      if (m.mediaId) releaseNative(m);
      else if (m.url && m.url.startsWith('blob:')) URL.revokeObjectURL(m.url);
    });

    const newFiles = acceptedMetas.map((m) => {
      const previous = currentFiles.find((f) => f.name === (m.file?.name || m.name));
      return {
        id: nextId('file'),
        file: m.file || null,
        url: m.url,
        name: m.file?.name || m.name,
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
      if (f.file && !pendingNames.has(f.name)) putMediaFile(f.id, f.file);
    });

    const pending = currentFiles.filter((f) => f._pending);
    const regular = currentFiles.filter((f) => !f._pending);
    const updatedPending = pending.map((pf) => {
      const match = newFiles.find((nf) => nf.name === pf.name);
      if (match) {
        if (pf.url && pf.url.startsWith('blob:')) URL.revokeObjectURL(pf.url);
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
      setActiveClip(clip.id, 0);
    }

    const newNames = new Set(newFiles.map((file) => file.name));
    const waveformTargets = nextFiles.filter((file) => newNames.has(file.name)
      && file.url
      && !file.waveform
      && file.file
      && file.file.size <= PERSISTENT_MEDIA_MAX_BYTES);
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

    const thumbnailTargets = nextFiles.filter((file) => file.mediaId && file.url && !file.thumbnail);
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
    const base = makeClip(fileId, f.duration - 0.01);
    let clip = base;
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
  }, [fileById, meta.themeId, activeTemplate, clips, prepareCollaborativeClip, dispatchDocument, setActiveClip]);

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
    setActiveClip(nextActive?.id || null, 0);
  }, [clips, dispatchDocument, setActiveClip]);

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
    setActiveClip(duplicate.id, getPlaybackClock().offset);
  }, [clips, dispatchDocument, setActiveClip]);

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

  const handleAddText = useCallback((preset) => {
    if (!activeClipId) return;
    const validPreset = preset && typeof preset === 'object' && !preset.nativeEvent && !preset.type ? preset : null;
    const { id: _presetId, label: _label, text: presetText, ...styleOverrides } = validPreset || {};
    const id = nextId('text');
    const t = {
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

  const handleDuplicateText = useCallback((textId) => {
    if (!activeClipId) return;
    const source = (activeClip?.texts || []).find((text) => text.id === textId);
    if (!source) return;
    const { autoRank: _autoRank, autoLabel: _autoLabel, dataKey: _dataKey, dataLabel: _dataLabel, collaborativeField: _collaborativeField, ...rest } = source;
    const duplicate = {
      ...rest,
      id: nextId('text'),
      x: (Number(source.x) || 0) + 24,
      y: (Number(source.y) || 0) + 24,
      animation: source.animation ? { ...source.animation } : null,
    };
    dispatchDocument({ type: 'text/added', clipId: activeClipId, text: duplicate }, 'duplicate-text');
    setSelectedTextId(duplicate.id);
  }, [activeClipId, activeClip, dispatchDocument]);

  const handleReorderText = useCallback((textId, direction) => {
    if (!activeClipId || !activeClip) return;
    const texts = activeClip.texts || [];
    const index = texts.findIndex((text) => text.id === textId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= texts.length) return;
    const textIds = texts.map((text) => text.id);
    [textIds[index], textIds[target]] = [textIds[target], textIds[index]];
    dispatchDocument({ type: 'texts/reordered', clipId: activeClipId, textIds }, 'reorder-text-layer');
  }, [activeClipId, activeClip, dispatchDocument]);

  const handleApplyTextStyleToAll = useCallback((textId) => {
    if (!activeClip) return;
    const source = (activeClip.texts || []).find((text) => text.id === textId);
    if (!source || (!source.dataKey && !source.copyGroupId && !source.themeRole)) return;
    const style = Object.fromEntries(TEXT_STYLE_KEYS
      .filter((key) => source[key] !== undefined)
      .map((key) => [key, source[key] && typeof source[key] === 'object' ? { ...source[key] } : source[key]]));
    dispatchDocument({
      type: 'texts/style-applied',
      dataKey: source.dataKey || null,
      copyGroupId: source.copyGroupId || null,
      themeRole: source.themeRole || null,
      style,
    }, 'apply-text-style');
  }, [activeClip, dispatchDocument]);

  const handleCopyTextToAll = useCallback((textId) => {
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
    const clonesByClipId = {};
    clips.forEach((clip) => {
      if (clip.id === activeClip.id) return;
      const dur = Math.max(0.1, (Number(clip.sourceEnd) || 0) - (Number(clip.sourceStart) || 0));
      const startOff = Math.min(Math.max(0, Number(source.startOffset) || 0), Math.max(0, dur - 0.1));
      const sourceClipDur = Math.max(0.1, activeClip.sourceEnd - activeClip.sourceStart);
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

  const handleSyncTextContentToAll = useCallback((textId) => {
    if (!activeClip) return;
    const source = (activeClip.texts || []).find((text) => text.id === textId);
    if (!source?.dataKey) return;
    dispatchDocument({
      type: 'texts/content-synced',
      dataKey: source.dataKey,
      text: source.text || '',
    }, 'sync-text-content');
  }, [activeClip, dispatchDocument]);

  const handleBatchUpdateTexts = useCallback((updatesByClip) => {
    if (!updatesByClip || Object.keys(updatesByClip).length === 0) return;
    dispatchDocument({ type: 'texts/batch-updated', updatesByClip }, 'batch-text-update');
  }, [dispatchDocument]);

  const handleAutofillTextsFromFiles = useCallback((format = 'artist-song', overwrite = false) => {
    const updatesByClip = {};
    let changedCount = 0;
    clips.forEach((clip) => {
      if (clip.templatePhase === 'intro' || clip.templatePhase === 'outro') return;
      const file = fileById[clip.fileId];
      if (!file?.name) return;
      const parsed = parseSongFilename(file.name, format);
      const clipUpdates = {};
      (clip.texts || []).forEach((text) => {
        if (!text.dataKey || text.autoRank || text.autoLabel) return;
        const canFill = overwrite || isPlaceholderDataText(text.dataKey, text.text);
        if (!canFill) return;
        let nextVal = null;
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
    const updates = {};
    const placed = [];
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

  const handleChangeRankOrder = useCallback((rankOrder) => {
    dispatchDocument({ type: 'meta/rank-order-updated', rankOrder }, 'rank-order');
  }, [dispatchDocument]);

  const handleChangeClipPhase = useCallback((clipId, phase) => {
    const clipIndex = clips.findIndex((c) => c.id === clipId);
    if (clipIndex < 0) return;
    const targetClip = clips[clipIndex];
    const tpl = activeTemplate || TEMPLATES[0];
    const previousData = {};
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
      fileName: fileById[targetClip.fileId]?.name,
      previousData,
    });
    dispatchDocument({ type: 'clip/updated', clipId, patch: updated }, 'clip-phase');
  }, [clips, activeTemplate, meta, fileById, dispatchDocument]);

  const handleApplyTemplateToClip = useCallback((template, options = {}) => {
    if (!template || !activeClip) return;
    const themeId = options.themeId || meta.themeId || DEFAULT_THEME_ID;
    const themedTemplate = resolveTemplateWithTheme(template, themeId);
    const clipIndex = clips.findIndex((c) => c.id === activeClip.id);
    const previousData = {};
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
      fileName: fileById[activeClip.fileId]?.name,
      previousData,
    });
    dispatchDocument({ type: 'clip/updated', clipId: activeClip.id, patch: updated }, 'apply-template-clip');
    setSelectedTextId(null);
  }, [activeClip, clips, meta, fileById, dispatchDocument]);

  const handleUpdateText = useCallback((id, partial) => {
    dispatchDocument({
      type: 'text/updated',
      clipId: activeClipId,
      textId: id,
      patch: partial,
    }, 'text-update');
  }, [activeClipId, dispatchDocument]);

  const handleUpdateTextByClip = useCallback((clipId, textId, partial) => {
    if (!clipId || !textId) return;
    dispatchDocument({
      type: 'text/updated',
      clipId,
      textId,
      patch: partial,
    }, 'text-update');
  }, [dispatchDocument]);

  const handleAddTextsBatch = useCallback((newTexts) => {
    if (!activeClipId || !Array.isArray(newTexts) || newTexts.length === 0) return;
    const prepared = newTexts.map((item) => ({
      ...DEFAULT_TEXT_STYLE,
      id: nextId('text'),
      x: 540,
      y: 1120,
      size: 54,
      font: 'montserrat',
      color: '#ffffff',
      align: 'center',
      ...item,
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

  const handleDeleteText = useCallback((id) => {
    dispatchDocument({ type: 'text/deleted', clipId: activeClipId, textId: id }, 'delete-text');
    setSelectedTextId((sel) => (sel === id ? null : sel));
  }, [activeClipId, dispatchDocument]);

  const handleSplit = useCallback(() => {
    if (!activeClip) return;
    const clock = getPlaybackClock();
    const currentOffset = clock.clipId === activeClip.id ? clock.offset : 0;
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
    setActiveClip(rightClip.id, 0);
  }, [activeClip, dispatchDocument, setActiveClip]);

  const handleTransitionChange = useCallback((index, value) => {
    dispatchDocument({ type: 'transition/updated', index, transition: value }, 'transition');
  }, [dispatchDocument]);

  const handleApplyTransitionToAll = useCallback((value) => {
    dispatchDocument({ type: 'transitions/all-updated', transition: value }, 'transitions-all');
  }, [dispatchDocument]);

  const handleSelectClip = useCallback((clipId, sourceOffset = 0) => {
    setActiveClip(clipId, typeof sourceOffset === 'number' ? Math.max(0, sourceOffset) : 0);
    setSelectedTextId(null);
  }, [setActiveClip]);

  const handleApplyTemplate = useCallback((template, options = {}) => {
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
      const previousData = {};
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
        fileName: fileById[clip.fileId]?.name,
        filenameFormat: collaborativeRanking?.filenameFormat,
        defaultArtist: collaborativeRanking?.defaultArtist,
        previousData,
      });
    });
    const nextMeta = {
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

  const handleDeleteFile = useCallback((fileId) => {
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
    clearMediaStore();
  }, [files, undo, setActiveClip]);

  const handleSaveProject = useCallback(() => {
    const fileNames = {};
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
          ...(t.dataKey ? { dataKey: t.dataKey } : {}),
          ...(t.dataLabel ? { dataLabel: t.dataLabel } : {}),
          ...(t.autoRank ? { autoRank: t.autoRank } : {}),
          ...(t.autoLabel ? { autoLabel: t.autoLabel } : {}),
          ...(t.copyGroupId ? { copyGroupId: t.copyGroupId } : {}),
          ...(t.hidden ? { hidden: true } : {}),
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
          ...pickDefined(t, DEFAULT_TEXT_STYLE_KEYS),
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

  const resolveNativeFiles = useCallback(async (entries) => {
    if (!backend.project?.checkMissingMedia || !backend.media?.registerNativePaths) return null;
    const withPath = (entries || []).filter((entry) => entry.sourcePath);
    if (withPath.length === 0) return new Map();
    let missing = [];
    try {
      missing = await backend.project.checkMissingMedia(withPath.map((entry) => ({
        name: entry.name,
        sourcePath: entry.sourcePath,
        sourceUri: entry.sourceUri,
      })));
    } catch {
      missing = [];
    }
    const missingKeys = new Set((missing || []).map((entry) => `${entry.name}\0${entry.sourcePath || ''}`));
    const available = withPath.filter((entry) => !missingKeys.has(`${entry.name}\0${entry.sourcePath || ''}`));
    if (available.length === 0) return new Map();
    let metas = [];
    try {
      metas = await backend.media.registerNativePaths(available.map((entry) => entry.sourcePath));
    } catch {
      return new Map();
    }
    const byPath = new Map();
    (metas || []).forEach((meta) => {
      if (meta.sourcePath) byPath.set(meta.sourcePath, meta);
      if (meta.name) byPath.set(`name:${meta.name}`, meta);
    });
    const resolved = new Map();
    for (const entry of available) {
      const meta = byPath.get(entry.sourcePath) || byPath.get(`name:${entry.name}`);
      if (!meta?.url || !meta.mediaId) continue;
      let duration = meta.duration || entry.duration || 0;
      let thumbnail = meta.thumbnail || null;
      if (!duration || !thumbnail) {
        const probed = await probeMediaUrl(meta.url);
        duration = duration || probed.duration || 0;
        thumbnail = thumbnail || probed.thumbnail || null;
      }
      resolved.set(entry.id, { ...meta, duration, thumbnail });
    }
    return resolved;
  }, []);

  const handleRelinkFile = useCallback(async (fileId) => {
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
      const nextFile = {
        ...file,
        name: relinked.name || file.name,
        file: null,
        url: relinked.url,
        mediaId: relinked.mediaId,
        sourcePath: relinked.sourcePath,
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

  const handleLoadProject = useCallback(async (data) => {
    if (!data || !data.clips) return;

    filesRef.current.forEach((file) => {
      releaseNative(file);
      revokeMediaUrls(file);
    });

    const fileIdMap = {};
    const newFiles = [];
    const referencedNames = [];
    for (const c of data.clips || []) {
      for (const name of [c.fileName, c.pip?.fileName]) {
        if (!name || fileIdMap[name]) continue;
        fileIdMap[name] = nextId('file');
        referencedNames.push(name);
      }
    }

    const savedByName = new Map((data.files || []).map((entry) => [entry.name, entry]));
    const nativeEntries = referencedNames.map((name) => {
      const saved = savedByName.get(name) || {};
      return {
        id: fileIdMap[name],
        name,
        sourcePath: saved.sourcePath,
        sourceUri: saved.sourceUri,
        mediaFingerprint: saved.mediaFingerprint,
        duration: saved.duration || 0,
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
          ...(entry.sourceUri ? { sourceUri: entry.sourceUri } : {}),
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

  const handleRestore = useCallback(async (data) => {
    if (!data) return;
    filesRef.current.forEach((file) => {
      releaseNative(file);
      revokeMediaUrls(file);
    });

    const nativeById = await resolveNativeFiles(data.files || []);
    const newFiles = [];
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
          ...(f.sourceUri ? { sourceUri: f.sourceUri } : {}),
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
    setActiveClip((data.clips || []).length > 0 ? data.clips[0].id : null, 0);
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
