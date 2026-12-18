import {
  useEffect,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type CSSProperties,
} from 'react';
import ResizeHandle from './ResizeHandle.tsx';
import TransportBar from './TransportBar.tsx';
import TimelineRuler from './TimelineRuler.tsx';
import ClipTrack from './ClipTrack.tsx';
import { clampZoom, getWheelZoom, getZoomScrollLeft } from '../lib/timelineScale.ts';

export type TimelineDockTransportProps = ComponentProps<typeof TransportBar>;
export type TimelineDockRulerProps = ComponentProps<typeof TimelineRuler>;
export type TimelineDockTrackProps = ComponentProps<typeof ClipTrack>;

export interface TimelineDockProps {
  height: number;
  onHeightChange: (height: number) => void;
  onHeightReset?: () => void;
  transport: TimelineDockTransportProps;
  ruler: TimelineDockRulerProps;
  track: TimelineDockTrackProps;
  variant?: 'desktop' | 'mobile';
  onAddClip?: () => void;
}

type TimelineDockStyle = CSSProperties & { '--timeline-height'?: string };

export default function TimelineDock({
  height,
  onHeightChange,
  onHeightReset,
  transport,
  ruler,
  track,
  variant = 'desktop',
  onAddClip,
}: TimelineDockProps) {
  const isMobile = variant === 'mobile';
  const dockRef = useRef<HTMLElement>(null);
  const { timelineZoom = 1, onTimelineZoomChange } = transport;
  const zoomRef = useRef<number>(timelineZoom);
  const pendingScrollRef = useRef<number | null>(null);
  const { scrollContainer } = ruler;

  useLayoutEffect(() => {
    zoomRef.current = timelineZoom;
    if (scrollContainer && pendingScrollRef.current !== null) {
      scrollContainer.scrollLeft = pendingScrollRef.current;
      pendingScrollRef.current = null;
    }
  }, [timelineZoom, scrollContainer]);

  useEffect(() => {
    const dock = dockRef.current;
    if (!dock || !scrollContainer || !onTimelineZoomChange) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.deltaY === 0) return;
      event.preventDefault();
      event.stopPropagation();
      const zoom = zoomRef.current;
      const nextZoom = getWheelZoom(zoom, event.deltaY, event.deltaMode);
      if (nextZoom === zoom) return;
      const rect = scrollContainer.getBoundingClientRect();
      const padding = parseFloat(getComputedStyle(scrollContainer).paddingLeft) || 0;
      const rawPointerX = Math.max(0, Math.min(scrollContainer.clientWidth, event.clientX - rect.left - scrollContainer.clientLeft) - padding);
      const pointerX = isMobile ? scrollContainer.clientWidth / 2 : rawPointerX;
      const scrollLeft = pendingScrollRef.current ?? scrollContainer.scrollLeft;
      pendingScrollRef.current = getZoomScrollLeft(scrollLeft, pointerX, zoom, nextZoom);
      zoomRef.current = nextZoom;
      onTimelineZoomChange(nextZoom);
    };
    dock.addEventListener('wheel', handleWheel, { passive: false, capture: true });

    let pinchStartDist = 0;
    let pinchStartZoom = zoomRef.current;

    const touchDistance = (touches: TouchList): number => {
      const dx = touches[0].clientX - touches[1].clientX;
      const dy = touches[0].clientY - touches[1].clientY;
      return Math.hypot(dx, dy);
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) {
        pinchStartDist = 0;
        return;
      }
      pinchStartDist = touchDistance(event.touches);
      pinchStartZoom = zoomRef.current;
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (event.touches.length !== 2 || pinchStartDist <= 10) return;
      event.preventDefault();
      const dist = touchDistance(event.touches);
      const nextZoom = clampZoom(pinchStartZoom * (dist / pinchStartDist));
      const zoom = zoomRef.current;
      if (Math.abs(nextZoom - zoom) < 0.02) return;
      const midX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
      const rect = scrollContainer.getBoundingClientRect();
      const padding = parseFloat(getComputedStyle(scrollContainer).paddingLeft) || 0;
      const rawPointerX = Math.max(0, Math.min(scrollContainer.clientWidth, midX - rect.left - scrollContainer.clientLeft) - padding);
      const pointerX = isMobile ? scrollContainer.clientWidth / 2 : rawPointerX;
      const scrollLeft = pendingScrollRef.current ?? scrollContainer.scrollLeft;
      pendingScrollRef.current = getZoomScrollLeft(scrollLeft, pointerX, zoom, nextZoom);
      zoomRef.current = nextZoom;
      onTimelineZoomChange(nextZoom);
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) pinchStartDist = 0;
    };

    dock.addEventListener('touchstart', handleTouchStart, { passive: true });
    dock.addEventListener('touchmove', handleTouchMove, { passive: false });
    dock.addEventListener('touchend', handleTouchEnd, { passive: true });
    dock.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    return () => {
      dock.removeEventListener('wheel', handleWheel, true);
      dock.removeEventListener('touchstart', handleTouchStart);
      dock.removeEventListener('touchmove', handleTouchMove);
      dock.removeEventListener('touchend', handleTouchEnd);
      dock.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [scrollContainer, onTimelineZoomChange, isMobile]);

  const dockStyle: TimelineDockStyle = { '--timeline-height': `${height}px` };

  return (
    <section ref={dockRef} className={['relative flex flex-col border-t shrink-0 backdrop-blur-md h-[var(--timeline-height)] max-md:h-44', isMobile ? 'bg-black border-white/10' : 'studio-timeline'].join(' ')} style={dockStyle} aria-label="Línea de tiempo">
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
      {!isMobile && <TransportBar {...transport} />}
      <TimelineRuler {...ruler} variant={isMobile ? 'mobile' : 'desktop'} centerPlayhead={isMobile} />
      <div className={['flex-1 min-h-0 overflow-y-hidden py-1', isMobile ? 'bg-black' : ''].join(' ')}>
        <ClipTrack {...track} mobile={isMobile} onAddClip={isMobile ? onAddClip : undefined} centerPlayhead={isMobile} onSeekCenter={ruler.onSeek} />
      </div>
    </section>
  );
}
