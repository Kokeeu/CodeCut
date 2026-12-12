import { memo, useMemo } from 'react';
import CanvasWorkspace from './CanvasWorkspace.jsx';
import VideoPreview from './VideoPreview.jsx';
import { usePlaybackClockSnapshot } from '../hooks/usePlaybackGlobalTime.js';
import { globalTimeFromClipOffset, resolvePlayback } from '../lib/transitions.js';
import { hasCrop } from '../lib/crop.js';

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
  onTransformChange,
  isPlaying,
  onTimeUpdate,
  onClipEnded,
  onPlayStateChange,
}) {
  const clock = usePlaybackClockSnapshot();
  const globalTime = clock.clipId
    ? globalTimeFromClipOffset(clips, transitions, clock.clipId, clock.offset)
    : 0;
  const playback = resolvePlayback(clips, transitions, globalTime);
  const previewClip = playback.index >= 0 ? clips[playback.index] : activeClip;
  const previewFile = previewClip ? fileById[previewClip.fileId] : null;
  const incoming = playback.incoming && clips[playback.incoming.index]
    ? {
        clip: clips[playback.incoming.index],
        fileUrl: fileById[clips[playback.incoming.index].fileId]?.url || null,
        progress: playback.incoming.progress,
        type: playback.incoming.type,
        sourceOffset: playback.incoming.sourceOffset,
      }
    : null;
  const nextClipFileUrl = useMemo(() => {
    const nextIdx = (playback.index >= 0 ? playback.index : activeClipIndex) + 1;
    if (nextIdx < 0 || nextIdx >= clips.length) return null;
    return fileById[clips[nextIdx].fileId]?.url || null;
  }, [playback.index, activeClipIndex, clips, fileById]);

  const clockMatchesActive = clock.clipId === activeClip?.id;
  const previewOffset = playback.index >= 0
    ? playback.sourceOffset
    : (clockMatchesActive ? clock.offset : 0);

  const clipStatus = useMemo(() => {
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
    >
      <VideoPreview
        ref={previewRef}
        clip={previewClip}
        fileUrl={previewFile ? previewFile.url : null}
        nextClipFileUrl={nextClipFileUrl}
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
        currentOffset={previewOffset}
        files={files}
        showGuides={showGuides}
        showSafeZone={showSafeZone}
        incoming={incoming}
      />
    </CanvasWorkspace>
  );
});
