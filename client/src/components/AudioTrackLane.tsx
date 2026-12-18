import { memo, useMemo, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { audioRows, nearestTime, trimTimelineAudio, type AudioRange } from '../lib/timelineTools.ts';
import { audioWaveform } from '../lib/waveform.ts';
import {
  MIN_AUDIO_CLIP_DURATION,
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
  onTrimAudioClip: (clipId: string, range: AudioRange) => void;
  onImportAudio?: () => void;
  mobile?: boolean;
  locked?: boolean;
  snapPoints?: number[];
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
      origTimelineStart: number;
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
  locked = false,
  snapPoints,
}: AudioTrackLaneProps) {
  const dragRef = useRef<LaneDragState | null>(null);
  const dragSnapPoints = useRef<number[]>([]);

  const captureSnapPoints = (clip: AudioTrackClip) => {
    const end = clip.timelineStart + clip.sourceEnd - clip.sourceStart;
    dragSnapPoints.current = (snapPoints ?? []).filter(t =>
      Math.abs(t - clip.timelineStart) > 0.001 && Math.abs(t - end) > 0.001);
  };

  const handleClipPointerDown = (clip: AudioTrackClip, event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || locked) return;
    event.stopPropagation();
    const target = event.currentTarget;
    captureSnapPoints(clip);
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
    if (event.button !== 0 || locked) return;
    event.stopPropagation();
    const file = fileById[clip.fileId];
    const maxDuration = Math.max(clip.sourceEnd, file?.duration || clip.sourceEnd);
    captureSnapPoints(clip);
    dragRef.current = {
      kind: side,
      clipId: clip.id,
      startX: event.clientX,
      origSourceStart: clip.sourceStart,
      origSourceEnd: clip.sourceEnd,
      origTimelineStart: clip.timelineStart,
      maxDuration,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || locked) return;
    const dx = event.clientX - drag.startX;
    const origin = drag.kind === 'trim-right'
      ? Math.min(totalDuration, drag.origTimelineStart + drag.origSourceEnd - drag.origSourceStart) : drag.origTimelineStart;
    const candidate = origin + dx / effectivePxPerSec;
    const dt = (nearestTime(dragSnapPoints.current, candidate, Math.min(0.18, 6 / effectivePxPerSec)) ?? candidate) - origin;
    if (drag.kind === 'move') {
      if (Math.abs(dx) > 3) drag.moved = true;
      if (drag.moved) {
        const start = Math.max(0, Math.min(totalDuration - MIN_AUDIO_CLIP_DURATION, drag.origTimelineStart + dt));
        onMoveAudioClip(drag.clipId, start);
      }
      return;
    }
    onTrimAudioClip(drag.clipId, trimTimelineAudio({
      timelineStart: drag.origTimelineStart, sourceStart: drag.origSourceStart, sourceEnd: drag.origSourceEnd,
    }, drag.kind === 'trim-left' ? 'start' : 'end', dt, totalDuration, drag.maxDuration));
  };

  const handlePointerUp = (clip: AudioTrackClip, event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drag?.kind === 'move' && !drag.moved) {
      onSelectAudioClip(clip.id);
    }
  };

  const trackWidth = Math.max(mobile && audioTrack.length ? 1 : 120, totalDuration * effectivePxPerSec);
  const rows = useMemo(() => audioRows(audioTrack, totalDuration, effectivePxPerSec), [audioTrack, totalDuration, effectivePxPerSec]);
  const rowHeight = mobile ? 40 : 34;

  return (
    <div
      className={['relative mt-1 rounded-lg flex items-center shrink-0', mobile ? 'h-9 bg-editor-surface border border-editor-border' : 'h-8 bg-black/25 border border-white/[0.06]'].join(' ')}
      style={{ width: trackWidth, height: Math.max(1, rows.count) * rowHeight }}
      aria-label="Pista de audio independiente"
    >
      {rows.count === 0 ? (
        <div className="px-2 flex items-center gap-2 text-xs text-ink-muted select-none">
          <MusicNoteIcon />
          {!mobile && <span>Pista de audio</span>}
          {onImportAudio && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onImportAudio();
              }}
              className={['px-2 rounded bg-signal/15 border border-signal/35 text-signal hover:bg-signal/25 font-semibold transition-colors focus-ring', mobile ? 'h-8' : 'h-6'].join(' ')}
              title="Importar música o efecto de audio (.mp3, .wav, .m4a, .ogg, .flac)"
            >
              + Añadir audio
            </button>
          )}
        </div>
      ) : (
        <>
          {rows.items.map(({ clip, duration, left, width: widthPx, row }) => {
            const file = fileById[clip.fileId];
            const isSelected = clip.id === selectedAudioClipId;
            const peaks = audioWaveform(file?.waveform ?? null, file?.duration ?? 0, clip.sourceStart, clip.sourceEnd,
              duration, Math.max(8, Math.min(160, Math.floor(widthPx / 4))));

            return (
              <div
                key={clip.id}
                role="button"
                tabIndex={0}
                data-timeline-audio={mobile && !locked ? clip.id : undefined}
                onClick={mobile && !locked ? () => onSelectAudioClip(clip.id) : undefined}
                aria-disabled={locked}
                onPointerCancel={() => { dragRef.current = null; }}
                onPointerDown={mobile ? undefined : (e) => handleClipPointerDown(clip, e)}
                onPointerMove={mobile ? undefined : handlePointerMove}
                onPointerUp={mobile || locked ? undefined : (e) => handlePointerUp(clip, e)}
                onKeyDown={(e) => {
                  if (!locked && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelectAudioClip(clip.id);
                  }
                }}
                title={`${file?.name || 'Audio'} · ${clip.timelineStart.toFixed(1)}s`}
                className={[
                  'absolute rounded-md overflow-hidden select-none flex items-center transition-shadow focus-ring',
                  locked ? 'opacity-60 cursor-default' : 'cursor-grab active:cursor-grabbing',
                  clip.mute
                    ? 'bg-neutral-800/80 border border-white/15 opacity-60'
                    : 'bg-signal/15 border border-signal/40',
                  isSelected ? 'ring-2 ring-signal shadow-[0_0_10px_rgba(34,211,238,0.35)] z-20' : 'z-10 hover:border-signal/70',
                ].join(' ')}
                style={{ left, width: widthPx, top: row * rowHeight + 2, height: rowHeight - 5 }}
              >
                {Array.isArray(peaks) && peaks.length > 0 && (
                  <div className="absolute inset-0 flex items-center gap-px px-1 opacity-35 pointer-events-none" aria-hidden="true">
                    {peaks.map((p, idx) => (
                      <span
                        key={idx}
                        className="flex-1 bg-signal rounded-full"
                        style={{ height: `${Math.max(15, Math.min(92, Math.round(p * 100)))}%` }}
                      />
                    ))}
                  </div>
                )}

                {!locked && (mobile ? (isSelected && widthPx >= 68 && <>
                  <span className="timeline-grip left-0" data-trim="start" />
                  {!clip.loopEnabled && <span className="timeline-grip right-0" data-trim="end" />}
                </>) : <div
                  role="presentation"
                  onPointerDown={(e) => handleTrimPointerDown(clip, 'trim-left', e)}
                  title="Recortar inicio del audio"
                  className="w-1.5 h-full shrink-0 cursor-ew-resize hover:bg-signal/60 z-10"
                />)}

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

                {!mobile && !locked && !clip.loopEnabled && <div
                  role="presentation"
                  onPointerDown={(e) => handleTrimPointerDown(clip, 'trim-right', e)}
                  title="Recortar final del audio"
                  className="w-1.5 h-full shrink-0 cursor-ew-resize hover:bg-signal/60 z-10"
                />}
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
              className={['absolute px-2 rounded bg-black/50 border border-glass-border text-[10px] font-semibold text-ink-muted hover:text-signal hover:border-signal/40 transition-colors focus-ring z-20',
                mobile ? 'left-full ml-2 h-8 whitespace-nowrap' : 'left-full ml-1 h-6 whitespace-nowrap'].join(' ')}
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
