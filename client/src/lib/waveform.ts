export function audioWaveform(
  peaks: number[] | null, fileDuration: number, start: number, end: number,
  audible: number, bars: number,
): number[] {
  if (!peaks?.length || !(fileDuration > 0 && end > start && audible > 0)) return [];
  const fragment = sliceWaveformPeaks(peaks, start, Math.min(end, start + audible), fileDuration, bars);
  const cycles = audible / (end - start);
  if (cycles <= 1) return fragment;
  return Array.from({ length: bars }, (_, i) => {
    const from = Math.floor(i / bars * cycles * fragment.length);
    const to = Math.ceil((i + 1) / bars * cycles * fragment.length);
    let peak = 0;
    for (let j = from; j < Math.min(to, from + fragment.length); j++) {
      peak = Math.max(peak, fragment[j % fragment.length]);
    }
    return peak;
  });
}

export function sliceWaveformPeaks(
  waveform: number[] | null | undefined,
  sourceStart: number,
  sourceEnd: number,
  fileDuration: number,
  maxBars = 120,
): number[] {
  if (!Array.isArray(waveform) || waveform.length === 0) return [];
  const total = Number(fileDuration) || 0;
  let sliced = waveform;
  if (total > 0 && Number.isFinite(sourceStart) && Number.isFinite(sourceEnd) && sourceEnd > sourceStart) {
    const startRatio = Math.max(0, Math.min(1, sourceStart / total));
    const endRatio = Math.max(startRatio, Math.min(1, sourceEnd / total));
    const startIdx = Math.floor(startRatio * waveform.length);
    const endIdx = Math.max(startIdx + 1, Math.ceil(endRatio * waveform.length));
    sliced = waveform.slice(startIdx, endIdx);
  }
  const target = Math.max(8, Math.min(maxBars, sliced.length));
  if (sliced.length <= target) return sliced;
  const bucketSize = sliced.length / target;
  const resampled: number[] = [];
  for (let i = 0; i < target; i += 1) {
    const from = Math.floor(i * bucketSize);
    const to = Math.max(from + 1, Math.floor((i + 1) * bucketSize));
    let peak = 0;
    for (let j = from; j < to && j < sliced.length; j += 1) {
      if (sliced[j] > peak) peak = sliced[j];
    }
    resampled.push(peak);
  }
  return resampled;
}
