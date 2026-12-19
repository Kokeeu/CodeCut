import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { flushSync } from 'react-dom';
import useThrottledCallback from '../hooks/useThrottledCallback.ts';
import { normalizeCrop } from '../lib/crop.ts';
import { getPreviewTransitionStyles } from '../lib/transitions.ts';
import ClipMedia from './preview/ClipMedia.tsx';
import type { ClipImageLayer } from '../lib/imageLayers.ts';
import type { AudioSpec, TransformSpec } from '../lib/projectDefaults.ts';
import type { ProjectClip, ProjectMeta, ProjectText } from '../lib/projectDocument.ts';
import type { ProjectMediaFile } from '../hooks/useProjectState.ts';

export interface VideoPreviewHandle {
  seekTo: (offsetWithinClip: number) => void;
  stepFrame: (direction: number) => void;
  startRewind: (speedMultiplier?: number) => void;
  stopRewind: () => void;
  setPlaybackSpeed: (rate: number) => void;
}

export interface VideoPreviewIncoming {
  clip: ProjectClip;
  fileUrl: string | null;
  progress: number;
  type: string;
  sourceOffset: number;
}

export interface VideoPreviewNextClip {
  clip: ProjectClip;
  fileUrl: string | null;
}

export interface VideoPreviewProps {
  clip: ProjectClip | null | undefined;
  fileUrl: string | null | undefined;
  nextClip?: VideoPreviewNextClip | null;
  nextClipFileUrl?: string | null;
  isPlaying: boolean;
  onTimeUpdate?: (offset: number, clipId?: string) => void;
  onClipEnded?: (clipId?: string) => void;
  onPlayStateChange?: (playing: boolean) => void;
  meta?: ProjectMeta | null;
  onTransformChange?: (transform: TransformSpec) => void;
  selectedTextId?: string | null;
  onSelectText?: (textId: string | null) => void;
  onUpdateText?: (id: string, partial: Record<string, unknown>) => void;
  onDuplicateText?: (textId: string) => void;
  onDeleteText?: (textId: string) => void;
  selectedImageId?: string | null;
  onSelectImage?: (imageId: string | null) => void;
  onUpdateImage?: (imageId: string, patch: Partial<ClipImageLayer>) => void;
  onDuplicateImage?: (imageId: string) => void;
  onDeleteImage?: (imageId: string) => void;
  onReorderImage?: (imageId: string, direction: number) => void;
  currentOffset: number;
  files?: ProjectMediaFile[];
  showGuides?: boolean;
  showSafeZone?: boolean;
  incoming?: VideoPreviewIncoming | null;
  showMobileOverlay?: boolean;
}

type CornerKey = 'nw' | 'ne' | 'sw' | 'se';

interface Point {
  x: number;
  y: number;
}

interface TextHandles {
  nw: Point;
  ne: Point;
  sw: Point;
  se: Point;
}

interface SnapGuides {
  x: number | null;
  y: number | null;
  label: string;
}

interface AudioBoostNode {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
}

type DeckSlot = 0 | 1;

interface DeckAssignmentState {
  activeSlot: DeckSlot;
  activeClipId: string | null;
  standbyClipId: string | null;
}

type DragState =
  | {
      kind: 'video';
      startX: number;
      startY: number;
      baseX: number;
      baseY: number;
      cur: TransformSpec;
      lastX?: number;
      lastY?: number;
    }
  | {
      kind: 'text';
      textId: string;
      startX: number;
      startY: number;
      baseX: number;
      baseY: number;
      snapXTargets: number[];
      snapYTargets: number[];
      lastX?: number;
      lastY?: number;
    }
  | {
      kind: 'resize';
      textId: string;
      opposite: Point;
      startSize: number;
      startDist: number;
      lastSize?: number;
    }
  | {
      kind: 'rotate';
      textId: string;
      center: Point;
      startAngle: number;
      baseRotation: number;
      lastRot?: number;
    }
  | {
      kind: 'image';
      imageId: string;
      startX: number;
      startY: number;
      baseX: number;
      baseY: number;
      snapXTargets: number[];
      snapYTargets: number[];
      lastX?: number;
      lastY?: number;
    }
  | {
      kind: 'image-resize';
      imageId: string;
      centerX: number;
      centerY: number;
      startWidth: number;
      startHeight: number;
      startDist: number;
      lastWidth?: number;
      lastHeight?: number;
    }
  | {
      kind: 'image-rotate';
      imageId: string;
      center: Point;
      startAngle: number;
      baseRotation: number;
      lastRot?: number;
    };

interface PendingDragEvent {
  clientX: number;
  clientY: number;
  altKey: boolean;
  shiftKey: boolean;
}

const EXPORT_W = 1080;
const EXPORT_H = 1920;
const OUTPUT_FPS = 30;
const SNAP_THRESHOLD = 14;
const VIDEO_SNAP_THRESHOLD = 18;
const EMPTY_TEXTS: ProjectText[] = [];

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

function paintBackgroundFrame(
  canvas: HTMLCanvasElement | null,
  video: HTMLVideoElement | null,
  clip: ProjectClip | null | undefined,
): void {
  if (!canvas || !video || video.readyState < 2) return;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  const crop = normalizeCrop(clip?.crop);
  const sx = (vw * crop.left) / 100;
  const sy = (vh * crop.top) / 100;
  const sw = Math.max(1, vw * (1 - (crop.left + crop.right) / 100));
  const sh = Math.max(1, vh * (1 - (crop.top + crop.bottom) / 100));
  const scale = Math.max(canvas.width / sw, canvas.height / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  try {
    ctx.drawImage(video, sx, sy, sw, sh, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
  } catch (_) {
    // The frame may not be decoded yet.
  }
}

function clipAudioGain(
  audio: Partial<AudioSpec> | null | undefined,
  sourceOffset: number,
  clip: ProjectClip | null | undefined,
): number {
  const speed = Number(clip?.speed) || 1;
  const outputDuration = Math.max(0, ((Number(clip?.sourceEnd) || 0) - (Number(clip?.sourceStart) || 0)) / speed);
  const outputTime = Math.max(0, Number(sourceOffset) || 0) / speed;
  const fadeIn = Math.min(Math.max(0, Number(audio?.fadeIn) || 0), outputDuration / 2);
  const fadeOut = Math.min(Math.max(0, Number(audio?.fadeOut) || 0), outputDuration / 2);
  let gain = 1;
  if (fadeIn > 0) gain *= clamp(outputTime / fadeIn, 0, 1);
  if (fadeOut > 0) gain *= clamp((outputDuration - outputTime) / fadeOut, 0, 1);
  return gain;
}

const CORNERS: readonly CornerKey[] = ['nw', 'ne', 'sw', 'se'];
const CORNER_CURSOR: Record<CornerKey, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' };

function snapValue(
  value: number,
  targets: number[],
  threshold = SNAP_THRESHOLD,
): { value: number; snappedTo: number | null } {
  let best = value;
  let snappedTo: number | null = null;
  let bestDist = threshold + 1;
  for (const target of targets) {
    const dist = Math.abs(value - target);
    if (dist <= threshold && dist < bestDist) {
      bestDist = dist;
      best = target;
      snappedTo = target;
    }
  }
  return { value: best, snappedTo };
}

const VideoPreview = forwardRef<VideoPreviewHandle, VideoPreviewProps>(function VideoPreview(
  {
    clip, fileUrl, nextClip, isPlaying, onTimeUpdate, onClipEnded, onPlayStateChange,
    meta, onTransformChange, selectedTextId, onSelectText, onUpdateText, onDuplicateText, onDeleteText,
    selectedImageId, onSelectImage, onUpdateImage, onDuplicateImage, onDeleteImage, onReorderImage,
    currentOffset, files, showGuides, showSafeZone = false, incoming,
    showMobileOverlay = false,
  },
  ref
) {
  const fullscreenDialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const dialog = fullscreenDialog.current;
    if (!dialog) return;
    if (expanded && showMobileOverlay) dialog.showModal();
    else if (dialog.open) dialog.close();
  }, [expanded, showMobileOverlay]);

  const slot0VideoRef = useRef<HTMLVideoElement>(null);
  const slot1VideoRef = useRef<HTMLVideoElement>(null);
  const slot0BgRef = useRef<HTMLCanvasElement>(null);
  const slot1BgRef = useRef<HTMLCanvasElement>(null);
  const slot0PipRef = useRef<HTMLVideoElement>(null);
  const slot1PipRef = useRef<HTMLVideoElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const textRefs = useRef<Record<string, HTMLDivElement>>({});
  const imageRefs = useRef<Record<string, HTMLDivElement>>({});
  const endedRef = useRef(false);
  const isEndingRef = useRef(false);
  const isPlayingRef = useRef(isPlaying);
  const [playbackStatus, setPlaybackStatus] = useState<'ready' | 'waiting' | 'failed'>('ready');
  const rewindRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inlineInputRef = useRef<HTMLTextAreaElement>(null);
  const offsetRef = useRef(currentOffset);
  const clipRef = useRef<ProjectClip | null | undefined>(clip);
  const clipIdRef = useRef<string | undefined>(clip?.id);
  const incomingRef = useRef<VideoPreviewIncoming | null | undefined>(incoming);
  const transStylesRef = useRef<ReturnType<typeof getPreviewTransitionStyles> | null>(null);
  const lastBgPaintRef = useRef(0);
  const lastInBgPaintRef = useRef(0);
  const pinchRef = useRef<{ active: boolean; startDist: number; baseTransform: TransformSpec | null }>({
    active: false,
    startDist: 0,
    baseTransform: null,
  });
  const audioBoostMapRef = useRef<WeakMap<HTMLVideoElement, AudioBoostNode>>(new WeakMap());
  const boostedVideosRef = useRef<Set<HTMLVideoElement>>(new Set());
  const sharedAudioCtxRef = useRef<AudioContext | null>(null);
  offsetRef.current = currentOffset;
  isPlayingRef.current = isPlaying;
  clipRef.current = clip;
  clipIdRef.current = clip?.id;
  incomingRef.current = incoming;

  const curClipId = clip?.id ?? null;
  const standbyTargetId = incoming?.clip?.id ?? nextClip?.clip?.id ?? null;

  const [deckState, setDeckState] = useState<DeckAssignmentState>({
    activeSlot: 0,
    activeClipId: curClipId,
    standbyClipId: standbyTargetId,
  });

  // Swap A/B deck synchronously before commit so the pre-buffered standby <video> never reloads its src.
  let activeSlot: DeckSlot = deckState.activeSlot;
  if (curClipId !== deckState.activeClipId || standbyTargetId !== deckState.standbyClipId) {
    const canSwapToStandby = Boolean(
      curClipId
      && curClipId !== deckState.activeClipId
      && curClipId === deckState.standbyClipId
    );
    const nextActiveSlot: DeckSlot = canSwapToStandby
      ? (deckState.activeSlot === 0 ? 1 : 0)
      : deckState.activeSlot;
    activeSlot = nextActiveSlot;
    setDeckState({
      activeSlot: nextActiveSlot,
      activeClipId: curClipId,
      standbyClipId: standbyTargetId,
    });
  }
  const standbySlot: DeckSlot = activeSlot === 0 ? 1 : 0;

  const videoRef = activeSlot === 0 ? slot0VideoRef : slot1VideoRef;
  const bgCanvasRef = activeSlot === 0 ? slot0BgRef : slot1BgRef;
  const pipVideoRef = activeSlot === 0 ? slot0PipRef : slot1PipRef;
  const inVideoRef = standbySlot === 0 ? slot0VideoRef : slot1VideoRef;
  const inBgCanvasRef = standbySlot === 0 ? slot0BgRef : slot1BgRef;
  const inPipRef = standbySlot === 0 ? slot0PipRef : slot1PipRef;

  const applyVideoAudioGain = (
    v: HTMLVideoElement,
    desired: number,
    muted: boolean,
    resumeIfPlaying: boolean,
  ) => {
    v.muted = muted;
    const targetGain = muted ? 0 : Math.max(0, Math.min(2, desired));
    let boostNode = audioBoostMapRef.current.get(v);
    if (targetGain > 1 && !boostNode && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext
        || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          const ctx = sharedAudioCtxRef.current || new AudioCtx();
          sharedAudioCtxRef.current = ctx;
          const source = ctx.createMediaElementSource(v);
          const gainNode = ctx.createGain();
          source.connect(gainNode);
          gainNode.connect(ctx.destination);
          boostNode = { ctx, source, gain: gainNode };
          audioBoostMapRef.current.set(v, boostNode);
          boostedVideosRef.current.add(v);
        } catch {
          // Fall back to standard HTMLMediaElement volume clamping.
        }
      }
    }
    if (boostNode) {
      v.volume = 1;
      boostNode.gain.gain.value = targetGain;
      if (resumeIfPlaying && boostNode.ctx.state === 'suspended') {
        boostNode.ctx.resume().catch(() => {});
      }
    } else {
      v.volume = Math.max(0, Math.min(1, targetGain));
    }
  };

  const [handles, setHandles] = useState<TextHandles | null>(null);
  const [cardH, setCardH] = useState(480);
  const [snapGuides, setSnapGuides] = useState<SnapGuides | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [fontsTick, setFontsTick] = useState(0);

  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return undefined;
    let cancelled = false;
    const bump = () => {
      if (!cancelled) setFontsTick((n) => n + 1);
    };
    document.fonts.ready?.then(bump).catch(() => {});
    document.fonts.addEventListener?.('loadingdone', bump);
    return () => {
      cancelled = true;
      document.fonts.removeEventListener?.('loadingdone', bump);
    };
  }, []);

  const DISPLAY_SCALE = cardH / EXPORT_H;

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let lastHeight = 0;
    const ro = new ResizeObserver(([entry]) => {
      const { height, width } = entry.contentRect;
      const nextHeight = Math.max(1, Math.floor(Math.min(height, width * EXPORT_H / EXPORT_W)));
      if (nextHeight === lastHeight) return;
      lastHeight = nextHeight;
      // El video y sus capas deben adoptar la misma escala antes del siguiente repintado.
      flushSync(() => setCardH(nextHeight));
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setEditingTextId(null);
  }, [clip?.id]);

  useEffect(() => {
    if (editingTextId && inlineInputRef.current) {
      inlineInputRef.current.focus();
      inlineInputRef.current.select();
    }
  }, [editingTextId]);

  const t = clip?.transform || { x: 0, y: 0, scale: 1 };
  const texts = clip?.texts || EMPTY_TEXTS;
  const editingText = editingTextId ? texts.find((item) => item.id === editingTextId) || null : null;

  const throttledTimeUpdate = useThrottledCallback((offset: number, clipId: string) => {
    if (!isPlayingRef.current || clipId !== clipIdRef.current) return;
    onTimeUpdate?.(offset, clipId);
  }, 33);

  useLayoutEffect(() => {
    throttledTimeUpdate.cancel?.();
  }, [clip?.id, clip?.sourceStart, clip?.sourceEnd, isPlaying, throttledTimeUpdate]);

  useImperativeHandle(ref, () => ({
    seekTo: (offsetWithinClip: number) => {
      const v = videoRef.current;
      const tt = clip ? (clip.sourceStart ?? 0) + Math.max(0, offsetWithinClip) : 0;
      throttledTimeUpdate.cancel();
      endedRef.current = false;
      isEndingRef.current = false;
      if (v && v.readyState >= 1 && (isPlayingRef.current || !v.seeking)) v.currentTime = tt;
      if (pipVideoRef.current) pipVideoRef.current.currentTime = Math.max(0, offsetWithinClip);
      lastBgPaintRef.current = 0;
    },
    stepFrame: (direction: number) => {
      const v = videoRef.current;
      if (!v || !clip) return;
      const sourceStart = clip.sourceStart ?? 0;
      const sourceEnd = clip.sourceEnd ?? 0;
      const frameDuration = 1 / OUTPUT_FPS;
      const newTime = Math.max(sourceStart, Math.min(sourceEnd - 0.01, v.currentTime + direction * frameDuration));
      throttledTimeUpdate.cancel();
      v.currentTime = newTime;
      if (pipVideoRef.current) pipVideoRef.current.currentTime = Math.max(0, newTime - sourceStart);
      onTimeUpdate?.(Math.max(0, newTime - sourceStart), clip.id);
      lastBgPaintRef.current = 0;
    },
    startRewind: (speedMultiplier = 1) => {
      if (rewindRef.current) clearInterval(rewindRef.current);
      const v = videoRef.current;
      if (!v || !clip) return;
      v.pause();
      const sourceStart = clip.sourceStart ?? 0;
      const frameDuration = 1 / OUTPUT_FPS;
      const step = frameDuration * 4 * speedMultiplier;
      rewindRef.current = setInterval(() => {
        if (!v) return;
        const newTime = Math.max(sourceStart, v.currentTime - step);
        v.currentTime = newTime;
        onTimeUpdate?.(Math.max(0, newTime - sourceStart), clip.id);
        lastBgPaintRef.current = 0;
        if (newTime <= sourceStart + 0.01) {
          if (rewindRef.current) clearInterval(rewindRef.current);
          rewindRef.current = null;
        }
      }, 1000 / OUTPUT_FPS);
    },
    stopRewind: () => {
      if (rewindRef.current) {
        clearInterval(rewindRef.current);
        rewindRef.current = null;
      }
    },
    setPlaybackSpeed: (rate: number) => {
      const v = videoRef.current;
      if (!v) return;
      const safeRate = Math.max(0.0625, Math.min(16, rate));
      v.playbackRate = safeRate;
      if (pipVideoRef.current) pipVideoRef.current.playbackRate = safeRate;
    },
  }), [clip, activeSlot, onTimeUpdate, throttledTimeUpdate]);

  useLayoutEffect(() => {
    endedRef.current = false;
    isEndingRef.current = false;
    const v = videoRef.current;
    if (!v || !clip) return undefined;
    if (rewindRef.current) {
      clearInterval(rewindRef.current);
      rewindRef.current = null;
    }
    const rate = Math.max(0.0625, Math.min(16, clip.speed || 1));
    if (v.playbackRate !== rate) v.playbackRate = rate;
    const audio = clip.audio || { volume: 1, mute: false };
    const initialOffset = Math.max(0, offsetRef.current || 0);
    const desiredGain = (audio.volume ?? 1) * clipAudioGain(audio, initialOffset, clip);
    applyVideoAudioGain(v, desiredGain, Boolean(audio.mute), isPlayingRef.current);

    const paint = () => paintBackgroundFrame(bgCanvasRef.current, v, clip);
    const playIfNeeded = () => {
      if (!isPlayingRef.current) return;
      if (v.paused) {
        v.play().catch(() => {
          if (isPlayingRef.current && clipIdRef.current === clip.id && v.paused) v.play().catch(() => {});
        });
      }
      const pv = pipVideoRef.current;
      if (pv && pv.paused) pv.play().catch(() => {});
    };
    const applySeek = () => {
      const targetOffset = Math.max(0, offsetRef.current || 0);
      const tt = (clip.sourceStart ?? 0) + targetOffset;
      const tolerance = !v.paused ? 0.18 : 0.04;
      const alreadyAtTarget = Math.abs(v.currentTime - tt) <= (v.readyState >= 2 ? tolerance : 0.0005);
      if (!alreadyAtTarget) {
        v.currentTime = tt;
      }
      const pv = pipVideoRef.current;
      if (pv && Math.abs(pv.currentTime - targetOffset) > (!pv.paused ? 0.18 : 0.04)) {
        pv.currentTime = targetOffset;
      }
      paint();
      playIfNeeded();
    };
    v.addEventListener('loadeddata', paint);
    v.addEventListener('seeked', paint);
    if (v.readyState >= 1) {
      applySeek();
      return () => {
        v.removeEventListener('loadeddata', paint);
        v.removeEventListener('seeked', paint);
      };
    }
    v.addEventListener('loadedmetadata', applySeek, { once: true });
    return () => {
      v.removeEventListener('loadedmetadata', applySeek);
      v.removeEventListener('loadeddata', paint);
      v.removeEventListener('seeked', paint);
    };
  }, [clip?.id, clip?.sourceStart, clip?.sourceEnd, fileUrl, activeSlot]);

  // Durante un arrastre, el decodificador termina la búsqueda en curso y salta al último destino.
  useLayoutEffect(() => {
    const video = videoRef.current;
    if (!video || !clip || isPlaying) return;
    endedRef.current = false;
    isEndingRef.current = false;
    const syncPausedFrame = () => {
      if (video.seeking || video.readyState < 1 || isPlayingRef.current) return;
      const target = (clip.sourceStart ?? 0) + offsetRef.current;
      if (Math.abs(video.currentTime - target) > 0.0005) video.currentTime = target;
      const pip = pipVideoRef.current;
      if (pip && pip.readyState >= 1 && Math.abs(pip.currentTime - offsetRef.current) > 0.0005) {
        pip.currentTime = offsetRef.current;
      }
    };
    if (video.seeking) video.addEventListener('seeked', syncPausedFrame, { once: true });
    else syncPausedFrame();
    return () => video.removeEventListener('seeked', syncPausedFrame);
  }, [activeSlot, clip?.id, clip?.sourceStart, fileUrl, currentOffset, isPlaying]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !clip) return;
    paintBackgroundFrame(bgCanvasRef.current, v, clip);
  }, [clip?.id, clip?.sourceStart, clip?.crop, clip?.videoLayout, meta?.blurEnabled, meta?.background?.mode, activeSlot]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !clip) return;
    const rate = clip.speed || 1;
    const safeRate = Math.max(0.0625, Math.min(16, rate));
    if (v.playbackRate !== safeRate) v.playbackRate = safeRate;
    if (pipVideoRef.current && pipVideoRef.current.playbackRate !== safeRate) {
      pipVideoRef.current.playbackRate = safeRate;
    }
  }, [clip?.speed, clip?.id, activeSlot]);

  useEffect(() => {
    const pv = pipVideoRef.current;
    if (!pv || !clip?.pip?.enabled || !clip?.pip?.fileId) return undefined;
    const rate = Math.max(0.0625, Math.min(16, clip.speed || 1));
    const syncPip = () => {
      pv.playbackRate = rate;
      const targetOffset = Math.max(0, offsetRef.current || 0);
      if (Math.abs(pv.currentTime - targetOffset) > (!pv.paused ? 0.18 : 0.04)) {
        pv.currentTime = targetOffset;
      }
      if (isPlayingRef.current && pv.paused) pv.play().catch(() => {});
    };
    if (pv.readyState >= 1) {
      syncPip();
      return undefined;
    }
    pv.addEventListener('loadedmetadata', syncPip, { once: true });
    return () => pv.removeEventListener('loadedmetadata', syncPip);
  }, [clip?.pip?.enabled, clip?.pip?.fileId, clip?.id, clip?.speed, activeSlot]);

  const transStyles = useMemo(
    () => (incoming ? getPreviewTransitionStyles(incoming.type, incoming.progress) : null),
    [incoming]
  );
  transStylesRef.current = transStyles;
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !clip) return;
    const audio = clip.audio || { volume: 1, mute: false };
    const gain = transStyles ? transStyles.audioOut : 1;
    const rawTarget = Math.max(0, Math.min(2, (audio.volume ?? 1) * clipAudioGain(audio, currentOffset, clip) * gain));
    applyVideoAudioGain(v, rawTarget, Boolean(audio.mute), isPlaying);
  }, [clip, clip?.audio?.volume, clip?.audio?.mute, clip?.audio?.fadeIn, clip?.audio?.fadeOut, currentOffset, transStyles, isPlaying, activeSlot]);

  useEffect(() => {
    const live0 = slot0VideoRef.current;
    const live1 = slot1VideoRef.current;
    for (const el of Array.from(boostedVideosRef.current)) {
      if (el !== live0 && el !== live1) {
        const node = audioBoostMapRef.current.get(el);
        if (node) {
          try { node.source.disconnect(); } catch (_) { /* ignore */ }
          try { node.gain.disconnect(); } catch (_) { /* ignore */ }
          audioBoostMapRef.current.delete(el);
        }
        boostedVideosRef.current.delete(el);
      }
    }
  }, [activeSlot, clip?.id, fileUrl, incoming?.clip?.id, incoming?.fileUrl, nextClip?.clip?.id, nextClip?.fileUrl]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !clip) return undefined;
    const finishClip = () => {
      if (!isPlayingRef.current || endedRef.current || clip.id !== clipIdRef.current || v.seeking) return;
      endedRef.current = true;
      isEndingRef.current = true;
      throttledTimeUpdate.cancel?.();
      try { v.pause(); } catch (_) { /* ignore */ }
      onClipEnded?.(clip.id);
    };
    const onTime = () => {
      if (!isPlayingRef.current || endedRef.current || v.seeking || v.readyState < 2) return;
      const now = performance.now();
      if (now - lastBgPaintRef.current > 33) {
        lastBgPaintRef.current = now;
        paintBackgroundFrame(bgCanvasRef.current, v, clip);
      }
      const sourceStart = clip.sourceStart ?? 0;
      const sourceEnd = clip.sourceEnd ?? 0;
      const offset = v.currentTime - sourceStart;
      if (v.currentTime >= sourceEnd - (1 / OUTPUT_FPS)) finishClip();
      else if (offset >= 0) throttledTimeUpdate(offset, clip.id);
    };
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('ended', finishClip);

    let rafId: number | null = null;
    const tick = () => {
      if (!isPlayingRef.current || endedRef.current) return;
      onTime();
      rafId = requestAnimationFrame(tick);
    };
    if (isPlaying) {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      v.removeEventListener('timeupdate', onTime);
      v.removeEventListener('ended', finishClip);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [clip, activeSlot, isPlaying, throttledTimeUpdate, onClipEnded]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !clip) return;
    if (isPlaying) {
      if (v.paused && v.readyState >= 1) {
        const target = (clip.sourceStart ?? 0) + offsetRef.current;
        if (Math.abs(v.currentTime - target) > 0.015) v.currentTime = target;
      }
      if (sharedAudioCtxRef.current?.state === 'suspended') {
        sharedAudioCtxRef.current.resume().catch(() => {});
      }
      if (v.paused) {
        if (!v.seeking && v.readyState >= 2 && v.currentTime >= (clip.sourceEnd ?? 0) - (1 / OUTPUT_FPS)) {
          if (!endedRef.current) {
            endedRef.current = true;
            isEndingRef.current = true;
            throttledTimeUpdate.cancel?.();
            onClipEnded?.(clip.id);
          }
        } else {
          v.play().catch(() => {});
          pipVideoRef.current?.play?.().catch(() => {});
        }
      }
    } else if (!v.paused) {
      v.pause();
      pipVideoRef.current?.pause?.();
    }
    const iv = inVideoRef.current;
    if (incoming && iv) {
      if (isPlaying) {
        if (iv.paused) iv.play().catch(() => {});
        if (inPipRef.current?.paused) inPipRef.current.play().catch(() => {});
      } else {
        if (!iv.paused) iv.pause();
        inPipRef.current?.pause?.();
      }
    }
  }, [isPlaying, clip?.id, incoming?.clip?.id, clip?.sourceEnd, activeSlot, throttledTimeUpdate, onClipEnded]);

  useEffect(() => {
    setPlaybackStatus('ready');
  }, [clip?.id, fileUrl, activeSlot]);

  useEffect(() => {
    const video = videoRef.current;
    if (!isPlaying || !video || !clip || !fileUrl) {
      setPlaybackStatus(status => status === 'waiting' ? 'ready' : status);
      return;
    }
    setPlaybackStatus('ready');
    let lastTime = video.currentTime;
    let lastAdvance = performance.now();
    let retried = false;
    const monitor = window.setInterval(() => {
      if (!isPlayingRef.current || clip.id !== clipIdRef.current || endedRef.current) return;
      const now = performance.now();
      if (document.hidden || Math.abs(video.currentTime - lastTime) > 0.005) {
        lastTime = video.currentTime;
        lastAdvance = now;
        retried = false;
        setPlaybackStatus('ready');
        return;
      }
      const idle = now - lastAdvance;
      if (idle < 600) return;
      if (video.error || idle > 6500) {
        window.clearInterval(monitor);
        setPlaybackStatus('failed');
        onPlayStateChange?.(false);
        return;
      }
      setPlaybackStatus('waiting');
      if (!retried && !video.seeking && idle > 1000 && video.readyState >= 1) {
        retried = true;
        if (!video.paused) video.currentTime = (clip.sourceStart ?? 0) + offsetRef.current;
        void video.play().catch(() => {});
      }
    }, 250);
    return () => window.clearInterval(monitor);
  }, [isPlaying, clip?.id, clip?.sourceStart, fileUrl, activeSlot, onPlayStateChange]);

  // Cueing único al entrar en transición o pre-cueing en standby (evita re-seeks a 30 Hz durante playback).
  useLayoutEffect(() => {
    const iv = inVideoRef.current;
    if (!iv) return undefined;

    const currentIncoming = incomingRef.current;
    if (currentIncoming?.clip) {
      const inClip = currentIncoming.clip;
      const startOffset = Math.max(0, currentIncoming.sourceOffset || 0);
      const tt = (inClip.sourceStart ?? 0) + startOffset;
      const rate = Math.max(0.0625, Math.min(16, inClip.speed || 1));
      const audio = inClip.audio || { volume: 1, mute: false };
      const gain = transStylesRef.current ? transStylesRef.current.audioIn : 1;
      const syncTolerance = isPlayingRef.current ? 0.12 : 0.03;
      const paint = () => paintBackgroundFrame(inBgCanvasRef.current, iv, inClip);

      const syncIncoming = () => {
        if (Math.abs(iv.currentTime - tt) > syncTolerance) {
          iv.currentTime = tt;
          if (inPipRef.current) inPipRef.current.currentTime = startOffset;
        }
        if (iv.playbackRate !== rate) iv.playbackRate = rate;
        if (inPipRef.current && inPipRef.current.playbackRate !== rate) inPipRef.current.playbackRate = rate;
        const desiredGain = (audio.volume ?? 1) * clipAudioGain(audio, startOffset, inClip) * gain;
        applyVideoAudioGain(iv, desiredGain, Boolean(audio.mute), isPlayingRef.current);
        paint();
        if (isPlayingRef.current && iv.paused) {
          iv.play().catch(() => {});
          inPipRef.current?.play?.().catch(() => {});
        }
      };

      iv.addEventListener('loadeddata', paint);
      iv.addEventListener('seeked', paint);
      if (iv.readyState >= 1) {
        syncIncoming();
        return () => {
          iv.removeEventListener('loadeddata', paint);
          iv.removeEventListener('seeked', paint);
        };
      }
      iv.addEventListener('loadedmetadata', syncIncoming, { once: true });
      return () => {
        iv.removeEventListener('loadedmetadata', syncIncoming);
        iv.removeEventListener('loadeddata', paint);
        iv.removeEventListener('seeked', paint);
      };
    }

    // Standby pre-cueing: keep the next clip paused, muted and decoded at its exact sourceStart.
    if (!iv.paused) {
      try { iv.pause(); } catch (_) { /* ignore */ }
    }
    inPipRef.current?.pause?.();
    applyVideoAudioGain(iv, 0, true, false);

    const preloadClip = nextClip?.clip;
    if (!preloadClip || !nextClip?.fileUrl) return undefined;

    const targetStart = Math.max(0, preloadClip.sourceStart ?? 0);
    const rate = Math.max(0.0625, Math.min(16, preloadClip.speed || 1));
    const paint = () => paintBackgroundFrame(inBgCanvasRef.current, iv, preloadClip);
    const cueStandby = () => {
      if (!iv.paused) {
        try { iv.pause(); } catch (_) { /* ignore */ }
      }
      applyVideoAudioGain(iv, 0, true, false);
      if (iv.playbackRate !== rate) iv.playbackRate = rate;
      if (Math.abs(iv.currentTime - targetStart) > 0.0005) {
        iv.currentTime = targetStart;
      }
      const sp = inPipRef.current;
      if (sp) {
        if (!sp.paused) sp.pause();
        if (sp.readyState >= 1 && sp.currentTime > 0.04) sp.currentTime = 0;
        if (sp.playbackRate !== rate) sp.playbackRate = rate;
      }
      paint();
    };

    iv.addEventListener('loadeddata', paint);
    iv.addEventListener('seeked', paint);
    if (iv.readyState >= 1) {
      cueStandby();
      return () => {
        iv.removeEventListener('loadeddata', paint);
        iv.removeEventListener('seeked', paint);
      };
    }
    iv.addEventListener('loadedmetadata', cueStandby, { once: true });
    return () => {
      iv.removeEventListener('loadedmetadata', cueStandby);
      iv.removeEventListener('loadeddata', paint);
      iv.removeEventListener('seeked', paint);
    };
  }, [
    incoming?.clip?.id,
    incoming?.fileUrl,
    nextClip?.clip?.id,
    nextClip?.clip?.sourceStart,
    nextClip?.clip?.speed,
    nextClip?.clip?.crop,
    nextClip?.clip?.videoLayout,
    nextClip?.clip?.pip?.enabled,
    nextClip?.clip?.pip?.fileId,
    nextClip?.fileUrl,
    meta?.blurEnabled,
    meta?.background?.mode,
    activeSlot,
  ]);

  // Actualización ligera por frame de transición: ganancia de audio y scrubbing manual en pausa.
  useEffect(() => {
    const iv = inVideoRef.current;
    const currentIncoming = incomingRef.current;
    if (!iv || !currentIncoming?.clip) return;
    const inClip = currentIncoming.clip;
    const sourceOffset = Math.max(0, currentIncoming.sourceOffset || 0);
    const audio = inClip.audio || { volume: 1, mute: false };
    const gain = transStyles ? transStyles.audioIn : 1;
    const desiredGain = (audio.volume ?? 1) * clipAudioGain(audio, sourceOffset, inClip) * gain;
    applyVideoAudioGain(iv, desiredGain, Boolean(audio.mute), isPlaying);
    if (!isPlaying && iv.readyState >= 1) {
      const tt = (inClip.sourceStart ?? 0) + sourceOffset;
      if (Math.abs(iv.currentTime - tt) > 0.03) {
        iv.currentTime = tt;
        if (inPipRef.current) inPipRef.current.currentTime = sourceOffset;
      }
      paintBackgroundFrame(inBgCanvasRef.current, iv, inClip);
    } else if (isPlaying) {
      const now = performance.now();
      if (now - lastInBgPaintRef.current > 33) {
        lastInBgPaintRef.current = now;
        paintBackgroundFrame(inBgCanvasRef.current, iv, inClip);
      }
    }
  }, [incoming?.clip?.id, incoming?.sourceOffset, transStyles, isPlaying, activeSlot]);

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return undefined;
    const onWheel = (e: WheelEvent) => {
      const activeClip = clipRef.current;
      if (!activeClip || !onTransformChange) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('[data-text-item]') || target?.closest('[data-image-item]') || target?.closest('[data-text-handle]') || target?.closest('[data-text-toolbar]') || target?.closest('[data-inline-editor]')) return;
      e.preventDefault();
      const cur = activeClip.transform || { x: 0, y: 0, scale: 1 };
      const factor = Math.exp(-e.deltaY * 0.0015);
      const scale = clamp(cur.scale * factor, 0.1, 4);
      onTransformChange({ ...cur, scale });
    };
    card.addEventListener('wheel', onWheel, { passive: false });

    const onTouchStart = (e: TouchEvent) => {
      const activeClip = clipRef.current;
      if (!activeClip || !onTransformChange || e.touches.length !== 2) {
        pinchRef.current = { active: false, startDist: 0, baseTransform: null };
        return;
      }
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('[data-inline-editor]') || target?.closest('[data-text-toolbar]')) return;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = {
        active: true,
        startDist: Math.hypot(dx, dy),
        baseTransform: activeClip.transform || { x: 0, y: 0, scale: 1 },
      };
      if (dragRafRef.current) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      pendingDragEventRef.current = null;
      dragRef.current = null;
      setSnapGuides(null);
    };

    const onTouchMove = (e: TouchEvent) => {
      const pinch = pinchRef.current;
      if (!onTransformChange || !pinch.active || !pinch.baseTransform || e.touches.length !== 2 || pinch.startDist <= 10) return;
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const nextScale = clamp(pinch.baseTransform.scale * (dist / pinch.startDist), 0.1, 4);
      onTransformChange({ ...pinch.baseTransform, scale: nextScale });
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchRef.current = { active: false, startDist: 0, baseTransform: null };
      }
    };

    card.addEventListener('touchstart', onTouchStart, { passive: true });
    card.addEventListener('touchmove', onTouchMove, { passive: false });
    card.addEventListener('touchend', onTouchEnd, { passive: true });
    card.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      card.removeEventListener('wheel', onWheel);
      card.removeEventListener('touchstart', onTouchStart);
      card.removeEventListener('touchmove', onTouchMove);
      card.removeEventListener('touchend', onTouchEnd);
      card.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [onTransformChange]);

  const imageLayers: ClipImageLayer[] = clip?.imageLayers || [];

  useLayoutEffect(() => {
    const activeTargetEl = selectedTextId
      ? textRefs.current[selectedTextId]
      : selectedImageId
        ? imageRefs.current[selectedImageId]
        : null;
    const card = cardRef.current;
    if (!activeTargetEl || !card) {
      setHandles(null);
      return;
    }
    const r = activeTargetEl.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    const next = {
      nw: { x: r.left - c.left, y: r.top - c.top },
      ne: { x: r.right - c.left, y: r.top - c.top },
      sw: { x: r.left - c.left, y: r.bottom - c.top },
      se: { x: r.right - c.left, y: r.bottom - c.top },
    };
    setHandles((prev) => {
      if (
        prev &&
        Math.abs(prev.nw.x - next.nw.x) < 0.5 && Math.abs(prev.nw.y - next.nw.y) < 0.5 &&
        Math.abs(prev.se.x - next.se.x) < 0.5 && Math.abs(prev.se.y - next.se.y) < 0.5
      ) {
        return prev;
      }
      return next;
    });
  }, [selectedTextId, selectedImageId, texts, imageLayers, cardH, clip?.id, fontsTick, meta?.themeId]);

  const startVideoDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || pinchRef.current.active) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('[data-inline-editor]') || target?.closest('[data-text-toolbar]') || target?.closest('[data-text-handle]') || target?.closest('[data-image-item]')) return;
    setEditingTextId(null);
    onSelectText?.(null);
    onSelectImage?.(null);
    if (!clip || !onTransformChange) return;
    e.preventDefault();
    stageBoxRef.current?.setPointerCapture(e.pointerId);
    const cur = clip.transform || { x: 0, y: 0, scale: 1 };
    dragRef.current = { kind: 'video', startX: e.clientX, startY: e.clientY, baseX: cur.x, baseY: cur.y, cur };
  };

  const startImageDrag = (e: ReactPointerEvent<HTMLDivElement>, imageId: string) => {
    e.stopPropagation();
    e.preventDefault();
    setEditingTextId(null);
    onSelectImage?.(imageId);
    const layer = imageLayers.find((x) => x.id === imageId);
    if (!layer) return;
    stageBoxRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'image',
      imageId,
      startX: e.clientX,
      startY: e.clientY,
      baseX: Number(layer.x) || 540,
      baseY: Number(layer.y) || 960,
      snapXTargets: [540, 120, 960],
      snapYTargets: [960, 360, 1580],
    };
  };

  const startTextDrag = (e: ReactPointerEvent<HTMLDivElement>, textId: string) => {
    e.stopPropagation();
    e.preventDefault();
    if (editingTextId && editingTextId !== textId) setEditingTextId(null);
    onSelectText?.(textId);
    const text = texts.find((x) => x.id === textId);
    if (!text) return;
    stageBoxRef.current?.setPointerCapture(e.pointerId);
    const otherX = texts.filter((item) => item.id !== textId).map((item) => Number(item.x) || 0);
    const otherY = texts.filter((item) => item.id !== textId).map((item) => Number(item.y) || 0);
    dragRef.current = {
      kind: 'text',
      textId,
      startX: e.clientX,
      startY: e.clientY,
      baseX: Number(text.x) || 0,
      baseY: Number(text.y) || 0,
      snapXTargets: [540, 76, 1004, ...otherX],
      snapYTargets: [960, 360, 968, 1580, ...otherY],
    };
  };

  const startResize = (e: ReactPointerEvent<HTMLDivElement>, corner: CornerKey) => {
    e.stopPropagation();
    e.preventDefault();
    if (selectedImageId && !selectedTextId) {
      const layer = imageLayers.find((x) => x.id === selectedImageId);
      const el = imageRefs.current[selectedImageId];
      if (!layer || !el) return;
      const r = el.getBoundingClientRect();
      const centerX = (r.left + r.right) / 2;
      const centerY = (r.top + r.bottom) / 2;
      stageBoxRef.current?.setPointerCapture(e.pointerId);
      dragRef.current = {
        kind: 'image-resize',
        imageId: selectedImageId,
        centerX,
        centerY,
        startWidth: layer.width,
        startHeight: layer.height,
        startDist: Math.max(8, Math.hypot(e.clientX - centerX, e.clientY - centerY)),
      };
      return;
    }
    if (!selectedTextId) return;
    const text = texts.find((x) => x.id === selectedTextId);
    const el = textRefs.current[selectedTextId];
    if (!text || !el) return;
    const r = el.getBoundingClientRect();
    const opposite = {
      nw: { x: r.right, y: r.bottom },
      ne: { x: r.left, y: r.bottom },
      sw: { x: r.right, y: r.top },
      se: { x: r.left, y: r.top },
    }[corner];
    stageBoxRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'resize',
      textId: selectedTextId,
      opposite,
      startSize: text.size || 60,
      startDist: Math.max(1, Math.hypot(e.clientX - opposite.x, e.clientY - opposite.y)),
    };
  };

  const startRotate = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (selectedImageId && !selectedTextId) {
      const layer = imageLayers.find((x) => x.id === selectedImageId);
      const el = imageRefs.current[selectedImageId];
      if (!layer || !el) return;
      const r = el.getBoundingClientRect();
      const center = { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
      const startAngle = Math.atan2(e.clientY - center.y, e.clientX - center.x) * (180 / Math.PI);
      stageBoxRef.current?.setPointerCapture(e.pointerId);
      dragRef.current = {
        kind: 'image-rotate',
        imageId: selectedImageId,
        center,
        startAngle,
        baseRotation: Number(layer.rotation) || 0,
      };
      return;
    }
    if (!selectedTextId) return;
    const text = texts.find((x) => x.id === selectedTextId);
    const el = textRefs.current[selectedTextId];
    if (!text || !el) return;
    const r = el.getBoundingClientRect();
    const center = { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
    const startAngle = Math.atan2(e.clientY - center.y, e.clientX - center.x) * (180 / Math.PI);
    stageBoxRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'rotate',
      textId: selectedTextId,
      center,
      startAngle,
      baseRotation: Number(text.rotation) || 0,
    };
  };

  const dragRafRef = useRef<number | null>(null);
  const pendingDragEventRef = useRef<PendingDragEvent | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    return () => {
      if (!container || container.isConnected) return;
      container.querySelectorAll('video').forEach((video) => {
        video.pause();
        video.removeAttribute('src');
        video.load();
      });
    };
  }, []);

  useEffect(() => () => {
    if (rewindRef.current) {
      clearInterval(rewindRef.current);
      rewindRef.current = null;
    }
    if (dragRafRef.current) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    for (const el of Array.from(boostedVideosRef.current)) {
      const node = audioBoostMapRef.current.get(el);
      if (node) {
        try { node.source.disconnect(); } catch (_) { /* ignore */ }
        try { node.gain.disconnect(); } catch (_) { /* ignore */ }
        audioBoostMapRef.current.delete(el);
      }
    }
    boostedVideosRef.current.clear();
    if (sharedAudioCtxRef.current) {
      sharedAudioCtxRef.current.close().catch(() => {});
      sharedAudioCtxRef.current = null;
    }
  }, []);

  const applyDragPointer = (clientX: number, clientY: number, disableSnap: boolean, freeAspect = false) => {
    const d = dragRef.current;
    if (!d) return;
    if (d.kind === 'video') {
      const dx = (clientX - d.startX) / DISPLAY_SCALE;
      const dy = (clientY - d.startY) / DISPLAY_SCALE;
      const rawX = clamp(d.baseX + dx, -4000, 4000);
      const rawY = clamp(d.baseY + dy, -4000, 4000);
      const sx = disableSnap ? { value: rawX, snappedTo: null } : snapValue(rawX, [0], VIDEO_SNAP_THRESHOLD);
      const sy = disableSnap ? { value: rawY, snappedTo: null } : snapValue(rawY, [0], VIDEO_SNAP_THRESHOLD);
      const nextX = Math.round(sx.value);
      const nextY = Math.round(sy.value);
      if (d.lastX === nextX && d.lastY === nextY) return;
      d.lastX = nextX;
      d.lastY = nextY;
      onTransformChange?.({
        ...d.cur,
        x: nextX,
        y: nextY,
      });
      setSnapGuides({
        x: sx.snappedTo === 0 ? EXPORT_W / 2 : null,
        y: sy.snappedTo === 0 ? 360 : null,
        label: `X ${nextX} · Y ${nextY}`,
      });
    } else if (d.kind === 'image') {
      const dx = (clientX - d.startX) / DISPLAY_SCALE;
      const dy = (clientY - d.startY) / DISPLAY_SCALE;
      const rawX = clamp(d.baseX + dx, -2000, 3000);
      const rawY = clamp(d.baseY + dy, -3000, 4000);
      const sx = disableSnap ? { value: rawX, snappedTo: null } : snapValue(rawX, d.snapXTargets);
      const sy = disableSnap ? { value: rawY, snappedTo: null } : snapValue(rawY, d.snapYTargets);
      const finalX = Math.round(sx.value);
      const finalY = Math.round(sy.value);
      if (d.lastX === finalX && d.lastY === finalY) return;
      d.lastX = finalX;
      d.lastY = finalY;
      onUpdateImage?.(d.imageId, { x: finalX, y: finalY });
      setSnapGuides({
        x: sx.snappedTo,
        y: sy.snappedTo,
        label: `X ${finalX} · Y ${finalY}`,
      });
    } else if (d.kind === 'image-resize') {
      const nextDist = Math.hypot(clientX - d.centerX, clientY - d.centerY);
      const factor = nextDist / d.startDist;
      const nextWidth = Math.round(clamp(d.startWidth * factor, 24, 2160));
      let nextHeight = Math.round(clamp(d.startHeight * factor, 24, 3840));
      if (freeAspect) {
        const dyFactor = Math.max(0.15, (Math.abs(clientY - d.centerY) * 2) / Math.max(16, d.startHeight * DISPLAY_SCALE));
        nextHeight = Math.round(clamp(d.startHeight * dyFactor, 24, 3840));
      }
      if (d.lastWidth === nextWidth && d.lastHeight === nextHeight) return;
      d.lastWidth = nextWidth;
      d.lastHeight = nextHeight;
      onUpdateImage?.(d.imageId, { width: nextWidth, height: nextHeight });
      setSnapGuides({ x: null, y: null, label: `${nextWidth} × ${nextHeight}` });
    } else if (d.kind === 'image-rotate') {
      const curAngle = Math.atan2(clientY - d.center.y, clientX - d.center.x) * (180 / Math.PI);
      let deg = d.baseRotation + (curAngle - d.startAngle);
      while (deg > 180) deg -= 360;
      while (deg < -180) deg += 360;
      const snapped = disableSnap
        ? { value: deg, snappedTo: null }
        : snapValue(deg, [-180, -135, -90, -45, 0, 45, 90, 135, 180], 5);
      const nextRot = Math.round(snapped.value);
      if (d.lastRot === nextRot) return;
      d.lastRot = nextRot;
      onUpdateImage?.(d.imageId, { rotation: nextRot });
      setSnapGuides({ x: null, y: null, label: `${nextRot}°` });
    } else if (d.kind === 'text') {
      const dx = (clientX - d.startX) / DISPLAY_SCALE;
      const dy = (clientY - d.startY) / DISPLAY_SCALE;
      const rawX = clamp(d.baseX + dx, -2000, 3000);
      const rawY = clamp(d.baseY + dy, -2000, 3000);
      const sx = disableSnap ? { value: rawX, snappedTo: null } : snapValue(rawX, d.snapXTargets);
      const sy = disableSnap ? { value: rawY, snappedTo: null } : snapValue(rawY, d.snapYTargets);
      const finalX = Math.round(sx.value);
      const finalY = Math.round(sy.value);
      if (d.lastX === finalX && d.lastY === finalY) return;
      d.lastX = finalX;
      d.lastY = finalY;
      onUpdateText?.(d.textId, { x: finalX, y: finalY });
      setSnapGuides({
        x: sx.snappedTo,
        y: sy.snappedTo,
        label: `X ${finalX} · Y ${finalY}`,
      });
    } else if (d.kind === 'resize') {
      const dist = Math.hypot(clientX - d.opposite.x, clientY - d.opposite.y);
      const scale = dist / d.startDist;
      const nextSize = Math.round(clamp(d.startSize * scale, 12, 200));
      if (d.lastSize === nextSize) return;
      d.lastSize = nextSize;
      onUpdateText?.(d.textId, { size: nextSize });
      setSnapGuides({ x: null, y: null, label: `${nextSize} px` });
    } else if (d.kind === 'rotate') {
      const curAngle = Math.atan2(clientY - d.center.y, clientX - d.center.x) * (180 / Math.PI);
      let deg = d.baseRotation + (curAngle - d.startAngle);
      while (deg > 180) deg -= 360;
      while (deg < -180) deg += 360;
      const snapped = disableSnap
        ? { value: deg, snappedTo: null }
        : snapValue(deg, [-180, -135, -90, -45, 0, 45, 90, 135, 180], 5);
      const nextRot = Math.round(snapped.value);
      if (d.lastRot === nextRot) return;
      d.lastRot = nextRot;
      onUpdateText?.(d.textId, { rotation: nextRot });
      setSnapGuides({ x: null, y: null, label: `${nextRot}°` });
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pinchRef.current.active || !dragRef.current) return;
    pendingDragEventRef.current = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey, shiftKey: e.shiftKey };
    if (dragRafRef.current) return;
    dragRafRef.current = requestAnimationFrame(() => {
      dragRafRef.current = null;
      const pending = pendingDragEventRef.current;
      if (pending) applyDragPointer(pending.clientX, pending.clientY, pending.altKey, pending.shiftKey);
    });
  };

  const endDrag = () => {
    if (dragRafRef.current) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
      const pending = pendingDragEventRef.current;
      if (pending) applyDragPointer(pending.clientX, pending.clientY, pending.altKey, pending.shiftKey);
    }
    pendingDragEventRef.current = null;
    dragRef.current = null;
    setSnapGuides(null);
  };

  return (
    <dialog
      ref={fullscreenDialog}
      aria-label="Vista previa a pantalla completa"
      data-modal-open={expanded}
      onClose={() => setExpanded(false)}
      className="contents text-ink open:flex open:fixed open:inset-0 open:m-0 open:h-full open:w-full open:max-h-none open:max-w-none open:bg-black open:p-0"
    >
    <div ref={containerRef} className="relative flex items-center justify-center w-full h-full p-2 md:p-3 fullscreen:bg-black">
      {playbackStatus !== 'ready' && (
        <div role="status" className="absolute z-[60] flex items-center gap-2 px-3 py-1.5 rounded-lg bg-editor-panel border border-editor-border text-ink text-xs shadow-panel">
          {playbackStatus === 'waiting' ? 'Cargando video…' : <>
            Reproducción interrumpida
            <button type="button" className="min-h-10 px-2 text-signal font-semibold focus-ring" onClick={() => {
              const video = videoRef.current;
              if (!video || !clip) return;
              const target = (clip.sourceStart ?? 0) + currentOffset;
              video.load();
              video.currentTime = target;
              setPlaybackStatus('ready');
              onPlayStateChange?.(true);
            }}>Reintentar</button>
            <button type="button" className="min-h-10 px-2 focus-ring" aria-label="Cerrar aviso" onClick={() => setPlaybackStatus('ready')}>×</button>
          </>}
        </div>
      )}
      {showMobileOverlay && (
        <div className="absolute right-1 bottom-1 z-[55] flex gap-2" style={expanded ? { bottom: 'max(0.5rem, env(safe-area-inset-bottom))' } : undefined}>
          {expanded && onPlayStateChange && (
            <button
              type="button"
              onClick={() => onPlayStateChange(!isPlaying)}
              aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
              className="w-11 h-11 rounded-md bg-black/70 text-white inline-flex items-center justify-center focus-ring"
            >
              <svg width="19" height="19" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d={isPlaying ? 'M3 2h4v12H3zM9 2h4v12H9z' : 'M4 2l10 6-10 6z'} />
              </svg>
            </button>
          )}
          <button type="button" onClick={() => setExpanded(!expanded)} aria-label={expanded ? "Salir de pantalla completa" : "Pantalla completa"} aria-pressed={expanded} className="pointer-events-auto w-11 h-11 rounded-md bg-black/70 text-white inline-flex items-center justify-center focus-ring">
            <svg width="19" height="19" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d={expanded ? "M2 6h4V2m4 0v4h4m0 4h-4v4m-4 0v-4H2" : "M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4"} stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </button>
        </div>
      )}
      <div
        ref={stageBoxRef}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="monitor-frame relative max-h-full max-w-full select-none"
        style={{
          aspectRatio: '9 / 16',
          height: `${cardH}px`,
          touchAction: 'none',
        }}
      >
      <div
        ref={cardRef}
        onPointerDown={startVideoDrag}
        className="relative w-full h-full bg-black rounded overflow-hidden ring-1 ring-editor-border"
        style={{
          cursor: clip ? 'grab' : 'default',
          touchAction: 'none',
        }}
      >
        {clip && fileUrl ? (
          <>
            {([0, 1] as const).map((slot) => {
              const isActive = slot === activeSlot;
              const isIncoming = !isActive && Boolean(incoming?.clip && incoming.fileUrl);
              const isStandbyPreload = !isActive && !isIncoming && Boolean(nextClip?.clip && nextClip.fileUrl);
              const slotClip = isActive
                ? clip
                : isIncoming
                  ? incoming!.clip
                  : isStandbyPreload
                    ? nextClip!.clip
                    : null;
              const slotFileUrl = isActive
                ? fileUrl
                : isIncoming
                  ? incoming!.fileUrl
                  : isStandbyPreload
                    ? nextClip!.fileUrl
                    : null;
              const slotOffset = isActive
                ? currentOffset
                : isIncoming
                  ? incoming!.sourceOffset
                  : 0;
              const slotVideoRef = slot === 0 ? slot0VideoRef : slot1VideoRef;
              const slotBgRef = slot === 0 ? slot0BgRef : slot1BgRef;
              const slotPipRef = slot === 0 ? slot0PipRef : slot1PipRef;

              const layerStyle: CSSProperties = isActive
                ? {
                    zIndex: transStyles && !transStyles.incomingOnTop ? 3 : 2,
                    ...((transStyles?.outgoing as unknown as CSSProperties | undefined) || {}),
                  }
                : isIncoming
                  ? {
                      zIndex: transStyles && transStyles.incomingOnTop ? 3 : 1,
                      ...((transStyles?.incoming as unknown as CSSProperties | undefined) || {}),
                    }
                  : {
                      zIndex: 0,
                      opacity: 0,
                    };

              return (
                <div
                  key={`deck-${slot}`}
                  aria-hidden={!isActive && !isIncoming ? true : undefined}
                  className={`absolute inset-0 overflow-hidden${isActive ? '' : ' pointer-events-none'}`}
                  style={layerStyle}
                >
                  {slotClip && slotFileUrl ? (
                    <ClipMedia
                      clip={slotClip}
                      fileUrl={slotFileUrl}
                      videoRef={slotVideoRef}
                      bgCanvasRef={slotBgRef}
                      pipRef={slotPipRef}
                      meta={meta}
                      displayScale={DISPLAY_SCALE}
                      fontsTick={fontsTick}
                      files={files}
                      currentOffset={slotOffset}
                      interactive={isActive}
                      preloading={isStandbyPreload}
                      selectedTextId={isActive ? selectedTextId : null}
                      onSelectText={isActive ? onSelectText : undefined}
                      onEditTextInline={isActive ? setEditingTextId : undefined}
                      startTextDrag={isActive ? startTextDrag : undefined}
                      textRefs={isActive ? textRefs : undefined}
                      selectedImageId={isActive ? selectedImageId : null}
                      onSelectImage={isActive ? onSelectImage : undefined}
                      startImageDrag={isActive ? startImageDrag : undefined}
                      imageRefs={isActive ? imageRefs : undefined}
                      onPlay={isActive ? () => {
                        if (isPlayingRef.current) onPlayStateChange?.(true);
                        else videoRef.current?.pause();
                      } : undefined}
                      onPause={isActive ? () => {
                        if (isEndingRef.current || isPlayingRef.current) {
                          return;
                        }
                        onPlayStateChange?.(false);
                      } : undefined}
                    />
                  ) : null}
                </div>
              );
            })}
            {transStyles?.veil && (
              <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 4, ...transStyles.veil }} />
            )}
          </>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-ink-muted text-sm pointer-events-none">
            Ningún clip seleccionado
          </div>
        )}

        {/* Guías magnéticas durante arrastre */}
        {snapGuides && (
          <div className="absolute inset-0 pointer-events-none z-[45]">
            {snapGuides.x != null && (
              <div
                className="absolute top-0 bottom-0 w-px bg-signal"
                style={{
                  left: `${snapGuides.x * DISPLAY_SCALE}px`,
                  boxShadow: '0 0 8px rgba(34, 211, 238, 0.9)',
                }}
              />
            )}
            {snapGuides.y != null && (
              <div
                className="absolute left-0 right-0 h-px bg-signal"
                style={{
                  top: `${snapGuides.y * DISPLAY_SCALE}px`,
                  boxShadow: '0 0 8px rgba(34, 211, 238, 0.9)',
                }}
              />
            )}
            {snapGuides.label && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-md bg-editor-bg/90 border border-signal/50 text-[10px] font-mono text-signal shadow-panel whitespace-nowrap">
                {snapGuides.label}
              </div>
            )}
          </div>
        )}

        {/* Editor rápido al hacer doble clic en un texto */}
        {editingText && (
          <div
            data-inline-editor
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={[
              'absolute left-2.5 right-2.5 z-[55] p-2 rounded-xl bg-editor-panel/95 border border-signal/45 shadow-panel-lg backdrop-blur-md',
              (Number(editingText.y) || 0) > 1050 ? 'top-3' : 'bottom-3',
            ].join(' ')}
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-signal">Editar texto</span>
              <button
                type="button"
                onClick={() => setEditingTextId(null)}
                className="px-2 py-0.5 rounded bg-accent/20 text-[10px] font-semibold text-signal hover:bg-accent/30 focus-ring"
              >
                Listo
              </button>
            </div>
            <textarea
              ref={inlineInputRef}
              value={editingText.text || ''}
              maxLength={280}
              rows={2}
              onChange={(e) => onUpdateText?.(editingText.id, { text: e.target.value })}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditingTextId(null);
                } else if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  setEditingTextId(null);
                }
              }}
              className="w-full text-xs leading-snug resize-none"
              placeholder="Escribe el texto..."
            />
          </div>
        )}

        {/* Zonas seguras de TikTok / Reels / Shorts */}
        {showSafeZone && (
          <div className="absolute inset-0 pointer-events-none z-[48]">
            <div
              className="absolute top-0 left-0 right-0 bg-flare/[0.12] border-b border-dashed border-flare/50 flex items-end justify-center pb-1"
              style={{ height: '6.2%' }}
            >
              <span className="text-[10px] font-mono uppercase tracking-wider text-flare-soft">Barra superior</span>
            </div>
            <div
              className="absolute right-0 bg-flare/[0.12] border-l border-y border-dashed border-flare/50 flex flex-col items-center justify-center gap-2"
              style={{ top: '48%', bottom: '18%', width: '14%' }}
            >
              <span className="w-3.5 h-3.5 rounded-full border border-flare/60" />
              <span className="w-3.5 h-3.5 rounded-full border border-flare/60" />
              <span className="w-3.5 h-3.5 rounded-full border border-flare/60" />
            </div>
            <div
              className="absolute bottom-0 left-0 right-0 bg-flare/[0.14] border-t border-dashed border-flare/55 flex items-start justify-center pt-1.5"
              style={{ height: '18%' }}
            >
              <span className="text-[10px] font-mono uppercase tracking-wider text-flare-soft">Zona descripción / TikTok</span>
            </div>
          </div>
        )}

        {showGuides && (
          <>
            <div style={{
              position: 'absolute',
              left: '2.5%', top: '2.5%',
              width: '95%', height: '95%',
              border: '1px solid rgba(255,255,255,0.15)',
              pointerEvents: 'none',
              zIndex: 50,
            }} />
            <div style={{
              position: 'absolute',
              left: '5%', top: '5%',
              width: '90%', height: '90%',
              border: '1px dashed rgba(255,255,255,0.3)',
              pointerEvents: 'none',
              zIndex: 50,
            }} />
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 50 }}>
              <div style={{ position: 'absolute', left: '33.33%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,0.12)' }} />
              <div style={{ position: 'absolute', left: '66.66%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,0.12)' }} />
              <div style={{ position: 'absolute', top: '33.33%', left: 0, right: 0, height: 1, background: 'rgba(255,255,255,0.12)' }} />
              <div style={{ position: 'absolute', top: '66.66%', left: 0, right: 0, height: 1, background: 'rgba(255,255,255,0.12)' }} />
              <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, background: 'rgba(34,211,238,0.2)' }} />
            </div>
          </>
        )}
      </div>

      {/* Controles de texto o imagen fuera del overflow-hidden del video para evitar recortes */}
      {handles && ((selectedTextId && !editingText) || selectedImageId) && (
        <div className="absolute inset-0 pointer-events-none z-[60]">
          {CORNERS.map((corner) => (
            <div
              key={corner}
              data-text-handle
              onPointerDown={(e) => startResize(e, corner)}
              className="pointer-events-auto flex items-center justify-center group/corner"
              style={{
                position: 'absolute',
                left: `${handles[corner].x - 11}px`,
                top: `${handles[corner].y - 11}px`,
                width: '22px',
                height: '22px',
                cursor: CORNER_CURSOR[corner],
                touchAction: 'none',
              }}
            >
              <span className="w-2.5 h-2.5 rounded-[2px] bg-accent border-[1.5px] border-white shadow-panel group-hover/corner:scale-125 group-hover/corner:bg-signal transition-transform" />
            </div>
          ))}
          {(() => {
            const cardW = cardH * (9 / 16);
            const centerX = (handles.nw.x + handles.ne.x) / 2;
            const textNearBottom = handles.se.y > cardH - 46;
            const textNearTop = handles.nw.y < 42;
            let rotY: number;
            let toolbarY: number;
            let stemTop: number;
            let stemHeight: number;
            if (!textNearBottom) {
              rotY = Math.max(-14, handles.nw.y - 30);
              toolbarY = Math.min(cardH + 6, handles.se.y + 12);
              stemTop = rotY + 12;
              stemHeight = Math.max(0, handles.nw.y - stemTop);
            } else if (!textNearTop) {
              toolbarY = Math.max(-14, handles.nw.y - 40);
              rotY = Math.min(cardH + 14, handles.se.y + 24);
              stemTop = handles.se.y;
              stemHeight = Math.max(0, rotY - 10 - stemTop);
            } else {
              rotY = Math.max(-14, handles.nw.y - 26);
              toolbarY = Math.min(cardH - 34, handles.se.y - 34);
              stemTop = rotY + 12;
              stemHeight = Math.max(0, handles.nw.y - stemTop);
            }
            const clampedToolbarX = Math.max(76, Math.min(cardW - 76, centerX));
            return (
              <>
                {stemHeight > 2 && (
                  <div
                    className="pointer-events-none bg-signal/75"
                    style={{
                      position: 'absolute',
                      left: `${centerX - 0.5}px`,
                      top: `${stemTop}px`,
                      width: '1px',
                      height: `${stemHeight}px`,
                    }}
                  />
                )}
                <button
                  type="button"
                  data-text-handle
                  onPointerDown={startRotate}
                  onClick={(e) => e.stopPropagation()}
                  title="Arrastra para rotar el texto (Alt para rotar sin ajuste)"
                  aria-label="Rotar texto"
                  className="pointer-events-auto flex items-center justify-center group/rot focus-ring rounded-full"
                  style={{
                    position: 'absolute',
                    left: `${centerX - 12}px`,
                    top: `${rotY - 12}px`,
                    width: '24px',
                    height: '24px',
                    cursor: 'grab',
                    touchAction: 'none',
                  }}
                >
                  <span className="w-[18px] h-[18px] rounded-full bg-editor-panel border-[1.5px] border-signal text-signal group-hover/rot:bg-signal group-hover/rot:text-editor-bg transition-colors flex items-center justify-center shadow-panel">
                    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                      <path d="M9.5 6a3.5 3.5 0 1 1-1.05-2.5M9.5 2.5v2h-2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                </button>
                <div
                  data-text-toolbar
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  className="pointer-events-auto flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-editor-panel/95 border border-glass-border-strong shadow-panel-lg backdrop-blur-md whitespace-nowrap"
                  style={{
                    position: 'absolute',
                    left: `${clampedToolbarX}px`,
                    top: `${toolbarY}px`,
                    transform: 'translateX(-50%)',
                  }}
                >
                  {selectedTextId ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setEditingTextId(selectedTextId)}
                        title="Editar contenido"
                        aria-label="Editar texto"
                        className="h-6 px-2 rounded text-[10px] font-semibold text-ink hover:bg-accent/20 hover:text-signal transition-colors focus-ring"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateText?.(selectedTextId, { x: 540, align: 'center' })}
                        title="Centrar horizontalmente"
                        aria-label="Centrar texto horizontalmente"
                        className="h-6 px-2 rounded text-[10px] font-semibold text-ink-muted hover:bg-white/10 hover:text-ink transition-colors focus-ring"
                      >
                        Centrar
                      </button>
                      {onDuplicateText && (
                        <button
                          type="button"
                          onClick={() => onDuplicateText(selectedTextId)}
                          title="Duplicar texto (Ctrl+D)"
                          aria-label="Duplicar texto"
                          className="h-6 w-6 rounded flex items-center justify-center text-ink-muted hover:bg-white/10 hover:text-ink transition-colors focus-ring"
                        >
                          <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                            <rect x="4" y="4" width="6" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
                            <path d="M8 4V2.8A0.8 0.8 0 0 0 7.2 2H2.8A0.8 0.8 0 0 0 2 2.8v4.4c0 .44.36.8.8.8H4" stroke="currentColor" strokeWidth="1.2" />
                          </svg>
                        </button>
                      )}
                      {onDeleteText && (
                        <button
                          type="button"
                          onClick={() => onDeleteText(selectedTextId)}
                          title="Eliminar texto (Supr)"
                          aria-label="Eliminar texto"
                          className="h-6 w-6 rounded flex items-center justify-center text-ink-muted hover:bg-flare/20 hover:text-flare-soft transition-colors focus-ring"
                        >
                          <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                            <path d="M2 3h8M4.5 3V2a1 1 0 011-1h1a1 1 0 011 1v1M3 3l.5 7a1 1 0 001 1h3a1 1 0 001-1L9 3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                      )}
                    </>
                  ) : selectedImageId ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onUpdateImage?.(selectedImageId, { x: 540 })}
                        title="Centrar horizontalmente"
                        className="h-6 px-2 rounded text-[10px] font-semibold text-ink-muted hover:bg-white/10 hover:text-ink transition-colors focus-ring"
                      >
                        Centrar
                      </button>
                      {onReorderImage && (
                        <>
                          <button
                            type="button"
                            onClick={() => onReorderImage(selectedImageId, 1)}
                            title="Traer al frente"
                            className="h-6 px-1.5 rounded text-[10px] font-semibold text-ink-muted hover:bg-white/10 hover:text-ink transition-colors focus-ring"
                          >
                            Frente
                          </button>
                          <button
                            type="button"
                            onClick={() => onReorderImage(selectedImageId, -1)}
                            title="Enviar atrás"
                            className="h-6 px-1.5 rounded text-[10px] font-semibold text-ink-muted hover:bg-white/10 hover:text-ink transition-colors focus-ring"
                          >
                            Atrás
                          </button>
                        </>
                      )}
                      {onDuplicateImage && (
                        <button
                          type="button"
                          onClick={() => onDuplicateImage(selectedImageId)}
                          title="Duplicar imagen (Ctrl+D)"
                          aria-label="Duplicar imagen"
                          className="h-6 w-6 rounded flex items-center justify-center text-ink-muted hover:bg-white/10 hover:text-ink transition-colors focus-ring"
                        >
                          <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                            <rect x="4" y="4" width="6" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
                            <path d="M8 4V2.8A0.8 0.8 0 0 0 7.2 2H2.8A0.8 0.8 0 0 0 2 2.8v4.4c0 .44.36.8.8.8H4" stroke="currentColor" strokeWidth="1.2" />
                          </svg>
                        </button>
                      )}
                      {onDeleteImage && (
                        <button
                          type="button"
                          onClick={() => onDeleteImage(selectedImageId)}
                          title="Eliminar imagen (Supr)"
                          aria-label="Eliminar imagen"
                          className="h-6 w-6 rounded flex items-center justify-center text-ink-muted hover:bg-flare/20 hover:text-flare-soft transition-colors focus-ring"
                        >
                          <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                            <path d="M2 3h8M4.5 3V2a1 1 0 011-1h1a1 1 0 011 1v1M3 3l.5 7a1 1 0 001 1h3a1 1 0 001-1L9 3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                      )}
                    </>
                  ) : null}
                </div>
              </>
            );
          })()}
        </div>
      )}
      </div>
    </div>
    </dialog>
  );
});

export default VideoPreview;
