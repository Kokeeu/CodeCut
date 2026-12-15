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

export function probeMediaUrl(url) {
  return new Promise((resolve) => {
    if (!url) {
      resolve({ duration: 0, thumbnail: null, failed: true });
      return;
    }
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    if (!url.startsWith('blob:')) video.crossOrigin = 'anonymous';
    video.src = url;

    let done = false;
    const finish = (duration, thumbnail, failed = false) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      resolve({ duration, thumbnail, failed });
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
    video.onerror = () => finish(0, null, true);
  });
}

export async function extractMediaMetadata(file) {
  const url = URL.createObjectURL(file);
  const probed = await probeMediaUrl(url);
  if (probed.failed) {
    URL.revokeObjectURL(url);
    return null;
  }
  return {
    file,
    url,
    duration: probed.duration,
    thumbnail: probed.thumbnail,
    waveform: null,
    filmstrip: null,
  };
}
