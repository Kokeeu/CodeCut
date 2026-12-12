const ANIMATIONS = {
  'fade-in': {
    getFfmpegEnable(animDur, s) {
      return `if(lt(t-${s},${animDur}),max(0,(t-${s})/${animDur}),1)`;
    },
  },
  'slide-up': {
    getFfmpegY(ty, animDur, s, scaleFactor = 1) {
      const dist = Math.round(80 * scaleFactor);
      return `${ty}+${dist}*pow(1-min(1,max(0,(t-${s})/${animDur})),3)`;
    },
  },
  'slide-left': {
    getFfmpegX(baseXExpr, animDur, s, scaleFactor = 1) {
      const dist = Math.round(120 * scaleFactor);
      return `${baseXExpr}+${dist}*pow(1-min(1,max(0,(t-${s})/${animDur})),3)`;
    },
  },
  'slide-right': {
    getFfmpegX(baseXExpr, animDur, s, scaleFactor = 1) {
      const dist = Math.round(120 * scaleFactor);
      return `${baseXExpr}-${dist}*pow(1-min(1,max(0,(t-${s})/${animDur})),3)`;
    },
  },
  'typewriter': {
    isTypewriter: true,
  },
  'bounce': {
    getFfmpegFontSize(size, animDur, s) {
      return `${size}*if(lt(t-${s},${animDur}*0.6),max(0.01,((t-${s})/(${animDur}*0.6))*1.2),if(lt(t-${s},${animDur}*0.8),1.2-((t-${s}-${animDur}*0.6)/(${animDur}*0.2))*0.2,1))`;
    },
  },
  'scale-in': {
    getFfmpegFontSize(size, animDur, s) {
      return `${size}*(0.05+0.95*(1-pow(1-min(1,max(0,(t-${s})/${animDur})),3)))`;
    },
  },
  'pop': {
    getFfmpegFontSize(size, animDur, s) {
      return `${size}*if(lt(t-${s},${animDur}*0.55),0.05+((t-${s})/(${animDur}*0.55))*1.11,if(lt(t-${s},${animDur}*0.8),1.16-((t-${s}-${animDur}*0.55)/(${animDur}*0.25))*0.2,min(1,0.96+((t-${s}-${animDur}*0.8)/(${animDur}*0.2))*0.04)))`;
    },
  },
  'zoom-out': {
    getFfmpegFontSize(size, animDur, s) {
      return `${size}*(1+0.38*pow(1-min(1,max(0,(t-${s})/${animDur})),3))`;
    },
    getFfmpegEnable(animDur, s) {
      return `min(1,max(0,(t-${s})/(${animDur}*0.4)))`;
    },
  },
  'karaoke': {
    isKaraoke: true,
  },
};

function getKaraokeTokens(text) {
  const parts = String(text || '').match(/\S+|\s+/g) || [];
  const wordIndexes = [];
  parts.forEach((part, i) => {
    if (/\S/.test(part)) wordIndexes.push(i);
  });
  return { parts, wordIndexes };
}

function getKaraokeSegments(text, startTime, animDuration, totalDuration) {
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

function getTypewriterSegments(text, startTime, animDuration, totalDuration) {
  if (!text || text.length === 0) return [];

  const chars = text.split('');
  const numChars = chars.length;
  const total = Math.max(0.01, Number(totalDuration) || Number(animDuration) || 0.5);
  const safeAnim = Math.max(0.01, Math.min(Number(animDuration) || 0.5, total));
  const segmentDuration = safeAnim / numChars;
  const finalEnd = startTime + total;
  const segments = [];

  for (let i = 0; i < numChars; i++) {
    const segmentStart = startTime + (i * segmentDuration);
    const segmentEnd = i === numChars - 1 ? finalEnd : Math.min(finalEnd, startTime + ((i + 1) * segmentDuration));
    const segmentText = chars.slice(0, i + 1).join('');

    segments.push({
      text: segmentText,
      startTime: segmentStart,
      endTime: segmentEnd,
    });
  }

  return segments;
}

function getAnimation(type) {
  return ANIMATIONS[type] || ANIMATIONS['fade-in'];
}

module.exports = { getAnimation, getTypewriterSegments, getKaraokeSegments };
