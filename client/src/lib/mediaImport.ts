export const MAX_MEDIA_FILES = 50;
export const ANDROID_SAF_BUDGET_BYTES = 2 * 1024 * 1024 * 1024;
export const ANDROID_SAF_SOFT_WARN_BYTES = Math.round(1.5 * 1024 * 1024 * 1024);

export interface MediaUrlProbeResult {
  duration: number;
  thumbnail: string | null;
  failed: boolean;
}

const AUDIO_NAME_RE = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i;

export function isAudioFileName(name: string | null | undefined): boolean {
  return Boolean(name && AUDIO_NAME_RE.test(name));
}

export function probeMediaUrl(
  url: string | null | undefined,
  mediaType: 'video' | 'audio' = 'video',
): Promise<MediaUrlProbeResult> {
  return new Promise((resolve) => {
    if (!url) {
      resolve({ duration: 0, thumbnail: null, failed: true });
      return;
    }
    if (mediaType === 'audio') {
      const audio = document.createElement('audio');
      audio.preload = 'metadata';
      if (!url.startsWith('blob:')) audio.crossOrigin = 'anonymous';
      audio.src = url;
      let done = false;
      const finish = (duration: number, failed = false) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        audio.removeAttribute('src');
        audio.load();
        resolve({ duration, thumbnail: null, failed });
      };
      const timer = setTimeout(() => finish(0), 6000);
      audio.onloadedmetadata = () => {
        const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
        finish(duration);
      };
      audio.onerror = () => finish(0, true);
      return;
    }
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    if (!url.startsWith('blob:')) video.crossOrigin = 'anonymous';
    video.src = url;

    let done = false;
    const finish = (duration: number, thumbnail: string | null, failed = false) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      resolve({ duration, thumbnail, failed });
    };

    const timer = setTimeout(() => finish(0, null), 6000);

    const captureFrame = (duration: number) => {
      try {
        const canvas = document.createElement('canvas');
        const w = 240;
        const h = video.videoWidth > 0 ? Math.round((video.videoHeight / video.videoWidth) * w) : 135;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(duration, null);
          return;
        }
        ctx.drawImage(video, 0, 0, w, h);
        finish(duration, canvas.toDataURL('image/jpeg', 0.72));
      } catch {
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
        } catch {
          finish(duration, null);
        }
      } else {
        captureFrame(duration);
      }
    };
    video.onerror = () => finish(0, null, true);
  });
}
