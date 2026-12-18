import { memo, useMemo, type Ref } from 'react';
import CanvasWorkspace, { type CanvasClipStatus } from './CanvasWorkspace.tsx';
import VideoPreview from './VideoPreview.tsx';
import { usePlaybackClockSnapshot } from '../hooks/usePlaybackGlobalTime.ts';
import { globalTimeFromClipOffset, resolvePlayback, type TransitionSpec } from '../lib/transitions.ts';
import { hasCrop } from '../lib/crop.ts';
import type { ClipImageLayer } from '../lib/imageLayers.ts';
import type { ProjectClip, ProjectMeta } from '../lib/projectDocument.ts';
import type { TransformSpec } from '../lib/projectDefaults.ts';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

export interface VideoPreviewHandle {
  seekTo: (offsetWithinClip: number) => void;
  stepFrame: (direction: number) => void;
  startRewind: (speedMultiplier?: number) => void;
  stopRewind: () => void;
  setPlaybackSpeed: (rate: number) => void;
}

export interface PreviewIncomingClip {
  clip: ProjectClip;
  fileUrl: string | null;
  progress: number;
  type: string;
  sourceOffset: number;
}

export interface PreviewNextClip {
  clip: ProjectClip;
  fileUrl: string | null;
}

export interface PreviewStageProps {
  previewRef?: Ref<VideoPreviewHandle>;
  clips: ProjectClip[];
  transitions: TransitionSpec[];
  fileById: Record<string, ProjectMediaFile>;
  files: ProjectMediaFile[];
  activeClip: ProjectClip | null;
  activeClipIndex: number;
  meta: ProjectMeta;
  resolutionLabel?: string;
  showGuides: boolean;
  onToggleGuides: () => void;
  showSafeZone?: boolean;
  onToggleSafeZone?: () => void;
  selectedTextId: string | null;
  onSelectText: (textId: string | null) => void;
  onUpdateText: (id: string, partial: Record<string, unknown>) => void;
  onDuplicateText?: (textId: string) => void;
  onDeleteText?: (textId: string) => void;
  selectedImageId?: string | null;
  onSelectImage?: (imageId: string | null) => void;
  onUpdateImage?: (imageId: string, patch: Partial<ClipImageLayer>) => void;
  onDuplicateImage?: (imageId: string) => void;
  onDeleteImage?: (imageId: string) => void;
  onReorderImage?: (imageId: string, direction: number) => void;
  onTransformChange: (transform: TransformSpec) => void;
  isPlaying: boolean;
  onTimeUpdate: (sourceOffset: number, clipId?: string) => void;
  onClipEnded: (clipId?: string) => void;
  onPlayStateChange?: (playing: boolean) => void;
  mobile?: boolean;
}

function formatMobileTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0';
  const minutes = Math.floor(seconds / 60);
  const wholeSeconds = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${minutes.toString().padStart(2, '0')}:${wholeSeconds.toString().padStart(2, '0')}.${tenths}`;
}

export default memo(function PreviewStage({
  previewRef,
  clips,
  transitions,
  fileById,
  files,
  activeClip,
  activeClipIndex,
  meta,
  resolutionLabel,
  showGuides,
  onToggleGuides,
  showSafeZone,
  onToggleSafeZone,
  selectedTextId,
  onSelectText,
  onUpdateText,
  onDuplicateText,
  onDeleteText,
  selectedImageId,
  onSelectImage,
  onUpdateImage,
  onDuplicateImage,
  onDeleteImage,
  onReorderImage,
  onTransformChange,
  isPlaying,
  onTimeUpdate,
  onClipEnded,
  onPlayStateChange,
  mobile = false,
}: PreviewStageProps) {
  const clock = usePlaybackClockSnapshot();
  const globalTime = clock.clipId
    ? globalTimeFromClipOffset(clips, transitions, clock.clipId, clock.offset)
    : 0;
  const playback = resolvePlayback(clips, transitions, globalTime);
  const previewClip = (playback.index >= 0 ? clips[playback.index] : activeClip) ?? null;
  const previewFile = previewClip?.fileId ? (fileById[previewClip.fileId] ?? null) : null;
  const incomingClip = playback.incoming ? clips[playback.incoming.index] : undefined;
  const incoming: PreviewIncomingClip | null = playback.incoming && incomingClip
    ? {
        clip: incomingClip,
        fileUrl: (incomingClip.fileId ? fileById[incomingClip.fileId]?.url : null) || null,
        progress: playback.incoming.progress,
        type: playback.incoming.type,
        sourceOffset: playback.incoming.sourceOffset,
      }
    : null;
  const nextClip = useMemo<PreviewNextClip | null>(() => {
    const nextIdx = (playback.index >= 0 ? playback.index : activeClipIndex) + 1;
    if (nextIdx < 0 || nextIdx >= clips.length) return null;
    const candidate = clips[nextIdx];
    const nextFileId = candidate.fileId;
    const url = (nextFileId ? fileById[nextFileId]?.url : null) || null;
    if (!url) return null;
    return { clip: candidate, fileUrl: url };
  }, [playback.index, activeClipIndex, clips, fileById]);

  const clockMatchesActive = clock.clipId === activeClip?.id;
  const previewOffset = playback.index >= 0
    ? playback.sourceOffset
    : (clockMatchesActive ? clock.offset : 0);

  const clipStatus = useMemo<CanvasClipStatus | null>(() => {
    if (!previewClip) return null;
    const speed = previewClip.speed || 1;
    const sourceDuration = Math.max(0, (Number(previewClip.sourceEnd) || 0) - (Number(previewClip.sourceStart) || 0));
    return {
      current: Math.max(0, (Number(previewOffset) || 0) / speed),
      duration: sourceDuration / speed,
      isIntro: previewClip.templatePhase === 'intro' || previewClip.videoLayout === 'cover',
      isCropped: hasCrop(previewClip.crop),
      isMuted: Boolean(previewClip.audio?.mute),
      transitionType: incoming?.type || null,
    };
  }, [previewClip, previewOffset, incoming?.type]);

  return (
    <CanvasWorkspace
      activeFileName={previewFile?.name || null}
      activeClipIndex={playback.index >= 0 ? playback.index : activeClipIndex}
      clipsCount={clips.length}
      showGuides={showGuides}
      onToggleGuides={onToggleGuides}
      showSafeZone={showSafeZone}
      onToggleSafeZone={onToggleSafeZone}
      resolutionLabel={resolutionLabel}
      clipStatus={clipStatus}
      variant={mobile ? 'mobile' : 'desktop'}
    >
      <VideoPreview
        ref={previewRef}
        clip={previewClip}
        fileUrl={previewFile ? previewFile.url : null}
        nextClip={nextClip}
        nextClipFileUrl={nextClip?.fileUrl ?? null}
        isPlaying={isPlaying}
        onTimeUpdate={onTimeUpdate}
        onClipEnded={onClipEnded}
        onPlayStateChange={onPlayStateChange}
        meta={meta}
        onTransformChange={onTransformChange}
        selectedTextId={selectedTextId}
        onSelectText={onSelectText}
        onUpdateText={onUpdateText}
        onDuplicateText={onDuplicateText}
        onDeleteText={onDeleteText}
        selectedImageId={selectedImageId}
        onSelectImage={onSelectImage}
        onUpdateImage={onUpdateImage}
        onDuplicateImage={onDuplicateImage}
        onDeleteImage={onDeleteImage}
        onReorderImage={onReorderImage}
        currentOffset={previewOffset}
        files={files}
        showGuides={showGuides}
        showSafeZone={showSafeZone}
        incoming={incoming}
        showMobileOverlay={mobile}
        mobileTimeLabel={formatMobileTime(globalTime)}
      />
    </CanvasWorkspace>
  );
});
