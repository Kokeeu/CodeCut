const ANIMATIONS = {
  'fade-in': {
    label: 'Fundido de entrada',
    getPreviewStyle(progress) {
      return { opacity: Math.min(1, Math.max(0, progress)) };
    },
    getFfmpegEnable(animDur, s) {
      return `if(lt(t-${s},${animDur}),max(0,(t-${s})/${animDur}),1)`;
    },
  },
  'slide-up': {
    label: 'Deslizar hacia arriba',
    getPreviewStyle(progress, _tx, _ty, _text, displayScale = 1) {
      const offset = 80 * displayScale * (1 - Math.min(1, Math.max(0, progress)));
      return { transform: `translateY(${offset}px)` };
    },
    getFfmpegY(ty, animDur, s, scaleFactor = 1) {
      const dist = Math.round(80 * scaleFactor);
      return `${ty}+${dist}*(1-min(1,max(0,(t-${s})/${animDur})))`;
    },
  },
  'slide-left': {
    label: 'Deslizar desde la derecha',
    getPreviewStyle(progress, _tx, _ty, _text, displayScale = 1) {
      const offset = 120 * displayScale * (1 - Math.min(1, Math.max(0, progress)));
      return { transform: `translateX(${offset}px)` };
    },
    getFfmpegX(baseXExpr, animDur, s, scaleFactor = 1) {
      const dist = Math.round(120 * scaleFactor);
      return `${baseXExpr}+${dist}*(1-min(1,max(0,(t-${s})/${animDur})))`;
    },
  },
  'typewriter': {
    label: 'Máquina de escribir',
    getPreviewStyle(progress, tx, ty, text) {
      const len = (text || '').length;
      const visibleChars = Math.floor(Math.min(1, Math.max(0, progress)) * len);
      return { _visibleText: (text || '').slice(0, visibleChars) };
    },
    isTypewriter: true,
  },
  'bounce': {
    label: 'Rebote',
    getPreviewStyle(progress) {
      const p = Math.min(1, Math.max(0, progress));
      let scale;
      if (p < 0.6) {
        scale = (p / 0.6) * 1.2;
      } else if (p < 0.8) {
        scale = 1.2 - ((p - 0.6) / 0.2) * 0.2;
      } else {
        scale = 1;
      }
      return { transform: `scale(${scale})` };
    },
    getFfmpegFontSize(size, animDur, s) {
      return `${size}*if(lt(t-${s},${animDur}*0.6),max(0.01,((t-${s})/(${animDur}*0.6))*1.2),if(lt(t-${s},${animDur}*0.8),1.2-((t-${s}-${animDur}*0.6)/(${animDur}*0.2))*0.2,1))`;
    },
  },
  'scale-in': {
    label: 'Escala de entrada',
    getPreviewStyle(progress) {
      return { transform: `scale(${Math.min(1, Math.max(0, progress))})` };
    },
    getFfmpegFontSize(size, animDur, s) {
      return `${size}*max(0.01,min(1,(t-${s})/${animDur}))`;
    },
  },
  'karaoke': {
    label: 'Karaoke',
    isKaraoke: true,
    getPreviewStyle(progress, tx, ty, text) {
      return { _karaokeHighlight: getKaraokeHighlight(text || '', progress) };
    },
  },
};

export const OUT_ANIMATION_TYPES = [
  { value: 'fade-out', label: 'Fundido de salida' },
  { value: 'slide-down', label: 'Deslizar hacia abajo' },
];

export function getPreviewOutAnimationStyle(outAnimation, remainingSec, displayScale = 1) {
  if (!outAnimation || !outAnimation.type) return {};
  const dur = Math.max(0.05, Number(outAnimation.duration) || 0.35);
  if (remainingSec >= dur) return {};
  const progress = 1 - Math.max(0, Math.min(1, remainingSec / dur));
  if (outAnimation.type === 'fade-out') {
    return { opacityMultiplier: 1 - progress };
  }
  if (outAnimation.type === 'slide-down') {
    return {
      opacityMultiplier: 1 - progress,
      transform: `translateY(${80 * displayScale * progress}px)`,
    };
  }
  return {};
}

export function getKaraokeTokens(text) {
  const parts = String(text || '').match(/\S+|\s+/g) || [];
  const wordIndexes = [];
  parts.forEach((part, i) => {
    if (/\S/.test(part)) wordIndexes.push(i);
  });
  return { parts, wordIndexes };
}

export function getKaraokeHighlight(text, progress) {
  const { parts, wordIndexes } = getKaraokeTokens(text);
  if (wordIndexes.length === 0) return '';
  const p = Math.min(1, Math.max(0, Number(progress) || 0));
  if (p <= 0) return '';
  const n = wordIndexes.length;
  const count = Math.max(1, Math.min(n, Math.floor(p * n) + 1));
  const lastPart = wordIndexes[count - 1];
  return parts.slice(0, lastPart + 1).join('');
}

export function getKaraokeSegments(text, startTime, animDuration, totalDuration) {
  const { parts, wordIndexes } = getKaraokeTokens(text);
  if (wordIndexes.length === 0) return [];
  const n = wordIndexes.length;
  const total = Math.max(0.01, Number(totalDuration) || Number(animDuration) || 0.5);
  const safeAnim = Math.max(0.01, Math.min(Number(animDuration) || 0.5, total));
  const wordDur = safeAnim / n;
  const finalEnd = startTime + total;
  return wordIndexes.map((partIndex, k) => ({
    text: parts.slice(0, partIndex + 1).join(''),
    startTime: startTime + k * wordDur,
    endTime: k === n - 1 ? finalEnd : Math.min(finalEnd, startTime + (k + 1) * wordDur),
  }));
}

export function getAnimation(type) {
  return ANIMATIONS[type] || ANIMATIONS['fade-in'];
}

export function getAnimationTypes() {
  return Object.entries(ANIMATIONS).map(([value, def]) => ({
    value,
    label: def.label,
  }));
}

export function getPreviewAnimationStyle(type, progress, tx, ty, text, displayScale = 1) {
  const anim = getAnimation(type);
  if (!anim.getPreviewStyle) return {};
  return anim.getPreviewStyle(progress, tx, ty, text, displayScale) || {};
}
