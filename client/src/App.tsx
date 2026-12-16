import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import VideoUploader from './components/VideoUploader.tsx';
import YouTubeImporter from './components/YouTubeImporter.tsx';
import PreviewStage from './components/PreviewStage.tsx';
import type { VideoPreviewHandle } from './components/VideoPreview.tsx';
import TopBar from './components/TopBar.tsx';
import LeftSidebar from './components/LeftSidebar.tsx';
import PropertiesPanel from './components/PropertiesPanel.tsx';
import ToolRail from './components/ToolRail.tsx';
import EditorShell from './components/EditorShell.tsx';
import TimelineDock from './components/TimelineDock.tsx';
import RestoreBanner from './components/RestoreBanner.tsx';
import ConfirmDialog from './components/ConfirmDialog.tsx';
import ToastContainer from './components/ToastContainer.tsx';
import MobileDrawer from './components/MobileDrawer.tsx';
import BottomSheet from './components/BottomSheet.tsx';
import PendingFilesBanner from './components/PendingFilesBanner.tsx';
import FullscreenLoader from './components/FullscreenLoader.tsx';
import useToast from './hooks/useToast.ts';
import useEditor from './hooks/useEditor.ts';
import useProjectAutosave from './hooks/useProjectAutosave.ts';
import useExitConfirmation from './hooks/useExitConfirmation.ts';
import useProjectState, { type ApplyTemplateOptions, type ProjectMediaFile } from './hooks/useProjectState.ts';
import useWorkspaceLayout from './hooks/useWorkspaceLayout.ts';
import { getTrackWidth, clampZoom, getFitZoom } from './lib/timelineScale.ts';
import { TEMPLATES, type TemplateDef } from './lib/projectDefaults.ts';
import { getPlaybackClock } from './lib/playbackClock.ts';
import { getClipStarts, resolvePlayback, resolveTransitionDurations, clipSelectSourceOffset, clipAdvanceSourceOffset } from './lib/transitions.ts';
import { MAX_MEDIA_FILES } from './lib/mediaImport.ts';
import { backend } from './lib/backend/index.ts';
import type { Unsubscribe } from './lib/backend/adapter.ts';
import { DEFAULT_EXPORT_CONFIG, getExportEncodingSummary, type ExportConfig } from './lib/exportSettings.ts';
import { clearStyledBadgePreviewCache } from './lib/textBadgeOverlay.ts';
import type { ProjectText } from './lib/projectDocument.ts';

const MediaPreviewModal = lazy(() => import('./components/MediaPreviewModal.tsx'));
const CollaborativeTopDialog = lazy(() => import('./components/CollaborativeTopDialog.tsx'));
const QuickTextsDialog = lazy(() => import('./components/QuickTextsDialog.tsx'));
const ShortcutOverlay = lazy(() => import('./components/ShortcutOverlay.tsx'));

interface ConfirmActionState {
  title: string;
  message: string;
  onConfirm: () => void;
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => (
    typeof window !== 'undefined' ? window.matchMedia(query).matches : true
  ));

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const media = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    setMatches(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}


export default function App() {
  const project = useProjectState();
  const {
    files, clips, transitions, meta, setMeta,
    activeClipId, setCurrentOffset, selectedTextId, setSelectedTextId,
    fileById, activeClip, activeFile, pendingFiles, undo,
    handleFilesAdded, handleAddClip, handleDeleteClip, handleDuplicateClip, handleReorder,
    handleTrimChange, handleTrimClipById, handleTransformChange, handleCropChange, handleApplyCropsBatch, handleSpeedChange, handleAudioChange, handlePipChange,
    handleCollaborativeRatingChange,
    handleUpdateCollaborativeTop,
    handlePrepareCollaborativeClips,
    handleDeleteFile,
    handleAddText, handleAddTextsBatch, handleUpdateText, handleUpdateTextByClip, handleDeleteText, handleDuplicateText, handleReorderText,
    handleApplyTextStyleToAll, handleCopyTextToAll, handleSyncTextContentToAll, handleBatchUpdateTexts, handleAutofillTextsFromFiles, handleAutoStackTexts,
    handleChangeRankOrder, handleChangeClipPhase, handleApplyTemplateToClip,
    handleSplit, handleTransitionChange, handleApplyTransitionToAll,
    handleSelectClip, handleApplyTemplate, handleApplyTheme, handleReset, handleSaveProject, handleLoadProject,
    handleRestore, handleRelinkFile,
  } = project;

  const [isPlaying, setIsPlaying] = useState(false);
  const [mediaPreviewId, setMediaPreviewId] = useState<string | null>(null);
  const mediaPreviewFile = mediaPreviewId ? fileById[mediaPreviewId] : undefined;
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [showGuides, setShowGuides] = useState(false);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showTopData, setShowTopData] = useState(false);
  const [showQuickTexts, setShowQuickTexts] = useState(false);
  const [exportConfig, setExportConfig] = useState<ExportConfig>(() => ({
    ...DEFAULT_EXPORT_CONFIG,
    hardwareAcceleration: backend.capabilities.platform === 'android',
  }));
  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
  const [mobileRightOpen, setMobileRightOpen] = useState(false);
  const [activeTool, setActiveTool] = useState('media');
  const [timelineContainer, setTimelineContainer] = useState<HTMLDivElement | null>(null);
  const [nativeDropBusy, setNativeDropBusy] = useState(false);
  const toast = useToast();
  const workspaceLayout = useWorkspaceLayout();
  const previewRef = useRef<VideoPreviewHandle | null>(null);
  const filesRef = useRef(files);
  filesRef.current = files;
  const handleFilesAddedRef = useRef(handleFilesAdded);
  handleFilesAddedRef.current = handleFilesAdded;
  const shuttleRef = useRef({ direction: 0, level: 0 });
  const advancingRef = useRef(false);
  const textAnimationTimerRef = useRef<number | null>(null);

  const handleOpenMediaPreview = useCallback((fileId: string) => {
    if (!fileById[fileId]?.url || fileById[fileId]._pending) return;
    shuttleRef.current = { direction: 0, level: 0 };
    previewRef.current?.stopRewind();
    previewRef.current?.setPlaybackSpeed(1);
    setIsPlaying(false);
    setMediaPreviewId(fileId);
  }, [fileById]);

  const handleCloseMediaPreview = useCallback(() => {
    setMediaPreviewId(null);
  }, []);

  const handleOpenTopData = useCallback(() => {
    shuttleRef.current = { direction: 0, level: 0 };
    previewRef.current?.stopRewind();
    previewRef.current?.setPlaybackSpeed(1);
    setIsPlaying(false);
    setShowTopData(true);
  }, []);

  const handleCloseTopData = useCallback(() => setShowTopData(false), []);

  const handleOpenQuickTexts = useCallback(() => {
    shuttleRef.current = { direction: 0, level: 0 };
    previewRef.current?.stopRewind();
    previewRef.current?.setPlaybackSpeed(1);
    setIsPlaying(false);
    setShowQuickTexts(true);
  }, []);

  const handleCloseQuickTexts = useCallback(() => setShowQuickTexts(false), []);

  const handleApplyEditorTemplate = useCallback((template: TemplateDef, options?: ApplyTemplateOptions) => {
    handleApplyTemplate(template, options);
    if (template?.collaborativeRanking && clips.length) handleOpenTopData();
  }, [handleApplyTemplate, handleOpenTopData, clips.length]);

  const { totalDuration, snapPoints } = useEditor(clips, transitions);

  const trackWidth = useMemo(
    () => getTrackWidth(clips, transitions, timelineZoom),
    [clips, transitions, timelineZoom]
  );

  const activeClipIndex = useMemo(
    () => clips.findIndex((clip) => clip.id === activeClipId),
    [clips, activeClipId]
  );

  const fileUsage = useMemo(() => {
    const usage: Record<string, { clips: number; pip: number }> = Object.fromEntries(
      files.map((file) => [file.id, { clips: 0, pip: 0 }])
    );
    clips.forEach((clip) => {
      if (clip.fileId && usage[clip.fileId]) usage[clip.fileId].clips += 1;
      if (clip.pip?.fileId && usage[clip.pip.fileId]) usage[clip.pip.fileId].pip += 1;
    });
    return usage;
  }, [files, clips]);

  const previewPoster = useMemo(
    () => activeFile?.thumbnail || files.find((file) => file.thumbnail && !file._pending)?.thumbnail || null,
    [activeFile, files]
  );

  const exportSummary = useMemo(
    () => getExportEncodingSummary(exportConfig),
    [exportConfig]
  );

  const handleTimelineZoomChange = useCallback((zoom: number) => {
    setTimelineZoom(clampZoom(zoom));
  }, []);

  const handleToggleGuides = useCallback(() => {
    setShowGuides((guides) => !guides);
  }, []);

  const handleToggleSafeZone = useCallback(() => {
    setShowSafeZone((safe) => !safe);
  }, []);

  const handleFitZoom = useCallback(() => {
    if (!timelineContainer || totalDuration <= 0) return;
    setTimelineZoom(getFitZoom(totalDuration, timelineContainer.clientWidth));
    timelineContainer.scrollLeft = 0;
  }, [timelineContainer, totalDuration]);

  const handleStepFrame = useCallback((direction: number) => {
    if (isPlaying) return;
    previewRef.current?.stepFrame(direction);
  }, [isPlaying]);

  const handleDuplicateActiveClip = useCallback(() => {
    if (!activeClip) return;
    handleDuplicateClip(activeClip.id);
  }, [activeClip, handleDuplicateClip]);

  const handleSeek = useCallback((offsetWithinClip: number) => {
    previewRef.current?.seekTo(offsetWithinClip);
    setCurrentOffset(offsetWithinClip);
  }, [setCurrentOffset]);

  const handlePlayTextAnimation = useCallback((text: ProjectText | null | undefined) => {
    if (!text || !activeClip) return;
    const clipDuration = Math.max(0, (activeClip.sourceEnd ?? 0) - (activeClip.sourceStart ?? 0));
    const speed = Math.max(0.25, Number(activeClip.speed) || 1);
    const start = Math.max(0, Number(text.startOffset) || 0);
    const end = text.endOffset == null
      ? clipDuration
      : Math.min(clipDuration, Math.max(start, Number(text.endOffset)));
    const visibleOutputSec = Math.max(0, (end - start) / speed);
    shuttleRef.current = { direction: 0, level: 0 };
    previewRef.current?.stopRewind();
    previewRef.current?.setPlaybackSpeed(1);
    handleSeek(start);
    setIsPlaying(true);
    if (textAnimationTimerRef.current) window.clearTimeout(textAnimationTimerRef.current);
    textAnimationTimerRef.current = window.setTimeout(() => {
      setIsPlaying(false);
      textAnimationTimerRef.current = null;
    }, Math.max(600, Math.min(1500, visibleOutputSec * 1000)));
  }, [activeClip, handleSeek]);

  useEffect(() => () => {
    if (textAnimationTimerRef.current) window.clearTimeout(textAnimationTimerRef.current);
  }, []);

  useEffect(() => {
    if (!textAnimationTimerRef.current) return;
    window.clearTimeout(textAnimationTimerRef.current);
    textAnimationTimerRef.current = null;
  }, [activeClipId]);

  const handleGlobalSeek = useCallback((globalTime: number) => {
    const hit = resolvePlayback(clips, transitions, globalTime);
    if (hit.index < 0) return;
    const clip = clips[hit.index];
    if (clip.id !== activeClipId) {
      handleSelectClip(clip.id, hit.sourceOffset);
    } else {
      setCurrentOffset(hit.sourceOffset);
      previewRef.current?.seekTo(hit.sourceOffset);
    }
  }, [clips, transitions, activeClipId, handleSelectClip, setCurrentOffset]);

  const handleClipEnded = useCallback((clipId?: string | null) => {
    const idx = clips.findIndex((c) => c.id === (clipId || activeClipId));
    if (idx >= 0 && idx < clips.length - 1) {
      advancingRef.current = true;
      handleSelectClip(clips[idx + 1].id, clipAdvanceSourceOffset(clips, transitions, idx + 1));
      return;
    }
    setIsPlaying(false);
    if (clips.length > 0) {
      const first = clips[0];
      if (first.id === activeClipId) {
        setCurrentOffset(0);
        previewRef.current?.seekTo(0);
      } else {
        handleSelectClip(first.id, 0);
      }
    }
  }, [clips, transitions, activeClipId, handleSelectClip, setCurrentOffset]);

  const handleTimelineSelect = useCallback((clipId: string) => {
    const idx = clips.findIndex((c) => c.id === clipId);
    if (idx < 0) return;
    setSelectedTextId(null);
    const sourceOffset = clipSelectSourceOffset(clips, transitions, idx);
    if (clipId === activeClipId) {
      setCurrentOffset(sourceOffset);
      previewRef.current?.seekTo(sourceOffset);
      return;
    }
    handleSelectClip(clipId, sourceOffset);
  }, [clips, transitions, activeClipId, handleSelectClip, setSelectedTextId, setCurrentOffset]);

  const handleTimelineSelectText = useCallback((clipId: string, textId: string) => {
    if (clipId !== activeClipId) {
      const clip = clips.find((c) => c.id === clipId);
      const text = clip?.texts?.find((t) => t.id === textId);
      const offset = Math.max(0, Number(text?.startOffset) || 0);
      handleSelectClip(clipId, offset);
    }
    setSelectedTextId(textId);
  }, [activeClipId, clips, handleSelectClip, setSelectedTextId]);

  const handlePreviewTransition = useCallback((seamIndex: number) => {
    if (seamIndex < 0 || seamIndex >= clips.length - 1) return;
    const starts = getClipStarts(clips, transitions);
    const durs = resolveTransitionDurations(clips, transitions);
    const transDur = durs[seamIndex] || 0;
    const seamStart = starts[seamIndex + 1] || 0;
    const seekTime = Math.max(0, seamStart - 0.6);
    shuttleRef.current = { direction: 0, level: 0 };
    previewRef.current?.stopRewind();
    previewRef.current?.setPlaybackSpeed(1);
    handleGlobalSeek(seekTime);
    setIsPlaying(true);
    if (textAnimationTimerRef.current) window.clearTimeout(textAnimationTimerRef.current);
    textAnimationTimerRef.current = window.setTimeout(() => {
      setIsPlaying(false);
      textAnimationTimerRef.current = null;
    }, Math.max(1200, Math.round((transDur + 1.2) * 1000)));
  }, [clips, transitions, handleGlobalSeek]);

  const handlePreviewTime = useCallback((sourceOffset: number, clipId?: string | null) => {
    if (advancingRef.current) return;
    const playClipId = clipId || activeClipId;
    if (!playClipId) return;
    if (playClipId !== activeClipId) {
      const activeIdx = clips.findIndex((c) => c.id === activeClipId);
      const playIdx = clips.findIndex((c) => c.id === playClipId);
      if (isPlaying && activeIdx >= 0 && playIdx >= 0 && playIdx < activeIdx) return;
      handleSelectClip(playClipId, sourceOffset);
      return;
    }
    setCurrentOffset(sourceOffset, playClipId);
  }, [clips, activeClipId, isPlaying, handleSelectClip, setCurrentOffset]);

  useEffect(() => {
    advancingRef.current = false;
  }, [activeClipId]);

  const requestDeleteClipById = useCallback((clipId: string) => {
    if (clips.length <= 1) return;
    const index = clips.findIndex((c) => c.id === clipId);
    if (index < 0) return;
    setConfirmAction({
      title: 'Eliminar clip',
      message: `¿Quieres eliminar el clip ${index + 1}?`,
      onConfirm: () => {
        handleDeleteClip(clipId);
        setConfirmAction(null);
      },
    });
  }, [clips, handleDeleteClip]);

  const requestDeleteClip = useCallback(() => {
    if (!activeClip) return;
    requestDeleteClipById(activeClip.id);
  }, [activeClip, requestDeleteClipById]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (mediaPreviewFile || confirmAction || showQuickTexts) return;
      if (showTopData && meta.collaborativeRanking?.enabled) return;
      if (showShortcuts && e.key !== '?' && e.key !== 'Escape') return;
      if (!showShortcuts && document.querySelector('[data-modal-open="true"]')) return;
      const targetEl = e.target instanceof Element ? e.target : null;
      if (targetEl?.closest('input,select,textarea,[contenteditable]')) return;
      if (e.key === ' ' && targetEl?.closest('button,summary,a,[role="button"],[role="separator"]')) return;
      const selected = (activeClip?.texts || []).find((text) => text.id === selectedTextId) || null;
      const withCtrl = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();
      if (withCtrl && keyLower === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo.undo();
      } else if (withCtrl && (keyLower === 'y' || (keyLower === 'z' && e.shiftKey))) {
        e.preventDefault();
        undo.redo();
      } else if (withCtrl && keyLower === 'd') {
        e.preventDefault();
        if (selected) handleDuplicateText(selected.id);
        else if (activeClip) handleDuplicateClip(activeClip.id);
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        if (selected) handleDeleteText(selected.id);
        else if (activeClip) requestDeleteClip();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        handleSplit();
      } else if (e.key === ' ') {
        e.preventDefault();
        if (textAnimationTimerRef.current) {
          window.clearTimeout(textAnimationTimerRef.current);
          textAnimationTimerRef.current = null;
        }
        shuttleRef.current = { direction: 0, level: 0 };
        previewRef.current?.stopRewind();
        setIsPlaying((p) => !p);
      } else if (e.key === '[' || e.key === ']') {
        e.preventDefault();
        const direction = e.key === ']' ? 1 : -1;
        const target = activeClipIndex + direction;
        if (target >= 0 && target < clips.length) handleSelectClip(clips[target].id, 0);
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        if (selected) {
          const step = e.shiftKey ? 20 : 2;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          handleUpdateText(selected.id, {
            x: Math.round((Number(selected.x) || 0) + dx),
            y: Math.round((Number(selected.y) || 0) + dy),
          });
        } else if (!isPlaying && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
          const frames = e.shiftKey ? 10 : 1;
          previewRef.current?.stepFrame(e.key === 'ArrowLeft' ? -frames : frames);
        }
      } else if (e.key === 'i' || e.key === 'I') {
        if (!activeClip) return;
        e.preventDefault();
        const clock = getPlaybackClock();
        const offset = clock.clipId === activeClip.id ? clock.offset : 0;
        const sourceStart = activeClip.sourceStart ?? 0;
        const sourceEnd = activeClip.sourceEnd ?? 0;
        const playhead = sourceStart + offset;
        if (playhead >= sourceEnd - 0.1) return;
        handleTrimClipById(activeClip.id, { sourceStart: playhead, sourceEnd });
        handleSeek(0);
      } else if (e.key === 'o' || e.key === 'O') {
        if (!activeClip) return;
        e.preventDefault();
        const clock = getPlaybackClock();
        const offset = clock.clipId === activeClip.id ? clock.offset : 0;
        const sourceStart = activeClip.sourceStart ?? 0;
        const playhead = sourceStart + offset;
        if (playhead <= sourceStart + 0.1) return;
        handleTrimClipById(activeClip.id, { sourceStart, sourceEnd: playhead });
      } else if (e.key === 'm' || e.key === 'M') {
        if (!activeClip) return;
        e.preventDefault();
        const audio = activeClip.audio || { volume: 1, mute: false, fadeIn: 0, fadeOut: 0 };
        handleAudioChange({ ...audio, mute: !audio.mute });
      } else if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        const s = shuttleRef.current;
        previewRef.current?.stopRewind();
        if (s.direction === -1) {
          s.level = Math.min(4, s.level + 1);
        } else {
          s.direction = -1;
          s.level = 1;
        }
        setIsPlaying(false);
        previewRef.current?.startRewind(s.level);
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        shuttleRef.current = { direction: 0, level: 0 };
        previewRef.current?.stopRewind();
        previewRef.current?.setPlaybackSpeed(1);
        setIsPlaying(false);
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        const s = shuttleRef.current;
        previewRef.current?.stopRewind();
        if (s.direction === 1) {
          s.level = Math.min(4, s.level + 1);
          previewRef.current?.setPlaybackSpeed(Math.pow(2, s.level - 1));
        } else {
          s.direction = 1;
          s.level = 1;
          setIsPlaying(true);
          previewRef.current?.setPlaybackSpeed(1);
        }
      } else if (e.key === '?') {
        e.preventDefault();
        setShowShortcuts((s) => !s);
      } else if (e.key === 'Escape') {
        setShowShortcuts(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    handleSplit, undo, isPlaying, mediaPreviewFile, showTopData, showQuickTexts,
    showShortcuts, confirmAction, meta.collaborativeRanking?.enabled, activeClip, activeClipIndex,
    clips, selectedTextId, handleDeleteText, handleDuplicateText, handleDuplicateClip,
    handleUpdateText, handleAudioChange, handleTrimClipById, handleSeek, handleSelectClip,
    requestDeleteClip,
  ]);

  const hasFiles = files.length > 0;
  const { showConfirm, confirmExit, cancelExit } = useExitConfirmation(hasFiles);

  const autosaveFiles = useMemo(() => files.map((f) => ({
    id: f.id,
    name: f.name,
    duration: f.duration,
    waveform: Array.isArray(f.waveform)
      ? f.waveform.map((peak) => Math.round((Number(peak) || 0) * 100) / 100)
      : null,
    filmstripBase64: f.filmstripBase64,
    ...(f.sourcePath ? { sourcePath: f.sourcePath } : {}),
    ...(f.sourceUri ? { sourceUri: f.sourceUri } : {}),
    ...(f.mediaFingerprint ? { mediaFingerprint: f.mediaFingerprint } : {}),
  })), [files]);

  const autosaveState = useProjectAutosave({
    files: autosaveFiles,
    clips,
    transitions,
    meta,
  });

  const onRestore = useCallback(async () => {
    const data = await autosaveState.restore();
    if (!data) return;
    await handleRestore({
      ...data,
      files: data.files.map((f) => ({
        ...f,
        sourcePath: f.sourcePath ?? undefined,
        sourceUri: f.sourceUri ?? undefined,
        mediaFingerprint: f.mediaFingerprint ?? undefined,
      })),
    });
  }, [autosaveState, handleRestore]);

  const onRelinkFile = useCallback(async (file: ProjectMediaFile | null | undefined) => {
    if (!file?.id) return false;
    return handleRelinkFile(file.id);
  }, [handleRelinkFile]);

  useEffect(() => {
    if (!backend.capabilities.dragDropEnabled || !backend.media.onNativeDrop) return undefined;
    let unsubscribe: Unsubscribe | null = null;
    let cancelled = false;
    backend.media.onNativeDrop({
      getQuota: () => {
        const currentFiles = filesRef.current;
        return {
          remainingSlots: Math.max(0, MAX_MEDIA_FILES - currentFiles.length),
          pendingNames: new Set(currentFiles.filter((file) => file._pending).map((file) => file.name)),
        };
      },
      onStart: () => setNativeDropBusy(true),
      onFiles: (metas) => {
        if (!metas || metas.length === 0) return;
        const result = handleFilesAddedRef.current(metas);
        if (result?.rejected > 0) {
          toast.error(`No se ${result.rejected === 1 ? 'pudo añadir' : 'pudieron añadir'} ${result.rejected} video${result.rejected === 1 ? '' : 's'} porque la biblioteca está llena.`);
        }
      },
      onError: (err) => {
        toast.error(err?.message || 'No se pudieron importar los archivos arrastrados.');
      },
      onEnd: () => setNativeDropBusy(false),
    }).then((fn) => {
      if (cancelled) fn();
      else unsubscribe = fn;
    }).catch((err: unknown) => {
      if (!cancelled) {
        const msg = err instanceof Error ? err.message : '';
        toast.error(msg || 'No se pudo activar la recepción de archivos arrastrados.');
      }
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [toast]);

  const isDesktop = useMediaQuery('(min-width: 1280px)');
  const isTablet = useMediaQuery('(min-width: 768px)');
  const { setLeftOpen, setRightOpen, toggleLeft, toggleRight } = workspaceLayout;

  const handleToolSelect = useCallback((tool: string) => {
    if (isDesktop) {
      if (tool === activeTool && workspaceLayout.leftOpen) {
        setLeftOpen(false);
        return;
      }
      setActiveTool(tool);
      setLeftOpen(true);
      return;
    }
    if (tool === activeTool && mobileLeftOpen) {
      setMobileLeftOpen(false);
      return;
    }
    setActiveTool(tool);
    setMobileRightOpen(false);
    setMobileLeftOpen(true);
  }, [activeTool, isDesktop, workspaceLayout.leftOpen, mobileLeftOpen, setLeftOpen]);

  const handleToggleMedia = useCallback(() => {
    if (isDesktop) {
      toggleLeft();
    } else {
      setMobileRightOpen(false);
      setMobileLeftOpen((open) => !open);
    }
  }, [isDesktop, toggleLeft]);

  const handleToggleProperties = useCallback(() => {
    if (isDesktop) {
      toggleRight();
    } else {
      setMobileLeftOpen(false);
      setMobileRightOpen((open) => !open);
    }
  }, [isDesktop, toggleRight]);

  const handleCloseMedia = useCallback(() => {
    if (isDesktop) {
      setLeftOpen(false);
    } else {
      setMobileLeftOpen(false);
    }
  }, [isDesktop, setLeftOpen]);

  const handleCloseProperties = useCallback(() => {
    if (isDesktop) {
      setRightOpen(false);
    } else {
      setMobileRightOpen(false);
    }
  }, [isDesktop, setRightOpen]);

  const handlePlayPause = useCallback(() => {
    if (textAnimationTimerRef.current) {
      window.clearTimeout(textAnimationTimerRef.current);
      textAnimationTimerRef.current = null;
    }
    shuttleRef.current = { direction: 0, level: 0 };
    previewRef.current?.stopRewind();
    setIsPlaying((playing) => !playing);
  }, []);

  const handleOpenShortcuts = useCallback(() => setShowShortcuts(true), []);

  const requestResetProject = useCallback(() => {
    setConfirmAction({
      title: 'Reiniciar proyecto',
      message: 'Se eliminarán todos los clips y archivos del proyecto. ¿Quieres continuar?',
      onConfirm: () => {
        handleReset();
        clearStyledBadgePreviewCache();
        autosaveState.dismiss();
        setConfirmAction(null);
        setIsPlaying(false);
      },
    });
  }, [handleReset, autosaveState]);

  return (
    <div className="h-full flex flex-col bg-editor-bg studio-shell">
      <RestoreBanner onRestore={onRestore} onDismiss={autosaveState.dismiss} hasData={autosaveState.hasSavedData} />
      <PendingFilesBanner files={pendingFiles} onRelinkFile={backend.project?.relinkMediaFile ? onRelinkFile : undefined} />
      <TopBar
        files={files}
        clips={clips}
        transitions={transitions}
        meta={meta}
        totalDuration={totalDuration}
        onSave={handleSaveProject}
        onLoad={handleLoadProject}
        onReset={requestResetProject}
        exportConfig={exportConfig}
        onExportConfigChange={setExportConfig}
        canUndo={undo.canUndo}
        canRedo={undo.canRedo}
        onUndo={undo.undo}
        onRedo={undo.redo}
        onToggleLeftPanel={handleToggleMedia}
        onToggleRightPanel={handleToggleProperties}
        onOpenShortcuts={backend.capabilities.keyboardShortcutsEnabled ? handleOpenShortcuts : undefined}
        leftPanelOpen={isDesktop ? workspaceLayout.leftOpen : mobileLeftOpen}
        rightPanelOpen={isDesktop ? workspaceLayout.rightOpen : mobileRightOpen}
        hasFiles={hasFiles}
        autosaveStatus={autosaveState.status}
      />

      {!hasFiles ? (
        <div className="flex-1 flex justify-center p-4 sm:p-8 overflow-y-auto relative">
          <div className="absolute inset-0 bg-grid-pattern bg-grid-md opacity-40 pointer-events-none [mask-image:radial-gradient(circle_at_center,black,transparent_76%)]" />
          <div className="w-full max-w-2xl my-auto flex flex-col gap-5 animate-fade-in relative z-10">
            <div className="text-center max-w-xl mx-auto">
              <span className="section-kicker">Espacio de video vertical</span>
              <h1 className="display-font mt-3 text-2xl sm:text-[32px] leading-tight font-bold tracking-[-0.03em] text-ink text-balance">
                Tu estudio vertical, listo para cortar.
              </h1>
              <p className="mt-2 text-xs sm:text-sm text-ink-muted leading-relaxed">
                Un flujo preciso para montar, diseñar y exportar contenido 9:16.
              </p>
            </div>
            <div className="landing-panel rounded-2xl p-2 sm:p-3">
              <VideoUploader onFilesAdded={handleFilesAdded} remainingSlots={MAX_MEDIA_FILES - files.length} compact={false} />
            </div>
            {backend.capabilities.youtubeEnabled && (
              <>
                <div className="flex items-center gap-3">
                  <div className="h-px bg-glass-border flex-1" />
                  <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-muted">o importa desde</span>
                  <div className="h-px bg-glass-border flex-1" />
                </div>
                <YouTubeImporter onFilesAdded={handleFilesAdded} currentFileCount={files.length} />
              </>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm text-ink-muted">
              <div className="p-4 rounded-xl bg-glass-panel border border-glass-border card-hover">
                <div className="flex items-center justify-between mb-3">
                  <div className="text-xs text-signal font-mono font-bold">01</div>
                  <span className="w-1.5 h-1.5 rounded-full bg-signal/70" />
                </div>
                <div className="font-semibold text-ink text-xs">Importa</div>
                <p className="text-[11px] leading-relaxed mt-1 text-ink-muted">
                  {backend.capabilities.youtubeEnabled
                    ? 'Sube archivos o trae enlaces de YouTube.'
                    : 'Elige videos directamente desde tu galería.'}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-glass-panel border border-glass-border card-hover">
                <div className="flex items-center justify-between mb-3">
                  <div className="text-xs text-accent font-mono font-bold">02</div>
                  <span className="w-1.5 h-1.5 rounded-full bg-accent/70" />
                </div>
                <div className="font-semibold text-ink text-xs">Edita</div>
                <p className="text-[11px] leading-relaxed mt-1 text-ink-muted">Corta, reordena y afina cada transición.</p>
              </div>
              <div className="p-4 rounded-xl bg-glass-panel border border-glass-border card-hover">
                <div className="flex items-center justify-between mb-3">
                  <div className="text-xs text-flare font-mono font-bold">03</div>
                  <span className="w-1.5 h-1.5 rounded-full bg-flare/70" />
                </div>
                <div className="font-semibold text-ink text-xs">Exporta</div>
                <p className="text-[11px] leading-relaxed mt-1 text-ink-muted">Entrega en 1080×1920, listo para publicar.</p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <EditorShell
          isDesktop={isDesktop}
          isTablet={isTablet}
          toolRail={(
            <ToolRail activeTool={activeTool} panelOpen={isDesktop ? workspaceLayout.leftOpen : mobileLeftOpen} onSelect={handleToolSelect} />
          )}
          assetPanel={(
            <LeftSidebar
              files={files}
              onAddClip={handleAddClip}
              onFilesAdded={handleFilesAdded}
              onPreviewFile={handleOpenMediaPreview}
              templates={TEMPLATES}
              onApplyTemplate={handleApplyEditorTemplate}
              onApplyTemplateToClip={handleApplyTemplateToClip}
              onApplyTheme={handleApplyTheme}
              activeThemeId={meta.themeId}
              hasClips={clips.length > 0}
              clips={clips}
              transitions={transitions}
              meta={meta}
              onMetaChange={setMeta}
              onAddText={handleAddText}
              onAddTextsBatch={handleAddTextsBatch}
              onUpdateText={handleUpdateText}
              onAutoStackTexts={handleAutoStackTexts}
              onOpenQuickTexts={handleOpenQuickTexts}
              onPlayStateChange={setIsPlaying}
              activeClip={activeClip}
              selectedTextId={selectedTextId}
              onSelectText={setSelectedTextId}
              onReorderText={handleReorderText}
              previewPoster={previewPoster}
              onDeleteFile={handleDeleteFile}
              onRelinkFile={backend.project?.relinkMediaFile ? onRelinkFile : undefined}
              fileUsage={fileUsage}
              activeTab={activeTool}
              onTabChange={setActiveTool}
              showTabs={false}
              onToggleCollapse={handleCloseMedia}
            />
          )}
          canvas={(
            <PreviewStage
              previewRef={previewRef}
              clips={clips}
              transitions={transitions}
              fileById={fileById}
              files={files}
              activeClip={activeClip}
              activeClipIndex={activeClipIndex}
              meta={meta}
              resolutionLabel={`${exportSummary.width} × ${exportSummary.height} · ${exportSummary.fps} fps`}
              showGuides={showGuides}
              onToggleGuides={handleToggleGuides}
              showSafeZone={showSafeZone}
              onToggleSafeZone={handleToggleSafeZone}
              selectedTextId={selectedTextId}
              onSelectText={setSelectedTextId}
              onUpdateText={handleUpdateText}
              onDuplicateText={handleDuplicateText}
              onDeleteText={handleDeleteText}
              onTransformChange={handleTransformChange}
              isPlaying={isPlaying}
              onTimeUpdate={handlePreviewTime}
              onClipEnded={handleClipEnded}
              onPlayStateChange={setIsPlaying}
            />
          )}
          timeline={(
            <TimelineDock
              height={workspaceLayout.timelineHeight}
              onHeightChange={workspaceLayout.setTimelineHeight}
              onHeightReset={workspaceLayout.resetTimelineHeight}
              transport={{
                isPlaying,
                onPlayPause: handlePlayPause,
                onStepFrame: handleStepFrame,
                onSplit: handleSplit,
                onDuplicate: handleDuplicateActiveClip,
                onDelete: requestDeleteClip,
                onFitZoom: handleFitZoom,
                clips,
                transitions,
                totalDuration,
                clipsCount: clips.length,
                canDelete: clips.length > 1,
                timelineZoom,
                onTimelineZoomChange: handleTimelineZoomChange,
              }}
              ruler={{
                totalDuration,
                onSeek: handleGlobalSeek,
                timelineZoom,
                trackWidth,
                scrollContainer: timelineContainer,
                snapPoints,
                clips,
                transitions,
              }}
              track={{
                ref: setTimelineContainer,
                clips,
                activeClipId,
                selectedTextId,
                transitions,
                fileById,
                onSelect: handleTimelineSelect,
                onSelectText: handleTimelineSelectText,
                onUpdateTextRange: handleUpdateTextByClip,
                onDelete: requestDeleteClipById,
                onDuplicate: handleDuplicateClip,
                onTrimClip: handleTrimClipById,
                onReorder: handleReorder,
                onTransitionChange: handleTransitionChange,
                onApplyTransitionToAll: handleApplyTransitionToAll,
                onPreviewTransition: handlePreviewTransition,
                timelineZoom,
                trackWidth,
                isPlaying,
              }}
            />
          )}
          inspector={(
            <PropertiesPanel
              meta={meta}
              onMetaChange={setMeta}
              activeClip={activeClip}
              activeFile={activeFile}
              activeClipIndex={activeClipIndex}
              selectedTextId={selectedTextId}
              onSelectText={setSelectedTextId}
              onAddText={handleAddText}
              onUpdateText={handleUpdateText}
              onDeleteText={handleDeleteText}
              onDuplicateText={handleDuplicateText}
              onPlayTextAnimation={handlePlayTextAnimation}
              onApplyTextStyleToAll={handleApplyTextStyleToAll}
              onCopyTextToAll={handleCopyTextToAll}
              onSyncTextContentToAll={handleSyncTextContentToAll}
              onChangeClipPhase={handleChangeClipPhase}
              onOpenQuickTexts={handleOpenQuickTexts}
              onSpeedChange={handleSpeedChange}
              onAudioChange={handleAudioChange}
              onPipChange={handlePipChange}
              onCollaborativeRatingChange={handleCollaborativeRatingChange}
              onOpenTopData={handleOpenTopData}
              onTrimChange={handleTrimChange}
              onTransformChange={handleTransformChange}
              onCropChange={handleCropChange}
              onApplyCropsBatch={handleApplyCropsBatch}
              onSeek={handleSeek}
              clips={clips}
              fileById={fileById}
              files={files}
              onClose={handleCloseProperties}
            />
          )}
          leftOpen={workspaceLayout.leftOpen}
          rightOpen={workspaceLayout.rightOpen}
          leftWidth={workspaceLayout.leftWidth}
          rightWidth={workspaceLayout.rightWidth}
          onLeftWidthChange={workspaceLayout.setLeftWidth}
          onRightWidthChange={workspaceLayout.setRightWidth}
          onLeftWidthReset={workspaceLayout.resetLeftWidth}
          onRightWidthReset={workspaceLayout.resetRightWidth}
          leftOverlayOpen={mobileLeftOpen}
          rightOverlayOpen={mobileRightOpen}
          onCloseLeftOverlay={() => setMobileLeftOpen(false)}
          onCloseRightOverlay={() => setMobileRightOpen(false)}
        />
      )}

      {hasFiles && !isTablet && (
        <>
          <MobileDrawer
            open={mobileLeftOpen}
            onClose={() => setMobileLeftOpen(false)}
            side="left"
            title="Medios y herramientas"
          >
            <LeftSidebar
              files={files}
              onAddClip={handleAddClip}
              onFilesAdded={handleFilesAdded}
              onPreviewFile={handleOpenMediaPreview}
              templates={TEMPLATES}
              onApplyTemplate={handleApplyEditorTemplate}
              onApplyTemplateToClip={handleApplyTemplateToClip}
              onApplyTheme={handleApplyTheme}
              activeThemeId={meta.themeId}
              hasClips={clips.length > 0}
              clips={clips}
              transitions={transitions}
              meta={meta}
              onMetaChange={setMeta}
              onAddText={handleAddText}
              onAddTextsBatch={handleAddTextsBatch}
              onUpdateText={handleUpdateText}
              onAutoStackTexts={handleAutoStackTexts}
              onOpenQuickTexts={handleOpenQuickTexts}
              onPlayStateChange={setIsPlaying}
              activeClip={activeClip}
              selectedTextId={selectedTextId}
              onSelectText={setSelectedTextId}
              onReorderText={handleReorderText}
              previewPoster={previewPoster}
              onDeleteFile={handleDeleteFile}
              onRelinkFile={backend.project?.relinkMediaFile ? onRelinkFile : undefined}
              fileUsage={fileUsage}
              activeTab={activeTool}
              onTabChange={setActiveTool}
              embedded
            />
          </MobileDrawer>

          <BottomSheet
            open={mobileRightOpen}
            onClose={() => setMobileRightOpen(false)}
            title="Inspector"
          >
            <PropertiesPanel
              meta={meta}
              onMetaChange={setMeta}
              activeClip={activeClip}
              activeFile={activeFile}
              activeClipIndex={activeClipIndex}
              selectedTextId={selectedTextId}
              onSelectText={setSelectedTextId}
              onAddText={handleAddText}
              onUpdateText={handleUpdateText}
              onDeleteText={handleDeleteText}
              onDuplicateText={handleDuplicateText}
              onPlayTextAnimation={handlePlayTextAnimation}
              onApplyTextStyleToAll={handleApplyTextStyleToAll}
              onCopyTextToAll={handleCopyTextToAll}
              onSyncTextContentToAll={handleSyncTextContentToAll}
              onChangeClipPhase={handleChangeClipPhase}
              onOpenQuickTexts={handleOpenQuickTexts}
              onSpeedChange={handleSpeedChange}
              onAudioChange={handleAudioChange}
              onPipChange={handlePipChange}
              onCollaborativeRatingChange={handleCollaborativeRatingChange}
              onOpenTopData={handleOpenTopData}
              onTrimChange={handleTrimChange}
              onTransformChange={handleTransformChange}
              onCropChange={handleCropChange}
              onApplyCropsBatch={handleApplyCropsBatch}
              onSeek={handleSeek}
              clips={clips}
              fileById={fileById}
              files={files}
              embedded
            />
          </BottomSheet>
        </>
      )}

      <ConfirmDialog
        open={!!confirmAction}
        title={confirmAction?.title}
        message={confirmAction?.message}
        onConfirm={confirmAction?.onConfirm}
        onCancel={() => setConfirmAction(null)}
      />
      <ConfirmDialog
        open={showConfirm}
        title="¿Salir del editor?"
        message="Hay cambios en el editor. Si sales, podrías perderlos."
        confirmLabel="Salir"
        cancelLabel="Continuar editando"
        onConfirm={confirmExit}
        onCancel={cancelExit}
        variant="danger"
      />
      <Suspense fallback={null}>
        {mediaPreviewFile && (
          <MediaPreviewModal key={`${mediaPreviewFile.id}:${mediaPreviewFile.url}`} file={mediaPreviewFile} onClose={handleCloseMediaPreview} />
        )}
        {showTopData && meta.collaborativeRanking?.enabled && (
          <CollaborativeTopDialog clips={clips} fileById={fileById} meta={meta} activeClipId={activeClipId} onUpdate={handleUpdateCollaborativeTop} onMetaChange={setMeta} onPrepareMissing={handlePrepareCollaborativeClips} onClose={handleCloseTopData} undo={undo} />
        )}
        {showQuickTexts && (
          <QuickTextsDialog
            clips={clips}
            fileById={fileById}
            meta={meta}
            activeClipId={activeClipId}
            onBatchUpdateTexts={handleBatchUpdateTexts}
            onAutofillFromFiles={handleAutofillTextsFromFiles}
            onChangeRankOrder={handleChangeRankOrder}
            onChangeClipPhase={handleChangeClipPhase}
            onSelectClip={handleSelectClip}
            onClose={handleCloseQuickTexts}
          />
        )}
        {showShortcuts && (
          <ShortcutOverlay isOpen={showShortcuts} onClose={() => setShowShortcuts(false)} />
        )}
      </Suspense>
      {nativeDropBusy && <FullscreenLoader message="Procesando videos…" />}
      <ToastContainer />
    </div>
  );
}
