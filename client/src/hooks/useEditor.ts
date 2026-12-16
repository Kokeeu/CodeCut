import { useMemo } from 'react';
import {
  getTotalDuration,
  getClipStarts,
  getSnapPoints,
  globalTimeFromClipOffset,
  type ClipTiming,
  type TransitionSpec,
} from '../lib/transitions.ts';

export interface EditorTimelineMetrics {
  totalDuration: number;
  cumulativeStarts: number[];
  snapPoints: number[];
  currentGlobalTime: (activeClipId: string | null | undefined, sourceOffset?: number) => number;
}

export default function useEditor(
  clips: ClipTiming[],
  transitions: TransitionSpec[],
): EditorTimelineMetrics {
  const totalDuration = useMemo(
    () => getTotalDuration(clips, transitions),
    [clips, transitions]
  );

  const cumulativeStarts = useMemo(
    () => getClipStarts(clips, transitions),
    [clips, transitions]
  );

  const snapPoints = useMemo(
    () => getSnapPoints(clips, transitions),
    [clips, transitions]
  );

  const currentGlobalTime = useMemo(() => {
    return (activeClipId: string | null | undefined, sourceOffset = 0): number =>
      globalTimeFromClipOffset(clips, transitions, activeClipId ?? undefined, sourceOffset);
  }, [clips, transitions]);

  return { totalDuration, cumulativeStarts, snapPoints, currentGlobalTime };
}
