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

type WindowWithWebkitAudio = Window & {
  webkitAudioContext?: typeof AudioContext;
};

let waveformQueue: Promise<void> = Promise.resolve();

export function extractWaveform(fileUrl: string, numPeaks = 200): Promise<number[] | null> {
  const task = waveformQueue.then(() => extractWaveformMainThread(fileUrl, numPeaks));
  waveformQueue = task.then(() => undefined, () => undefined);
  return task;
}

async function extractWaveformMainThread(fileUrl: string, numPeaks: number): Promise<number[] | null> {
  let audioContext: AudioContext | null = null;
  try {
    const AudioCtx = window.AudioContext || (window as WindowWithWebkitAudio).webkitAudioContext;
    if (!AudioCtx) return null;
    audioContext = new AudioCtx();
    const response = await fetch(fileUrl);
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);

    const channelData = audioBuffer.getChannelData(0);
    const samplesPerPeak = Math.max(1, Math.floor(channelData.length / numPeaks));
    const peaks: number[] = [];

    for (let i = 0; i < numPeaks; i += 1) {
      const start = i * samplesPerPeak;
      const end = Math.min(start + samplesPerPeak, channelData.length);
      let max = 0;

      for (let j = start; j < end; j += 1) {
        const abs = Math.abs(channelData[j]);
        if (abs > max) max = abs;
      }

      peaks.push(max);
    }

    return peaks;
  } catch (err) {
    console.warn('No se pudo generar la forma de onda:', err);
    return null;
  } finally {
    if (audioContext) {
      try {
        await audioContext.close();
      } catch {
        // ignore
      }
    }
  }
}
