import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NewProjectDialog, SaveProjectDialog } from './components/ProjectForms.tsx';
import PreviewStage from './components/PreviewStage.tsx';
import type { VideoPreviewHandle } from './components/VideoPreview.tsx';
import TopBar from './components/TopBar.tsx';
import ProjectsModal, { ProjectBrowser, type ProjectBrowserProps } from './components/ProjectsModal.tsx';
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
import MobileHeader from './components/MobileHeader.tsx';
import PlaybackTime from './components/PlaybackTime.tsx';
import MobileToolDock, { type MobileContextActionId, type MobileDockContext, type MobileRootToolId } from './components/MobileToolDock.tsx';
import MobileTransportBar from './components/MobileTransportBar.tsx';
import ProjectMenuSheet from './components/ProjectMenuSheet.tsx';
import ExportButton from './components/ExportButton.tsx';
import PendingFilesBanner from './components/PendingFilesBanner.tsx';
import FullscreenLoader from './components/FullscreenLoader.tsx';
import useToast from './hooks/useToast.ts';
import useEditor from './hooks/useEditor.ts';
import useExportJob from './hooks/useExportJob.ts';
import useProjectAutosave from './hooks/useProjectAutosave.ts';
import useExitConfirmation from './hooks/useExitConfirmation.ts';
import useProjectState, { type ApplyTemplateOptions, type ProjectMediaFile } from './hooks/useProjectState.ts';
import useWorkspaceLayout from './hooks/useWorkspaceLayout.ts';
import { getTrackWidth, clampZoom, getFitZoom, PX_PER_SEC, FIT_MIN_ZOOM, MIN_ZOOM, MAX_ZOOM } from './lib/timelineScale.ts';
import { EMPTY_TIMELINE_PREFS, editPoints, sortedTimes, type TimelinePrefs } from './lib/timelineTools.ts';
import { TEMPLATES, type TemplateDef } from './lib/projectDefaults.ts';
import { getPlaybackClock } from './lib/playbackClock.ts';
import { useAudioTrackPlayer } from './lib/audioTrackPlayer.ts';
import { getClipStarts, globalTimeFromClipOffset, resolvePlayback, resolveTransitionDurations, clipSelectSourceOffset, clipAdvanceSourceOffset, clipOutputDuration } from './lib/transitions.ts';
import { MAX_MEDIA_FILES } from './lib/mediaImport.ts';
import { backend } from './lib/backend/index.ts';
import type { ProjectSummary, Unsubscribe } from './lib/backend/adapter.ts';
import { DEFAULT_EXPORT_CONFIG, getExportEncodingSummary, sanitizeExportConfig, type ExportConfig } from './lib/exportSettings.ts';
import { clearStyledBadgePreviewCache } from './lib/textBadgeOverlay.ts';
import { pauseTimelineThumbnails } from './lib/timelineThumbnails.ts';
import type { ProjectText } from './lib/projectDocument.ts';

const MediaPreviewModal = lazy(() => import('./components/MediaPreviewModal.tsx'));
const CollaborativeTopDialog = lazy(() => import('./components/CollaborativeTopDialog.tsx'));
const QuickTextsDialog = lazy(() => import('./components/QuickTextsDialog.tsx'));
const ShortcutOverlay = lazy(() => import('./components/ShortcutOverlay.tsx'));

interface ConfirmActionState {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'info' | 'default';
  onConfirm: () => void;
}

interface UnsavedGuardState {
  action: (discard?: () => Promise<void>) => void | Promise<void>;
}

function downscaleCoverDataUrl(dataUrl: string | null | undefined): Promise<string | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return Promise.resolve(null);
  if (typeof document === 'undefined') return Promise.resolve(dataUrl);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = 240;
        const h = img.width > 0 ? Math.max(135, Math.round((img.height / img.width) * w)) : 426;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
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
    projectInfo,
    projectSession,
    setProjectName,
    markDirty,
    files, clips, audioTrack, transitions, meta, setMeta,
    activeClipId, setCurrentOffset, selectedTextId, setSelectedTextId,
    selectedAudioClipId, setSelectedAudioClipId,
    selectedImageId, setSelectedImageId, projectImageAssets,
    fileById, activeClip, activeFile, pendingFiles, undo,
    handleFilesAdded, handleAddClip, handleDeleteClip, handleDuplicateClip, handleReorder,
    handleTrimChange, handleTrimClipById, handleTransformChange, handleCropChange, handleApplyCropsBatch, handleSpeedChange,
    handleAudioChange, handleApplyAudioNormalizeAll, handleColorChange, handleApplyColorAll,
    handleAddAudioClip, handleUpdateAudioClip, handleTrimAudioClip, handleMoveAudioClip, handleDeleteAudioClip, handleImportAudioFiles,
    handleAddImageFromAsset, handleImportImageLayers, handleUpdateImageLayer, handleUpdateImageByClip, handleDeleteImageLayer, handleDuplicateImageLayer, handleReorderImageLayer, handleCopyImageLayerToAll,
    handlePipChange,
    handleCollaborativeRatingChange,
    handleUpdateCollaborativeTop,
    handlePrepareCollaborativeClips,
    handleDeleteFile,
    handleAddText, handleAddTextsBatch, handleUpdateText, handleUpdateTextByClip, handleDeleteText, handleDuplicateText, handleReorderText,
    handleApplyTextStyleToAll, handleCopyTextToAll, handleSyncTextContentToAll, handleBatchUpdateTexts, handleAutofillTextsFromFiles, handleAutoStackTexts,
    handleChangeRankOrder, handleChangeClipPhase, handleApplyTemplateToClip,
    handleSplit: splitAtHead, handleTransitionChange, handleApplyTransitionToAll,
    handleSelectClip, handleApplyTemplate, handleApplyTheme, handleReset,
    saveToLibrary, saveExternal, openFromLibrary, openFromPath, openFromFilePicker, openOpenedPayload,
    handleRestore, handleRelinkFile, handleRelinkFolder,
  } = project;

  const [isPlaying, setIsPlaying] = useState(false);
  const isTablet = useMediaQuery('(min-width: 768px)');
  const [mediaPreviewId, setMediaPreviewId] = useState<string | null>(null);
  const mediaPreviewFile = mediaPreviewId ? fileById[mediaPreviewId] : undefined;
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [showGuides, setShowGuides] = useState(false);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState | null>(null);
  const [unsavedGuard, setUnsavedGuard] = useState<UnsavedGuardState | null>(null);
  const [showProjectsModal, setShowProjectsModal] = useState(false);
  const [newProjectName, setNewProjectName] = useState<string | null>(null);
  const [saveDialog, setSaveDialog] = useState<'current' | 'file' | null>(null);
  const [projectsList, setProjectsList] = useState<ProjectSummary[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const [restoringProject, setRestoringProject] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showTopData, setShowTopData] = useState(false);
  const [showQuickTexts, setShowQuickTexts] = useState(false);
  const [exportConfig, setExportConfig] = useState<ExportConfig>(() => ({
    ...DEFAULT_EXPORT_CONFIG,
    hardwareAcceleration: backend.capabilities.platform === 'android',
  }));
  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<'inspector' | 'audio' | 'overlay' | null>(null);
  const mobileRightOpen = mobilePanel !== null;
  const [mobileProjectMenuOpen, setMobileProjectMenuOpen] = useState(false);
  const [mobileClipContext, setMobileClipContext] = useState(false);
  const [activeTool, setActiveTool] = useState('media');
  const [timelineContainer, setTimelineContainer] = useState<HTMLDivElement | null>(null);
  const [nativeDropBusy, setNativeDropBusy] = useState(false);
  const toast = useToast();
  const exportJob = useExportJob(exportConfig, {
    onSaved: (path) => {
      if (backend.capabilities.platform === 'android') toast.success(`Video guardado en ${path}`);
    },
  });
  const workspaceLayout = useWorkspaceLayout();
  const timelineKey = 'project-' + projectInfo.projectId;
  const prefs = workspaceLayout.timelines[timelineKey] ?? EMPTY_TIMELINE_PREFS;
  const { updateTimeline } = workspaceLayout;
  const updateTracks = useCallback((update: (prev: TimelinePrefs) => TimelinePrefs) => {
    updateTimeline(timelineKey, update);
  }, [timelineKey, updateTimeline]);
  const videoLocked = prefs.locked.includes('video');
  const selectionLocked = prefs.locked.includes(selectedTextId ? 'text' : selectedImageId ? 'image' : selectedAudioClipId ? 'audio' : 'video');
  const previewRef = useRef<VideoPreviewHandle | null>(null);
  const filesRef = useRef(files);
  filesRef.current = files;
  const handleInitialFiles = useCallback((metas: Parameters<typeof handleFilesAdded>[0]) => {
    const firstImport = filesRef.current.length === 0;
    const result = handleFilesAdded(metas);
    if (firstImport && result.added > 0) {
      const firstName = metas.find((file) => file.mediaType !== 'audio')?.name;
      const name = newProjectName?.trim() || firstName?.replace(/\.[^.]+$/, '').trim();
      if (name) setProjectName(name.slice(0, 120));
      setNewProjectName(null);
    }
    return result;
  }, [handleFilesAdded, newProjectName, setProjectName]);
  const handleFilesAddedRef = useRef(handleInitialFiles);
  handleFilesAddedRef.current = handleInitialFiles;
  const shuttleRef = useRef({ direction: 0, level: 0 });
  const textAnimationTimerRef = useRef<number | null>(null);
  const saveShortcutRef = useRef<() => void>(() => {});
  const saveAsShortcutRef = useRef<() => void>(() => {});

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
  const [timelineWidth, setTimelineWidth] = useState(0);
  useEffect(() => {
    if (!timelineContainer) return;
    const measure = () => setTimelineWidth(timelineContainer.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(timelineContainer);
    return () => observer.disconnect();
  }, [timelineContainer]);
  const minimumZoom = Math.min(MIN_ZOOM, timelineZoom, getFitZoom(totalDuration, timelineWidth));
  const markers = useMemo(() => sortedTimes([...prefs.marks, ...prefs.beats]).filter(t => t <= totalDuration),
    [prefs.marks, prefs.beats, totalDuration]);
  const magneticPoints = useMemo(() => prefs.magnet ? editPoints(clips, transitions, audioTrack, markers)
    .filter(t => t <= totalDuration) : [], [prefs.magnet, clips, transitions, audioTrack, markers, totalDuration]);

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
    audioTrack.forEach((item) => {
      if (item.fileId && usage[item.fileId]) usage[item.fileId].clips += 1;
    });
    return usage;
  }, [files, clips, audioTrack]);

  const previewPoster = useMemo(
    () => activeFile?.thumbnail || files.find((file) => file.thumbnail && !file._pending)?.thumbnail || null,
    [activeFile, files]
  );

  const exportSummary = useMemo(
    () => getExportEncodingSummary(exportConfig),
    [exportConfig]
  );
  const exporting = ['uploading', 'processing', 'downloading'].includes(exportJob.status);
  const suspendPreview = exporting && backend.capabilities.platform === 'android' && exportSummary.width >= 2160;
  const previewAudioTrack = useMemo(() => suspendPreview ? [] : audioTrack, [suspendPreview, audioTrack]);

  useLayoutEffect(() => {
    if (!suspendPreview) return;
    clearStyledBadgePreviewCache();
    return pauseTimelineThumbnails();
  }, [suspendPreview]);

  useAudioTrackPlayer({
    clips,
    audioTrack: previewAudioTrack,
    transitions,
    fileById,
    isPlaying,
  });

  const handleImportAudioAtPlayhead = useCallback(() => {
    const clock = getPlaybackClock();
    const startSec = clips.length > 0 && clock.clipId
      ? Math.max(0, globalTimeFromClipOffset(clips, transitions, clock.clipId, clock.offset))
      : 0;
    void handleImportAudioFiles(startSec).catch((err) => {
      toast.error(err instanceof Error && err.message ? err.message : 'No se pudo importar el audio.');
    });
  }, [clips, transitions, handleImportAudioFiles, toast]);

  const selectedAudioClip = useMemo(
    () => audioTrack.find((item) => item.id === selectedAudioClipId) || null,
    [audioTrack, selectedAudioClipId],
  );

  const handleTimelineZoomChange = useCallback((zoom: number) => {
    setTimelineZoom(Math.max(FIT_MIN_ZOOM, Math.min(MAX_ZOOM, zoom)));
  }, []);

  const pauseForTimeline = useCallback(() => {
    if (textAnimationTimerRef.current) {
      window.clearTimeout(textAnimationTimerRef.current);
      textAnimationTimerRef.current = null;
    }
    shuttleRef.current = { direction: 0, level: 0 };
    previewRef.current?.stopRewind();
    setIsPlaying(false);
  }, []);

  const exportDialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = exportDialog.current;
    if (!dialog || !exporting) return;
    pauseForTimeline();
    dialog.showModal();
    return () => dialog.close();
  }, [exporting, pauseForTimeline]);

  const handleUndo = useCallback(() => {
    pauseForTimeline();
    undo.undo();
  }, [pauseForTimeline, undo]);

  const handleRedo = useCallback(() => {
    pauseForTimeline();
    undo.redo();
  }, [pauseForTimeline, undo]);

  const handleToggleGuides = useCallback(() => {
    setShowGuides((guides) => !guides);
  }, []);

  const handleToggleSafeZone = useCallback(() => {
    setShowSafeZone((safe) => !safe);
  }, []);

  const handleSplit = useCallback(() => {
    if (videoLocked) {
      toast.info('Desbloquea la pista de video para dividir.');
      return;
    }
    pauseForTimeline();
    splitAtHead();
  }, [pauseForTimeline, splitAtHead, videoLocked, toast]);

  const handleDuplicateActiveClip = useCallback(() => {
    if (!activeClip || videoLocked) return;
    handleDuplicateClip(activeClip.id);
  }, [activeClip, handleDuplicateClip, videoLocked]);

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
    if (clip.id !== getPlaybackClock().clipId) {
      handleSelectClip(clip.id, hit.sourceOffset);
    } else {
      setCurrentOffset(hit.sourceOffset, clip.id);
      if (isPlaying) previewRef.current?.seekTo(hit.sourceOffset);
    }
  }, [clips, transitions, isPlaying, handleSelectClip, setCurrentOffset]);

  const isPreviewSource = useCallback((id: string) => {
    const clock = getPlaybackClock();
    if (clock.clipId === id) return true;
    if (!clock.clipId || clock.clipId !== activeClipId) return false;
    // En el solapamiento puede estar seleccionado el entrante mientras reproduce el saliente.
    const time = globalTimeFromClipOffset(clips, transitions, clock.clipId, clock.offset);
    return clips[resolvePlayback(clips, transitions, time).index]?.id === id;
  }, [activeClipId, clips, transitions]);

  const handleStepFrame = useCallback((direction: number) => {
    if (isPlaying || !clips.length) return;
    const clock = getPlaybackClock();
    const time = globalTimeFromClipOffset(clips, transitions, clock.clipId ?? undefined, clock.offset);
    handleGlobalSeek(time + direction / exportConfig.fps);
  }, [clips, transitions, isPlaying, handleGlobalSeek, exportConfig.fps]);

  const handleZoomPreset = useCallback((mode: 'all' | 'clip' | 'precision') => {
    if (!timelineContainer || totalDuration <= 0) return;
    pauseForTimeline();
    const width = timelineContainer.clientWidth;
    const clock = getPlaybackClock();
    const time = globalTimeFromClipOffset(clips, transitions, clock.clipId ?? undefined, clock.offset);
    const duration = mode === 'clip' && activeClip ? clipOutputDuration(activeClip) : totalDuration;
    const start = mode === 'clip' ? getClipStarts(clips, transitions)[activeClipIndex] ?? 0 : 0;
    const zoom = mode === 'precision' ? clampZoom(exportConfig.fps * 12 / PX_PER_SEC) : getFitZoom(duration, width);
    const center = mode === 'precision' ? time : start + duration / 2;
    setTimelineZoom(zoom);
    if (!isTablet) handleGlobalSeek(center);
    else requestAnimationFrame(() => { timelineContainer.scrollLeft = Math.max(0, center * zoom * PX_PER_SEC - width / 2); });
  }, [timelineContainer, totalDuration, pauseForTimeline, clips, transitions, activeClipIndex, activeClip, exportConfig.fps, isTablet, handleGlobalSeek]);

  const handleFitZoom = useCallback(() => handleZoomPreset('all'), [handleZoomPreset]);
  const ensureEditableWidth = useCallback((duration: number) => {
    if (!isTablet && duration > 0) setTimelineZoom((current) =>
      Math.max(current, Math.min(MAX_ZOOM, 100 / duration / PX_PER_SEC)));
  }, [isTablet]);

  const handleClipEnded = useCallback((clipId?: string | null) => {
    if (clipId && !isPreviewSource(clipId)) return;
    const idx = clips.findIndex((c) => c.id === (clipId || activeClipId));
    if (idx >= 0 && idx < clips.length - 1) {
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
  }, [clips, transitions, activeClipId, handleSelectClip, setCurrentOffset, isPreviewSource]);

  const handleTimelineSelect = useCallback((clipId: string) => {
    const idx = clips.findIndex((c) => c.id === clipId);
    if (idx < 0) return;
    ensureEditableWidth(clipOutputDuration(clips[idx]));
    setSelectedTextId(null);
    setSelectedImageId(null);
    setSelectedAudioClipId(null);
    const sourceOffset = clipSelectSourceOffset(clips, transitions, idx);
    if (clipId === activeClipId) {
      if (!isTablet) return;
      setCurrentOffset(sourceOffset);
      previewRef.current?.seekTo(sourceOffset);
      return;
    }
    handleSelectClip(clipId, sourceOffset);
  }, [clips, transitions, activeClipId, isTablet, handleSelectClip, setSelectedTextId, setSelectedImageId, setSelectedAudioClipId, setCurrentOffset, ensureEditableWidth]);

  const handleTimelineSelectText = useCallback((clipId: string, textId: string) => {
    const clip = clips.find(c => c.id === clipId);
    const text = clip?.texts?.find(t => t.id === textId);
    if (!clip || !text) return;
    const start = text.startOffset ?? 0;
    const end = text.endOffset ?? (clip.sourceEnd ?? 0) - (clip.sourceStart ?? 0);
    const offset = getPlaybackClock().offset;
    if (clipId !== activeClipId || offset < start || offset >= end) handleSelectClip(clipId, start);
    ensureEditableWidth((end - start) / (clip.speed || 1));
    setSelectedTextId(textId);
  }, [activeClipId, clips, handleSelectClip, setSelectedTextId, ensureEditableWidth]);

  const handleTimelineSelectImage = useCallback((clipId: string, imageId: string) => {
    const clip = clips.find(c => c.id === clipId);
    const layer = clip?.imageLayers?.find(img => img.id === imageId);
    if (!clip || !layer) return;
    const start = layer.startOffset ?? 0;
    const end = layer.endOffset ?? (clip.sourceEnd ?? 0) - (clip.sourceStart ?? 0);
    const offset = getPlaybackClock().offset;
    if (clipId !== activeClipId || offset < start || offset >= end) handleSelectClip(clipId, start);
    ensureEditableWidth((end - start) / (clip.speed || 1));
    setSelectedImageId(imageId);
  }, [activeClipId, clips, handleSelectClip, setSelectedImageId, ensureEditableWidth]);

  const handleImportImageFromSidebar = useCallback(() => {
    void handleImportImageLayers().then((res) => {
      if (res.added > 0) {
        toast.info(res.added === 1 ? 'Imagen añadida al clip.' : `${res.added} imágenes añadidas al clip.`);
      }
    }).catch((err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'No se pudieron importar las imágenes.');
    });
  }, [handleImportImageLayers, toast]);

  const handleAddImageAssetToClip = useCallback((asset: typeof projectImageAssets[number]) => {
    void handleAddImageFromAsset(asset);
  }, [handleAddImageFromAsset]);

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
    const playClipId = clipId || activeClipId;
    if (!playClipId || !isPreviewSource(playClipId)) return;
    if (playClipId !== getPlaybackClock().clipId) handleSelectClip(playClipId, sourceOffset);
    else setCurrentOffset(sourceOffset, playClipId);
  }, [activeClipId, isPreviewSource, handleSelectClip, setCurrentOffset]);

  const requestDeleteClipById = useCallback((clipId: string) => {
    if (videoLocked || clips.length <= 1) return;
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
  }, [clips, handleDeleteClip, videoLocked]);

  const requestDeleteClip = useCallback(() => {
    if (!activeClip) return;
    requestDeleteClipById(activeClip.id);
  }, [activeClip, requestDeleteClipById]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (mediaPreviewFile || confirmAction || showQuickTexts || restoringProject) return;
      if (showTopData && meta.collaborativeRanking?.enabled) return;
      if (showShortcuts && e.key !== '?' && e.key !== 'Escape') return;
      if (!showShortcuts && document.querySelector('[data-modal-open="true"]')) return;
      const targetEl = e.target instanceof Element ? e.target : null;
      if (targetEl?.closest('input,select,textarea,[contenteditable]')) return;
      if (e.key === ' ' && targetEl?.closest('button,summary,a,[role="button"],[role="separator"]')) return;
      const selected = (activeClip?.texts || []).find((text) => text.id === selectedTextId) || null;
      const selectedImage = (activeClip?.imageLayers || []).find((layer) => layer.id === selectedImageId) || null;
      const withCtrl = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();
      const changesSelection = (withCtrl && keyLower === 'd') || e.key === 'Delete' || e.key === 'Backspace'
        || (e.key.startsWith('Arrow') && (selected || selectedImage));
      if ((changesSelection && selectionLocked) || (videoLocked && ['i', 'o', 'm'].includes(keyLower))) {
        e.preventDefault();
        toast.info('Desbloquea la pista en Pistas y ritmo para editarla.');
        return;
      }
      if (withCtrl && keyLower === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (withCtrl && (keyLower === 'y' || (keyLower === 'z' && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
      } else if (withCtrl && keyLower === 's' && e.shiftKey) {
        if (!backend.capabilities.keyboardShortcutsEnabled) return;
        e.preventDefault();
        saveAsShortcutRef.current();
      } else if (withCtrl && keyLower === 's') {
        if (!backend.capabilities.keyboardShortcutsEnabled) return;
        e.preventDefault();
        saveShortcutRef.current();
      } else if (withCtrl && keyLower === 'd') {
        e.preventDefault();
        if (selected) handleDuplicateText(selected.id);
        else if (selectedImage) handleDuplicateImageLayer(selectedImage.id);
        else if (activeClip && !videoLocked && !selectedAudioClipId) handleDuplicateClip(activeClip.id);
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        if (selected) handleDeleteText(selected.id);
        else if (selectedImage) handleDeleteImageLayer(selectedImage.id);
        else if (selectedAudioClipId) handleDeleteAudioClip(selectedAudioClipId);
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
        } else if (selectedImage) {
          const step = e.shiftKey ? 20 : 2;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          handleUpdateImageLayer(selectedImage.id, {
            x: Math.round((Number(selectedImage.x) || 0) + dx),
            y: Math.round((Number(selectedImage.y) || 0) + dy),
          });
        } else if (!isPlaying && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
          const frames = e.shiftKey ? 10 : 1;
          handleStepFrame(e.key === 'ArrowLeft' ? -frames : frames);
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
    handleSplit, handleStepFrame, handleUndo, handleRedo, isPlaying, mediaPreviewFile, showTopData, showQuickTexts,
    videoLocked, selectionLocked, toast,
    showShortcuts, confirmAction, meta.collaborativeRanking?.enabled, activeClip, activeClipIndex,
    restoringProject, clips, selectedTextId, selectedImageId, selectedAudioClipId, handleDeleteText, handleDeleteImageLayer, handleDeleteAudioClip,
    handleDuplicateText, handleDuplicateImageLayer, handleDuplicateClip,
    handleUpdateText, handleUpdateImageLayer, handleAudioChange, handleTrimClipById, handleSeek, handleSelectClip,
    requestDeleteClip,
  ]);

  const hasFiles = files.length > 0;
  const { showConfirm, confirmExit, cancelExit } = useExitConfirmation(hasFiles && projectSession.isDirty);

  const autosaveFiles = useMemo(() => files.map((f) => ({
    id: f.id,
    name: f.name,
    duration: f.duration,
    ...(f.mediaType ? { mediaType: f.mediaType } : {}),
    ...(f.hasAudio === false ? { hasAudio: false } : {}),
    ...(f.sourcePath ? { sourcePath: f.sourcePath } : {}),
    ...(f.sourceUri ? { sourceUri: f.sourceUri } : {}),
    ...(f.mediaFingerprint ? { mediaFingerprint: f.mediaFingerprint } : {}),
  })), [files]);

  const autosaveState = useProjectAutosave({
    projectId: projectInfo.projectId,
    projectName: projectInfo.name,
    createdAt: projectInfo.createdAt,
    storageKind: projectSession.storageKind,
    currentProjectPath: projectSession.currentProjectPath,
    isDirty: projectSession.isDirty,
    lastSavedAt: projectSession.lastSavedAt,
    exportConfig,
    files: autosaveFiles,
    clips,
    audioTrack,
    transitions,
    meta,
  });

  const refreshProjects = useCallback(async () => {
    setProjectsLoading(true);
    try {
      const items = await backend.project.listProjects();
      setProjectsList(items);
    } catch {
      toast.error('No se pudo cargar la lista de proyectos.');
    } finally {
      setProjectsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  const applyLoadedExportConfig = useCallback((loadedConfig: Partial<ExportConfig>) => {
    setExportConfig(sanitizeExportConfig(loadedConfig, backend.capabilities.platform === 'android'));
  }, []);

  const handleExportConfigChange = useCallback((next: ExportConfig) => {
    setExportConfig(next);
    if (filesRef.current.length > 0) {
      markDirty();
    }
  }, [markDirty]);

  const mediaSnapshot = useMemo(() => JSON.stringify(autosaveFiles), [autosaveFiles]);
  const saveSnapshot = useMemo(() => ({
    id: projectInfo.projectId, name: projectInfo.name, mediaSnapshot, clips, audioTrack, transitions, meta, exportConfig,
  }), [projectInfo.projectId, projectInfo.name, mediaSnapshot, clips, audioTrack, transitions, meta, exportConfig]);
  const latestSnapshot = useRef(saveSnapshot);
  latestSnapshot.current = saveSnapshot;
  const finishSave = useCallback(async (savedName?: string) => {
    if (latestSnapshot.current === saveSnapshot) await autosaveState.markClean();
    if (latestSnapshot.current !== saveSnapshot) {
      if (latestSnapshot.current.id === saveSnapshot.id) markDirty();
      toast.info('Hay cambios posteriores al guardado. Vuelve a guardar antes de continuar.');
      return false;
    }
    if (savedName && savedName !== saveSnapshot.name) setProjectName(savedName, { saved: true });
    return true;
  }, [saveSnapshot, autosaveState.markClean, markDirty, toast, setProjectName]);

  const handleUnifiedSave = useCallback(async (name?: string, saveAs = false): Promise<boolean> => {
    if (!hasFiles || savingProject) return false;
    setSavingProject(true);
    try {
      const external = saveAs || (projectSession.storageKind === 'external'
        && projectSession.currentProjectPath && backend.capabilities.platform === 'desktop');
      if (external) {
        const savedPath = await saveExternal(exportConfig, totalDuration, saveAs, name);
        if (!savedPath) return false;
      } else {
        const coverDataUrl = await downscaleCoverDataUrl(previewPoster);
        await saveToLibrary(exportConfig, totalDuration, coverDataUrl, name);
      }
      if (!await finishSave(name)) return false;
      void refreshProjects();
      toast.success(external ? 'Archivo .siwocut guardado.' : 'Proyecto guardado en tu biblioteca.');
      return true;
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : 'No se pudo guardar el proyecto.');
      return false;
    } finally {
      setSavingProject(false);
    }
  }, [
    hasFiles, savingProject, projectSession.storageKind, projectSession.currentProjectPath,
    saveExternal, saveToLibrary, exportConfig, totalDuration, previewPoster, finishSave, refreshProjects, toast,
  ]);

  const openSaveDialog = useCallback(() => {
    setIsPlaying(false);
    setSaveDialog('current');
  }, []);
  const openSaveAsDialog = useCallback(() => {
    setIsPlaying(false);
    setSaveDialog('file');
  }, []);
  saveShortcutRef.current = () => { void handleUnifiedSave(); };
  saveAsShortcutRef.current = () => { void handleUnifiedSave(undefined, true); };

  const runWithUnsavedGuard = useCallback((action: UnsavedGuardState['action']) => {
    if (savingProject || restoringProject) {
      toast.info('Espera a que termine la operación antes de continuar.');
      return;
    }
    if (hasFiles && projectSession.isDirty) {
      setUnsavedGuard({ action });
      return;
    }
    void action();
  }, [hasFiles, projectSession.isDirty, savingProject, restoringProject, toast]);

  const closeRequestRef = useRef<() => void>(() => {});
  closeRequestRef.current = () => {
    runWithUnsavedGuard(async (discard) => {
      try {
        await discard?.();
        await backend.project.confirmClose();
      } catch {
        toast.error('No se pudo cerrar la ventana. Inténtalo de nuevo.');
      }
    });
  };

  useEffect(() => {
    if (backend.capabilities.platform !== 'desktop') return;
    let active = true;
    let unsubscribe: Unsubscribe | undefined;
    void Promise.resolve().then(async () => {
      if (!active) return;
      const stop = await backend.project.onCloseRequested(() => closeRequestRef.current());
      if (active) unsubscribe = stop;
      else stop();
    }).catch(() => toast.error('No se pudo activar el aviso de cierre. Guarda antes de salir.'));
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [toast]);

  const handleOpenExternalPicker = useCallback(() => {
    runWithUnsavedGuard(async (discard) => {
      try {
        const opened = await openFromFilePicker({ onExportConfigLoaded: applyLoadedExportConfig });
        if (opened) {
          await discard?.();
          setShowProjectsModal(false);
          setIsPlaying(false);
          clearStyledBadgePreviewCache();
          void refreshProjects();
        }
      } catch (err) {
        toast.error(err instanceof Error && err.message ? err.message : 'No se pudo abrir el proyecto.');
      }
    });
  }, [runWithUnsavedGuard, openFromFilePicker, applyLoadedExportConfig, refreshProjects, toast]);

  const handleOpenProjectSummary = useCallback((summary: ProjectSummary) => {
    runWithUnsavedGuard(async (discard) => {
      try {
        if (summary.kind === 'library') {
          await openFromLibrary(summary.id, { onExportConfigLoaded: applyLoadedExportConfig });
        } else if (summary.filePath) {
          await openFromPath(summary.filePath, { onExportConfigLoaded: applyLoadedExportConfig });
        } else {
          return;
        }
        await discard?.();
        setShowProjectsModal(false);
        setIsPlaying(false);
        clearStyledBadgePreviewCache();
        void refreshProjects();
      } catch (err) {
        toast.error(err instanceof Error && err.message ? err.message : 'No se pudo abrir el proyecto.');
      }
    });
  }, [runWithUnsavedGuard, openFromLibrary, openFromPath, applyLoadedExportConfig, refreshProjects, toast]);

  const handleRenameGalleryProject = useCallback(async (projectId: string, newName: string) => {
    try {
      const updated = await backend.project.renameLibraryProject(projectId, newName);
      if (!updated) throw new Error('Proyecto no disponible');
      if (projectId === projectInfo.projectId && projectSession.storageKind === 'library') {
        setProjectName(newName);
      }
      await refreshProjects();
      return true;
    } catch {
      toast.error('No se pudo renombrar el proyecto.');
      return false;
    }
  }, [projectInfo.projectId, projectSession.storageKind, setProjectName, refreshProjects, toast]);

  const handleDuplicateGalleryProject = useCallback(async (summary: ProjectSummary) => {
    const newId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `proj-${Date.now().toString(36)}`;
    try {
      await backend.project.duplicateLibraryProject(summary.id, newId, `${summary.name} (copia)`);
      await refreshProjects();
      toast.success('Proyecto duplicado.');
      return true;
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : 'No se pudo duplicar el proyecto.');
      return false;
    }
  }, [refreshProjects, toast]);

  const handleDeleteGalleryProject = useCallback(async (summary: ProjectSummary) => {
    try {
      await backend.project.deleteLibraryProject(summary.id, summary.kind);
      await refreshProjects();
      toast.info(summary.kind === 'library' ? 'Proyecto eliminado de la biblioteca.' : 'Quitado de recientes.');
    } catch {
      toast.error('No se pudo eliminar el proyecto.');
    }
  }, [refreshProjects, toast]);

  const handleOpenProjectsModal = useCallback(() => {
    setIsPlaying(false);
    void refreshProjects();
    setShowProjectsModal(true);
  }, [refreshProjects]);

  useEffect(() => {
    let active = true;
    void backend.project.takePendingOpenProject().then(async (pending) => {
      if (!active || !pending) return;
      try {
        await openOpenedPayload(pending, 'external', { onExportConfigLoaded: applyLoadedExportConfig });
        void refreshProjects();
      } catch (err) {
        toast.error(err instanceof Error && err.message ? err.message : 'No se pudo abrir el proyecto asociado.');
      }
    });
    const unsubscribe = backend.project.onOpenProjectRequested((filePath) => {
      if (exportDialog.current?.open) return;
      runWithUnsavedGuard(async (discard) => {
        try {
          await openFromPath(filePath, { onExportConfigLoaded: applyLoadedExportConfig });
          await discard?.();
          setShowProjectsModal(false);
          setIsPlaying(false);
          clearStyledBadgePreviewCache();
          void refreshProjects();
        } catch (err) {
          toast.error(err instanceof Error && err.message ? err.message : 'No se pudo abrir el proyecto.');
        }
      });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [openOpenedPayload, openFromPath, applyLoadedExportConfig, refreshProjects, runWithUnsavedGuard, toast]);

  const onRestore = useCallback(async () => {
    const data = autosaveState.recovery;
    if (!data || restoringProject || savingProject || projectSession.isDirty) return;
    setIsPlaying(false);
    setRestoringProject(true);
    try {
      await handleRestore({
        ...data,
        files: data.files.map((f) => ({
          ...f,
          sourcePath: f.sourcePath ?? undefined,
          sourceUri: f.sourceUri ?? undefined,
          mediaFingerprint: f.mediaFingerprint ?? undefined,
        })),
      }, { onExportConfigLoaded: applyLoadedExportConfig });
      clearStyledBadgePreviewCache();
    } catch {
      toast.error('No se pudo recuperar el autoguardado.');
    } finally {
      setRestoringProject(false);
    }
  }, [autosaveState.recovery, restoringProject, savingProject, projectSession.isDirty, handleRestore, applyLoadedExportConfig, toast]);

  const onRelinkFile = useCallback(async (file: ProjectMediaFile | null | undefined) => {
    if (!file?.id) return false;
    return handleRelinkFile(file.id);
  }, [handleRelinkFile]);

  const onRelinkFolder = useCallback(async () => {
    const result = await handleRelinkFolder();
    if (result.matched > 0) {
      toast.success(
        result.remaining === 0
          ? `Se re-vincularon todos los videos (${result.matched}).`
          : `Se re-vincularon ${result.matched} videos; faltan ${result.remaining}.`,
      );
    }
    return result;
  }, [handleRelinkFolder, toast]);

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
        if (exportDialog.current?.open) return;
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
  const { setLeftOpen, setRightOpen, toggleLeft, toggleRight } = workspaceLayout;

  const handleSelectAudioClipFromTimeline = useCallback((audioClipId: string) => {
    const item = audioTrack.find(a => a.id === audioClipId);
    if (item && !isTablet && item.timelineStart < totalDuration) {
      const duration = Math.min(item.sourceEnd - item.sourceStart, totalDuration - item.timelineStart);
      if (duration * timelineZoom * PX_PER_SEC < 68) {
        handleGlobalSeek(item.timelineStart + duration / 2);
        ensureEditableWidth(duration);
      }
    }
    setSelectedAudioClipId(audioClipId);
    if (isDesktop) setRightOpen(true);
    else if (isTablet) setMobilePanel('inspector');
  }, [audioTrack, totalDuration, timelineZoom, handleGlobalSeek, ensureEditableWidth, setSelectedAudioClipId, isDesktop, isTablet, setRightOpen]);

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
    setMobilePanel(null);
    setMobileLeftOpen(true);
  }, [activeTool, isDesktop, workspaceLayout.leftOpen, mobileLeftOpen, setLeftOpen]);

  const handleToggleMedia = useCallback(() => {
    if (isDesktop) {
      toggleLeft();
    } else {
      setMobilePanel(null);
      setMobileLeftOpen((open) => !open);
    }
  }, [isDesktop, toggleLeft]);

  const handleToggleProperties = useCallback(() => {
    if (isDesktop) {
      toggleRight();
    } else {
      setMobileLeftOpen(false);
      setMobilePanel((panel) => panel ? null : 'inspector');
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
      setMobilePanel(null);
    }
  }, [isDesktop, setRightOpen]);

  const mobileDockContext: MobileDockContext = selectedTextId
    ? 'text'
    : selectedImageId
      ? 'image'
      : selectedAudioClipId
        ? 'audio'
        : mobileClipContext
          ? 'clip'
          : 'root';

  const handleMobileRootTool = useCallback((tool: MobileRootToolId) => {
    if (tool === 'edit') {
      setMobileClipContext(true);
      return;
    }
    if (tool === 'audio' || tool === 'overlay' || tool === 'adjust') {
      setMobileLeftOpen(false);
      setMobilePanel(tool === 'adjust' ? 'inspector' : tool);
      return;
    }
    const tabByTool: Partial<Record<MobileRootToolId, string>> = {
      text: 'text',
      stickers: 'images',
      templates: 'templates',
      canvas: 'canvas',
      media: 'media',
    };
    const tab = tabByTool[tool];
    if (tab) {
      setActiveTool(tab);
      setMobilePanel(null);
      setMobileLeftOpen(true);
    }
  }, []);

  const handleMobileContextAction = useCallback((action: MobileContextActionId) => {
    if (selectionLocked) {
      toast.info('Desbloquea la pista en Pistas y ritmo para editarla.');
      return;
    }
    if (selectedTextId) {
      if (action === 'duplicate') handleDuplicateText(selectedTextId);
      else if (action === 'delete') handleDeleteText(selectedTextId);
      else {
        setMobileLeftOpen(false);
        setMobilePanel('inspector');
      }
      return;
    }
    if (selectedImageId) {
      if (action === 'duplicate') handleDuplicateImageLayer(selectedImageId);
      else if (action === 'delete') handleDeleteImageLayer(selectedImageId);
      else if (action === 'front') handleReorderImageLayer(selectedImageId, 1);
      else if (action === 'back') handleReorderImageLayer(selectedImageId, -1);
      else {
        setMobileLeftOpen(false);
        setMobilePanel('inspector');
      }
      return;
    }
    if (selectedAudioClipId) {
      if (action === 'delete') handleDeleteAudioClip(selectedAudioClipId);
      else {
        setMobileLeftOpen(false);
        setMobilePanel('inspector');
      }
      return;
    }
    if (action === 'split') handleSplit();
    else if (action === 'duplicate') handleDuplicateActiveClip();
    else if (action === 'delete') requestDeleteClip();
    else {
      setMobileLeftOpen(false);
      setMobilePanel('inspector');
    }
  }, [selectedTextId, selectedImageId, selectedAudioClipId, handleDuplicateText, handleDeleteText, handleDuplicateImageLayer, handleDeleteImageLayer, handleReorderImageLayer, handleDeleteAudioClip, handleSplit, handleDuplicateActiveClip, requestDeleteClip, selectionLocked, toast]);

  const handleMobileDockBack = useCallback(() => {
    if (selectedTextId) setSelectedTextId(null);
    else if (selectedImageId) setSelectedImageId(null);
    else if (selectedAudioClipId) setSelectedAudioClipId(null);
    else setMobileClipContext(false);
  }, [selectedTextId, selectedImageId, selectedAudioClipId, setSelectedTextId, setSelectedImageId, setSelectedAudioClipId]);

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
    runWithUnsavedGuard(async (discard) => {
      await discard?.();
      if (hasFiles) handleReset();
      setMobileClipContext(false);
      setNewProjectName('');
      clearStyledBadgePreviewCache();
      setShowProjectsModal(false);
      setConfirmAction(null);
      setIsPlaying(false);
    });
  }, [runWithUnsavedGuard, handleReset, hasFiles]);

  const projectBrowser: ProjectBrowserProps = {
    projects: projectsList,
    loading: projectsLoading,
    currentProjectId: hasFiles ? projectSession.currentProjectId : undefined,
    currentProjectPath: projectSession.currentProjectPath,
    onCreateNewProject: requestResetProject,
    onOpenExternalFile: handleOpenExternalPicker,
    onOpenProject: handleOpenProjectSummary,
    onRenameProject: handleRenameGalleryProject,
    onDuplicateProject: handleDuplicateGalleryProject,
    onDeleteProject: handleDeleteGalleryProject,
  };

  return (
    <div className={[!isTablet ? 'mobile-editor-shell' : 'h-full', 'flex flex-col bg-editor-bg studio-shell'].join(' ')}>
      {autosaveState.recovery && !projectSession.isDirty && (
        <RestoreBanner onRestore={onRestore} onDismiss={autosaveState.dismiss} projectName={autosaveState.recovery.name} />
      )}
      <PendingFilesBanner
        files={pendingFiles}
        onRelinkFile={onRelinkFile}
        onRelinkFolder={backend.project.relinkMediaFolder ? onRelinkFolder : undefined}
      />
      {!isTablet && hasFiles ? (
        <>
          <MobileHeader
            projectName={projectSession.currentProjectName}
            playbackTime={<PlaybackTime clips={clips} transitions={transitions} totalDuration={totalDuration} />}
            isDirty={projectSession.isDirty}
            onOpenProjectMenu={() => setMobileProjectMenuOpen(true)}
            exportButton={(
              <ExportButton
                exportJob={exportJob}
                variant="mobile"
                files={files}
                clips={clips}
                audioTrack={audioTrack}
                transitions={transitions}
                meta={meta}
                exportConfig={exportConfig}
                onExportConfigChange={handleExportConfigChange}
              />
            )}
          />
          <ProjectMenuSheet
            open={mobileProjectMenuOpen}
            onClose={() => setMobileProjectMenuOpen(false)}
            projectName={projectSession.currentProjectName}
            isDirty={projectSession.isDirty}
            saving={savingProject}
            onRenameProject={setProjectName}
            onSaveProject={openSaveDialog}
            onSaveProjectAs={openSaveAsDialog}
            onOpenProjectFile={handleOpenExternalPicker}
            onOpenProjects={handleOpenProjectsModal}
            onReset={requestResetProject}
          />
        </>
      ) : (
        <TopBar
          exportJob={exportJob}
          projectSession={projectSession}
          onRenameProject={setProjectName}
          savingProject={savingProject}
          onSaveProject={openSaveDialog}
          onOpenProjectFile={handleOpenExternalPicker}
          onOpenProjects={handleOpenProjectsModal}
          onReset={requestResetProject}
          files={files}
          clips={clips}
          audioTrack={audioTrack}
          transitions={transitions}
          meta={meta}
          totalDuration={totalDuration}
          exportConfig={exportConfig}
          onExportConfigChange={handleExportConfigChange}
          canUndo={undo.canUndo}
          canRedo={undo.canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onToggleLeftPanel={handleToggleMedia}
          onToggleRightPanel={handleToggleProperties}
          onOpenShortcuts={backend.capabilities.keyboardShortcutsEnabled ? handleOpenShortcuts : undefined}
          leftPanelOpen={isDesktop ? workspaceLayout.leftOpen : mobileLeftOpen}
          rightPanelOpen={isDesktop ? workspaceLayout.rightOpen : mobileRightOpen}
          hasFiles={hasFiles}
          autosaveStatus={autosaveState.status}
        />
      )}

      {!hasFiles ? (
        <main className="flex-1 min-h-0 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1320px] px-4 py-5 sm:px-8 sm:py-9 xl:px-12">
            <div className="mb-5 sm:mb-7 flex flex-wrap items-center justify-between gap-2">
              <h1 className="display-font text-2xl sm:text-4xl tracking-tight font-bold">Mis proyectos<span className="text-signal" aria-hidden="true">_</span></h1>
              {backend.capabilities.dragDropEnabled && (
                <span className="hidden md:inline text-sm text-ink-muted">Arrastra videos o una carpeta para empezar.</span>
              )}
            </div>
            <ProjectBrowser home {...projectBrowser} />
          </div>
        </main>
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
              onAddAudioClip={(fileId) => handleAddAudioClip(fileId, 0)}
              onImportAudioFiles={handleImportAudioAtPlayhead}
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
              projectImageAssets={projectImageAssets}
              selectedImageId={selectedImageId}
              onSelectImage={setSelectedImageId}
              onImportImageLayers={handleImportImageFromSidebar}
              onAddImageFromAsset={handleAddImageAssetToClip}
              onUpdateImageLayer={handleUpdateImageLayer}
              onReorderImageLayer={handleReorderImageLayer}
              onDuplicateImageLayer={handleDuplicateImageLayer}
              onCopyImageLayerToAll={handleCopyImageLayerToAll}
              onDeleteImageLayer={handleDeleteImageLayer}
              previewPoster={previewPoster}
              onDeleteFile={handleDeleteFile}
              onRelinkFile={onRelinkFile}
              fileUsage={fileUsage}
              activeTab={activeTool}
              onTabChange={setActiveTool}
              showTabs={false}
              onToggleCollapse={handleCloseMedia}
            />
          )}
          canvas={suspendPreview ? <div className="flex-1 min-h-0" aria-hidden="true" /> : (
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
              selectedImageId={selectedImageId}
              onSelectImage={setSelectedImageId}
              onUpdateImage={handleUpdateImageLayer}
              onDuplicateImage={handleDuplicateImageLayer}
              onDeleteImage={handleDeleteImageLayer}
              onReorderImage={handleReorderImageLayer}
              onTransformChange={handleTransformChange}
              isPlaying={isPlaying}
              onTimeUpdate={handlePreviewTime}
              onClipEnded={handleClipEnded}
              onPlayStateChange={setIsPlaying}
              mobile={!isTablet}
            />
          )}
          timeline={(
            <>
              {!isTablet && (
                <MobileTransportBar
                  isPlaying={isPlaying}
                  onPlayPause={handlePlayPause}
                  onStepFrame={handleStepFrame}
                  onSplit={handleSplit}
                  canUndo={undo.canUndo}
                  canRedo={undo.canRedo}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  clipsCount={clips.length}
                  timelineZoom={timelineZoom}
                  minimumZoom={minimumZoom}
                  onTimelineZoomChange={handleTimelineZoomChange}
                />
              )}
              <TimelineDock
                prefs={prefs}
                updatePrefs={updateTracks}
                onZoomPreset={handleZoomPreset}
                fps={exportConfig.fps}
                projectKey={timelineKey}
                variant={!isTablet ? 'mobile' : 'desktop'}
                onAddClip={() => {
                  setActiveTool('media');
                  setMobilePanel(null);
                  setMobileLeftOpen(true);
                }}
                height={workspaceLayout.timelineHeight}
                mobilePercent={workspaceLayout.mobileTimelinePercent}
                onMobilePercentChange={workspaceLayout.setMobileTimelinePercent}
                onInteract={pauseForTimeline}
                onHeightChange={workspaceLayout.setTimelineHeight}
                onHeightReset={workspaceLayout.resetTimelineHeight}
                transport={{
                  isPlaying,
                  onPlayPause: handlePlayPause,
                  onStepFrame: handleStepFrame,
                  onSplit: handleSplit,
                  onDuplicate: videoLocked ? undefined : handleDuplicateActiveClip,
                  onDelete: requestDeleteClip,
                  onFitZoom: handleFitZoom,
                  clips,
                  transitions,
                  totalDuration,
                  clipsCount: clips.length,
                  canDelete: !videoLocked && clips.length > 1,
                  timelineZoom,
                  minimumZoom,
                  onTimelineZoomChange: handleTimelineZoomChange,
                }}
                ruler={{
                  totalDuration,
                  onSeek: handleGlobalSeek,
                  timelineZoom,
                  trackWidth,
                  scrollContainer: timelineContainer,
                  snapPoints,
                  magneticPoints,
                  markers,
                  clips,
                  transitions,
                }}
                track={{
                  ref: setTimelineContainer,
                  prefs,
                  magneticPoints,
                  onExpand: (kind) => updateTracks(p => ({ ...p, modes: { ...p.modes, [kind]: 'open' } })),
                  mobileClipSelected: mobileDockContext === 'clip',
                  clips,
                  audioTrack,
                  activeClipId,
                  selectedTextId,
                  selectedImageId,
                  selectedAudioClipId,
                  transitions,
                  fileById,
                  onSelect: (clipId: string) => {
                    handleTimelineSelect(clipId);
                    setMobileClipContext(true);
                  },
                  onSelectText: handleTimelineSelectText,
                  onSelectImage: handleTimelineSelectImage,
                  onSelectAudioClip: handleSelectAudioClipFromTimeline,
                  onMoveAudioClip: handleMoveAudioClip,
                  onTrimAudioClip: handleUpdateAudioClip,
                  onImportAudio: handleImportAudioAtPlayhead,
                  onUpdateTextRange: handleUpdateTextByClip,
                  onUpdateImageRange: handleUpdateImageByClip,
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
              {!isTablet && (
                <MobileToolDock
                  context={mobileDockContext}
                  onRootTool={handleMobileRootTool}
                  onContextAction={handleMobileContextAction}
                  onBack={handleMobileDockBack}
                />
              )}
            </>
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
              selectedImageId={selectedImageId}
              onSelectImage={setSelectedImageId}
              onUpdateImageLayer={handleUpdateImageLayer}
              onReorderImageLayer={handleReorderImageLayer}
              onDuplicateImageLayer={handleDuplicateImageLayer}
              onCopyImageLayerToAll={handleCopyImageLayerToAll}
              onDeleteImageLayer={handleDeleteImageLayer}
              onChangeClipPhase={handleChangeClipPhase}
              onOpenQuickTexts={handleOpenQuickTexts}
              onSpeedChange={handleSpeedChange}
              onAudioChange={handleAudioChange}
              onApplyAudioNormalizeAll={handleApplyAudioNormalizeAll}
              onColorChange={handleColorChange}
              onApplyColorAll={handleApplyColorAll}
              selectedAudioClip={selectedAudioClip}
              totalTimelineDuration={totalDuration}
              onUpdateAudioClip={handleUpdateAudioClip}
              onTrimAudioClip={handleTrimAudioClip}
              onDeleteAudioClip={handleDeleteAudioClip}
              onClearSelectedAudio={() => setSelectedAudioClipId(null)}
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
          onCloseRightOverlay={() => setMobilePanel(null)}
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
              onAddAudioClip={(fileId) => handleAddAudioClip(fileId, 0)}
              onImportAudioFiles={handleImportAudioAtPlayhead}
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
              projectImageAssets={projectImageAssets}
              selectedImageId={selectedImageId}
              onSelectImage={setSelectedImageId}
              onImportImageLayers={handleImportImageFromSidebar}
              onAddImageFromAsset={handleAddImageAssetToClip}
              onUpdateImageLayer={handleUpdateImageLayer}
              onReorderImageLayer={handleReorderImageLayer}
              onDuplicateImageLayer={handleDuplicateImageLayer}
              onCopyImageLayerToAll={handleCopyImageLayerToAll}
              onDeleteImageLayer={handleDeleteImageLayer}
              previewPoster={previewPoster}
              onDeleteFile={handleDeleteFile}
              onRelinkFile={onRelinkFile}
              fileUsage={fileUsage}
              activeTab={activeTool}
              onTabChange={setActiveTool}
              embedded
            />
          </MobileDrawer>

          <BottomSheet
            open={mobileRightOpen}
            onClose={() => setMobilePanel(null)}
            title={
              selectedTextId ? 'Editar texto'
              : selectedImageId ? 'Editar imagen'
              : selectedAudioClipId ? 'Pista de audio'
              : mobilePanel === 'audio' ? 'Audio'
              : mobilePanel === 'overlay' ? 'Superponer video'
              : 'Ajustar clip'
            }
          >
            <PropertiesPanel
              clipTool={mobilePanel === 'inspector' ? null : mobilePanel}
              onImportAudio={handleImportAudioAtPlayhead}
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
              selectedImageId={selectedImageId}
              onSelectImage={setSelectedImageId}
              onUpdateImageLayer={handleUpdateImageLayer}
              onReorderImageLayer={handleReorderImageLayer}
              onDuplicateImageLayer={handleDuplicateImageLayer}
              onCopyImageLayerToAll={handleCopyImageLayerToAll}
              onDeleteImageLayer={handleDeleteImageLayer}
              onChangeClipPhase={handleChangeClipPhase}
              onOpenQuickTexts={handleOpenQuickTexts}
              onSpeedChange={handleSpeedChange}
              onAudioChange={handleAudioChange}
              onApplyAudioNormalizeAll={handleApplyAudioNormalizeAll}
              onColorChange={handleColorChange}
              onApplyColorAll={handleApplyColorAll}
              selectedAudioClip={selectedAudioClip}
              totalTimelineDuration={totalDuration}
              onUpdateAudioClip={handleUpdateAudioClip}
              onTrimAudioClip={handleTrimAudioClip}
              onDeleteAudioClip={handleDeleteAudioClip}
              onClearSelectedAudio={() => setSelectedAudioClipId(null)}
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
        confirmLabel={confirmAction?.confirmLabel}
        cancelLabel={confirmAction?.cancelLabel}
        variant={confirmAction?.variant}
        onConfirm={confirmAction?.onConfirm}
        onCancel={() => setConfirmAction(null)}
      />
      <ConfirmDialog
        open={Boolean(unsavedGuard)}
        title="¿Guardar cambios antes de continuar?"
        message={`El proyecto «${projectSession.currentProjectName}» tiene cambios sin guardar.`}
        confirmLabel="Guardar y continuar"
        secondaryLabel="Descartar cambios"
        cancelLabel="Cancelar"
        variant="info"
        onConfirm={() => {
          const pending = unsavedGuard;
          setUnsavedGuard(null);
          if (!pending) return;
          void (async () => {
            const saved = await handleUnifiedSave();
            if (saved) void pending.action();
          })();
        }}
        onSecondary={() => {
          const pending = unsavedGuard;
          setUnsavedGuard(null);
          if (pending) void pending.action(autosaveState.markClean);
        }}
        onCancel={() => setUnsavedGuard(null)}
      />
      <ConfirmDialog
        open={showConfirm}
        title="¿Salir del editor?"
        message={`«${projectSession.currentProjectName}» tiene cambios sin guardar. Si sales ahora podrías perderlos.`}
        confirmLabel="Salir sin guardar"
        cancelLabel="Continuar editando"
        onConfirm={confirmExit}
        onCancel={cancelExit}
        variant="danger"
      />
      <ProjectsModal {...projectBrowser} open={showProjectsModal} onClose={() => setShowProjectsModal(false)} />
      {!hasFiles && newProjectName !== null && (
        <NewProjectDialog
          name={newProjectName}
          onNameChange={setNewProjectName}
          onFilesAdded={handleInitialFiles}
          onClose={() => setNewProjectName(null)}
        />
      )}
      {hasFiles && saveDialog && (
        <SaveProjectDialog
          key={projectInfo.projectId}
          name={projectSession.currentProjectName}
          path={projectSession.currentProjectPath}
          cover={previewPoster}
          duration={totalDuration}
          clipCount={clips.length}
          saving={savingProject}
          initialSaveAs={saveDialog === 'file'}
          onSave={handleUnifiedSave}
          onClose={() => setSaveDialog(null)}
        />
      )}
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
      {restoringProject && <FullscreenLoader message="Recuperando el proyecto…" />}
      {exporting && (
        <dialog
          ref={exportDialog}
          data-modal-open="true"
          aria-label="Exportación de video"
          onCancel={(event) => event.preventDefault()}
          className="m-auto w-80 max-w-[90vw] rounded-xl border border-editor-border bg-editor-panel p-5 text-ink backdrop:bg-black/70"
        >
          <p role="status" className="font-semibold">
            {exportJob.status === 'downloading' ? 'Guardando video…' : exportJob.status === 'uploading' ? 'Preparando video…' : 'Exportando video…'}
          </p>
          {backend.capabilities.platform === 'android' && exportJob.status !== 'downloading' && (
            <p className="mt-2 text-sm text-ink-muted">
              {exportJob.status === 'uploading'
                ? 'Mantén SiwoCut abierto y la pantalla encendida durante la preparación.'
                : 'Cuando aparezca la notificación de progreso, puedes apagar la pantalla.'}
            </p>
          )}
          {exportJob.status !== 'downloading' && (
            <>
              <div className="my-4 flex items-center gap-3">
                <progress aria-label="Progreso de exportación" className="min-w-0 flex-1 accent-accent" max={1} value={exportJob.progress} />
                <span className="font-mono">{Math.round(exportJob.progress * 100)}%</span>
              </div>
              <button type="button" className="min-h-11 w-full rounded-md bg-flare-deep text-white focus-ring" onClick={exportJob.cancel}>
                Cancelar exportación
              </button>
            </>
          )}
        </dialog>
      )}
      <ToastContainer />
    </div>
  );
}
