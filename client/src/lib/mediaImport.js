import { extractWaveform } from './waveform.js';

export const MAX_MEDIA_FILES = 10;
export const MAX_MEDIA_FILE_MB = 1024;
export const MAX_MEDIA_FILE_BYTES = MAX_MEDIA_FILE_MB * 1024 * 1024;
export const PERSISTENT_MEDIA_MAX_BYTES = 200 * 1024 * 1024;

export function isVideoFile(file) {
  if (file?.type?.startsWith('video/')) return true;
  return (!file?.type || file.type === 'application/octet-stream')
    && /\.(mp4|mov|webm|mkv|m4v|avi|mpg|mpeg|ogv|3gp|mts|m2ts)$/i.test(file?.name || '');
}

export function validateMediaFile(file) {
  if (!file) return 'No se seleccionó ningún archivo.';
  if (!isVideoFile(file)) return `"${file.name}" no es un video.`;
  if (file.size > MAX_MEDIA_FILE_BYTES) {
    const sizeMb = file.size / (1024 * 1024);
    return `"${file.name}" es demasiado grande (${sizeMb.toFixed(0)} MB). Máximo: ${MAX_MEDIA_FILE_MB} MB.`;
  }
  return null;
}

export function extractMediaMetadata(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    let done = false;
    const finish = async (duration, thumbnail) => {
      if (done) return;
      done = true;
      clearTimeout(timer);

      let waveform = null;
      if (file.size <= PERSISTENT_MEDIA_MAX_BYTES) {
        try {
          waveform = await extractWaveform(url, 200);
        } catch (_) {}
      }

      video.removeAttribute('src');
      video.load();
      resolve({ file, url, duration, thumbnail, waveform, filmstrip: null });
    };

    const timer = setTimeout(() => finish(0, null), 6000);

    const captureFrame = (duration) => {
      try {
        const canvas = document.createElement('canvas');
        const w = 240;
        const h = video.videoWidth > 0 ? Math.round((video.videoHeight / video.videoWidth) * w) : 135;
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(video, 0, 0, w, h);
        finish(duration, canvas.toDataURL('image/jpeg', 0.72));
      } catch (_) {
        finish(duration, null);
      }
    };

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const t = Math.min(1, duration > 0 ? duration * 0.25 : 0);
      if (t > 0.01) {
        try {
          video.onseeked = () => captureFrame(duration);
          video.currentTime = t;
        } catch (_) {
          finish(duration, null);
        }
      } else {
        captureFrame(duration);
      }
    };
    video.onerror = () => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      if (!done) {
        done = true;
        resolve(null);
      }
    };
  });
}
