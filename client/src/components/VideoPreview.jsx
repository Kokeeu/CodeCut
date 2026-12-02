import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import useThrottledCallback from '../hooks/useThrottledCallback.js';
import { getPreviewTransitionStyles } from '../lib/transitions.js';
import { hasCrop } from '../lib/crop.js';
import ClipMedia from './preview/ClipMedia.jsx';

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const EXPORT_W = 1080;
const EXPORT_H = 1920;
const OUTPUT_FPS = 30;
const SNAP_THRESHOLD = 14;
const VIDEO_SNAP_THRESHOLD = 18;

const TRANSITION_LABELS = {
  fade: 'Fundido',
  fadeblack: 'A negro',
  fadewhite: 'A blanco',
  wipeleft: 'Barrido ←',
  wiperight: 'Barrido →',
  slideleft: 'Deslizar ←',
  slideright: 'Deslizar →',
  circleopen: 'Círculo ⊕',
  circleclose: 'Círculo ⊖',
};

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

const CORNERS = ['nw', 'ne', 'sw', 'se'];
const CORNER_CURSOR = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' };

function snapValue(value, targets, threshold = SNAP_THRESHOLD) {
  let best = value;
  let snappedTo = null;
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

const VideoPreview = forwardRef(function VideoPreview(
  {
    clip, fileUrl, nextClipFileUrl, isPlaying, onTimeUpdate, onClipEnded, onPlayStateChange,
    meta, onTransformChange, selectedTextId, onSelectText, onUpdateText,
    currentOffset, files, showGuides, showSafeZone = false, incoming,
  },
  ref
) {
  const videoRef = useRef(null);
  const bgVideoRef = useRef(null);
  const cardRef = useRef(null);
  const containerRef = useRef(null);
  const dragRef = useRef(null);
  const textRefs = useRef({});
  const endedRef = useRef(false);
  const isEndingRef = useRef(false);
  const isPlayingRef = useRef(isPlaying);
  const rewindRef = useRef(null);
  const seekTargetRef = useRef(null);
  const pipVideoRef = useRef(null);
  const inVideoRef = useRef(null);
  const inBgRef = useRef(null);
  const inPipRef = useRef(null);
  const inlineInputRef = useRef(null);
  const offsetRef = useRef(currentOffset);
  const clipIdRef = useRef(clip?.id);
  offsetRef.current = currentOffset;
  isPlayingRef.current = isPlaying;
  clipIdRef.current = clip?.id;

  const [handles, setHandles] = useState(null);
  const [cardH, setCardH] = useState(480);
  const [snapGuides, setSnapGuides] = useState(null);
  const [editingTextId, setEditingTextId] = useState(null);

  const DISPLAY_SCALE = cardH / EXPORT_H;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { height, width } = entry.contentRect;
        const maxH = Math.min(height, width * 16 / 9);
        setCardH(Math.max(200, Math.floor(maxH)));
      }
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
  const texts = clip?.texts || [];
  const editingText = editingTextId ? texts.find((item) => item.id === editingTextId) || null : null;

  const throttledTimeUpdate = useThrottledCallback((offset, clipId) => {
    if (clipId !== clipIdRef.current) return;
    onTimeUpdate?.(offset);
  }, 33);

  useEffect(() => {
    throttledTimeUpdate.cancel?.();
  }, [clip?.id, throttledTimeUpdate]);

  useImperativeHandle(ref, () => ({
    seekTo: (offsetWithinClip) => {
      const v = videoRef.current;
      const bg = bgVideoRef.current;
      const tt = clip ? clip.sourceStart + Math.max(0, offsetWithinClip) : 0;
      seekTargetRef.current = tt;
      if (v) v.currentTime = tt;
      if (bg) bg.currentTime = tt;
      if (pipVideoRef.current) pipVideoRef.current.currentTime = Math.max(0, offsetWithinClip);
    },
    stepFrame: (direction) => {
      const v = videoRef.current;
      const bg = bgVideoRef.current;
      if (!v || !clip) return;
      const frameDuration = 1 / OUTPUT_FPS;
      const newTime = Math.max(clip.sourceStart, Math.min(clip.sourceEnd - 0.01, v.currentTime + direction * frameDuration));
      seekTargetRef.current = newTime;
      v.currentTime = newTime;
      if (bg) bg.currentTime = newTime;
      if (pipVideoRef.current) pipVideoRef.current.currentTime = Math.max(0, newTime - clip.sourceStart);
      onTimeUpdate?.(Math.max(0, newTime - clip.sourceStart));
    },
    startRewind: (speedMultiplier = 1) => {
      if (rewindRef.current) clearInterval(rewindRef.current);
      const v = videoRef.current;
      const bg = bgVideoRef.current;
      if (!v || !clip) return;
      v.pause();
      if (bg) bg.pause();
      const frameDuration = 1 / OUTPUT_FPS;
      const step = frameDuration * 4 * speedMultiplier;
      rewindRef.current = setInterval(() => {
        if (!v) return;
        const newTime = Math.max(clip.sourceStart, v.currentTime - step);
        v.currentTime = newTime;
        if (bg) bg.currentTime = newTime;
        onTimeUpdate?.(Math.max(0, newTime - clip.sourceStart));
        if (newTime <= clip.sourceStart + 0.01) {
          clearInterval(rewindRef.current);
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
    setPlaybackSpeed: (rate) => {
      const v = videoRef.current;
      const bg = bgVideoRef.current;
      if (!v) return;
      const safeRate = Math.max(0.0625, Math.min(16, rate));
      v.playbackRate = safeRate;
      if (bg) bg.playbackRate = safeRate;
      if (pipVideoRef.current) pipVideoRef.current.playbackRate = safeRate;
    },
  }), [clip, onTimeUpdate]);

  useEffect(() => {
    endedRef.current = false;
    isEndingRef.current = false;
    const v = videoRef.current;
    const bg = bgVideoRef.current;
    if (!v || !clip) return undefined;
    if (rewindRef.current) {
      clearInterval(rewindRef.current);
      rewindRef.current = null;
    }
    const playIfNeeded = () => {
      if (!isPlayingRef.current) return;
      v.play().catch(() => {
        if (isPlayingRef.current) v.play().catch(() => {});
      });
      if (bg) bg.play().catch(() => {});
      pipVideoRef.current?.play?.().catch(() => {});
    };
    const applySeek = () => {
      const tt = clip.sourceStart + Math.max(0, offsetRef.current || 0);
      seekTargetRef.current = tt;
      v.currentTime = tt;
      if (bg) bg.currentTime = tt;
      if (pipVideoRef.current) pipVideoRef.current.currentTime = Math.max(0, offsetRef.current || 0);
      playIfNeeded();
    };
    if (v.readyState >= 1) {
      applySeek();
      return undefined;
    }
    v.addEventListener('loadedmetadata', applySeek, { once: true });
    return () => v.removeEventListener('loadedmetadata', applySeek);
  }, [clip?.id, clip?.sourceStart]);

  useEffect(() => {
    const v = videoRef.current;
    const bg = bgVideoRef.current;
    if (!v || !clip) return;
    const rate = clip.speed || 1;
    const safeRate = Math.max(0.0625, Math.min(16, rate));
    if (v.playbackRate !== safeRate) v.playbackRate = safeRate;
    if (bg && bg.playbackRate !== safeRate) bg.playbackRate = safeRate;
    if (pipVideoRef.current && pipVideoRef.current.playbackRate !== safeRate) {
      pipVideoRef.current.playbackRate = safeRate;
    }
  }, [clip?.speed, clip?.id]);

  const transStyles = incoming
    ? getPreviewTransitionStyles(incoming.type, incoming.progress)
    : null;

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !clip) return;
    const audio = clip.audio || { volume: 1, mute: false };
    const gain = transStyles ? transStyles.audioOut : 1;
    v.muted = audio.mute || false;
    const volume = Math.max(0, Math.min(1, (audio.volume || 1) * gain));
    v.volume = audio.mute ? 0 : volume;
  }, [clip?.audio?.volume, clip?.audio?.mute, transStyles, clip]);

  useEffect(() => {
    if (!nextClipFileUrl || nextClipFileUrl === fileUrl) return undefined;
    const preloadVideo = document.createElement('video');
    preloadVideo.preload = 'metadata';
    preloadVideo.src = nextClipFileUrl;
    return () => {
      preloadVideo.removeAttribute('src');
      preloadVideo.load();
    };
  }, [nextClipFileUrl, fileUrl]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !clip) return undefined;
    const finishClip = () => {
      if (endedRef.current) return;
      endedRef.current = true;
      isEndingRef.current = true;
      throttledTimeUpdate.cancel?.();
      try { v.pause(); } catch (_) { /* ignore */ }
      onClipEnded?.();
    };
    const onTime = () => {
      if (endedRef.current) return;
      if (seekTargetRef.current !== null) {
        const diff = Math.abs(v.currentTime - seekTargetRef.current);
        if (diff > 0.05) return;
        seekTargetRef.current = null;
      }
      const bg = bgVideoRef.current;
      if (bg && bg.readyState >= 2 && Math.abs(bg.currentTime - v.currentTime) > 0.16) {
        bg.currentTime = v.currentTime;
      }
      const offset = v.currentTime - clip.sourceStart;
      if (offset >= 0) throttledTimeUpdate(offset, clip.id);
      if (v.currentTime >= clip.sourceEnd - (1 / OUTPUT_FPS)) finishClip();
    };
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('ended', finishClip);

    let rafId = null;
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
  }, [clip, isPlaying, throttledTimeUpdate, onClipEnded]);

  useEffect(() => {
    const v = videoRef.current;
    const bg = bgVideoRef.current;
    if (!v || !clip) return;
    if (isPlaying && v.paused) {
      const seeking = seekTargetRef.current !== null
        && Math.abs(v.currentTime - seekTargetRef.current) > 0.05;
      if (seeking) {
        v.play().catch(() => {});
        if (bg) bg.play().catch(() => {});
        pipVideoRef.current?.play?.().catch(() => {});
      } else if (v.currentTime >= clip.sourceEnd - (1 / OUTPUT_FPS)) {
        if (!endedRef.current) {
          endedRef.current = true;
          isEndingRef.current = true;
          onClipEnded?.();
        }
      } else {
        v.play().catch(() => {});
        if (bg) bg.play().catch(() => {});
        pipVideoRef.current?.play?.().catch(() => {});
      }
    } else if (!isPlaying && !v.paused) {
      v.pause();
      if (bg) bg.pause();
      pipVideoRef.current?.pause?.();
    }
    const iv = inVideoRef.current;
    const ib = inBgRef.current;
    if (incoming && iv) {
      if (isPlaying) {
        iv.play().catch(() => {});
        ib?.play?.().catch(() => {});
        inPipRef.current?.play?.().catch(() => {});
      } else {
        iv.pause();
        ib?.pause?.();
        inPipRef.current?.pause?.();
      }
    }
  }, [isPlaying, clip?.id, incoming?.clip?.id, clip?.sourceEnd, onClipEnded]);

  useEffect(() => {
    const iv = inVideoRef.current;
    const ib = inBgRef.current;
    if (!incoming?.clip || !iv) return undefined;
    const inClip = incoming.clip;
    const tt = inClip.sourceStart + Math.max(0, incoming.sourceOffset || 0);
    const rate = Math.max(0.0625, Math.min(16, inClip.speed || 1));
    const audio = inClip.audio || { volume: 1, mute: false };
    const gain = transStyles ? transStyles.audioIn : 1;
    const syncTolerance = isPlayingRef.current ? 0.12 : 0.03;

    const syncIncoming = () => {
      if (Math.abs(iv.currentTime - tt) > syncTolerance) {
        iv.currentTime = tt;
        if (ib) ib.currentTime = tt;
        if (inPipRef.current) inPipRef.current.currentTime = Math.max(0, incoming.sourceOffset || 0);
      }
      iv.playbackRate = rate;
      if (ib) ib.playbackRate = rate;
      if (inPipRef.current) inPipRef.current.playbackRate = rate;
      iv.muted = audio.mute || false;
      iv.volume = audio.mute ? 0 : Math.max(0, Math.min(1, (audio.volume || 1) * gain));
      if (isPlayingRef.current && iv.paused) {
        iv.play().catch(() => {});
        ib?.play?.().catch(() => {});
        inPipRef.current?.play?.().catch(() => {});
      }
    };

    if (iv.readyState >= 1) {
      syncIncoming();
      return undefined;
    }
    iv.addEventListener('loadedmetadata', syncIncoming, { once: true });
    return () => iv.removeEventListener('loadedmetadata', syncIncoming);
  }, [incoming, transStyles]);

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return undefined;
    const onWheel = (e) => {
      if (!clip || !onTransformChange) return;
      if (e.target.closest('[data-text-item]') || e.target.closest('[data-text-handle]') || e.target.closest('[data-inline-editor]')) return;
      e.preventDefault();
      const cur = clip.transform || { x: 0, y: 0, scale: 1 };
      const factor = Math.exp(-e.deltaY * 0.0015);
      const scale = clamp(cur.scale * factor, 0.1, 4);
      onTransformChange({ ...cur, scale });
    };
    card.addEventListener('wheel', onWheel, { passive: false });
    return () => card.removeEventListener('wheel', onWheel);
  }, [clip, onTransformChange]);

  useLayoutEffect(() => {
    if (!selectedTextId) {
      setHandles(null);
      return;
    }
    const el = textRefs.current[selectedTextId];
    const card = cardRef.current;
    if (!el || !card) {
      setHandles(null);
      return;
    }
    const r = el.getBoundingClientRect();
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
  }, [selectedTextId, currentOffset, texts, cardH]);

  const startVideoDrag = (e) => {
    if (e.target.closest('[data-inline-editor]')) return;
    setEditingTextId(null);
    onSelectText?.(null);
    if (!clip || !onTransformChange) return;
    e.preventDefault();
    cardRef.current?.setPointerCapture(e.pointerId);
    const cur = clip.transform || { x: 0, y: 0, scale: 1 };
    dragRef.current = { kind: 'video', startX: e.clientX, startY: e.clientY, baseX: cur.x, baseY: cur.y, cur };
  };

  const startTextDrag = (e, textId) => {
    e.stopPropagation();
    e.preventDefault();
    if (editingTextId && editingTextId !== textId) setEditingTextId(null);
    onSelectText?.(textId);
    const text = texts.find((x) => x.id === textId);
    if (!text) return;
    cardRef.current?.setPointerCapture(e.pointerId);
    const otherX = texts.filter((item) => item.id !== textId).map((item) => Number(item.x) || 0);
    const otherY = texts.filter((item) => item.id !== textId).map((item) => Number(item.y) || 0);
    dragRef.current = {
      kind: 'text',
      textId,
      startX: e.clientX,
      startY: e.clientY,
      baseX: text.x,
      baseY: text.y,
      snapXTargets: [540, 76, 1004, ...otherX],
      snapYTargets: [960, 360, 968, 1580, ...otherY],
    };
  };

  const startResize = (e, corner) => {
    e.stopPropagation();
    e.preventDefault();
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
    cardRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'resize',
      textId: selectedTextId,
      opposite,
      startSize: text.size || 60,
      startDist: Math.max(1, Math.hypot(e.clientX - opposite.x, e.clientY - opposite.y)),
    };
  };

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const disableSnap = e.altKey;
    if (d.kind === 'video') {
      const dx = (e.clientX - d.startX) / DISPLAY_SCALE;
      const dy = (e.clientY - d.startY) / DISPLAY_SCALE;
      const rawX = clamp(d.baseX + dx, -4000, 4000);
      const rawY = clamp(d.baseY + dy, -4000, 4000);
      const sx = disableSnap ? { value: rawX, snappedTo: null } : snapValue(rawX, [0], VIDEO_SNAP_THRESHOLD);
      const sy = disableSnap ? { value: rawY, snappedTo: null } : snapValue(rawY, [0], VIDEO_SNAP_THRESHOLD);
      onTransformChange?.({
        ...d.cur,
        x: Math.round(sx.value),
        y: Math.round(sy.value),
      });
      setSnapGuides({
        x: sx.snappedTo === 0 ? EXPORT_W / 2 : null,
        y: sy.snappedTo === 0 ? 360 : null,
        label: `X ${Math.round(sx.value)} · Y ${Math.round(sy.value)}`,
      });
    } else if (d.kind === 'text') {
      const dx = (e.clientX - d.startX) / DISPLAY_SCALE;
      const dy = (e.clientY - d.startY) / DISPLAY_SCALE;
      const rawX = clamp(d.baseX + dx, -2000, 3000);
      const rawY = clamp(d.baseY + dy, -2000, 3000);
      const sx = disableSnap ? { value: rawX, snappedTo: null } : snapValue(rawX, d.snapXTargets);
      const sy = disableSnap ? { value: rawY, snappedTo: null } : snapValue(rawY, d.snapYTargets);
      const finalX = Math.round(sx.value);
      const finalY = Math.round(sy.value);
      onUpdateText?.(d.textId, { x: finalX, y: finalY });
      setSnapGuides({
        x: sx.snappedTo,
        y: sy.snappedTo,
        label: `X ${finalX} · Y ${finalY}`,
      });
    } else if (d.kind === 'resize') {
      const dist = Math.hypot(e.clientX - d.opposite.x, e.clientY - d.opposite.y);
      const scale = dist / d.startDist;
      const nextSize = Math.round(clamp(d.startSize * scale, 12, 200));
      onUpdateText?.(d.textId, { size: nextSize });
      setSnapGuides({ x: null, y: null, label: `${nextSize} px` });
    }
  };

  const endDrag = () => {
    dragRef.current = null;
    setSnapGuides(null);
  };

  const clipSourceDur = clip ? Math.max(0, (Number(clip.sourceEnd) || 0) - (Number(clip.sourceStart) || 0)) : 0;
  const clipSpeed = clip?.speed || 1;
  const displayCurSec = Math.max(0, (Number(currentOffset) || 0) / clipSpeed);
  const displayDurSec = clipSourceDur / clipSpeed;
  const isIntroClip = clip?.templatePhase === 'intro' || clip?.videoLayout === 'cover';
  const isCropped = hasCrop(clip?.crop);
  const isMuted = Boolean(clip?.audio?.mute);

  return (
    <div ref={containerRef} className="flex items-center justify-center w-full h-full p-4">
      <div
        ref={cardRef}
        onPointerDown={startVideoDrag}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="relative bg-black rounded-2xl overflow-hidden shadow-panel-lg ring-1 ring-white/[0.06] select-none"
        style={{
          aspectRatio: '9 / 16',
          height: `${cardH}px`,
          cursor: clip ? 'grab' : 'default',
          touchAction: 'none',
          boxShadow: '0 32px 80px -16px rgba(0, 5, 18, 0.9), 0 0 0 1px rgba(141, 185, 232, 0.12), 0 0 60px -20px rgba(22, 136, 255, 0.22)',
        }}
      >
        {clip && fileUrl ? (
          (() => {
            const outgoingLayer = (
              <div
                className="absolute inset-0 overflow-hidden"
                style={{ zIndex: transStyles && !transStyles.incomingOnTop ? 3 : 1, ...((transStyles && transStyles.outgoing) || {}) }}
              >
                <ClipMedia
                  clip={clip}
                  fileUrl={fileUrl}
                  videoRef={videoRef}
                  bgRef={bgVideoRef}
                  pipRef={pipVideoRef}
                  meta={meta}
                  displayScale={DISPLAY_SCALE}
                  files={files}
                  currentOffset={currentOffset}
                  interactive
                  selectedTextId={selectedTextId}
                  onSelectText={onSelectText}
                  onEditTextInline={setEditingTextId}
                  startTextDrag={startTextDrag}
                  textRefs={textRefs}
                  onPlay={() => onPlayStateChange?.(true)}
                  onPause={() => {
                    if (isEndingRef.current || isPlayingRef.current || seekTargetRef.current !== null) {
                      return;
                    }
                    onPlayStateChange?.(false);
                  }}
                />
              </div>
            );
            const incomingLayer = incoming?.clip && incoming.fileUrl ? (
              <div
                className="absolute inset-0 overflow-hidden pointer-events-none"
                style={{ zIndex: transStyles && transStyles.incomingOnTop ? 3 : 1, ...((transStyles && transStyles.incoming) || {}) }}
              >
                <ClipMedia
                  clip={incoming.clip}
                  fileUrl={incoming.fileUrl}
                  videoRef={inVideoRef}
                  bgRef={inBgRef}
                  pipRef={inPipRef}
                  meta={meta}
                  displayScale={DISPLAY_SCALE}
                  files={files}
                  currentOffset={incoming.sourceOffset}
                  interactive={false}
                />
              </div>
            ) : null;
            const first = transStyles && !transStyles.incomingOnTop ? incomingLayer : outgoingLayer;
            const second = transStyles && !transStyles.incomingOnTop ? outgoingLayer : incomingLayer;
            return (
              <>
                {first}
                {second}
                {transStyles?.veil && (
                  <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 4, ...transStyles.veil }} />
                )}
              </>
            );
          })()
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-slate-600 text-sm pointer-events-none">
            Ningún clip seleccionado
          </div>
        )}

        {handles && CORNERS.map((corner) => (
          <div
            key={corner}
            data-text-handle
            onPointerDown={(e) => startResize(e, corner)}
            style={{
              position: 'absolute',
              left: `${handles[corner].x - 5}px`,
              top: `${handles[corner].y - 5}px`,
              width: '10px',
              height: '10px',
              background: '#1688ff',
              border: '1.5px solid #fff',
              borderRadius: '2px',
              cursor: CORNER_CURSOR[corner],
              zIndex: 40,
              touchAction: 'none',
            }}
          />
        ))}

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
            className="absolute left-2.5 right-2.5 bottom-3 z-[55] p-2 rounded-xl bg-editor-panel/95 border border-signal/45 shadow-panel-lg backdrop-blur-md"
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-signal">Editar texto</span>
              <button
                type="button"
                onClick={() => setEditingTextId(null)}
                className="px-1.5 py-0.5 rounded bg-accent/20 text-[9px] font-semibold text-signal hover:bg-accent/30"
              >
                Listo
              </button>
            </div>
            <textarea
              ref={inlineInputRef}
              value={editingText.text || ''}
              maxLength={100}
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
              className="absolute top-0 left-0 right-0 bg-flare/12 border-b border-dashed border-flare/50 flex items-end justify-center pb-1"
              style={{ height: '6.2%' }}
            >
              <span className="text-[8px] font-mono uppercase tracking-wider text-flare/90">Barra superior</span>
            </div>
            <div
              className="absolute right-0 bg-flare/12 border-l border-y border-dashed border-flare/50 flex flex-col items-center justify-center gap-2"
              style={{ top: '48%', bottom: '18%', width: '14%' }}
            >
              <span className="w-3.5 h-3.5 rounded-full border border-flare/60" />
              <span className="w-3.5 h-3.5 rounded-full border border-flare/60" />
              <span className="w-3.5 h-3.5 rounded-full border border-flare/60" />
            </div>
            <div
              className="absolute bottom-0 left-0 right-0 bg-flare/14 border-t border-dashed border-flare/55 flex items-start justify-center pt-1.5"
              style={{ height: '18%' }}
            >
              <span className="text-[8px] font-mono uppercase tracking-wider text-flare/90">Zona descripción / TikTok</span>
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

        {/* HUD discreto superior */}
        {clip && (
          <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1.5 pointer-events-none z-[52]">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[10px] font-mono text-neutral-100 bg-black/60 backdrop-blur-sm px-1.5 py-0.5 rounded-md border border-white/10">
                {formatTime(displayCurSec)} / {formatTime(displayDurSec)}
              </span>
              {isIntroClip && (
                <span className="text-[9px] font-mono font-bold text-signal bg-black/65 backdrop-blur-sm px-1.5 py-0.5 rounded-md border border-signal/35">
                  INTRO
                </span>
              )}
              {isCropped && (
                <span className="text-[9px] font-mono text-emerald-300 bg-black/65 backdrop-blur-sm px-1.5 py-0.5 rounded-md border border-emerald-400/35">
                  Recorte
                </span>
              )}
              {isMuted && (
                <span className="text-[9px] font-mono text-red-300 bg-black/65 backdrop-blur-sm px-1.5 py-0.5 rounded-md border border-red-400/35">
                  Silencio
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {incoming && (
                <span className="text-[9px] font-semibold text-white bg-accent/85 backdrop-blur-sm px-1.5 py-0.5 rounded-md border border-signal/50">
                  {TRANSITION_LABELS[incoming.type] || incoming.type}
                </span>
              )}
              <span className="px-1.5 py-0.5 rounded-md bg-black/60 backdrop-blur-sm text-[9px] font-mono font-semibold text-neutral-300 border border-white/10">
                9:16
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

export default VideoPreview;
