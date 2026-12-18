import { memo, useMemo } from 'react';
import { getTimelineLayers } from '../lib/mobileTimeline.ts';
import type { ClipTrackProps } from './ClipTrack.tsx';

type Props = Pick<ClipTrackProps, 'prefs' | 'clips' | 'transitions' | 'activeClipId' | 'selectedTextId' | 'selectedImageId'
  | 'onSelectText' | 'onSelectImage' | 'onUpdateTextRange' | 'onUpdateImageRange'> & {
  pxPerSecond: number;
  first: number;
  last: number;
};

export default memo(function MobileLayerTracks({
  prefs, clips, transitions, activeClipId, selectedTextId, selectedImageId,
  onSelectText, onSelectImage, onUpdateTextRange, onUpdateImageRange, pxPerSecond, first, last,
}: Props) {
  const { layers, rows } = useMemo(() => getTimelineLayers(clips, transitions, prefs.modes), [clips, transitions, prefs.modes]);
  if (!rows) return null;

  return (
    <div className="relative shrink-0" style={{ height: rows * 38 }} role="group" aria-label="Pistas de texto e imagen">
      {layers.map(({ clipIndex, clipId, kind, id, label, start, duration, row }) => {
        if (clipIndex < first || clipIndex >= last) return null;
        const text = kind === 'text';
        const select = text ? onSelectText : onSelectImage;
        const selected = clipId === activeClipId && id === (text ? selectedTextId : selectedImageId);
        const width = duration * pxPerSecond;
        const locked = prefs.locked.includes(kind);
        const canTrim = !locked && selected && width >= 68 && (text ? onUpdateTextRange : onUpdateImageRange);
        return (
          <button
            key={clipId + ':' + kind + ':' + id}
            type="button"
            aria-label={(text ? 'Texto ' : 'Imagen ') + label}
            aria-pressed={selected}
            aria-disabled={locked}
            data-layer-kind={kind}
            data-layer-id={id}
            data-owner={clipId}
            className={[
              'absolute h-[34px] text-left rounded-md overflow-clip focus-ring ring-1 ring-inset',
              selected ? 'bg-accent text-white ring-white' : text
                ? 'bg-signal/15 text-signal ring-signal/30' : 'bg-emerald-400/10 text-emerald-200 ring-emerald-400/30',
            ].join(' ')}
            style={{ top: row * 38 + 4, left: start * pxPerSecond, width }}
            onClick={() => { if (!locked) select?.(clipId, id); }}
          >
            <span className={['sticky left-1 inline-flex items-center gap-1.5 max-w-full text-xs', canTrim ? 'px-5' : 'px-2'].join(' ')}>
              <span className="font-mono text-[10px] font-bold">{locked ? '[×]' : text ? '[T]' : '[▧]'}</span>
              <span className="truncate">{label}</span>
            </span>
            {canTrim && <>
              <span className="timeline-grip left-0" data-trim="start" />
              <span className="timeline-grip right-0" data-trim="end" />
            </>}
          </button>
        );
      })}
    </div>
  );
});
