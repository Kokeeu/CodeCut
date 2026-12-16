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
