import { sanitizeTransition } from './transitions.ts';
import { normalizeCrop } from './crop.ts';

export function buildExportClips(files, clips, ratingOverlayBlobs = [], textOverlaysByClip = []) {
  const fileIndexById = Object.fromEntries(files.map((file, index) => [file.id, index]));
  let ratingOverlayFileIndex = 0;
  let textOverlayFileIndex = 0;

  return clips.map((clip, clipIndex) => {
    const clipTextOverlays = textOverlaysByClip[clipIndex] || [];
    return {
      id: clip.id,
      fileIndex: fileIndexById[clip.fileId],
      sourceStart: clip.sourceStart,
      sourceEnd: clip.sourceEnd,
      introEnd: clip.introEnd,
      videoLayout: clip.videoLayout,
      speed: clip.speed || 1,
      duration: (clip.sourceEnd - clip.sourceStart) / (clip.speed || 1),
      transform: clip.transform || { x: 0, y: 0, scale: 1 },
      crop: normalizeCrop(clip.crop),
      audio: clip.audio || { volume: 1, mute: false, fadeIn: 0, fadeOut: 0 },
      pip: clip.pip?.enabled && Number.isInteger(fileIndexById[clip.pip.fileId])
        ? {
            enabled: true,
            fileIndex: fileIndexById[clip.pip.fileId],
            position: clip.pip.position || 'bottom-right',
            size: clip.pip.size || 30,
            opacity: clip.pip.opacity ?? 1,
            border: clip.pip.border ?? true,
            borderWidth: clip.pip.borderWidth || 4,
            borderRadius: clip.pip.borderRadius || 8,
          }
        : null,
      collaborativeRating: clip.collaborativeRating || null,
      ratingOverlayFileIndex: ratingOverlayBlobs[clipIndex]
        ? ratingOverlayFileIndex++
        : null,
      texts: (clip.texts || []).flatMap((text, textIndex) => {
        if (text.hidden) return [];
        const badgeOverlay = clipTextOverlays[textIndex];
        const {
          collaborativeField: _collaborativeField,
          themeRole: _themeRole,
          dataKey: _dataKey,
          dataLabel: _dataLabel,
          autoRank: _autoRank,
          autoLabel: _autoLabel,
          copyGroupId: _copyGroupId,
          hidden: _hidden,
          badgeStyle: _badgeStyle,
          badgeSubtitle: _badgeSubtitle,
          badgeSubtitlePosition: _badgeSubtitlePosition,
          ...rest
        } = text;
        return [{
          ...rest,
          animation: text.animation || null,
          ...(badgeOverlay?.blob ? {
            overlayFileIndex: textOverlayFileIndex++,
            overlayAnchorX: badgeOverlay.anchorX,
            overlayAnchorY: badgeOverlay.anchorY,
          } : {}),
          ...(badgeOverlay?.karaokeBaseWidth ? {
            karaokeBaseWidth: badgeOverlay.karaokeBaseWidth,
          } : {}),
        }];
      }),
    };
  });
}

export function buildExportTransitions(clips, transitions) {
  const result = {};
  for (let index = 0; index < clips.length - 1; index += 1) {
    const transition = sanitizeTransition(transitions[index]);
    result[`${clips[index].id}|${clips[index + 1].id}`] = {
      type: transition.type,
      durationSec: transition.durationSec,
    };
  }
  return result;
}

export function sanitizeExportMeta(meta) {
  const { themeId: _themeId, templateId: _templateId, rankOrder: _rankOrder, ...restMeta } = meta || {};
  const collaborativeRanking = restMeta?.collaborativeRanking
    ? {
        enabled: restMeta.collaborativeRanking.enabled,
        participants: (restMeta.collaborativeRanking.participants || []).map(
          ({ image: _image, ...participant }) => participant
        ),
      }
    : undefined;

  return {
    ...restMeta,
    ...(collaborativeRanking ? { collaborativeRanking } : {}),
  };
}

export function createTauriExportPayload({
  files,
  clips,
  transitions,
  meta,
  exportConfig,
  ratingOverlayBlobs = [],
  textOverlaysByClip = [],
}) {
  const referencedFileIds = new Set();
  clips.forEach((clip) => {
    if (clip.fileId) referencedFileIds.add(clip.fileId);
    if (clip.pip?.enabled && clip.pip.fileId) referencedFileIds.add(clip.pip.fileId);
  });
  const exportFiles = files.filter((file) => referencedFileIds.has(file.id));
  const missingMedia = exportFiles.filter((file) => !file.mediaId);
  if (missingMedia.length > 0) {
    const names = missingMedia.map((file) => file.name || file.id).join(', ');
    throw new Error(`No se puede exportar porque estos archivos no tienen un identificador nativo: ${names}. Vuelve a importarlos en la app de escritorio.`);
  }
  const textOverlays = [];
  textOverlaysByClip.forEach((clipOverlays) => {
    (clipOverlays || []).forEach((item) => {
      if (item?.blob) textOverlays.push(item.blob);
    });
  });
  return {
    mediaIds: exportFiles.map((file) => file.mediaId),
    clips: buildExportClips(exportFiles, clips, ratingOverlayBlobs, textOverlaysByClip),
    transitions: buildExportTransitions(clips, transitions),
    meta: sanitizeExportMeta(meta),
    exportConfig,
    ratingOverlays: ratingOverlayBlobs.filter(Boolean),
    textOverlays,
  };
}

export function createExportFormData({
  files,
  clips,
  transitions,
  meta,
  exportConfig,
  ratingOverlayBlobs = [],
  textOverlaysByClip = [],
}) {
  const referencedFileIds = new Set();
  clips.forEach((clip) => {
    if (clip.fileId) referencedFileIds.add(clip.fileId);
    if (clip.pip?.enabled && clip.pip.fileId) referencedFileIds.add(clip.pip.fileId);
  });
  const exportFiles = files.filter((file) => referencedFileIds.has(file.id));

  const form = new FormData();
  exportFiles.forEach((file) => form.append('videos', file.file, file.name));
  ratingOverlayBlobs.forEach((blob, index) => {
    if (blob) form.append('ratingOverlays', blob, `rating-overlay-${index}.png`);
  });
  let textOverlayIndex = 0;
  textOverlaysByClip.forEach((clipOverlays) => {
    (clipOverlays || []).forEach((item) => {
      if (item?.blob) {
        form.append('textOverlays', item.blob, `text-overlay-${textOverlayIndex++}.png`);
      }
    });
  });
  form.append('clips', JSON.stringify(buildExportClips(exportFiles, clips, ratingOverlayBlobs, textOverlaysByClip)));
  form.append('transitions', JSON.stringify(buildExportTransitions(clips, transitions)));
  form.append('meta', JSON.stringify(sanitizeExportMeta(meta)));
  form.append('exportConfig', JSON.stringify(exportConfig));
  return form;
}
