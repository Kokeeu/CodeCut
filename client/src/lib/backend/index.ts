import { httpBackend } from './httpAdapter.ts';
import { tauriBackend } from './tauriAdapter.ts';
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
  MissingMediaEntry,
  NativeDropHandlers,
  NativeMediaQuota,
  ProjectAdapter,
  ProjectFileEntry,
  RelinkedMedia,
  TauriExportPayload,
  Unsubscribe,
  YoutubeAdapter,
  YoutubeDownloadedFile,
  YoutubeHealth,
  YoutubeJob,
  YoutubeProgressUpdate,
} from './adapter.ts';
export { httpBackend } from './httpAdapter.ts';
export { tauriBackend } from './tauriAdapter.ts';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export const backend: BackendAdapter = isTauriRuntime() ? tauriBackend : httpBackend;
