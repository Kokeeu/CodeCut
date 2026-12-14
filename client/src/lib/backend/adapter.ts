export interface GpuEncoderInfo {
  encoder: string;
  label: string;
}

export interface HealthInfo {
  ok: boolean;
  ffmpegAvailable: boolean;
  gpuEncoder: GpuEncoderInfo | null;
}

export interface BackendCapabilities {
  transport: 'http' | 'tauri';
  platform: 'web' | 'desktop' | 'android';
  youtubeEnabled: boolean;
}

export interface MediaFileMeta {
  file: File;
  url: string;
  duration: number;
  thumbnail: string | null;
  waveform: null;
  filmstrip: null;
}

export interface MediaAdapter {
  validateFile(file: File): string | null;
  extractMetadata(file: File): Promise<MediaFileMeta | null>;
}

export interface ExportProgressUpdate {
  status?: string;
  progress?: number;
  error?: string;
  [key: string]: unknown;
}

export type Unsubscribe = () => void;

export interface ExportAdapter {
  createJob(formData: FormData, signal: AbortSignal | null, onUploadProgress?: (fraction: number) => void): Promise<string>;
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
  blob: Blob;
  name: string;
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

export interface BackendAdapter {
  capabilities: BackendCapabilities;
  health(): Promise<HealthInfo>;
  media: MediaAdapter;
  export: ExportAdapter;
  youtube: YoutubeAdapter;
}
