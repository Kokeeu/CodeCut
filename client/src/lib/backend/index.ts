import { tauriBackend } from './tauriAdapter.ts';
import type { BackendAdapter } from './adapter.ts';

export type {
  AppPrefKey,
  BackendAdapter,
  BackendCapabilities,
  ExportAdapter,
  ExportProgressUpdate,
  GpuEncoderInfo,
  HealthInfo,
  MediaAdapter,
  MediaCacheEntry,
  MediaCacheKeyInput,
  MediaCachePatch,
  MediaFileMeta,
  MissingMediaEntry,
  NativeDropHandlers,
  NativeMediaQuota,
  PrefsAdapter,
  ProjectAdapter,
  ProjectFileEntry,
  ProjectFilePayload,
  ProjectStorageKind,
  ProjectSummary,
  RecordExternalProjectInput,
  RelinkMissingEntry,
  RelinkedFolderMatch,
  RelinkedMedia,
  SaveLibraryProjectInput,
  TauriExportPayload,
  Unsubscribe,
  YoutubeAdapter,
  YoutubeDownloadedFile,
  YoutubeHealth,
  YoutubeJob,
  YoutubeProgressUpdate,
} from './adapter.ts';
export { tauriBackend } from './tauriAdapter.ts';

export const backend: BackendAdapter = tauriBackend;
