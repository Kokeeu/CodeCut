export interface GpuEncoderInfo {
  encoder: string;
  label: string;
}

export interface HealthInfo {
  ok: boolean;
  ffmpegAvailable: boolean;
  gpuEncoder: GpuEncoderInfo | null;
  platform?: string;
}

export interface BackendCapabilities {
  transport: 'tauri';
  platform: 'desktop' | 'android';
  youtubeEnabled: boolean;
  folderImportEnabled: boolean;
  dragDropEnabled: boolean;
  keyboardShortcutsEnabled: boolean;
}

export interface MediaFileMeta {
  url: string;
  duration: number;
  thumbnail: string | null;
  waveform: number[] | null;
  cachedFrames?: Record<string, string>;
  mediaType?: 'video' | 'audio';
  hasAudio?: boolean;
  name?: string;
  mediaId?: string;
  sourcePath?: string;
  sourceUri?: string;
  mediaFingerprint?: { size: number; mtimeMs?: number };
}

export interface MediaCacheKeyInput {
  name?: string;
  sourcePath?: string;
  sourceUri?: string;
  size: number;
  mtimeMs?: number;
}

export interface MediaCacheEntry {
  duration?: number;
  thumbnail?: string;
  waveform?: number[];
  frames?: Record<string, string>;
}

export interface MediaCachePatch {
  duration?: number;
  thumbnail?: string;
  waveform?: number[];
  frames?: Record<string, string>;
}

export interface NativeMediaQuota {
  remainingSlots?: number;
  pendingNames?: ReadonlySet<string>;
}

export interface NativeDropHandlers {
  getQuota?: () => NativeMediaQuota;
  onStart?: () => void;
  onFiles: (metas: MediaFileMeta[]) => void;
  onError?: (error: Error) => void;
  onEnd?: () => void;
}

export interface PickedImageAsset {
  name: string;
  dataUrl: string;
  size: number;
}

export interface MediaAdapter {
  registerNativePaths(paths: string[], quota?: NativeMediaQuota): Promise<MediaFileMeta[]>;
  pickNativeMedia(quota?: NativeMediaQuota): Promise<MediaFileMeta[]>;
  pickNativeAudio?(quota?: NativeMediaQuota): Promise<MediaFileMeta[]>;
  pickNativeImages?(): Promise<PickedImageAsset[]>;
  pickNativeFolder?(quota?: NativeMediaQuota): Promise<MediaFileMeta[]>;
  onNativeDrop?(handlers: NativeDropHandlers): Promise<Unsubscribe>;
  probeNativeMedia(mediaId: string): Promise<{ duration: number; hasAudio?: boolean; width?: number; height?: number } | null>;
  extractNativeWaveform(mediaId: string, numPeaks?: number): Promise<number[] | null>;
  extractNativeThumbnail?(mediaId: string, timeSec: number, width?: number): Promise<string | null>;
  getNativeFingerprint(mediaId: string): Promise<{ size: number; mtimeMs?: number } | null>;
  releaseNativeMedia(mediaId: string): Promise<void>;
  getMediaCache(key: MediaCacheKeyInput): Promise<MediaCacheEntry | null>;
  putMediaCache(key: MediaCacheKeyInput, patch: MediaCachePatch): Promise<void>;
}

export interface ExportProgressUpdate {
  status?: string;
  progress?: number;
  error?: string;
  [key: string]: unknown;
}

export type Unsubscribe = () => void;

export interface TauriExportPayload {
  mediaIds: string[];
  clips: Record<string, unknown>[];
  audioTrack: Record<string, unknown>[];
  transitions: Record<string, unknown>;
  meta: Record<string, unknown>;
  exportConfig: Record<string, unknown>;
  ratingOverlays: Blob[];
  imageOverlays: Blob[];
  textOverlays: Blob[];
}

export interface ExportAdapter {
  createJob(payload: TauriExportPayload, signal: AbortSignal | null, onUploadProgress?: (fraction: number) => void): Promise<string>;
  getJob(jobId: string): Promise<ExportProgressUpdate | null>;
  saveExport(jobId: string, filename: string): Promise<string | null>;
  subscribe(
    jobId: string,
    onMessage: (update: ExportProgressUpdate) => void,
    onConnectionError: (error: Error) => void,
  ): Unsubscribe;
  cancel(jobId: string): Promise<void>;
}

export interface YoutubeHealth {
  available: boolean;
  version: string | null;
  error: string | null;
  warning: string | null;
}

export interface YoutubeJob {
  id: string;
  sourceUrl?: string;
  status?: string;
  progress?: number;
  title?: string | null;
  error?: string | null;
}

export interface YoutubeProgressUpdate {
  status?: string;
  progress?: number;
  title?: string | null;
  error?: string | null;
  [key: string]: unknown;
}

export interface YoutubeDownloadedFile {
  name: string;
  mediaId?: string;
  url?: string;
  sourcePath?: string;
  mimeType?: string;
  size?: number;
}

export interface YoutubeAdapter {
  health(): Promise<YoutubeHealth>;
  startImport(urls: string[], maxHeight: number): Promise<{ jobs: YoutubeJob[] }>;
  subscribe(
    jobId: string,
    onMessage: (update: YoutubeProgressUpdate) => void,
    onConnectionError: (error: Error) => void,
  ): Unsubscribe;
  fetchFile(jobId: string, signal?: AbortSignal): Promise<YoutubeDownloadedFile>;
  cancel(jobId: string): Promise<void>;
}

export interface ProjectFileEntry {
  name: string;
  sourcePath?: string;
  sourceUri?: string;
}

export interface MissingMediaEntry {
  name: string;
  sourcePath?: string | null;
  sourceUri?: string | null;
}

export interface RelinkedMedia {
  mediaId: string;
  url: string;
  name: string;
  sourcePath: string;
  sourceUri?: string;
}

export type ProjectStorageKind = 'library' | 'external';

export interface ProjectSummary {
  id: string;
  name: string;
  kind: ProjectStorageKind;
  filePath?: string | null;
  updatedAt: number;
  clipCount: number;
  durationSec: number;
  hasCover: boolean;
  coverDataUrl?: string | null;
  fileExists: boolean;
}

export interface SaveLibraryProjectInput {
  id: string;
  name: string;
  contents: string;
  clipCount: number;
  durationSec: number;
  updatedAt: number;
}

export interface RecordExternalProjectInput {
  id: string;
  name: string;
  filePath: string;
  clipCount: number;
  durationSec: number;
  updatedAt: number;
}

export interface RelinkMissingEntry {
  fileId: string;
  name: string;
  expectedSize?: number | null;
}

export interface RelinkedFolderMatch {
  fileId: string;
  media: RelinkedMedia;
}

export interface ProjectFilePayload {
  name: string;
  contents: string;
  path?: string;
}

export interface ProjectAdapter {
  onCloseRequested(onClose: () => void): Promise<Unsubscribe>;
  confirmClose(): Promise<void>;
  saveProjectFile(suggestedName: string, contents: string): Promise<string | null>;
  writeProjectPath(path: string, contents: string): Promise<void>;
  openProjectFile(): Promise<ProjectFilePayload | null>;
  openProjectAtPath(path: string): Promise<ProjectFilePayload>;
  takePendingOpenProject(): Promise<ProjectFilePayload | null>;
  onOpenProjectRequested(onOpen: (path: string) => void): Unsubscribe;
  listProjects(): Promise<ProjectSummary[]>;
  loadLibraryProject(projectId: string): Promise<string>;
  saveLibraryProject(input: SaveLibraryProjectInput): Promise<ProjectSummary>;
  recordExternalProject(input: RecordExternalProjectInput): Promise<ProjectSummary>;
  deleteLibraryProject(projectId: string, kind: ProjectStorageKind): Promise<boolean>;
  duplicateLibraryProject(projectId: string, newId: string, newName: string): Promise<ProjectSummary>;
  renameLibraryProject(projectId: string, newName: string): Promise<ProjectSummary | null>;
  saveProjectCover(projectId: string, dataUrl: string): Promise<void>;
  saveProjectAsset(projectId: string, assetId: string, dataUrl: string): Promise<void>;
  loadProjectAsset(projectId: string, assetId: string): Promise<string | null>;
  saveProjectAutosave(projectId: string, contents: string): Promise<void>;
  loadProjectAutosave(projectId: string): Promise<string | null>;
  clearProjectAutosave(projectId: string): Promise<void>;
  saveAutosave(contents: string): Promise<void>;
  loadAutosave(): Promise<string | null>;
  clearAutosave(): Promise<void>;
  checkMissingMedia(entries: ProjectFileEntry[]): Promise<MissingMediaEntry[]>;
  relinkMediaFile(fileName: string): Promise<RelinkedMedia | null>;
  relinkMediaFolder?(entries: RelinkMissingEntry[]): Promise<RelinkedFolderMatch[]>;
}

export type AppPrefKey = 'custom-templates' | 'custom-themes' | 'workspace-layout';

export interface PrefsAdapter {
  readPref(key: AppPrefKey): Promise<string | null>;
  writePref(key: AppPrefKey, contents: string): Promise<void>;
}

export interface BackendAdapter {
  capabilities: BackendCapabilities;
  health(): Promise<HealthInfo>;
  media: MediaAdapter;
  export: ExportAdapter;
  youtube: YoutubeAdapter;
  project: ProjectAdapter;
  prefs: PrefsAdapter;
}
