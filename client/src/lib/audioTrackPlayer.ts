import { useEffect, useMemo, useRef } from 'react';
import {
  computeTimelineAudibleIntervals,
  sampleAudioClipPlayback,
  type AudioTrackClip,
  type TimelineInterval,
} from './audioTracks.ts';
import { getPlaybackClock, subscribePlaybackClock } from './playbackClock.ts';
import { getTotalDuration, globalTimeFromClipOffset, type TransitionSpec } from './transitions.ts';
import type { ProjectClip } from './projectDocument.ts';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

interface PooledAudioNode {
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  gain: GainNode | null;
  url: string;
  pendingSeek: number | null;
}

export interface UseAudioTrackPlayerParams {
  clips: ProjectClip[];
  audioTrack: AudioTrackClip[];
  transitions: TransitionSpec[];
  fileById: Record<string, ProjectMediaFile | undefined>;
  isPlaying: boolean;
}

export function useAudioTrackPlayer({
  clips,
  audioTrack,
  transitions,
  fileById,
  isPlaying,
}: UseAudioTrackPlayerParams): void {
  const ctxRef = useRef<AudioContext | null>(null);
  const poolRef = useRef<Map<string, PooledAudioNode>>(new Map());

  const totalDuration = useMemo(
    () => getTotalDuration(clips, transitions),
    [clips, transitions],
  );
  const audibleIntervals = useMemo<TimelineInterval[]>(
    () => computeTimelineAudibleIntervals(clips, transitions),
    [clips, transitions],
  );

  const stateRef = useRef({
    clips,
    audioTrack,
    transitions,
    fileById,
    isPlaying,
    totalDuration,
    audibleIntervals,
  });
  stateRef.current = {
    clips,
    audioTrack,
    transitions,
    fileById,
    isPlaying,
    totalDuration,
    audibleIntervals,
  };

  useEffect(() => {
    const activeIds = new Set(audioTrack.map((c) => c.id));
    for (const [id, node] of poolRef.current.entries()) {
      if (!activeIds.has(id)) {
        node.audio.pause();
        node.audio.removeAttribute('src');
        node.audio.load();
        try { node.source?.disconnect(); } catch { /* ignore */ }
        try { node.gain?.disconnect(); } catch { /* ignore */ }
        poolRef.current.delete(id);
      }
    }
  }, [audioTrack]);

  useEffect(() => () => {
    for (const node of poolRef.current.values()) {
      node.audio.pause();
      node.audio.removeAttribute('src');
      node.audio.load();
      try { node.source?.disconnect(); } catch { /* ignore */ }
      try { node.gain?.disconnect(); } catch { /* ignore */ }
    }
    poolRef.current.clear();
    const ctx = ctxRef.current;
    ctxRef.current = null;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const ensureContext = (): AudioContext | null => {
      if (typeof window === 'undefined') return null;
      const AudioCtx = window.AudioContext
        || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!ctxRef.current || ctxRef.current.state === 'closed') {
        ctxRef.current = new AudioCtx();
      }
      if (ctxRef.current.state === 'suspended') {
        void ctxRef.current.resume().catch(() => {});
      }
      return ctxRef.current;
    };

    const acquireNode = (clipId: string, url: string): PooledAudioNode => {
      const existing = poolRef.current.get(clipId);
      if (existing && existing.url === url) return existing;
      if (existing) {
        existing.audio.pause();
        existing.url = url;
        existing.audio.src = url;
        existing.audio.load();
        return existing;
      }
      const audio = document.createElement('audio');
      audio.preload = 'auto';
      if (!url.startsWith('blob:')) audio.crossOrigin = 'anonymous';
      audio.src = url;
      const entry: PooledAudioNode = {
        audio,
        source: null,
        gain: null,
        url,
        pendingSeek: null,
      };
      audio.addEventListener('loadedmetadata', () => {
        if (entry.pendingSeek !== null) {
          try {
            audio.currentTime = entry.pendingSeek;
          } catch { /* ignore */ }
          entry.pendingSeek = null;
        }
      });
      poolRef.current.set(clipId, entry);
      return entry;
    };

    const syncAtClock = () => {
      const current = stateRef.current;
      const clock = getPlaybackClock();
      const globalTime = clock.clipId
        ? globalTimeFromClipOffset(current.clips, current.transitions, clock.clipId, clock.offset)
        : 0;

      if (!current.isPlaying || current.audioTrack.length === 0) {
        for (const node of poolRef.current.values()) {
          if (!node.audio.paused) node.audio.pause();
          if (node.gain && ctxRef.current) {
            node.gain.gain.setValueAtTime(0, ctxRef.current.currentTime);
          }
        }
        return;
      }

      const ctx = ensureContext();

      for (const audioClip of current.audioTrack) {
        const file = current.fileById[audioClip.fileId];
        if (!file?.url || file._pending) continue;
        const node = acquireNode(audioClip.id, file.url);
        if (ctx && !node.source) {
          try {
            const source = ctx.createMediaElementSource(node.audio);
            const gain = ctx.createGain();
            source.connect(gain);
            gain.connect(ctx.destination);
            node.source = source;
            node.gain = gain;
          } catch {
            // Respaldo al control de volumen directo del elemento si Web Audio falla.
          }
        }

        const sample = sampleAudioClipPlayback(
          audioClip,
          globalTime,
          current.totalDuration,
          current.audibleIntervals,
        );

        if (!sample.active) {
          if (node.gain && ctx) {
            node.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.015);
          } else {
            node.audio.volume = 0;
          }
          if (!node.audio.paused) node.audio.pause();
          continue;
        }

        if (node.gain && ctx) {
          node.audio.volume = 1;
          node.gain.gain.setTargetAtTime(sample.gain, ctx.currentTime, 0.015);
        } else {
          node.audio.volume = Math.max(0, Math.min(1, sample.gain));
        }

        if (node.audio.readyState < 1) {
          node.pendingSeek = sample.sourceTime;
        } else if (Math.abs(node.audio.currentTime - sample.sourceTime) > 0.16) {
          try {
            node.audio.currentTime = sample.sourceTime;
          } catch { /* ignore */ }
        }

        if (node.audio.paused) {
          void node.audio.play().catch(() => {});
        }
      }
    };

    syncAtClock();
    const unsub = subscribePlaybackClock(syncAtClock);
    return () => {
      unsub();
    };
  }, [isPlaying, audioTrack, clips, transitions, fileById, totalDuration, audibleIntervals]);
}
