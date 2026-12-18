import { memo, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import {
  MIN_AUDIO_CLIP_DURATION,
  audioClipSourceDuration,
  audioClipTimelineDuration,
  type AudioTrackClip,
} from '../lib/audioTracks.ts';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

export interface AudioTrackLaneProps {
  audioTrack: AudioTrackClip[];
  fileById: Record<string, ProjectMediaFile | undefined>;
  selectedAudioClipId: string | null;
  effectivePxPerSec: number;
  totalDuration: number;
  onSelectAudioClip: (clipId: string) => void;
  onMoveAudioClip: (clipId: string, timelineStart: number) => void;
  onTrimAudioClip: (clipId: string, range: { sourceStart: number; sourceEnd: number }) => void;
  onImportAudio?: () => void;
  mobile?: boolean;
}

type LaneDragState =
  | {
      kind: 'move';
      clipId: string;
      startX: number;
      origTimelineStart: number;
      moved: boolean;
    }
  | {
      kind: 'trim-left' | 'trim-right';
      clipId: string;
      startX: number;
      origSourceStart: number;
      origSourceEnd: number;
      maxDuration: number;
    };

function MusicNoteIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M4.5 9.2V3.2l5-1v6" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="3.3" cy="9.4" r="1.4" stroke="currentColor" strokeWidth="1.15" />
      <circle cx="8.3" cy="8.4" r="1.4" stroke="currentColor" strokeWidth="1.15" />
    </svg>
  );
}

export default memo(function AudioTrackLane({
  audioTrack,
  fileById,
  selectedAudioClipId,
  effectivePxPerSec,
  totalDuration,
  onSelectAudioClip,
  onMoveAudioClip,
  onTrimAudioClip,
  onImportAudio,
  mobile = false,
}: AudioTrackLaneProps) {
  const dragRef = useRef<LaneDragState | null>(null);

  const handleClipPointerDown = (clip: AudioTrackClip, event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const target = event.currentTarget;
    dragRef.current = {
      kind: 'move',
      clipId: clip.id,
      startX: event.clientX,
      origTimelineStart: clip.timelineStart,
      moved: false,
    };
    target.setPointerCapture(event.pointerId);
  };

  const handleTrimPointerDown = (
    clip: AudioTrackClip,
    side: 'trim-left' | 'trim-right',
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const file = fileById[clip.fileId];
    const maxDuration = Math.max(clip.sourceEnd, file?.duration || clip.sourceEnd);
    dragRef.current = {
      kind: side,
      clipId: clip.id,
      startX: event.clientX,
      origSourceStart: clip.sourceStart,
      origSourceEnd: clip.sourceEnd,
      maxDuration,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dt = dx / Math.max(1, effectivePxPerSec);
    if (drag.kind === 'move') {
      if (Math.abs(dx) > 3) drag.moved = true;
      if (drag.moved) {
        onMoveAudioClip(drag.clipId, Math.max(0, drag.origTimelineStart + dt));
      }
      return;
    }
    if (drag.kind === 'trim-left') {
      const nextStart = Math.max(
        0,
        Math.min(drag.origSourceStart + dt, drag.origSourceEnd - MIN_AUDIO_CLIP_DURATION),
      );
      onTrimAudioClip(drag.clipId, { sourceStart: nextStart, sourceEnd: drag.origSourceEnd });
    } else {
      const nextEnd = Math.min(
        drag.maxDuration,
        Math.max(drag.origSourceEnd + dt, drag.origSourceStart + MIN_AUDIO_CLIP_DURATION),
      );
      onTrimAudioClip(drag.clipId, { sourceStart: drag.origSourceStart, sourceEnd: nextEnd });
    }
  };

  const handlePointerUp = (clip: AudioTrackClip, event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!drag || (drag.kind === 'move' && !drag.moved)) {
      onSelectAudioClip(clip.id);
    }
  };

  const trackWidth = Math.max(120, totalDuration * effectivePxPerSec);

  return (
    <div
      className={['relative mt-1 rounded-lg flex items-center shrink-0', mobile ? 'h-9 bg-[#161618] border border-white/10' : 'h-8 bg-black/25 border border-white/[0.06]'].join(' ')}
      style={{ width: `${trackWidth}px` }}
      aria-label="Pista de audio independiente"
    >
      {audioTrack.length === 0 ? (
        <div className="px-2 flex items-center gap-2 text-[10px] text-ink-subtle select-none">
          <MusicNoteIcon />
          <span>{mobile ? 'Audio · Añadir sonido' : 'Pista de audio BGM / SFX'}</span>
          {onImportAudio && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onImportAudio();
              }}
              className={['px-2 rounded bg-signal/15 border border-signal/35 text-signal hover:bg-signal/25 font-semibold transition-colors focus-ring', mobile ? 'h-7' : 'h-5'].join(' ')}
              title="Importar música o efecto de audio (.mp3, .wav, .m4a, .ogg, .flac)"
            >
              + Audio
            </button>
          )}
        </div>
      ) : (
        <>
          {audioTrack.map((clip) => {
            const file = fileById[clip.fileId];
            const srcDur = audioClipSourceDuration(clip);
            const displayDur = Math.max(0.2, audioClipTimelineDuration(clip, totalDuration) || srcDur);
            const leftPx = Math.max(0, clip.timelineStart * effectivePxPerSec);
            const widthPx = Math.max(28, displayDur * effectivePxPerSec);
            const isSelected = clip.id === selectedAudioClipId;
            const peaks = file?.waveform;

            return (
              <div
                key={clip.id}
                role="button"
                tabIndex={0}
                onPointerDown={(e) => handleClipPointerDown(clip, e)}
                onPointerMove={handlePointerMove}
                onPointerUp={(e) => handlePointerUp(clip, e)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectAudioClip(clip.id);
                  }
                }}
                title={`${file?.name || 'Audio'} · ${clip.timelineStart.toFixed(1)}s`}
                className={[
                  'absolute top-0.5 bottom-0.5 rounded-md overflow-hidden select-none cursor-grab active:cursor-grabbing flex items-center transition-shadow focus-ring',
                  clip.mute
                    ? 'bg-neutral-800/80 border border-white/15 opacity-60'
                    : 'bg-signal/15 border border-signal/40',
                  isSelected ? 'ring-2 ring-signal shadow-[0_0_10px_rgba(34,211,238,0.35)] z-20' : 'z-10 hover:border-signal/70',
                ].join(' ')}
                style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
              >
                {Array.isArray(peaks) && peaks.length > 0 && (
                  <div className="absolute inset-0 flex items-center gap-px px-1 opacity-35 pointer-events-none" aria-hidden="true">
                    {peaks.slice(0, Math.min(48, Math.max(8, Math.floor(widthPx / 5)))).map((p, idx) => (
                      <span
                        key={idx}
                        className="flex-1 bg-signal rounded-full"
                        style={{ height: `${Math.max(15, Math.min(92, Math.round(p * 100)))}%` }}
                      />
                    ))}
                  </div>
                )}

                <div
                  role="presentation"
                  onPointerDown={(e) => handleTrimPointerDown(clip, 'trim-left', e)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={(e) => handlePointerUp(clip, e)}
                  title="Recortar inicio del audio"
                  className="w-1.5 h-full shrink-0 cursor-ew-resize hover:bg-signal/60 z-10"
                />

                <div className="relative flex-1 min-w-0 px-1.5 flex items-center gap-1 text-[10px] text-ink font-medium">
                  <span className="text-signal shrink-0">
                    <MusicNoteIcon />
                  </span>
                  <span className="truncate">{file?.name || 'Audio'}</span>
                  {clip.loopEnabled && (
                    <span className="px-1 rounded bg-white/10 text-[8px] font-mono text-ink-muted shrink-0">LOOP</span>
                  )}
                  {clip.duckingEnabled && (
                    <span className="px-1 rounded bg-accent/20 text-[8px] font-mono text-signal shrink-0">DUCK</span>
                  )}
                </div>

                <div
                  role="presentation"
                  onPointerDown={(e) => handleTrimPointerDown(clip, 'trim-right', e)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={(e) => handlePointerUp(clip, e)}
                  title="Recortar final del audio"
                  className="w-1.5 h-full shrink-0 cursor-ew-resize hover:bg-signal/60 z-10"
                />
              </div>
            );
          })}
          {onImportAudio && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onImportAudio();
              }}
              className="absolute right-1.5 h-5 px-2 rounded bg-black/50 border border-glass-border text-[10px] font-semibold text-ink-muted hover:text-signal hover:border-signal/40 transition-colors focus-ring z-20"
              title="Añadir otro archivo a la pista de audio"
            >
              + Audio
            </button>
          )}
        </>
      )}
    </div>
  );
});
