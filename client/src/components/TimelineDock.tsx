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
import { getWheelZoom, getZoomScrollLeft } from '../lib/timelineScale.ts';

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
}

type TimelineDockStyle = CSSProperties & { '--timeline-height'?: string };

export default function TimelineDock({
  height,
  onHeightChange,
  onHeightReset,
  transport,
  ruler,
  track,
}: TimelineDockProps) {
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
      const pointerX = Math.max(0, Math.min(scrollContainer.clientWidth, event.clientX - rect.left - scrollContainer.clientLeft) - padding);
      const scrollLeft = pendingScrollRef.current ?? scrollContainer.scrollLeft;
      pendingScrollRef.current = getZoomScrollLeft(scrollLeft, pointerX, zoom, nextZoom);
      zoomRef.current = nextZoom;
      onTimelineZoomChange(nextZoom);
    };
    dock.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    return () => {
      dock.removeEventListener('wheel', handleWheel, true);
    };
  }, [scrollContainer, onTimelineZoomChange]);

  const dockStyle: TimelineDockStyle = { '--timeline-height': `${height}px` };

  return (
    <section ref={dockRef} className="relative flex flex-col studio-timeline border-t shrink-0 backdrop-blur-md h-[var(--timeline-height)] max-md:h-44" style={dockStyle} aria-label="Línea de tiempo">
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
      <TransportBar {...transport} />
      <TimelineRuler {...ruler} />
      <div className="flex-1 min-h-0 overflow-y-hidden py-1">
        <ClipTrack {...track} />
      </div>
    </section>
  );
}
