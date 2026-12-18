import { useState, useEffect, useRef } from 'react';
import { renderCollaborativeOverlay } from '../lib/collaborativeRanking.ts';
import { renderClipImageOverlays } from '../lib/imageLayerOverlay.ts';
import { renderClipTextBadgeOverlays, type OverlayTextLike } from '../lib/textBadgeOverlay.ts';
import BottomSheet from './BottomSheet.tsx';
import useExportJob from '../hooks/useExportJob.ts';
import useToast from '../hooks/useToast.ts';
import { backend } from '../lib/backend/index.ts';
import type { GpuEncoderInfo } from '../lib/backend/adapter.ts';
import {
  createTauriExportPayload,
  type ExportMetaInput,
  type ExportRequestParams,
  type ExportSourceClip,
} from '../lib/exportRequest.ts';
import {
  DEFAULT_EXPORT_CONFIG,
  FPS_OPTIONS,
  PLATFORM_PRESETS,
  QUALITY_OPTIONS,
  RESOLUTIONS,
  getExportEncodingSummary,
  type ExportConfig,
} from '../lib/exportSettings.ts';
import type { ProjectClip, ProjectMeta } from '../lib/projectDocument.ts';
import type { AudioTrackClip } from '../lib/audioTracks.ts';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';
import type { TransitionSpec } from '../lib/transitions.ts';
import type { ExportJobStatus } from '../lib/exportJobState.ts';

export interface ExportButtonProps {
  files: ProjectMediaFile[];
  clips: ProjectClip[];
  audioTrack?: AudioTrackClip[];
  transitions: TransitionSpec[];
  meta: ProjectMeta;
  exportConfig?: ExportConfig | null;
  onExportConfigChange?: (next: ExportConfig) => void;
  variant?: 'desktop' | 'mobile';
}

function PlatformIcon({ platform }: { platform: string }) {
  if (platform === 'tiktok') {
    return (
      <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M10.8 2.5v8.2a2.8 2.8 0 1 1-2.2-2.75" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M10.8 4.4c.9 1.3 2.2 2.1 3.7 2.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (platform === 'reels') {
    return (
      <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <rect x="2.5" y="2.5" width="13" height="13" rx="3.2" stroke="currentColor" strokeWidth="1.4" />
        <path d="M2.5 6.8h13M6.2 2.5l1.6 4.3M11.2 2.5l1.6 4.3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        <path d="M7.6 9.2l3.8 2.1-3.8 2.1V9.2Z" fill="currentColor" />
      </svg>
    );
  }
  if (platform === 'shorts') {
    return (
      <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M12.4 3.2L6.2 6.8a1.9 1.9 0 0 0 .4 3.4l1.1.4-2.1 1.2a1.9 1.9 0 0 0 1.9 3.3l6.2-3.6a1.9 1.9 0 0 0-.4-3.4l-1.1-.4 2.1-1.2a1.9 1.9 0 0 0-1.9-3.3Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
        <path d="M8 7.5l3 1.7-3 1.7V7.5Z" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path d="M3.5 5.5h11M3.5 9h11M3.5 12.5h11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="7" cy="5.5" r="1.4" fill="var(--color-panel)" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="12" cy="9" r="1.4" fill="var(--color-panel)" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="8.5" cy="12.5" r="1.4" fill="var(--color-panel)" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function formatProgress(progress: number): string {
  const percent = Math.max(0, Math.min(100, progress * 100));
  if (percent > 0 && percent < 1) return '<1%';
  if (percent < 10) return `${percent.toFixed(1)}%`;
  return `${Math.round(percent)}%`;
}

let cachedGpuEncoder: GpuEncoderInfo | undefined = undefined;
async function fetchServerGpuEncoder(): Promise<GpuEncoderInfo | null> {
  if (cachedGpuEncoder) return cachedGpuEncoder;
  try {
    const data = await backend.health();
    if (data.gpuEncoder) cachedGpuEncoder = data.gpuEncoder;
    return data.gpuEncoder || null;
  } catch {
    return null;
  }
}

export default function ExportButton({
  files,
  clips,
  audioTrack = [],
  transitions,
  meta,
  exportConfig,
  onExportConfigChange,
  variant = 'desktop',
}: ExportButtonProps) {
  const isMobileVariant = variant === 'mobile';
  const [showSettings, setShowSettings] = useState(false);
  const [gpuEncoder, setGpuEncoder] = useState<GpuEncoderInfo | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showSettings) return undefined;
    let cancelled = false;
    fetchServerGpuEncoder().then((enc) => {
      if (!cancelled) setGpuEncoder(enc);
    });
    return () => { cancelled = true; };
  }, [showSettings]);

  const disabled = clips.length === 0 || files.length === 0;
  const config = exportConfig || DEFAULT_EXPORT_CONFIG;
  const toast = useToast();
  const isAndroid = backend.capabilities.platform === 'android';
  const { status, error, progress, start, cancel: cancelExport, fail, clearError } = useExportJob(config, {
    onSaved: (savedPath) => {
      if (isAndroid) {
        toast.success(`Video guardado en ${savedPath}`);
      }
    },
  });
  const encodingSummary = getExportEncodingSummary(config);
  const progressLabel = formatProgress(progress);

  useEffect(() => {
    if (!showSettings || isMobileVariant) return undefined;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !(e.target instanceof Node && containerRef.current.contains(e.target))) {
        setShowSettings(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowSettings(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showSettings, isMobileVariant]);

  const updateConfig = (partial: Partial<ExportConfig>) => {
    const next: ExportConfig = { ...config, ...partial };
    onExportConfigChange?.(next);
  };

  const applyPreset = (platform: string) => {
    const preset = PLATFORM_PRESETS[platform];
    if (preset && platform !== 'custom') {
      updateConfig({
        platform,
        ...(preset.resolution !== undefined ? { resolution: preset.resolution } : {}),
        ...(preset.fps !== undefined ? { fps: preset.fps } : {}),
        ...(preset.quality !== undefined ? { quality: preset.quality } : {}),
      });
    } else {
      updateConfig({ platform });
    }
  };

  const onExport = async () => {
    if (disabled) return;
    setShowSettings(false);

    const usedFileIds = new Set<string>();
    clips.forEach((clip) => {
      if (clip.fileId) usedFileIds.add(clip.fileId);
      if (clip.pip?.enabled && clip.pip?.fileId) usedFileIds.add(clip.pip.fileId);
    });
    audioTrack.forEach((item) => {
      if (item.fileId) usedFileIds.add(item.fileId);
    });
    const missingFiles = files.filter((f) => usedFileIds.has(f.id) && !f.mediaId);
    if (missingFiles.length > 0) {
      fail(new Error(isAndroid
        ? 'Faltan algunos archivos de video. Vuelve a seleccionarlos desde tu galería.'
        : 'Faltan algunos archivos de video. Vuelve a importarlos con el diálogo nativo o arrastrándolos a la ventana.'));
      return;
    }

    await start(async () => {
      const overlayClips = clips as unknown as Array<{ texts?: OverlayTextLike[] }>;
      const [ratingOverlayBlobs, imageOverlaysByClip, textOverlaysByClip] = await Promise.all([
        Promise.all(clips.map((clip) => renderCollaborativeOverlay(meta, clip, config))),
        renderClipImageOverlays(clips, config),
        renderClipTextBadgeOverlays(overlayClips, config, meta),
      ]);
      const shared: ExportRequestParams = {
        files,
        clips: clips as unknown as ExportSourceClip[],
        audioTrack,
        transitions,
        meta: meta as unknown as ExportMetaInput,
        exportConfig: { ...config },
        ratingOverlayBlobs,
        imageOverlaysByClip,
        textOverlaysByClip,
      };
      return createTauriExportPayload(shared);
    });
  };

  const labels: Record<ExportJobStatus, string> = {
    idle: `Exportar ${config.resolution}p ${config.fps}fps`,
    uploading: 'Subiendo…',
    processing: `Procesando… ${progressLabel}`,
    downloading: 'Guardando…',
    done: 'Listo ✓',
  };

  const settingsBody = (
    <>
      <div className="mb-2">
        <div className="text-[10px] text-ink-muted mb-1">Plataforma</div>
        <div className="grid grid-cols-4 gap-1">
          {Object.entries(PLATFORM_PRESETS).map(([key, preset]) => (
            <button
              key={key}
              type="button"
              aria-pressed={config.platform === key}
              onClick={() => applyPreset(key)}
              className={[
                'min-h-[44px] px-1.5 py-2 rounded-lg text-[10px] font-medium transition-colors border focus-ring flex flex-col items-center justify-center gap-1',
                config.platform === key
                  ? 'border-accent/45 bg-accent/15 text-signal'
                  : 'border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:border-glass-border-strong',
              ].join(' ')}
            >
              <PlatformIcon platform={key} />
              <div className="truncate w-full text-center">{preset.label}</div>
            </button>
          ))}
        </div>
        {config.platform === 'tiktok' && (
          <div className="mt-1.5 text-[10px] leading-relaxed text-ink-muted">
            Ajuste recomendado: 1080×1920. Límite de la API de TikTok: 2304×4096 en 9:16 y 60 fps.
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 mb-2">
        <div>
          <label htmlFor="export-resolution" className="block text-[10px] text-ink-muted mb-0.5">Resolución</label>
          <select id="export-resolution" value={config.resolution} onChange={(e) => { updateConfig({ resolution: e.target.value, platform: 'custom' }); }} className="w-full min-h-[44px] px-2 py-1 rounded text-[11px]">
            {RESOLUTIONS.map((r) => (<option key={r.value} value={r.value}>{r.label}</option>))}
          </select>
        </div>
        <div>
          <label htmlFor="export-fps" className="block text-[10px] text-ink-muted mb-0.5">Fotogramas</label>
          <select id="export-fps" value={config.fps} onChange={(e) => { updateConfig({ fps: Number(e.target.value), platform: 'custom' }); }} className="w-full min-h-[44px] px-2 py-1 rounded text-[11px]">
            {FPS_OPTIONS.map((f) => (<option key={f.value} value={f.value}>{f.label}</option>))}
          </select>
        </div>
      </div>
      <div className="mb-3">
        <label htmlFor="export-quality" className="block text-[10px] text-ink-muted mb-0.5">Calidad</label>
        <select id="export-quality" value={config.quality} onChange={(e) => updateConfig({ quality: e.target.value })} className="w-full min-h-[44px] px-2 py-1 rounded text-[11px]">
          {QUALITY_OPTIONS.map((q) => (<option key={q.value} value={q.value}>{q.label} · {q.description}</option>))}
        </select>
        <div className="mt-1.5 text-[10px] leading-relaxed text-ink-muted">
          H.264 VBR · CRF {encodingSummary.crf} · hasta {encodingSummary.maxVideoBitrateMbps} Mbps · AAC {encodingSummary.audioBitrateKbps} kbps · ≤~{encodingSummary.maxMegabytesPerMinute} MB/min
        </div>
        {encodingSummary.width >= 2160 && (
          <div className="mt-1.5 px-2 py-1 rounded-md border border-flare/25 bg-flare/[0.08] text-[10px] leading-relaxed text-flare-soft">
            Exportar 4K exige más CPU. Usa 1080p en calidad alta para obtener antes un archivo listo para TikTok.
          </div>
        )}
        {gpuEncoder && (
          <label className="mt-2 pt-2 border-t border-glass-border flex items-start gap-2 cursor-pointer select-none">
            <input type="checkbox" checked={Boolean(config.hardwareAcceleration)} onChange={(e) => updateConfig({ hardwareAcceleration: e.target.checked })} className="mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] font-semibold text-ink leading-tight">Aceleración GPU ({gpuEncoder.label})</div>
              <div className="text-[10px] text-ink-muted leading-snug mt-0.5">Más rápido; vuelve a CPU automáticamente si falla.</div>
            </div>
          </label>
        )}
      </div>
      <button type="button" onClick={onExport} disabled={disabled} className="w-full min-h-[48px] py-2 rounded-lg bg-accent hover:bg-accent-hover text-xs font-semibold text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-ring">
        Exportar
      </button>
    </>
  );

  if (isMobileVariant) {
    const isBusy = status === 'uploading' || status === 'processing';
    return (
      <div ref={containerRef} className="flex items-center gap-1.5">
        <button
          type="button"
          aria-expanded={showSettings}
          aria-haspopup="dialog"
          onClick={() => setShowSettings((s) => !s)}
          disabled={disabled || status !== 'idle'}
          title="Ajustes de exportación"
          className="h-11 px-2.5 rounded-lg bg-[#1F1F23] border border-white/10 text-[11px] font-semibold text-white tabular-nums inline-flex items-center gap-1 transition-colors focus-ring disabled:opacity-40"
        >
          {config.resolution}P · {config.fps}fps
          <span aria-hidden="true" className="text-[9px] text-ink-muted">▾</span>
        </button>
        <button
          type="button"
          onClick={onExport}
          disabled={disabled || status !== 'idle'}
          className="h-11 px-3.5 rounded-lg bg-accent hover:bg-accent-hover text-xs font-semibold text-white transition-colors focus-ring disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {isBusy ? progressLabel : status === 'downloading' ? 'Guardando…' : status === 'done' ? 'Listo ✓' : 'Exportar'}
        </button>
        {isBusy && (
          <button type="button" onClick={cancelExport} aria-label="Cancelar exportación" title="Cancelar exportación" className="w-11 h-11 shrink-0 rounded-full bg-flare text-white inline-flex items-center justify-center text-base font-semibold focus-ring">
            ×
          </button>
        )}
        <BottomSheet open={showSettings && status === 'idle'} onClose={() => setShowSettings(false)} title="Ajustes de exportación">
          <div className="px-4 pb-4">{settingsBody}</div>
        </BottomSheet>
        <BottomSheet open={Boolean(error) && status === 'idle' && !showSettings} onClose={clearError} title="No se pudo exportar">
          <div role="alert" className="px-4 pb-4 text-sm leading-relaxed text-flare-soft">{error}</div>
        </BottomSheet>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-expanded={showSettings}
        aria-haspopup="dialog"
        onClick={() => setShowSettings((s) => !s)}
        disabled={disabled || status !== 'idle'}
        className={[
          'px-3 sm:px-4 py-1.5 rounded-lg text-xs font-semibold transition-all focus-ring',
          'bg-gradient-to-r from-accent-dim via-accent to-signal text-white shadow-glow-accent-sm hover:shadow-glow-accent',
          'disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none',
        ].join(' ')}
      >
        {(status === 'uploading' || status === 'processing') ? progressLabel : labels[status] || labels.idle}
      </button>

      {showSettings && status === 'idle' && (
        <div role="dialog" aria-label="Ajustes de exportación" className="absolute right-0 top-full mt-2 w-72 p-3 rounded-xl glass-floating z-50">
          <div className="text-[11px] font-semibold text-ink mb-2">Ajustes de exportación</div>

          <div className="mb-2">
            <div className="text-[10px] text-ink-muted mb-1">Plataforma</div>
            <div className="grid grid-cols-4 gap-1">
              {Object.entries(PLATFORM_PRESETS).map(([key, preset]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={config.platform === key}
                  onClick={() => applyPreset(key)}
                  className={[
                    'px-1.5 py-2 rounded-lg text-[10px] font-medium transition-colors border focus-ring flex flex-col items-center gap-1',
                    config.platform === key
                      ? 'border-accent/45 bg-accent/15 text-signal'
                      : 'border-glass-border bg-glass-panel text-ink-muted hover:text-ink hover:border-glass-border-strong',
                  ].join(' ')}
                >
                  <PlatformIcon platform={key} />
                  <div className="truncate w-full text-center">{preset.label}</div>
                </button>
              ))}
            </div>
            {config.platform === 'tiktok' && (
              <div className="mt-1.5 text-[10px] leading-relaxed text-ink-muted">
                Ajuste recomendado: 1080×1920. Límite de la API de TikTok: 2304×4096 en 9:16 y 60 fps.
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 mb-2">
            <div>
              <label htmlFor="export-resolution" className="block text-[10px] text-ink-muted mb-0.5">Resolución</label>
              <select
                id="export-resolution"
                value={config.resolution}
                onChange={(e) => { updateConfig({ resolution: e.target.value, platform: 'custom' }); }}
                className="w-full px-2 py-1 rounded text-[10px]"
              >
                {RESOLUTIONS.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="export-fps" className="block text-[10px] text-ink-muted mb-0.5">Fotogramas</label>
              <select
                id="export-fps"
                value={config.fps}
                onChange={(e) => { updateConfig({ fps: Number(e.target.value), platform: 'custom' }); }}
                className="w-full px-2 py-1 rounded text-[10px]"
              >
                {FPS_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>{f.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="mb-3">
            <label htmlFor="export-quality" className="block text-[10px] text-ink-muted mb-0.5">Calidad</label>
            <select
              id="export-quality"
              value={config.quality}
              onChange={(e) => updateConfig({ quality: e.target.value })}
              className="w-full px-2 py-1 rounded text-[10px]"
            >
              {QUALITY_OPTIONS.map((q) => (
                <option key={q.value} value={q.value}>{q.label} · {q.description}</option>
              ))}
            </select>
            <div className="mt-1.5 text-[10px] leading-relaxed text-ink-muted">
              H.264 VBR · CRF {encodingSummary.crf} · hasta {encodingSummary.maxVideoBitrateMbps} Mbps · AAC {encodingSummary.audioBitrateKbps} kbps · ≤~{encodingSummary.maxMegabytesPerMinute} MB/min
            </div>
            {encodingSummary.width >= 2160 && (
              <div className="mt-1.5 px-2 py-1 rounded-md border border-flare/25 bg-flare/[0.08] text-[10px] leading-relaxed text-flare-soft">
                Exportar 4K exige más CPU. Usa 1080p en calidad alta para obtener antes un archivo listo para TikTok.
              </div>
            )}
            {gpuEncoder && (
              <label className="mt-2 pt-2 border-t border-glass-border flex items-start gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(config.hardwareAcceleration)}
                  onChange={(e) => updateConfig({ hardwareAcceleration: e.target.checked })}
                  className="mt-0.5 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold text-ink leading-tight">
                    Aceleración GPU ({gpuEncoder.label})
                  </div>
                  <div className="text-[10px] text-ink-muted leading-snug mt-0.5">
                    Más rápido; vuelve a CPU automáticamente si falla.
                  </div>
                </div>
              </label>
            )}
          </div>

          <button
            type="button"
            onClick={onExport}
            disabled={disabled}
            className="w-full py-2 rounded-lg bg-accent hover:bg-accent-hover text-xs font-semibold text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-ring"
          >
            Exportar
          </button>
        </div>
      )}

      {(status === 'uploading' || status === 'processing') && (
        <div className="absolute right-0 top-full mt-2 w-72 p-3 rounded-xl glass-floating z-50">
          <div className="flex items-center justify-between mb-1.5">
            <div className="text-[11px] font-semibold text-ink">
              {status === 'uploading' ? 'Subiendo' : 'Procesando'}
            </div>
            <div className="text-[11px] font-mono text-signal">
              {progressLabel}
            </div>
          </div>
          <div className="relative h-1.5 bg-glass-strong rounded-full overflow-hidden">
            <div
              className="absolute left-0 top-0 h-full bg-gradient-to-r from-accent-dim to-signal transition-all duration-200"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
          <button
            type="button"
            onClick={cancelExport}
            className="mt-2.5 w-full py-1.5 rounded-lg bg-flare hover:bg-flare-deep text-[11px] font-semibold text-white transition-colors flex items-center justify-center gap-1.5 focus-ring"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
            Cancelar exportación
          </button>
        </div>
      )}

      {error && status === 'idle' && !showSettings && (
        <div role="alert" className="absolute right-0 top-full mt-2 w-72 p-2.5 rounded-xl bg-editor-panel border border-flare/45 text-[11px] leading-relaxed text-flare-soft shadow-panel-lg z-50 flex items-start gap-2">
          <span className="flex-1 min-w-0">{error}</span>
          <button
            type="button"
            onClick={clearError}
            aria-label="Cerrar aviso de error"
            className="shrink-0 w-6 h-6 rounded-md text-ink-muted hover:text-ink hover:bg-white/10 inline-flex items-center justify-center focus-ring"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
