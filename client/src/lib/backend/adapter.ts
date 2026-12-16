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
  transport: 'http' | 'tauri';
  platform: 'web' | 'desktop' | 'android';
  youtubeEnabled: boolean;
  folderImportEnabled: boolean;
  dragDropEnabled: boolean;
  keyboardShortcutsEnabled: boolean;
}

export interface MediaFileMeta {
  file: File | null;
  url: string;
  duration: number;
  thumbnail: string | null;
  waveform: number[] | null;
  filmstrip: null;
  name?: string;
  mediaId?: string;
  sourcePath?: string;
  sourceUri?: string;
  mediaFingerprint?: { size: number; mtimeMs?: number };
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

export interface MediaAdapter {
  validateFile(file: File): string | null;
  extractMetadata(file: File): Promise<MediaFileMeta | null>;
  registerNativePaths?(paths: string[], quota?: NativeMediaQuota): Promise<MediaFileMeta[]>;
  pickNativeMedia?(quota?: NativeMediaQuota): Promise<MediaFileMeta[]>;
  pickNativeFolder?(quota?: NativeMediaQuota): Promise<MediaFileMeta[]>;
  onNativeDrop?(handlers: NativeDropHandlers): Promise<Unsubscribe>;
  probeNativeMedia?(mediaId: string): Promise<{ duration: number } | null>;
  extractNativeWaveform?(mediaId: string, numPeaks?: number): Promise<number[] | null>;
  extractNativeThumbnail?(mediaId: string, timeSec: number, width?: number): Promise<string | null>;
  getNativeFingerprint?(mediaId: string): Promise<{ size: number; mtimeMs?: number } | null>;
  releaseNativeMedia?(mediaId: string): Promise<void>;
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
  transitions: Record<string, unknown>;
  meta: Record<string, unknown>;
  exportConfig: Record<string, unknown>;
  ratingOverlays: Blob[];
  textOverlays: Blob[];
}

export interface ExportAdapter {
  createJob(formData: FormData | TauriExportPayload, signal: AbortSignal | null, onUploadProgress?: (fraction: number) => void): Promise<string>;
  getJob?(jobId: string): Promise<ExportProgressUpdate | null>;
  saveExport?(jobId: string, filename: string): Promise<string | null>;
  subscribe(
    jobId: string,
    onMessage: (update: ExportProgressUpdate) => void,
    onConnectionError: (error: Error) => void,
  ): Unsubscribe;
  cancel(jobId: string): Promise<void>;
  download(jobId: string): Promise<Blob>;
  triggerDownload(jobId: string, filename: string): void;
  saveBlob(blob: Blob, filename: string): void;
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
  blob: Blob | null;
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

export interface ProjectAdapter {
  saveProjectFile(suggestedName: string, contents: string): Promise<string | null>;
  openProjectFile(): Promise<{ name: string; contents: string } | null>;
  saveAutosave(contents: string): Promise<void>;
  loadAutosave(): Promise<string | null>;
  clearAutosave?(): Promise<void>;
  checkMissingMedia(entries: ProjectFileEntry[]): Promise<MissingMediaEntry[]>;
  relinkMediaFile(fileName: string): Promise<RelinkedMedia | null>;
}

export interface BackendAdapter {
  capabilities: BackendCapabilities;
  health(): Promise<HealthInfo>;
  media: MediaAdapter;
  export: ExportAdapter;
  youtube: YoutubeAdapter;
  project?: ProjectAdapter;
}
