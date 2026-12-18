import type { ProjectClip } from './projectDocument.ts';
import type { TimelinePrefs } from './timelineTools.ts';
import { getClipStarts, type TransitionSpec } from './transitions.ts';

export type LayerKind = 'text' | 'image';

export interface TimelineLayer {
  clipId: string;
  clipIndex: number;
  id: string;
  label: string;
  kind: LayerKind;
  row: number;
  start: number;
  duration: number;
}

export function getTimelineLayers(clips: ProjectClip[], transitions: TransitionSpec[], modes: TimelinePrefs['modes']) {
  const starts = getClipStarts(clips, transitions);
  const layers: TimelineLayer[] = [];
  let rows = 0;
  for (const kind of ['text', 'image'] as const) {
    if (modes[kind] !== 'open') continue;
    const rowEnds: number[] = [];
    clips.forEach((clip, clipIndex) => {
      const speed = clip.speed || 1;
      const span = Math.max(0, (clip.sourceEnd ?? 0) - (clip.sourceStart ?? 0));
      const items = kind === 'text' ? clip.texts : clip.imageLayers;
      for (const item of items ?? []) {
        if (item.hidden) continue;
        const offset = Math.max(0, item.startOffset ?? 0);
        const duration = (Math.min(span, item.endOffset ?? span) - offset) / speed;
        if (duration <= 0) continue;
        const start = starts[clipIndex] + offset / speed;
        const available = rowEnds.findIndex((end) => end <= start + 0.0001);
        const row = available < 0 ? rowEnds.length : available;
        rowEnds[row] = start + duration;
        const label = kind === 'text'
          ? ('text' in item && item.text?.trim()) || 'Texto'
          : String(item.name || 'Imagen');
        layers.push({ clipId: clip.id, clipIndex, id: item.id, kind, label, start, duration, row: rows + row });
      }
    });
    rows += rowEnds.length;
  }
  return { rows, layers };
}

export type TrimEdge = 'start' | 'end';

export function getTrimRange(
  edge: TrimEdge, delta: number, start: number, end: number, limit: number, minDuration: number,
) {
  const minimum = Math.min(end - start, minDuration);
  return {
    start: edge === 'start' ? Math.max(0, Math.min(end - minimum, start + delta)) : start,
    end: edge === 'end' ? Math.min(Math.max(end, limit), Math.max(start + minimum, end + delta)) : end,
  };
}
