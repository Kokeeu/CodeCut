import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import VideoUploader from './components/VideoUploader.jsx';
import YouTubeImporter from './components/YouTubeImporter.jsx';
import VideoPreview from './components/VideoPreview.jsx';
import MediaPreviewModal from './components/MediaPreviewModal.jsx';
import CollaborativeTopDialog from './components/CollaborativeTopDialog.jsx';
import TopBar from './components/TopBar.jsx';
import LeftSidebar from './components/LeftSidebar.jsx';
import PropertiesPanel from './components/PropertiesPanel.jsx';
import ToolRail from './components/ToolRail.jsx';
import CanvasWorkspace from './components/CanvasWorkspace.jsx';
import EditorShell from './components/EditorShell.jsx';
import TimelineDock from './components/TimelineDock.jsx';
import RestoreBanner from './components/RestoreBanner.jsx';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import ToastContainer from './components/ToastContainer.jsx';
import ShortcutOverlay from './components/ShortcutOverlay.jsx';
import MobileDrawer from './components/MobileDrawer.jsx';
import BottomSheet from './components/BottomSheet.jsx';
import PendingFilesBanner from './components/PendingFilesBanner.jsx';
import useEditor from './hooks/useEditor.js';
import useProjectAutosave from './hooks/useProjectAutosave.js';
import useExitConfirmation from './hooks/useExitConfirmation.js';
import useProjectState from './hooks/useProjectState.js';
import useWorkspaceLayout from './hooks/useWorkspaceLayout.js';
import { getTrackWidth, clampZoom, getFitZoom } from './lib/timelineScale.js';
import { TEMPLATES } from './lib/projectDefaults.js';
import { resolvePlayback, clipSelectSourceOffset, clipAdvanceSourceOffset } from './lib/transitions.js';
import { MAX_MEDIA_FILES } from './lib/mediaImport.js';
import { DEFAULT_EXPORT_CONFIG, getExportEncodingSummary } from './lib/exportSettings.js';

export default function App() {
  const project = useProjectState();
  const {
    files, clips, transitions, meta, setMeta,
    activeClipId, currentOffset, setCurrentOffset, selectedTextId, setSelectedTextId,
    fileById, activeClip, activeFile, pendingFiles, undo,
    handleFilesAdded, handleAddClip, handleDeleteClip, handleDuplicateClip, handleReorder,
    handleTrimChange, handleTrimClipById, handleTransformChange, handleCropChange, handleApplyCropsBatch, handleSpeedChange, handleAudioChange, handlePipChange,
    handleCollaborativeRatingChange,
    handleUpdateCollaborativeTop,
    handlePrepareCollaborativeClips,
    handleAddText, handleUpdateText, handleDeleteText, handleSplit, handleTransitionChange, handleApplyTransitionToAll,
    handleSelectClip, handleApplyTemplate, handleApplyTheme, handleReset, handleSaveProject, handleLoadProject,
    handleRestore,
  } = project;

  const [isPlaying, setIsPlaying] = useState(false);
  const [mediaPreviewId, setMediaPreviewId] = useState(null);
  const mediaPreviewFile = fileById[mediaPreviewId];
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [showGuides, setShowGuides] = useState(false);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showTopData, setShowTopData] = useState(false);
  const [exportConfig, setExportConfig] = useState(DEFAULT_EXPORT_CONFIG);
  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
  const [mobileRightOpen, setMobileRightOpen] = useState(false);
  const [activeTool, setActiveTool] = useState('media');
  const [timelineContainer, setTimelineContainer] = useState(null);
  const workspaceLayout = useWorkspaceLayout();
  const previewRef = useRef(null);
  const shuttleRef = useRef({ direction: 0, level: 0 });
  const advancingRef = useRef(false);

  const handleOpenMediaPreview = useCallback((fileId) => {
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

  const handleApplyEditorTemplate = useCallback((template, options) => {
    handleApplyTemplate(template, options);
    if (template?.collaborativeRanking && clips.length) handleOpenTopData();
  }, [handleApplyTemplate, handleOpenTopData, clips.length]);

  const { totalDuration, snapPoints, currentGlobalTime: getGlobalTime } = useEditor(clips, transitions);

  const trackWidth = useMemo(
    () => getTrackWidth(clips, transitions, timelineZoom),
    [clips, transitions, timelineZoom]
  );

  const currentGlobalTime = useMemo(() => {
    return getGlobalTime(activeClipId, currentOffset);
  }, [getGlobalTime, activeClipId, currentOffset]);

  const playback = useMemo(
    () => resolvePlayback(clips, transitions, currentGlobalTime),
    [clips, transitions, currentGlobalTime]
  );

  const previewClip = playback.index >= 0 ? clips[playback.index] : activeClip;
  const previewFile = previewClip ? fileById[previewClip.fileId] : activeFile;
  const incoming = playback.incoming && clips[playback.incoming.index]
    ? {
        clip: clips[playback.incoming.index],
        fileUrl: fileById[clips[playback.incoming.index].fileId]?.url || null,
        progress: playback.incoming.progress,
        type: playback.incoming.type,
        sourceOffset: playback.incoming.sourceOffset,
      }
    : null;

  const activeClipIndex = useMemo(
    () => clips.findIndex((clip) => clip.id === activeClipId),
    [clips, activeClipId]
  );

  const nextClipFileUrl = useMemo(() => {
    const nextIdx = (playback.index >= 0 ? playback.index : activeClipIndex) + 1;
    if (nextIdx < 0 || nextIdx >= clips.length) return null;
    return fileById[clips[nextIdx].fileId]?.url || null;
  }, [playback.index, activeClipIndex, clips, fileById]);

  const exportSummary = useMemo(
    () => getExportEncodingSummary(exportConfig),
    [exportConfig]
  );

  const handleTimelineZoomChange = useCallback((zoom) => {
    setTimelineZoom(clampZoom(zoom));
  }, []);

  const handleFitZoom = useCallback(() => {
    if (!timelineContainer || totalDuration <= 0) return;
    setTimelineZoom(getFitZoom(totalDuration, timelineContainer.clientWidth));
    timelineContainer.scrollLeft = 0;
  }, [timelineContainer, totalDuration]);

  const handleStepFrame = useCallback((direction) => {
    if (isPlaying) return;
    previewRef.current?.stepFrame(direction);
  }, [isPlaying]);

  const handleDuplicateActiveClip = useCallback(() => {
    if (!activeClip) return;
    handleDuplicateClip(activeClip.id);
  }, [activeClip, handleDuplicateClip]);

  const handleSeek = useCallback((offsetWithinClip) => {
    previewRef.current?.seekTo(offsetWithinClip);
    setCurrentOffset(offsetWithinClip);
  }, [setCurrentOffset]);

  const handleGlobalSeek = useCallback((globalTime) => {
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

  const handleClipEnded = useCallback(() => {
    const idx = playback.index >= 0
      ? playback.index
      : clips.findIndex((c) => c.id === activeClipId);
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
  }, [clips, transitions, activeClipId, playback.index, handleSelectClip, setCurrentOffset]);

  const handleTimelineSelect = useCallback((clipId) => {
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

  const handlePreviewTime = useCallback((sourceOffset) => {
    if (advancingRef.current) return;
    const playClip = playback.index >= 0 ? clips[playback.index] : null;
    if (!playClip) return;
    if (playClip.id !== activeClipId) {
      const activeIdx = clips.findIndex((c) => c.id === activeClipId);
      if (isPlaying && playback.index < activeIdx) return;
      handleSelectClip(playClip.id, sourceOffset);
      return;
    }
    setCurrentOffset(sourceOffset);
  }, [playback.index, clips, activeClipId, isPlaying, handleSelectClip, setCurrentOffset]);

  useEffect(() => {
    advancingRef.current = false;
  }, [activeClipId]);

  useEffect(() => {
    const onKey = (e) => {
      if (mediaPreviewFile || (showTopData && meta.collaborativeRanking?.enabled)) return;
      if (e.target && e.target.closest && e.target.closest('input,select,textarea,[contenteditable]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo.undo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault();
        undo.redo();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        handleSplit();
      } else if (e.key === ' ') {
        e.preventDefault();
        shuttleRef.current = { direction: 0, level: 0 };
        previewRef.current?.stopRewind();
        setIsPlaying((p) => !p);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (!isPlaying) previewRef.current?.stepFrame(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (!isPlaying) previewRef.current?.stepFrame(1);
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
  }, [handleSplit, undo, isPlaying, mediaPreviewFile, showTopData, meta.collaborativeRanking?.enabled]);

  const hasFiles = files.length > 0;
  const { showConfirm, confirmExit, cancelExit } = useExitConfirmation(hasFiles);

  const autosaveState = useProjectAutosave({
    files: files.map((f) => ({
      id: f.id,
      name: f.name,
      duration: f.duration,
      waveform: f.waveform,
      filmstripBase64: f.filmstripBase64,
    })),
    clips,
    transitions,
    meta,
  });

  const onRestore = useCallback(async () => {
    const data = autosaveState.restore();
    if (!data) return;
    await handleRestore(data);
  }, [autosaveState, handleRestore]);

  const isDesktopWorkspace = useCallback(() => {
    return typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches;
  }, []);

  const handleToolSelect = useCallback((tool) => {
    if (isDesktopWorkspace()) {
      if (tool === activeTool && workspaceLayout.leftOpen) {
        workspaceLayout.setLeftOpen(false);
        return;
      }
      setActiveTool(tool);
      workspaceLayout.setLeftOpen(true);
      return;
    }
    setActiveTool(tool);
    setMobileRightOpen(false);
    setMobileLeftOpen(true);
  }, [activeTool, isDesktopWorkspace, workspaceLayout]);

  const handleOpenMedia = useCallback(() => {
    if (isDesktopWorkspace()) {
      workspaceLayout.setLeftOpen(true);
    } else {
      setMobileRightOpen(false);
      setMobileLeftOpen(true);
    }
  }, [isDesktopWorkspace, workspaceLayout]);

  const handleOpenProperties = useCallback(() => {
    if (isDesktopWorkspace()) {
      workspaceLayout.setRightOpen(true);
    } else {
      setMobileLeftOpen(false);
      setMobileRightOpen(true);
    }
  }, [isDesktopWorkspace, workspaceLayout]);

  const handleCloseMedia = useCallback(() => {
    if (isDesktopWorkspace()) {
      workspaceLayout.setLeftOpen(false);
    } else {
      setMobileLeftOpen(false);
    }
  }, [isDesktopWorkspace, workspaceLayout]);

  const handleCloseProperties = useCallback(() => {
    if (isDesktopWorkspace()) {
      workspaceLayout.setRightOpen(false);
    } else {
      setMobileRightOpen(false);
    }
  }, [isDesktopWorkspace, workspaceLayout]);

  const handlePlayPause = useCallback(() => {
    shuttleRef.current = { direction: 0, level: 0 };
    previewRef.current?.stopRewind();
    setIsPlaying((playing) => !playing);
  }, []);

  const requestDeleteClip = useCallback(() => {
    if (!activeClip || clips.length <= 1) return;
    setConfirmAction({
      title: 'Eliminar clip',
      message: `¿Quieres eliminar el clip ${activeClipIndex + 1}?`,
      onConfirm: () => {
        handleDeleteClip(activeClip.id);
        setConfirmAction(null);
      },
    });
  }, [activeClip, activeClipIndex, clips.length, handleDeleteClip]);

  const requestResetProject = useCallback(() => {
    setConfirmAction({
      title: 'Reiniciar proyecto',
      message: 'Se eliminarán todos los clips y archivos del proyecto. ¿Quieres continuar?',
      onConfirm: () => {
        handleReset();
        setConfirmAction(null);
        setIsPlaying(false);
      },
    });
  }, [handleReset]);

  return (
    <div className="h-full flex flex-col bg-editor-bg studio-shell">
      <RestoreBanner onRestore={onRestore} onDismiss={autosaveState.dismiss} hasData={autosaveState.hasSavedData} />
      <PendingFilesBanner files={pendingFiles} />
      <TopBar
        files={files}
        clips={clips}
        transitions={transitions}
        meta={meta}
        totalDuration={totalDuration}
        onSave={handleSaveProject}
        onLoad={handleLoadProject}
        exportConfig={exportConfig}
        onExportConfigChange={setExportConfig}
        canUndo={undo.canUndo}
        canRedo={undo.canRedo}
        onUndo={undo.undo}
        onRedo={undo.redo}
        onToggleLeftSidebar={handleOpenMedia}
        onToggleRightSidebar={handleOpenProperties}
        onToggleLeftCollapse={workspaceLayout.toggleLeft}
        onToggleRightCollapse={workspaceLayout.toggleRight}
        leftCollapsed={!workspaceLayout.leftOpen}
        rightCollapsed={!workspaceLayout.rightOpen}
        hasFiles={hasFiles}
        autosaveStatus={autosaveState.status}
      />

      {!hasFiles ? (
        <div className="flex-1 flex items-center justify-center p-4 sm:p-8 overflow-y-auto relative">
          <div className="absolute inset-0 bg-grid-pattern bg-grid-md opacity-40 pointer-events-none [mask-image:radial-gradient(circle_at_center,black,transparent_76%)]" />
          <div className="w-full max-w-2xl flex flex-col gap-5 animate-fade-in relative z-10">
            <div className="text-center max-w-xl mx-auto">
              <span className="section-kicker">Espacio de video vertical</span>
              <h1 className="display-font mt-3 text-2xl sm:text-[32px] leading-tight font-extrabold tracking-[-0.04em] text-neutral-50 text-balance">
                Tu estudio vertical, listo para cortar.
              </h1>
              <p className="mt-2 text-xs sm:text-sm text-neutral-500 leading-relaxed">
                Un flujo preciso para montar, diseñar y exportar contenido 9:16.
              </p>
            </div>
            <div className="landing-panel rounded-2xl p-2 sm:p-3">
              <VideoUploader onFilesAdded={handleFilesAdded} remainingSlots={MAX_MEDIA_FILES - files.length} compact={false} />
            </div>
            <div className="flex items-center gap-3">
              <div className="h-px bg-glass-border flex-1" />
              <span className="text-[9px] font-semibold uppercase tracking-[0.18em] text-neutral-600">o importa desde</span>
              <div className="h-px bg-glass-border flex-1" />
            </div>
            <YouTubeImporter onFilesAdded={handleFilesAdded} currentFileCount={files.length} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm text-neutral-400">
              <div className="p-4 rounded-xl bg-glass-panel border border-glass-border card-hover">
                <div className="flex items-center justify-between mb-3">
                  <div className="text-xs text-signal font-mono font-bold">01</div>
                  <span className="w-1.5 h-1.5 rounded-full bg-signal/70" />
                </div>
                <div className="font-semibold text-neutral-100 text-xs">Importa</div>
                <p className="text-[11px] leading-relaxed mt-1 text-neutral-500">Sube archivos o trae enlaces de YouTube.</p>
              </div>
              <div className="p-4 rounded-xl bg-glass-panel border border-glass-border card-hover">
                <div className="flex items-center justify-between mb-3">
                  <div className="text-xs text-accent font-mono font-bold">02</div>
                  <span className="w-1.5 h-1.5 rounded-full bg-accent/70" />
                </div>
                <div className="font-semibold text-neutral-100 text-xs">Edita</div>
                <p className="text-[11px] leading-relaxed mt-1 text-neutral-500">Corta, reordena y afina cada transición.</p>
              </div>
              <div className="p-4 rounded-xl bg-glass-panel border border-glass-border card-hover">
                <div className="flex items-center justify-between mb-3">
                  <div className="text-xs text-flare font-mono font-bold">03</div>
                  <span className="w-1.5 h-1.5 rounded-full bg-flare/70" />
                </div>
                <div className="font-semibold text-neutral-100 text-xs">Exporta</div>
                <p className="text-[11px] leading-relaxed mt-1 text-neutral-500">Entrega en 1080×1920, listo para publicar.</p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <EditorShell
          toolRail={(
            <ToolRail activeTool={activeTool} panelOpen={workspaceLayout.leftOpen} onSelect={handleToolSelect} />
          )}
          assetPanel={(
            <LeftSidebar
              files={files}
              onAddClip={handleAddClip}
              onFilesAdded={handleFilesAdded}
              onPreviewFile={handleOpenMediaPreview}
              templates={TEMPLATES}
              onApplyTemplate={handleApplyEditorTemplate}
              onApplyTheme={handleApplyTheme}
              activeThemeId={meta.themeId}
              hasClips={clips.length > 0}
              onAddText={handleAddText}
              activeClip={activeClip}
              activeTab={activeTool}
              onTabChange={setActiveTool}
              showTabs={false}
              onToggleCollapse={handleCloseMedia}
            />
          )}
          canvas={(
            <CanvasWorkspace
              activeFileName={previewFile?.name || activeFile?.name}
              activeClipIndex={playback.index >= 0 ? playback.index : activeClipIndex}
              clipsCount={clips.length}
              showGuides={showGuides}
              onToggleGuides={() => setShowGuides((guides) => !guides)}
              showSafeZone={showSafeZone}
              onToggleSafeZone={() => setShowSafeZone((safe) => !safe)}
              resolutionLabel={`${exportSummary.width} × ${exportSummary.height} · ${exportSummary.fps} fps`}
            >
              <VideoPreview
                ref={previewRef}
                clip={previewClip}
                fileUrl={previewFile ? previewFile.url : null}
                nextClipFileUrl={nextClipFileUrl}
                isPlaying={isPlaying}
                onTimeUpdate={handlePreviewTime}
                onClipEnded={handleClipEnded}
                onPlayStateChange={setIsPlaying}
                meta={meta}
                onTransformChange={handleTransformChange}
                selectedTextId={selectedTextId}
                onSelectText={setSelectedTextId}
                onUpdateText={handleUpdateText}
                currentOffset={playback.index >= 0 ? playback.sourceOffset : currentOffset}
                files={files}
                showGuides={showGuides}
                showSafeZone={showSafeZone}
                incoming={incoming}
              />
            </CanvasWorkspace>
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
                onReset: requestResetProject,
                onFitZoom: handleFitZoom,
                onOpenProperties: handleOpenProperties,
                onOpenMedia: handleOpenMedia,
                currentOffset: currentGlobalTime,
                totalDuration,
                clipsCount: clips.length,
                canDelete: clips.length > 1,
                timelineZoom,
                onTimelineZoomChange: handleTimelineZoomChange,
              }}
              ruler={{
                totalDuration,
                onSeek: handleGlobalSeek,
                currentGlobalTime,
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
                incomingClipId: incoming?.clip?.id,
                selectedTextId,
                transitions,
                fileById,
                onSelect: handleTimelineSelect,
                onDelete: handleDeleteClip,
                onDuplicate: handleDuplicateClip,
                onTrimClip: handleTrimClipById,
                onReorder: handleReorder,
                onTransitionChange: handleTransitionChange,
                onApplyTransitionToAll: handleApplyTransitionToAll,
                timelineZoom,
                trackWidth,
                currentGlobalTime,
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
              currentOffset={currentOffset}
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

      {hasFiles && (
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
              onApplyTheme={handleApplyTheme}
              activeThemeId={meta.themeId}
              hasClips={clips.length > 0}
              onAddText={handleAddText}
              activeClip={activeClip}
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
              currentOffset={currentOffset}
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
      {mediaPreviewFile && (
        <MediaPreviewModal key={`${mediaPreviewFile.id}:${mediaPreviewFile.url}`} file={mediaPreviewFile} onClose={handleCloseMediaPreview} />
      )}
      {showTopData && meta.collaborativeRanking?.enabled && (
        <CollaborativeTopDialog clips={clips} fileById={fileById} meta={meta} activeClipId={activeClipId} onUpdate={handleUpdateCollaborativeTop} onMetaChange={setMeta} onPrepareMissing={handlePrepareCollaborativeClips} onClose={handleCloseTopData} undo={undo} />
      )}
      <ShortcutOverlay isOpen={showShortcuts} onClose={() => setShowShortcuts(false)} />
      <ToastContainer />
    </div>
  );
}
