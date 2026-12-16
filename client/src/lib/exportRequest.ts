import { sanitizeTransition } from './transitions.ts';
import type { TransitionSpec } from './transitions.ts';
import { normalizeCrop } from './crop.ts';
import type { Crop } from './crop.ts';
import type { AudioTrackClip } from './audioTracks.ts';
import { normalizeClipColor, resolveProjectBackground, type BackgroundSpec, type ClipColor } from './colorAdjustments.ts';
import type { ClipImageLayer } from './imageLayers.ts';
import type { RenderedImageOverlay } from './imageLayerOverlay.ts';
import type { TauriExportPayload } from './backend/adapter.ts';

export interface ExportSourceFile {
  id: string;
  name: string;
  file?: File | null;
  mediaId?: string;
}

export interface ExportSourcePip {
  enabled?: boolean;
  fileId?: string | null;
  position?: string;
  size?: number;
  opacity?: number;
  border?: boolean;
  borderWidth?: number;
  borderRadius?: number;
}

export interface ExportSourceText {
  hidden?: boolean;
  animation?: Record<string, unknown> | null;
  collaborativeField?: unknown;
  themeRole?: unknown;
  dataKey?: unknown;
  dataLabel?: unknown;
  autoRank?: unknown;
  autoLabel?: unknown;
  copyGroupId?: unknown;
  badgeStyle?: unknown;
  badgeSubtitle?: unknown;
  badgeSubtitlePosition?: unknown;
  [key: string]: unknown;
}

export interface ExportSourceClip {
  id: string;
  fileId: string;
  sourceStart: number;
  sourceEnd: number;
  introEnd?: number | null;
  videoLayout?: string | null;
  speed?: number;
  transform?: { x?: number; y?: number; scale?: number };
  crop?: Partial<Crop> | null;
  audio?: { volume?: number; mute?: boolean; fadeIn?: number; fadeOut?: number; normalize?: boolean };
  color?: Partial<ClipColor> | null;
  pip?: ExportSourcePip | null;
  imageLayers?: ClipImageLayer[];
  collaborativeRating?: Record<string, unknown> | null;
  texts?: ExportSourceText[];
}

export interface TextOverlayArtifact {
  blob?: Blob | null;
  anchorX?: number;
  anchorY?: number;
  karaokeBaseWidth?: number;
}

export interface ExportMetaInput {
  themeId?: unknown;
  templateId?: unknown;
  rankOrder?: unknown;
  collaborativeRanking?: {
    enabled?: boolean;
    participants?: Array<{ image?: unknown; [key: string]: unknown }>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface ExportRequestParams {
  files: ExportSourceFile[];
  clips: ExportSourceClip[];
  audioTrack?: AudioTrackClip[];
  transitions: Array<Partial<TransitionSpec> | null | undefined>;
  meta?: ExportMetaInput | null;
  exportConfig: Record<string, unknown>;
  ratingOverlayBlobs?: Array<Blob | null | undefined>;
  imageOverlaysByClip?: Array<Array<RenderedImageOverlay | null | undefined> | null | undefined>;
  textOverlaysByClip?: Array<Array<TextOverlayArtifact | null | undefined> | null | undefined>;
}

export function buildExportClips(
  files: ExportSourceFile[],
  clips: ExportSourceClip[],
  ratingOverlayBlobs: Array<Blob | null | undefined> = [],
  imageOverlaysByClip: Array<Array<RenderedImageOverlay | null | undefined> | null | undefined> = [],
  textOverlaysByClip: Array<Array<TextOverlayArtifact | null | undefined> | null | undefined> = [],
): Record<string, unknown>[] {
  const fileIndexById: Record<string, number> = Object.fromEntries(
    files.map((file, index) => [file.id, index]),
  );
  let ratingOverlayFileIndex = 0;
  let imageOverlayFileIndex = 0;
  let textOverlayFileIndex = 0;

  return clips.map((clip, clipIndex) => {
    const clipImageOverlays = imageOverlaysByClip[clipIndex] || [];
    const clipTextOverlays = textOverlaysByClip[clipIndex] || [];
    const pipFileIndex = clip.pip?.fileId ? fileIndexById[clip.pip.fileId] : undefined;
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
      color: normalizeClipColor(clip.color),
      pip: clip.pip?.enabled && Number.isInteger(pipFileIndex)
        ? {
            enabled: true,
            fileIndex: pipFileIndex,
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
      imageLayers: (clip.imageLayers || []).flatMap((layer, imageIndex) => {
        if (layer.hidden) return [];
        const rendered = clipImageOverlays[imageIndex];
        if (!rendered?.blob) return [];
        return [{
          id: layer.id,
          x: layer.x,
          y: layer.y,
          width: layer.width,
          height: layer.height,
          startOffset: layer.startOffset,
          endOffset: layer.endOffset,
          animation: layer.animation || null,
          outAnimation: layer.outAnimation || null,
          overlayFileIndex: imageOverlayFileIndex++,
          overlayAnchorX: rendered.anchorX,
          overlayAnchorY: rendered.anchorY,
        }];
      }),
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

export function buildExportAudioTrack(
  files: ExportSourceFile[],
  audioTrack: AudioTrackClip[],
): Record<string, unknown>[] {
  const fileIndexById: Record<string, number> = Object.fromEntries(
    files.map((file, index) => [file.id, index]),
  );
  return audioTrack.flatMap((item) => {
    const fileIndex = fileIndexById[item.fileId];
    if (!Number.isInteger(fileIndex)) return [];
    return [{
      id: item.id,
      fileIndex,
      timelineStart: item.timelineStart,
      sourceStart: item.sourceStart,
      sourceEnd: item.sourceEnd,
      volume: item.volume,
      mute: item.mute,
      fadeIn: item.fadeIn,
      fadeOut: item.fadeOut,
      loopEnabled: item.loopEnabled,
      duckingEnabled: item.duckingEnabled,
      duckingAmount: item.duckingAmount,
    }];
  });
}

export function buildExportTransitions(
  clips: Array<{ id: string }>,
  transitions: Array<Partial<TransitionSpec> | null | undefined>,
): Record<string, TransitionSpec> {
  const result: Record<string, TransitionSpec> = {};
  for (let index = 0; index < clips.length - 1; index += 1) {
    const transition = sanitizeTransition(transitions[index]);
    result[`${clips[index].id}|${clips[index + 1].id}`] = {
      type: transition.type,
      durationSec: transition.durationSec,
    };
  }
  return result;
}

export function sanitizeExportMeta(meta: ExportMetaInput | null | undefined): Record<string, unknown> {
  const { themeId: _themeId, templateId: _templateId, rankOrder: _rankOrder, ...restMeta } = meta || {};
  const background = resolveProjectBackground(restMeta as { blurEnabled?: boolean; background?: Partial<BackgroundSpec> | null });
  const collaborativeRanking = restMeta?.collaborativeRanking
    ? {
        enabled: restMeta.collaborativeRanking.enabled,
        participants: (restMeta.collaborativeRanking.participants || []).map(
          ({ image: _image, ...participant }) => participant,
        ),
      }
    : undefined;

  return {
    ...restMeta,
    background,
    ...(collaborativeRanking ? { collaborativeRanking } : {}),
  };
}

export function createTauriExportPayload({
  files,
  clips,
  audioTrack = [],
  transitions,
  meta,
  exportConfig,
  ratingOverlayBlobs = [],
  imageOverlaysByClip = [],
  textOverlaysByClip = [],
}: ExportRequestParams): TauriExportPayload {
  const referencedFileIds = new Set<string>();
  clips.forEach((clip) => {
    if (clip.fileId) referencedFileIds.add(clip.fileId);
    if (clip.pip?.enabled && clip.pip.fileId) referencedFileIds.add(clip.pip.fileId);
  });
  audioTrack.forEach((item) => {
    if (item.fileId) referencedFileIds.add(item.fileId);
  });
  const exportFiles = files.filter((file) => referencedFileIds.has(file.id));
  const missingMedia = exportFiles.filter((file) => !file.mediaId);
  if (missingMedia.length > 0) {
    const names = missingMedia.map((file) => file.name || file.id).join(', ');
    throw new Error(`No se puede exportar porque estos archivos no tienen un identificador nativo: ${names}. Vuelve a importarlos en la aplicación.`);
  }
  const imageOverlays: Blob[] = [];
  imageOverlaysByClip.forEach((clipOverlays) => {
    (clipOverlays || []).forEach((item) => {
      if (item?.blob) imageOverlays.push(item.blob);
    });
  });
  const textOverlays: Blob[] = [];
  textOverlaysByClip.forEach((clipOverlays) => {
    (clipOverlays || []).forEach((item) => {
      if (item?.blob) textOverlays.push(item.blob);
    });
  });
  return {
    mediaIds: exportFiles.map((file) => file.mediaId as string),
    clips: buildExportClips(exportFiles, clips, ratingOverlayBlobs, imageOverlaysByClip, textOverlaysByClip),
    audioTrack: buildExportAudioTrack(exportFiles, audioTrack),
    transitions: buildExportTransitions(clips, transitions),
    meta: sanitizeExportMeta(meta),
    exportConfig,
    ratingOverlays: ratingOverlayBlobs.filter((blob): blob is Blob => Boolean(blob)),
    imageOverlays,
    textOverlays,
  };
}
