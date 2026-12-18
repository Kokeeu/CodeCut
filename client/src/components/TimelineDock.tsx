import {
  useEffect,
  useCallback,
  useState,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type CSSProperties,
} from 'react';
import ResizeHandle from './ResizeHandle.tsx';
import TransportBar from './TransportBar.tsx';
import TimelineRuler from './TimelineRuler.tsx';
import ClipTrack from './ClipTrack.tsx';
import { getWheelZoom, getZoomScrollLeft, pinchZoom } from '../lib/timelineScale.ts';
import { WORKSPACE_LAYOUT_DEFAULTS, WORKSPACE_LAYOUT_LIMITS } from '../lib/workspaceLayout.ts';
import useMobileTimeline from '../hooks/useMobileTimeline.ts';
import TimelineTools, { toggleMark } from './TimelineTools.tsx';
import type { TimelinePrefs } from '../lib/timelineTools.ts';

export type TimelineDockTransportProps = ComponentProps<typeof TransportBar>;
export type TimelineDockRulerProps = ComponentProps<typeof TimelineRuler>;
export type TimelineDockTrackProps = ComponentProps<typeof ClipTrack>;

export interface TimelineDockProps {
  projectKey: string;
  prefs: TimelinePrefs;
  fps: number;
  updatePrefs: (update: (prefs: TimelinePrefs) => TimelinePrefs) => void;
  onZoomPreset: (mode: 'all' | 'clip' | 'precision') => void;
  height: number;
  mobilePercent: number;
  onMobilePercentChange: (percent: number) => void;
  onInteract: () => void;
  onHeightChange: (height: number) => void;
  onHeightReset?: () => void;
  transport: TimelineDockTransportProps;
  ruler: TimelineDockRulerProps;
  track: TimelineDockTrackProps;
  variant?: 'desktop' | 'mobile';
  onAddClip?: () => void;
}

type TimelineDockStyle = CSSProperties & { '--timeline-height': string; '--mobile-clip-height'?: string };

function TrimFrame({ url, time }: { url: string; time: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  useLayoutEffect(() => {
    const video = ref.current;
    if (!video) return;
    const sync = () => {
      if (video.seeking || video.readyState < 1) return;
      const target = Math.min(time, Math.max(0, video.duration - 0.01));
      if (Math.abs(video.currentTime - target) > 0.005) video.currentTime = target;
    };
    if (!video.readyState) video.addEventListener('loadedmetadata', sync, { once: true });
    else if (video.seeking) video.addEventListener('seeked', sync, { once: true });
    else sync();
    return () => {
      video.removeEventListener('loadedmetadata', sync);
      video.removeEventListener('seeked', sync);
    };
  }, [url, time]);
  return (
    <video ref={ref} muted playsInline preload="auto" src={url} aria-label="Fotograma del corte"
      className="absolute bottom-[calc(100%+3.5rem)] left-1/2 -translate-x-1/2 w-[42vw] max-h-[18dvh] aspect-video object-contain rounded-lg bg-black border border-signal pointer-events-none z-[65]" />
  );
}

export default function TimelineDock(props: TimelineDockProps) {
  const { height, onHeightChange, onHeightReset, transport, ruler, track, variant, onAddClip,
    mobilePercent, onMobilePercentChange } = props;
  const isMobile = variant === 'mobile';
  const surfaceRef = useRef<HTMLDivElement>(null);
  const preview = useMobileTimeline(surfaceRef, props);
  const [toolsOpen, setToolsOpen] = useState(false);
  const openTools = useCallback(() => {
    props.onInteract();
    setToolsOpen(true);
  }, [props.onInteract]);
  const closeTools = useCallback(() => setToolsOpen(false), []);
  const addMark = useCallback(() => toggleMark(props), [props]);
  const { min, max } = WORKSPACE_LAYOUT_LIMITS.mobileTimelinePercent;
  const normal = WORKSPACE_LAYOUT_DEFAULTS.mobileTimelinePercent;
  const dockRef = useRef<HTMLElement>(null);
  const { timelineZoom = 1, minimumZoom, onTimelineZoomChange } = transport;
  const zoomRef = useRef<number>(timelineZoom);
  const pendingScrollRef = useRef<number | null>(null);
  const { scrollContainer } = ruler;

  useLayoutEffect(() => {
    zoomRef.current = timelineZoom;
    if (!isMobile && scrollContainer && pendingScrollRef.current !== null) {
      scrollContainer.scrollLeft = pendingScrollRef.current;
      pendingScrollRef.current = null;
    }
  }, [timelineZoom, scrollContainer, isMobile]);

  useEffect(() => {
    const dock = dockRef.current;
    if (!dock || !scrollContainer || !onTimelineZoomChange) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.deltaY === 0) return;
      event.preventDefault();
      event.stopPropagation();
      const zoom = zoomRef.current;
      const nextZoom = getWheelZoom(zoom, event.deltaY, event.deltaMode, minimumZoom);
      if (nextZoom === zoom) return;
      if (!isMobile) {
        const rect = scrollContainer.getBoundingClientRect();
        const padding = parseFloat(getComputedStyle(scrollContainer).paddingLeft) || 0;
        const pointerX = Math.max(0, Math.min(scrollContainer.clientWidth, event.clientX - rect.left - scrollContainer.clientLeft) - padding);
        const scrollLeft = pendingScrollRef.current ?? scrollContainer.scrollLeft;
        pendingScrollRef.current = getZoomScrollLeft(scrollLeft, pointerX, zoom, nextZoom);
      }
      zoomRef.current = nextZoom;
      onTimelineZoomChange(nextZoom);
    };
    dock.addEventListener('wheel', handleWheel, { passive: false, capture: true });

    let initialDistance = 0;
    let initialZoom = 1;
    const distance = ([a, b]: TouchList) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const beginPinch = (event: TouchEvent) => {
      initialDistance = event.touches.length === 2 ? distance(event.touches) : 0;
      initialZoom = zoomRef.current;
    };
    const zoomAtMidpoint = (event: TouchEvent) => {
      if (event.touches.length !== 2 || initialDistance < 10) return;
      event.preventDefault();
      const zoom = zoomRef.current;
      const next = pinchZoom(initialZoom, distance(event.touches) / initialDistance, minimumZoom);
      if (Math.abs(next - zoom) < Math.min(0.02, zoom * 0.01)) return;
      const [a, b] = event.touches;
      const x = (a.clientX + b.clientX) / 2 - scrollContainer.getBoundingClientRect().left;
      pendingScrollRef.current = getZoomScrollLeft(pendingScrollRef.current ?? scrollContainer.scrollLeft, x, zoom, next);
      zoomRef.current = next;
      onTimelineZoomChange(next);
    };
    if (!isMobile) {
      dock.addEventListener('touchstart', beginPinch, { passive: true });
      dock.addEventListener('touchmove', zoomAtMidpoint, { passive: false });
      dock.addEventListener('touchend', beginPinch);
      dock.addEventListener('touchcancel', beginPinch);
    }
    return () => {
      dock.removeEventListener('wheel', handleWheel, true);
      dock.removeEventListener('touchstart', beginPinch);
      dock.removeEventListener('touchmove', zoomAtMidpoint);
      dock.removeEventListener('touchend', beginPinch);
      dock.removeEventListener('touchcancel', beginPinch);
    };
  }, [scrollContainer, onTimelineZoomChange, isMobile, minimumZoom]);

  const dockStyle: TimelineDockStyle = {
    '--timeline-height': isMobile
      ? `clamp(136px, ${mobilePercent}dvh, max(136px, 100% - 190px))` : `${height}px`,
    '--mobile-clip-height': isMobile ? `clamp(64px, ${mobilePercent * 0.36}dvh, 132px)` : undefined,
  };

  return (
    <section ref={dockRef} className={['relative flex flex-col border-t shrink-0 backdrop-blur-md h-[var(--timeline-height)]', isMobile ? 'bg-black border-white/10' : 'studio-timeline'].join(' ')} style={dockStyle} aria-label="Línea de tiempo">
      {isMobile && (
        <div className="flex items-center shrink-0 h-9 bg-editor-surface text-ink-muted select-none">
          <button type="button" className="font-mono text-xs text-ink h-full px-3 focus-ring" onClick={openTools} aria-label="Pistas y ritmo">Pistas ▾</button>
          <button type="button" className="h-full px-2 text-xs text-signal focus-ring" onClick={addMark} aria-label="Añadir o quitar marcador manual">+ Marca</button>
          <ResizeHandle
            orientation="horizontal" reverse mobilePercent value={mobilePercent}
            min={min} max={max} onChange={onMobilePercentChange}
            onReset={() => onMobilePercentChange(normal)}
            label="Altura de las pistas. Arrastra o toca dos veces para restablecer"
          />
          <button type="button" className="w-20 h-full font-semibold text-xs text-signal focus-ring"
            onClick={() => onMobilePercentChange(mobilePercent >= max ? min : mobilePercent < normal ? normal : max)}>
            {mobilePercent >= max ? 'Reducir' : 'Ampliar'}
          </button>
        </div>
      )}
      {!isMobile && (
        <div className="max-md:hidden">
          <ResizeHandle
            orientation="horizontal"
            value={height}
            min={180}
            max={420}
            onChange={onHeightChange}
            onReset={onHeightReset}
            label="Redimensionar línea de tiempo"
            reverse
          />
        </div>
      )}
      {!isMobile && <TransportBar {...transport} onTracks={openTools} onMarker={addMark} />}
      {toolsOpen && <TimelineTools key={props.projectKey} dock={props} close={closeTools} />}
      {isMobile && preview?.frame && <TrimFrame key={preview.frame.url} {...preview.frame} />}
      <div ref={surfaceRef} className={['relative flex flex-col flex-1 min-h-0', isMobile ? 'touch-none select-none' : ''].join(' ')}>
        <TimelineRuler {...ruler} variant={isMobile ? 'mobile' : 'desktop'} centerPlayhead={isMobile} />
        <div className={['flex-1 min-h-0 overflow-y-hidden', isMobile ? 'bg-black' : 'py-1'].join(' ')}>
          <ClipTrack {...track} mobile={isMobile} onAddClip={isMobile ? onAddClip : undefined} centerPlayhead={isMobile} />
        </div>
        {isMobile && preview && (
          <div className="absolute inset-0 pointer-events-none z-50 overflow-hidden">
            <div className="absolute inset-y-0 w-0.5 bg-signal" style={{ left: preview.marker }} />
            <div className="absolute left-1/2 -translate-x-1/2 top-0 rounded-md px-3 py-1.5 bg-editor-panel border border-signal text-signal text-xs font-mono whitespace-nowrap">
              {preview.label}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
