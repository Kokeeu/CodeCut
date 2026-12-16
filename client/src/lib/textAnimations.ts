function easeOutCubic(p: number): number {
  const clamped = Math.min(1, Math.max(0, p));
  return 1 - ((1 - clamped) ** 3);
}

export interface TextAnimationDef {
  label: string;
  isTypewriter?: boolean;
  isKaraoke?: boolean;
  getPreviewStyle?: (progress: number, tx?: number, ty?: number, text?: string, displayScale?: number) => Record<string, unknown>;
  getFfmpegEnable?: (animDur: number, s: number) => string;
  getFfmpegY?: (ty: number, animDur: number, s: number, scaleFactor?: number) => string;
  getFfmpegX?: (baseXExpr: string, animDur: number, s: number, scaleFactor?: number) => string;
  getFfmpegFontSize?: (size: number, animDur: number, s: number) => string;
}

const ANIMATIONS: Record<string, TextAnimationDef> = {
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
      const eased = easeOutCubic(progress);
      const offset = 80 * displayScale * (1 - eased);
      return { transform: `translateY(${offset}px)` };
    },
    getFfmpegY(ty, animDur, s, scaleFactor = 1) {
      const dist = Math.round(80 * scaleFactor);
      return `${ty}+${dist}*pow(1-min(1,max(0,(t-${s})/${animDur})),3)`;
    },
  },
  'slide-left': {
    label: 'Deslizar desde la derecha',
    getPreviewStyle(progress, _tx, _ty, _text, displayScale = 1) {
      const eased = easeOutCubic(progress);
      const offset = 120 * displayScale * (1 - eased);
      return { transform: `translateX(${offset}px)` };
    },
    getFfmpegX(baseXExpr, animDur, s, scaleFactor = 1) {
      const dist = Math.round(120 * scaleFactor);
      return `${baseXExpr}+${dist}*pow(1-min(1,max(0,(t-${s})/${animDur})),3)`;
    },
  },
  'slide-right': {
    label: 'Deslizar desde la izquierda',
    getPreviewStyle(progress, _tx, _ty, _text, displayScale = 1) {
      const eased = easeOutCubic(progress);
      const offset = -120 * displayScale * (1 - eased);
      return { transform: `translateX(${offset}px)` };
    },
    getFfmpegX(baseXExpr, animDur, s, scaleFactor = 1) {
      const dist = Math.round(120 * scaleFactor);
      return `${baseXExpr}-${dist}*pow(1-min(1,max(0,(t-${s})/${animDur})),3)`;
    },
  },
  'scale-in': {
    label: 'Escala suave',
    getPreviewStyle(progress) {
      const scale = 0.05 + 0.95 * easeOutCubic(progress);
      return { transform: `scale(${scale})` };
    },
    getFfmpegFontSize(size, animDur, s) {
      return `${size}*(0.05+0.95*(1-pow(1-min(1,max(0,(t-${s})/${animDur})),3)))`;
    },
  },
  'pop': {
    label: 'Pop elástico',
    getPreviewStyle(progress) {
      const p = Math.min(1, Math.max(0, progress));
      let scale;
      if (p < 0.55) {
        scale = 0.05 + (p / 0.55) * 1.11;
      } else if (p < 0.8) {
        scale = 1.16 - ((p - 0.55) / 0.25) * 0.2;
      } else {
        scale = 0.96 + ((p - 0.8) / 0.2) * 0.04;
      }
      return { transform: `scale(${scale})` };
    },
    getFfmpegFontSize(size, animDur, s) {
      return `${size}*if(lt(t-${s},${animDur}*0.55),0.05+((t-${s})/(${animDur}*0.55))*1.11,if(lt(t-${s},${animDur}*0.8),1.16-((t-${s}-${animDur}*0.55)/(${animDur}*0.25))*0.2,min(1,0.96+((t-${s}-${animDur}*0.8)/(${animDur}*0.2))*0.04)))`;
    },
  },
  'zoom-out': {
    label: 'Impacto (zoom-out)',
    getPreviewStyle(progress) {
      const p = Math.min(1, Math.max(0, progress));
      const scale = 1 + 0.38 * ((1 - p) ** 3);
      return {
        transform: `scale(${scale})`,
        opacity: Math.min(1, p * 2.5),
      };
    },
    getFfmpegFontSize(size, animDur, s) {
      return `${size}*(1+0.38*pow(1-min(1,max(0,(t-${s})/${animDur})),3))`;
    },
    getFfmpegEnable(animDur, s) {
      return `min(1,max(0,(t-${s})/(${animDur}*0.4)))`;
    },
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
  'typewriter': {
    label: 'Máquina de escribir',
    getPreviewStyle(progress, tx, ty, text) {
      const len = (text || '').length;
      const visibleChars = Math.floor(Math.min(1, Math.max(0, progress)) * len);
      return { _visibleText: (text || '').slice(0, visibleChars) };
    },
    isTypewriter: true,
  },
  'karaoke': {
    label: 'Karaoke',
    isKaraoke: true,
    getPreviewStyle(progress, tx, ty, text) {
      return { _karaokeHighlight: getKaraokeHighlight(text || '', progress) };
    },
  },
};

export interface OutAnimationOption {
  value: string;
  label: string;
}

export const OUT_ANIMATION_TYPES: OutAnimationOption[] = [
  { value: 'fade-out', label: 'Fundido de salida' },
  { value: 'slide-down', label: 'Deslizar hacia abajo' },
  { value: 'scale-out', label: 'Escala de salida' },
];

export interface OutAnimation {
  type?: string;
  duration?: unknown;
}

export function getPreviewOutAnimationStyle(
  outAnimation: OutAnimation | null | undefined,
  remainingSec: number,
  displayScale = 1,
): Record<string, unknown> {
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
  if (outAnimation.type === 'scale-out') {
    return {
      opacityMultiplier: 1 - progress,
      transform: `scale(${1 - 0.22 * progress})`,
    };
  }
  return {};
}

export interface KaraokeTokens {
  parts: string[];
  wordIndexes: number[];
}

export function getKaraokeTokens(text: string): KaraokeTokens {
  const parts = String(text || '').match(/\S+|\s+/g) || [];
  const wordIndexes: number[] = [];
  parts.forEach((part, i) => {
    if (/\S/.test(part)) wordIndexes.push(i);
  });
  return { parts, wordIndexes };
}

export function getKaraokeActiveWordIndex(text: string, progress: number): number {
  const { wordIndexes } = getKaraokeTokens(text);
  if (wordIndexes.length === 0) return -1;
  const p = Math.min(1, Math.max(0, Number(progress) || 0));
  if (p <= 0) return -1;
  return Math.min(wordIndexes.length - 1, Math.floor(p * wordIndexes.length));
}

export function getKaraokeHighlight(text: string, progress: number): string {
  const { parts, wordIndexes } = getKaraokeTokens(text);
  if (wordIndexes.length === 0) return '';
  const p = Math.min(1, Math.max(0, Number(progress) || 0));
  if (p <= 0) return '';
  const n = wordIndexes.length;
  const count = Math.max(1, Math.min(n, Math.floor(p * n) + 1));
  const lastPart = wordIndexes[count - 1];
  return parts.slice(0, lastPart + 1).join('');
}

export interface KaraokeSegment {
  text: string;
  startTime: number;
  endTime: number;
}

export function getKaraokeSegments(
  text: string,
  startTime: number,
  animDuration: number,
  totalDuration: number,
): KaraokeSegment[] {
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

export function getAnimation(type: string | undefined): TextAnimationDef {
  return ANIMATIONS[type as string] || ANIMATIONS['fade-in'];
}

export function getAnimationTypes(): { value: string; label: string }[] {
  return Object.entries(ANIMATIONS).map(([value, def]) => ({
    value,
    label: def.label,
  }));
}

export function getPreviewAnimationStyle(
  type: string | undefined,
  progress: number,
  tx?: number,
  ty?: number,
  text?: string,
  displayScale = 1,
): Record<string, unknown> {
  const anim = getAnimation(type);
  if (!anim.getPreviewStyle) return {};
  return anim.getPreviewStyle(progress, tx, ty, text, displayScale) || {};
}
