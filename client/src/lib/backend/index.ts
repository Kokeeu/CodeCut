import { httpBackend } from './httpAdapter.ts';
import type { BackendAdapter } from './adapter.ts';

export type {
  BackendAdapter,
  BackendCapabilities,
  ExportAdapter,
  ExportProgressUpdate,
  GpuEncoderInfo,
  HealthInfo,
  MediaAdapter,
  MediaFileMeta,
  Unsubscribe,
  YoutubeAdapter,
  YoutubeDownloadedFile,
  YoutubeHealth,
  YoutubeJob,
  YoutubeProgressUpdate,
} from './adapter.ts';
export { httpBackend } from './httpAdapter.ts';

export const backend: BackendAdapter = httpBackend;
