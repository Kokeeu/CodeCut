export function sliceWaveformPeaks(waveform, sourceStart, sourceEnd, fileDuration, maxBars = 120) {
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
  const resampled = [];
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

let waveformQueue = Promise.resolve();

export function extractWaveform(fileUrl, numPeaks = 200) {
  const task = waveformQueue.then(() => extractWaveformMainThread(fileUrl, numPeaks));
  waveformQueue = task.then(() => undefined, () => undefined);
  return task;
}

async function extractWaveformMainThread(fileUrl, numPeaks) {
  let audioContext = null;
  try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const response = await fetch(fileUrl);
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);

    const channelData = audioBuffer.getChannelData(0);
    const samplesPerPeak = Math.max(1, Math.floor(channelData.length / numPeaks));
    const peaks = [];

    for (let i = 0; i < numPeaks; i++) {
      const start = i * samplesPerPeak;
      const end = Math.min(start + samplesPerPeak, channelData.length);
      let max = 0;

      for (let j = start; j < end; j++) {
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
      } catch (_) { /* ignore */ }
    }
  }
}
