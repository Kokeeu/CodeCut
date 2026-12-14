const { getAtempoChain } = require('./speed.js');
const { getAnimation, getTypewriterSegments, getKaraokeSegments } = require('./textAnimations.js');
const { getEncodingSettings } = require('./exportConfig.js');
const { runFfmpeg } = require('./ffmpegRunner.js');
const { normalizeCrop, hasCrop, buildFfmpegCropFilter } = require('./crop.js');

const path = require('path');
const fs = require('fs');
const os = require('os');

const OUTPUT_W = 1080;
const OUTPUT_H = 1920;
const AUDIO_RATE = 48000;

const BG_BRIGHTNESS = -0.05;
const BG_SATURATION = 0.5;

const MAIN_Y = 360;

const XFADE_TYPES = new Set([
  'fade',
  'fadeblack',
  'fadewhite',
  'wipeleft',
  'wiperight',
  'slideleft',
  'slideright',
  'circleopen',
  'circleclose',
]);

function resolveXfade(t, durA, durB) {
  const maxDur = Math.max(0, Math.min(durA, durB) - 0.02);
  const rawType = t && t.type && t.type !== 'none' ? String(t.type) : null;
  if (!rawType) return { type: null, duration: 0 };
  const type = XFADE_TYPES.has(rawType) ? rawType : 'fade';
  const reqDur = Number(t.durationSec) || 0;
  const duration = Math.min(Math.max(0, reqDur), maxDur);
  if (duration <= 0) return { type: null, duration: 0 };
  return { type, duration };
}

function resolveAllXfades(clips, transitions, clipDurations) {
  const count = Math.max(0, clips.length - 1);
  const links = [];
  for (let i = 0; i < count; i += 1) {
    links.push(resolveXfade(
      transitions && transitions[`${clips[i].id}|${clips[i + 1].id}`],
      clipDurations[i],
      clipDurations[i + 1]
    ));
  }
  for (let pass = 0; pass < 2; pass += 1) {
    for (let c = 1; c < clips.length - 1; c += 1) {
      const sum = links[c - 1].duration + links[c].duration;
      const budget = Math.max(0, clipDurations[c] - 0.04);
      if (sum > budget && sum > 0) {
        const factor = budget / sum;
        links[c - 1].duration *= factor;
        links[c].duration *= factor;
      }
    }
  }
  for (let i = 0; i < count; i += 1) {
    if (links[i].duration < 0.04) {
      links[i] = { type: null, duration: 0 };
    }
  }
  return links;
}

const TEMP_DIR = path.join(__dirname, '..', 'temp');
if (!fs.existsSync(TEMP_DIR)) {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
}

const FONTS_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');
const FONT_REGISTRY = {
  inter: path.join(FONTS_DIR, 'Inter-Bold.ttf'),
  montserrat: path.join(FONTS_DIR, 'Montserrat-Bold.ttf'),
  bebasneue: path.join(FONTS_DIR, 'BebasNeue-Regular.ttf'),
  poppins: path.join(FONTS_DIR, 'Poppins-Bold.ttf'),
  oswald: path.join(FONTS_DIR, 'Oswald-Bold.ttf'),
  pacifico: path.join(FONTS_DIR, 'Pacifico-Regular.ttf'),
  anton: path.join(FONTS_DIR, 'Anton-Regular.ttf'),
  playfair: path.join(FONTS_DIR, 'PlayfairDisplay-Bold.ttf'),
  cinzel: path.join(FONTS_DIR, 'Cinzel-Bold.ttf'),
  syne: path.join(FONTS_DIR, 'Syne-ExtraBold.ttf'),
  bangers: path.join(FONTS_DIR, 'Bangers-Regular.ttf'),
  orbitron: path.join(FONTS_DIR, 'Orbitron-Bold.ttf'),
  spacegrotesk: path.join(FONTS_DIR, 'SpaceGrotesk-Bold.ttf'),
  rubik: path.join(FONTS_DIR, 'Rubik-Bold.ttf'),
  caveat: path.join(FONTS_DIR, 'Caveat-Bold.ttf'),
  permanentmarker: path.join(FONTS_DIR, 'PermanentMarker-Regular.ttf'),
  jetbrainsmono: path.join(FONTS_DIR, 'JetBrainsMono-Bold.ttf'),
};
const FONT_FALLBACK = (() => {
  const candidates = [
    'C:\\Windows\\Fonts\\arialbd.ttf',
    'C:\\Windows\\Fonts\\Arial Bold.ttf',
    'C:\\Windows\\Fonts\\arial.ttf',
    'C:\\Windows\\Fonts\\Arial.ttf',
    FONT_REGISTRY.inter,
  ];
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  return FONT_REGISTRY.inter;
})();

const FONT_PICKER_OPTIONS = [
  { value: 'anton', label: 'Anton' },
  { value: 'bebasneue', label: 'Bebas Neue' },
  { value: 'syne', label: 'Syne' },
  { value: 'bangers', label: 'Bangers' },
  { value: 'orbitron', label: 'Orbitron' },
  { value: 'oswald', label: 'Oswald' },
  { value: 'montserrat', label: 'Montserrat' },
  { value: 'poppins', label: 'Poppins' },
  { value: 'spacegrotesk', label: 'Space Grotesk' },
  { value: 'rubik', label: 'Rubik' },
  { value: 'inter', label: 'Inter' },
  { value: 'playfair', label: 'Playfair Display' },
  { value: 'cinzel', label: 'Cinzel' },
  { value: 'caveat', label: 'Caveat' },
  { value: 'pacifico', label: 'Pacifico' },
  { value: 'permanentmarker', label: 'Permanent Marker' },
  { value: 'jetbrainsmono', label: 'JetBrains Mono' },
  { value: 'arial', label: 'Arial (system)' },
];

const INPUT_READ_PAD_SEC = 0.5;
const CPU_COUNT = Math.max(1, os.cpus()?.length || 1);
const MULTI_CLIP_DECODER_THREADS = Math.max(2, Math.min(4, Math.floor(CPU_COUNT / 4)));
const UNLINK_RETRY_DELAYS_MS = [250, 1000, 2500];

function safeUnlink(file) {
  if (!file || !fs.existsSync(file)) return true;
  try {
    fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}

function safeUnlinkAll(paths, attempt = 0) {
  const remaining = [...new Set((paths || []).filter(Boolean))].filter((filePath) => !safeUnlink(filePath));
  if (remaining.length === 0 || attempt >= UNLINK_RETRY_DELAYS_MS.length) return;
  const timer = setTimeout(() => safeUnlinkAll(remaining, attempt + 1), UNLINK_RETRY_DELAYS_MS[attempt]);
  timer.unref?.();
}

function buildClipInputOptions(clips, inputPaths, pipInputIndexByClip) {
  const inputOptions = (inputPaths || []).map(() => ({}));
  const inputSeekOffsets = [];
  const capThreads = Array.isArray(clips) && clips.length > 1 ? MULTI_CLIP_DECODER_THREADS : null;

  (clips || []).forEach((clip, i) => {
    const rawStart = Math.max(0, Number(clip.sourceStart) || 0);
    const rawEnd = Math.max(rawStart, Number(clip.sourceEnd) || rawStart);
    const rawDuration = rawEnd - rawStart;
    const seekOffset = rawStart > 0 ? rawStart : 0;
    inputSeekOffsets[i] = seekOffset;
    if (i < inputOptions.length) {
      inputOptions[i] = {
        ...(capThreads ? { threads: capThreads } : {}),
        ...(seekOffset > 0 ? { startSec: seekOffset } : {}),
        ...(rawDuration > 0 ? { durationSec: rawDuration + INPUT_READ_PAD_SEC } : {}),
      };
    }

    const pipIdx = pipInputIndexByClip && pipInputIndexByClip[i];
    if (Number.isInteger(pipIdx) && pipIdx < inputOptions.length) {
      const pipReadDur = Math.max(rawDuration, rawDuration / (Number(clip.speed) || 1));
      inputOptions[pipIdx] = {
        ...(capThreads ? { threads: capThreads } : {}),
        ...(pipReadDur > 0 ? { durationSec: pipReadDur + INPUT_READ_PAD_SEC } : {}),
      };
    }
  });

  return { inputOptions, inputSeekOffsets };
}

function escapeFilterPath(p) {
  return String(p).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\''");
}

function escapeFilterPathQuoted(p) {
  return String(p).replace(/\\/g, '/').replace(/'/g, "'\\''");
}

function escapeDrawtextString(s) {
  return String(s)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/:/g, '\\:')
    .replace(/,/g, '\\,')
    .replace(/%/g, '\\%')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/;/g, '\\;');
}

function escapeDrawtextExpr(s) {
  return String(s)
    .replace(/\\/g, '\\\\')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

function normalizeTransform(t) {
  const n = t && typeof t === 'object' ? t : {};
  const clamp = (v, min, max, def) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : def;
  };
  return {
    x: clamp(n.x, -4000, 4000, 0),
    y: clamp(n.y, -4000, 4000, 0),
    scale: clamp(n.scale, 0.05, 5, 1),
  };
}

function fmtSigned(v) {
  const r = Math.round(v);
  return r >= 0 ? `+${r}` : `${r}`;
}

function colorToHex(color, fallback = '0xFFFFFF') {
  if (!color) return fallback;
  const v = String(color).trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(v)) return '0x' + v.toUpperCase();
  return fallback;
}

function resolveFont(family) {
  if (family && FONT_REGISTRY[family]) return FONT_REGISTRY[family];
  return FONT_FALLBACK;
}

function writeTextFile(map, runId, key, content) {
  const p = path.join(TEMP_DIR, `text-${runId}-${key}.txt`);
  fs.writeFileSync(p, content, 'utf8');
  map[key] = p;
}

function resolveClipTextWindow(clip, t) {
  const speed = Number(clip.speed) || 1;
  const clipDur = Math.max(0, (Number(clip.sourceEnd) - Number(clip.sourceStart)) / speed);
  const rawStart = Math.max(0, (Number(t.startOffset) || 0) / speed);
  const rawEnd = t.endOffset == null ? clipDur : Math.max(0, Number(t.endOffset) / speed);
  const startOff = Math.min(clipDur, rawStart);
  const endOff = Math.min(clipDur, rawEnd);
  return { startOff, endOff, totalDur: Math.max(0, endOff - startOff) };
}

function writeTextFiles(clips, runId, textOverlayInputIndexByKey = {}) {
  const map = {};
  clips.forEach((clip, ci) => {
    (clip.texts || []).forEach((t, ti) => {
      if (Number.isInteger(textOverlayInputIndexByKey[`${ci}:${ti}`])) return;
      const rawContent = t && t.text != null ? String(t.text) : '';
      if (!rawContent.trim()) return;
      const content = t.uppercase ? rawContent.toUpperCase() : rawContent;

      const animType = t.animation && t.animation.type;
      const animDur = Number(t.animation && t.animation.duration) || 0.5;
      const { startOff, totalDur } = resolveClipTextWindow(clip, t);
      if (totalDur <= 0) return;

      if (animType === 'typewriter') {
        const segments = getTypewriterSegments(content, startOff, animDur, totalDur);
        segments.forEach((seg, si) => writeTextFile(map, runId, `c${ci}-t${ti}-s${si}`, seg.text));
      } else if (animType === 'karaoke') {
        writeTextFile(map, runId, `c${ci}-t${ti}-base`, content);
        const segments = getKaraokeSegments(content, startOff, animDur, totalDur);
        segments.forEach((seg, si) => writeTextFile(map, runId, `c${ci}-t${ti}-k${si}`, seg.text));
      } else {
        writeTextFile(map, runId, `c${ci}-t${ti}`, content);
      }
    });
  });
  return map;
}

function clampFinite(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function getPipRect(pip, outputW, outputH) {
  const sizePercent = clampFinite(pip && pip.size, 5, 100, 30);
  const width = Math.max(2, Math.round(outputW * (sizePercent / 100)));
  const height = Math.max(2, Math.round(width * 9 / 16));
  const margin = Math.round(20 * (outputW / OUTPUT_W));
  let x = margin;
  let y = margin;
  switch (pip && pip.position) {
    case 'top-right':
      x = outputW - width - margin;
      y = margin;
      break;
    case 'bottom-left':
      x = margin;
      y = outputH - height - margin;
      break;
    case 'bottom-right':
      x = outputW - width - margin;
      y = outputH - height - margin;
      break;
    default:
      x = margin;
      y = margin;
  }
  return { x: Math.max(0, x), y: Math.max(0, y), width, height };
}

function collectPipInputs(clips, files) {
  const extraPaths = [];
  const pipInputIndexByClip = {};
  let nextIdx = clips.length;
  clips.forEach((c, i) => {
    const pip = c && c.pip;
    if (!pip || !pip.enabled) return;
    if (typeof pip.fileIndex !== 'number' || pip.fileIndex < 0 || pip.fileIndex >= files.length) return;
    pipInputIndexByClip[i] = nextIdx;
    extraPaths.push(files[pip.fileIndex].path);
    nextIdx += 1;
  });
  return { extraPaths, pipInputIndexByClip };
}

function getDrawtextX(align, tx) {
  if (align === 'center') return `${tx}-text_w/2`;
  if (align === 'right') return `${tx}-text_w`;
  return String(tx);
}

function cleanupTextFiles(map) {
  Object.values(map).forEach((p) => { if (p) safeUnlink(p); });
}

function appendBadgeOverlayFilter(filters, prevLabel, overlayIdx, t, ci, ti, {
  tx,
  ty,
  align,
  enableStart,
  enableEnd,
  scaleFactor,
  outputFps,
}) {
  const defaultAnchorX = align === 'center' ? 0.5 : align === 'right' ? 1 : 0;
  const anchorX = Number.isFinite(Number(t.overlayAnchorX))
    ? Math.max(0, Math.min(1, Number(t.overlayAnchorX)))
    : defaultAnchorX;
  const anchorY = Number.isFinite(Number(t.overlayAnchorY))
    ? Math.max(0, Math.min(1, Number(t.overlayAnchorY)))
    : 0;
  const baseXExpr = anchorX === 0 ? String(tx) : `${tx}-overlay_w*${anchorX}`;
  const baseYExpr = anchorY === 0 ? String(ty) : `${ty}-overlay_h*${anchorY}`;
  const animType = t.animation && t.animation.type;
  const animDur = clampFinite(t.animation && t.animation.duration, 0.05, 10, 0.5);
  const animDurStr = animDur.toFixed(3);
  const outAnimType = t.outAnimation && t.outAnimation.type;
  const outAnimDur = clampFinite(t.outAnimation && t.outAnimation.duration, 0.05, 5, 0.35);
  const startSec = Math.max(0, Number(enableStart) || 0);
  const endSec = Math.max(startSec + 0.02, Number(enableEnd) || startSec + 0.02);
  const windowDur = Math.max(0.05, endSec - startSec);
  const safeOutDur = Math.min(outAnimDur, windowDur * 0.8);
  const outStartLocal = Math.max(0, windowDur - safeOutDur);
  const outStartAbs = Math.max(startSec, endSec - safeOutDur);
  const shiftPts = startSec > 0 ? `,setpts=PTS+${startSec.toFixed(3)}/TB` : '';
  const ovLabel = `tb${ci}_${ti}`;
  const outLabel = `vt${ci}_${ti}`;
  const enableExpr = `between(t,${enableStart},${enableEnd})`;

  const hasOutAnim = outAnimType === 'fade-out' || outAnimType === 'slide-down' || outAnimType === 'scale-out';
  const hasScaleIn = animType === 'scale-in' || animType === 'bounce' || animType === 'pop' || animType === 'zoom-out';
  const needsTimedFrames = animType === 'fade-in' || hasScaleIn || hasOutAnim;

  const frameDur = hasOutAnim
    ? windowDur + 0.08
    : animDur + 0.08;

  let xExpr = baseXExpr;
  let yExpr = baseYExpr;
  if (animType === 'slide-up') {
    const dist = Math.round(80 * scaleFactor);
    yExpr = `${yExpr}+${dist}*pow(1-min(1,max(0,(t-${enableStart})/${animDurStr})),3)`;
  } else if (animType === 'slide-left') {
    const dist = Math.round(120 * scaleFactor);
    xExpr = `${xExpr}+${dist}*pow(1-min(1,max(0,(t-${enableStart})/${animDurStr})),3)`;
  } else if (animType === 'slide-right') {
    const dist = Math.round(120 * scaleFactor);
    xExpr = `${xExpr}-${dist}*pow(1-min(1,max(0,(t-${enableStart})/${animDurStr})),3)`;
  }
  if (outAnimType === 'slide-down') {
    const dist = Math.round(80 * scaleFactor);
    yExpr = `${yExpr}+${dist}*max(0,min(1,(t-${outStartAbs.toFixed(3)})/${safeOutDur.toFixed(3)}))`;
  }

  if (needsTimedFrames) {
    let chain = `[${overlayIdx}:v]loop=loop=-1:size=1:start=0,fps=${outputFps},trim=duration=${frameDur.toFixed(3)},setpts=PTS-STARTPTS,format=rgba`;
    if (animType === 'fade-in') {
      chain += `,fade=t=in:st=0:d=${animDurStr}:alpha=1`;
    } else if (animType === 'zoom-out') {
      chain += `,fade=t=in:st=0:d=${Math.max(0.05, animDur * 0.4).toFixed(3)}:alpha=1`;
    }

    let inScaleExpr = null;
    if (animType === 'bounce') {
      const p1 = (animDur * 0.6).toFixed(3);
      const p2 = (animDur * 0.8).toFixed(3);
      const p2Span = (animDur * 0.2).toFixed(3);
      inScaleExpr = `if(lt(t,${p1}),max(0.05,(t/${p1})*1.2),if(lt(t,${p2}),1.2-((t-${p1})/${p2Span})*0.2,1))`;
    } else if (animType === 'pop') {
      const p1 = (animDur * 0.55).toFixed(3);
      const p2 = (animDur * 0.8).toFixed(3);
      const p2Span = (animDur * 0.25).toFixed(3);
      const p3Span = (animDur * 0.2).toFixed(3);
      inScaleExpr = `if(lt(t,${p1}),0.05+(t/${p1})*1.11,if(lt(t,${p2}),1.16-((t-${p1})/${p2Span})*0.2,min(1,0.96+((t-${p2})/${p3Span})*0.04)))`;
    } else if (animType === 'zoom-out') {
      inScaleExpr = `(1+0.38*pow(1-min(1,t/${animDurStr}),3))`;
    } else if (animType === 'scale-in') {
      inScaleExpr = `(0.05+0.95*(1-pow(1-min(1,t/${animDurStr}),3)))`;
    }

    const outScaleExpr = outAnimType === 'scale-out'
      ? `(1-0.22*max(0,min(1,(t-${outStartLocal.toFixed(3)})/${safeOutDur.toFixed(3)})))`
      : null;

    if (inScaleExpr || outScaleExpr) {
      const combinedScale = inScaleExpr && outScaleExpr
        ? `(${inScaleExpr}*${outScaleExpr})`
        : (inScaleExpr || outScaleExpr);
      chain += `,scale=w='max(2,round(iw*${combinedScale}))':h='max(2,round(ih*${combinedScale}))':eval=frame:flags=bilinear`;
    }
    if (hasOutAnim) {
      chain += `,fade=t=out:st=${outStartLocal.toFixed(3)}:d=${safeOutDur.toFixed(3)}:alpha=1`;
    }
    chain += `${shiftPts}[${ovLabel}]`;
    filters.push(chain);
  } else {
    filters.push(`[${overlayIdx}:v]format=rgba[${ovLabel}]`);
  }

  filters.push(
    `[${prevLabel}][${ovLabel}]overlay=x='${xExpr}':y='${yExpr}':format=auto:eof_action=repeat:enable='${enableExpr}'[${outLabel}]`
  );
  return outLabel;
}

function appendClipTextFilters(filters, startLabel, clip, ci, textFiles, scaleFactor, textOverlayInputIndexByKey = {}, outputFps = 30) {
  let prevLabel = startLabel;
  let ti = 0;

  (clip.texts || []).forEach((t) => {
    const content = t && t.text != null ? String(t.text) : '';
    if (!content.trim()) { ti++; return; }

    const { startOff, endOff, totalDur } = resolveClipTextWindow(clip, t);
    if (totalDur <= 0) { ti++; return; }

    const enableStart = startOff.toFixed(3);
    const enableEnd = endOff.toFixed(3);
    const size = Math.max(8, Math.min(400, Number(t.size) || 60)) * scaleFactor;
    const tx = Math.round((Number(t.x) || 0) * scaleFactor);
    const rawTy = Math.round((Number(t.y) || 0) * scaleFactor);
    const align = t.align || 'left';

    const badgeOverlayIdx = textOverlayInputIndexByKey && textOverlayInputIndexByKey[`${ci}:${ti}`];
    if (Number.isInteger(badgeOverlayIdx)) {
      prevLabel = appendBadgeOverlayFilter(filters, prevLabel, badgeOverlayIdx, t, ci, ti, {
        tx,
        ty: rawTy,
        align,
        enableStart,
        enableEnd,
        scaleFactor,
        outputFps,
      });
      ti++;
      return;
    }

    const bgPaddingScaled = t.bgEnabled ? Math.round(clampFinite(t.bgPadding, 0, 200, 12) * scaleFactor) : 0;
    const ty = t.bgEnabled ? rawTy + bgPaddingScaled : rawTy;
    const fcolor = colorToHex(t.color);
    const ffile = escapeFilterPathQuoted(resolveFont(t.font));

    let xExpr = getDrawtextX(align, tx);
    let yExpr = String(ty);
    let sizeExpr = String(size);
    const animType = t.animation && t.animation.type;

    if (animType && animType !== 'typewriter' && animType !== 'karaoke') {
      const animDur = clampFinite(t.animation.duration, 0.05, 10, 0.5);
      const animDef = getAnimation(animType);
      const sExpr = enableStart;

      if (animDef.getFfmpegY) {
        yExpr = animDef.getFfmpegY(ty, animDur, sExpr, scaleFactor);
      }
      if (animDef.getFfmpegX) {
        xExpr = animDef.getFfmpegX(xExpr, animDur, sExpr, scaleFactor);
      }
      if (animDef.getFfmpegFontSize) {
        sizeExpr = animDef.getFfmpegFontSize(size, animDur, sExpr);
      }
    }

    const appendDrawtextStyle = (opts, { includeBox = true } = {}) => {
      if (t.strokeEnabled && Number(t.strokeWidth) > 0) {
        opts += `:borderw=${Math.round(clampFinite(t.strokeWidth, 1, 40, 2) * scaleFactor)}:bordercolor=${colorToHex(t.strokeColor)}`;
      } else if (!t.bgEnabled) {
        opts += `:shadowcolor=black@0.75:shadowx=${Math.round(3 * scaleFactor)}:shadowy=${Math.round(3 * scaleFactor)}`;
      }
      if (includeBox && t.bgEnabled) {
        const bgOpacity = clampFinite(t.bgOpacity, 0, 1, 0.7);
        const bgColorHex = colorToHex(t.bgColor).replace('0x', '');
        const bgAlpha = Math.round(bgOpacity * 255).toString(16).padStart(2, '0');
        opts += `:y_align=font:box=1:boxborderw=${bgPaddingScaled}:boxcolor=0x${bgColorHex}${bgAlpha}`;
      }
      return opts;
    };

    if (animType === 'typewriter') {
      const animDur = Number(t.animation.duration) || 0.5;
      const segments = getTypewriterSegments(content, startOff, animDur, totalDur);

      segments.forEach((seg, si) => {
        const key = `c${ci}-t${ti}-s${si}`;
        const fp = textFiles && textFiles[key];
        if (!fp) return;

        const segStart = seg.startTime.toFixed(3);
        const segEnd = seg.endTime.toFixed(3);
        const out = `vt${ci}_${ti}_${si}`;
        const enableExpr = si === segments.length - 1
          ? `between(t,${segStart},${segEnd})`
          : `gte(t,${segStart})*lt(t,${segEnd})`;

        let drawtextOpts = `textfile='${escapeFilterPath(fp)}':x=${escapeDrawtextExpr(xExpr)}:y=${escapeDrawtextExpr(yExpr)}:fontsize=${escapeDrawtextExpr(sizeExpr)}:fontcolor=${fcolor}:fontfile='${ffile}':enable='${escapeDrawtextExpr(enableExpr)}'`;
        drawtextOpts = appendDrawtextStyle(drawtextOpts);
        filters.push(`[${prevLabel}]drawtext=${drawtextOpts}[${out}]`);
        prevLabel = out;
      });
    } else if (animType === 'karaoke') {
      const animDur = Number(t.animation.duration) || 0.5;
      const baseFp = textFiles && textFiles[`c${ci}-t${ti}-base`];
      if (!baseFp) { ti++; return; }
      const karaokeContent = t.uppercase ? content.toUpperCase() : content;
      const measuredBaseW = Number(t.karaokeBaseWidth);
      let karaokeXExpr = xExpr;
      if (Number.isFinite(measuredBaseW) && measuredBaseW > 0) {
        const scaledW = measuredBaseW * scaleFactor;
        if (align === 'center') karaokeXExpr = String(Math.round(tx - scaledW / 2));
        else if (align === 'right') karaokeXExpr = String(Math.round(tx - scaledW));
      }
      const hlColor = colorToHex(t.karaokeColor || t.color);
      const enableExpr = `between(t,${enableStart},${enableEnd})`;
      const baseOut = `vt${ci}_${ti}_base`;
      let baseOpts = `textfile='${escapeFilterPath(baseFp)}':x=${escapeDrawtextExpr(karaokeXExpr)}:y=${escapeDrawtextExpr(yExpr)}:fontsize=${escapeDrawtextExpr(sizeExpr)}:fontcolor=${fcolor}@0.35:fontfile='${ffile}':enable='${escapeDrawtextExpr(enableExpr)}'`;
      baseOpts = appendDrawtextStyle(baseOpts);
      filters.push(`[${prevLabel}]drawtext=${baseOpts}[${baseOut}]`);
      prevLabel = baseOut;

      const segments = getKaraokeSegments(karaokeContent, startOff, animDur, totalDur);
      const karaokePillBox = t.karaokeBgEnabled
        ? `:y_align=font:box=1:boxborderw=${Math.round(8 * scaleFactor)}:boxcolor=${colorToHex(t.karaokeBgColor || t.karaokeColor, '0x22D3EE')}@0.88`
        : '';
      const hlFontColor = t.karaokeBgEnabled ? colorToHex(t.color, '0xFFFFFF') : hlColor;
      segments.forEach((seg, si) => {
        const fp = textFiles && textFiles[`c${ci}-t${ti}-k${si}`];
        if (!fp) return;
        const segStart = seg.startTime.toFixed(3);
        const segEnd = seg.endTime.toFixed(3);
        const out = `vt${ci}_${ti}_k${si}`;
        const hlEnable = si === segments.length - 1
          ? `between(t,${segStart},${segEnd})`
          : `gte(t,${segStart})*lt(t,${segEnd})`;
        let hlOpts = `textfile='${escapeFilterPath(fp)}':x=${escapeDrawtextExpr(karaokeXExpr)}:y=${escapeDrawtextExpr(yExpr)}:fontsize=${escapeDrawtextExpr(sizeExpr)}:fontcolor=${hlFontColor}:fontfile='${ffile}':enable='${escapeDrawtextExpr(hlEnable)}'${karaokePillBox}`;
        hlOpts = appendDrawtextStyle(hlOpts, { includeBox: false });
        filters.push(`[${prevLabel}]drawtext=${hlOpts}[${out}]`);
        prevLabel = out;
      });
    } else {
      const key = `c${ci}-t${ti}`;
      const fp = textFiles && textFiles[key];
      if (!fp) { ti++; return; }

      const out = `vt${ci}_${ti}`;
      let alphaExpr = '1';

      if (animType) {
        const animDur = Math.max(0.05, Number(t.animation.duration) || 0.5);
        const animDef = getAnimation(animType);
        if (animDef.getFfmpegEnable) {
          alphaExpr = animDef.getFfmpegEnable(animDur, enableStart);
        }
      }

      const enableExpr = `between(t,${enableStart},${enableEnd})`;
      let drawtextOpts = `textfile='${escapeFilterPath(fp)}':x=${escapeDrawtextExpr(xExpr)}:y=${escapeDrawtextExpr(yExpr)}:fontsize=${escapeDrawtextExpr(sizeExpr)}:fontcolor=${fcolor}:fontfile='${ffile}':enable='${escapeDrawtextExpr(enableExpr)}'`;
      if (alphaExpr !== '1') {
        drawtextOpts += `:alpha='${escapeDrawtextExpr(alphaExpr)}'`;
      }
      drawtextOpts = appendDrawtextStyle(drawtextOpts);
      filters.push(`[${prevLabel}]drawtext=${drawtextOpts}[${out}]`);
      prevLabel = out;
    }

    ti++;
  });

  return prevLabel;
}

function buildFilterGraph(clips, transitions, meta, textFiles, exportConfig, pipInputIndexByClip, ratingOverlayInputIndexByClip, inputSeekOffsets = [], textOverlayInputIndexByKey = {}) {
  const filters = [];
  const outV = 'vout';
  const outA = 'aout';
  const blurSigma = Math.max(0, Math.min(200, Number(meta && meta.blur) || 0));
  const blurEnabled = !(meta && meta.blurEnabled === false);
  const scrimTop = clampFinite(meta && meta.scrimTop, 0, 0.85, 0);
  const scrimBottom = clampFinite(meta && meta.scrimBottom, 0, 0.85, 0);
  const showProgressBar = Boolean(meta && meta.progressBar);
  const progressBarColor = colorToHex(meta && meta.progressBarColor, '0x22D3EE');
  const showFrameBorder = Boolean(meta && meta.frameBorder);
  const frameBorderColor = meta && meta.frameBorderColor
    ? `${colorToHex(meta.frameBorderColor, '0xFFFFFF')}@0.6`
    : 'white@0.28';
  const encoding = getEncodingSettings(exportConfig);
  const OUTPUT_W_DYN = encoding.width;
  const OUTPUT_H_DYN = encoding.height;
  const outputFps = encoding.fps;
  const scaleFactor = OUTPUT_W_DYN / OUTPUT_W;
  const MAIN_Y_DYN = Math.round(MAIN_Y * scaleFactor);
  const MAIN_SLOT_H_DYN = Math.round(OUTPUT_W_DYN * 9 / 16);
  const MAIN_MAX_W = OUTPUT_W_DYN;

  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const seekOffset = Math.max(0, Number(inputSeekOffsets && inputSeekOffsets[i]) || 0);
    const s = Math.max(0, Number(c.sourceStart) - seekOffset).toFixed(3);
    const e = Math.max(0, Number(c.sourceEnd) - seekOffset).toFixed(3);
    const speed = Number(c.speed) || 1;
    const crop = normalizeCrop(c.crop);
    const cropActive = hasCrop(crop);

    let videoFilter = `[${i}:v]trim=start=${s}:end=${e},setpts=${speed !== 1 ? `(PTS-STARTPTS)/${speed}` : 'PTS-STARTPTS'}`;
    if (cropActive) {
      videoFilter += `,${buildFfmpegCropFilter(crop)}`;
    }
    videoFilter += `,format=yuv420p,setsar=1[s${i}raw]`;
    filters.push(videoFilter);

    const audio = c.audio || { volume: 1, mute: false, fadeIn: 0, fadeOut: 0 };
    const clipDur = (Number(c.sourceEnd) - Number(c.sourceStart)) / speed;

    let audioFilter;
    if (c.hasAudio === false || audio.mute) {
      audioFilter = `anullsrc=channel_layout=stereo:sample_rate=${AUDIO_RATE},atrim=duration=${clipDur.toFixed(3)},asetpts=PTS-STARTPTS`;
    } else {
      audioFilter = `[${i}:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS,aresample=${AUDIO_RATE}`;
      if (speed !== 1) {
        const atempoChain = getAtempoChain(speed);
        if (atempoChain.length > 0) {
          audioFilter += `,${atempoChain.join(',')}`;
        }
      }
      const rawVolume = Number(audio.volume);
      const safeVolume = Number.isFinite(rawVolume) ? Math.max(0, Math.min(2, rawVolume)) : 1;
      if (safeVolume !== 1) {
        audioFilter += `,volume=${safeVolume}`;
      }
      if (audio.fadeIn > 0) {
        const safeFadeIn = Math.min(audio.fadeIn, clipDur / 2);
        audioFilter += `,afade=t=in:st=0:d=${safeFadeIn.toFixed(3)}`;
      }
      if (audio.fadeOut > 0) {
        const safeFadeOut = Math.min(audio.fadeOut, clipDur / 2);
        const fadeStart = Math.max(0, clipDur - safeFadeOut);
        audioFilter += `,afade=t=out:st=${fadeStart.toFixed(3)}:d=${safeFadeOut.toFixed(3)}`;
      }
    }
    audioFilter += `,aformat=sample_fmts=fltp:sample_rates=${AUDIO_RATE}:channel_layouts=stereo[a${i}]`;
    filters.push(audioFilter);

    const tr = normalizeTransform(c.transform);
    const isCover = c.videoLayout === 'cover';
    const introDuration = isCover
      ? clipDur
      : Number.isFinite(c.introEnd)
        ? Math.max(0, Math.min(clipDur, (c.introEnd - Number(c.sourceStart)) / speed))
        : 0;

    const appendCardBranch = (cardInput, cardOutput, cardDuration) => {
      const mainW = Math.max(2, Math.round((MAIN_MAX_W * tr.scale) / 2) * 2);
      const fb = showFrameBorder ? Math.max(1, Math.round(3 * scaleFactor)) : 0;
      const xExpr = `(W-w)/2${fmtSigned(tr.x * scaleFactor)}`;
      const yExpr = cropActive
        ? `${MAIN_Y_DYN - fb}+max(0,(${MAIN_SLOT_H_DYN}-h+${fb * 2})/2)${fmtSigned(tr.y * scaleFactor)}`
        : `${MAIN_Y_DYN - fb}${fmtSigned(tr.y * scaleFactor)}`;
      const mainFilterTail = fb > 0
        ? `,format=rgba,pad=iw+${fb * 2}:ih+${fb * 2}:${fb}:${fb}:color=${frameBorderColor},setsar=1`
        : ',setsar=1';
      if (blurEnabled) {
        filters.push(`[${cardInput}]split=2[m${i}][bgr${i}]`);
        filters.push(`[m${i}]scale=${mainW}:-2:flags=lanczos${mainFilterTail}[m${i}f]`);
        if (blurSigma > 0) {
          const bgW = Math.max(2, Math.round(OUTPUT_W_DYN / 4));
          const bgH = Math.max(2, Math.round(OUTPUT_H_DYN / 4));
          const bgSigma = blurSigma * (bgW / OUTPUT_W);
          filters.push(
            `[bgr${i}]scale=${bgW}:${bgH}:force_original_aspect_ratio=increase:flags=bilinear,crop=${bgW}:${bgH},gblur=sigma=${bgSigma.toFixed(2)},eq=brightness=${BG_BRIGHTNESS}:saturation=${BG_SATURATION},scale=${OUTPUT_W_DYN}:${OUTPUT_H_DYN}:flags=bilinear[bg${i}]`
          );
        } else {
          filters.push(
            `[bgr${i}]scale=${OUTPUT_W_DYN}:${OUTPUT_H_DYN}:force_original_aspect_ratio=increase:flags=lanczos,crop=${OUTPUT_W_DYN}:${OUTPUT_H_DYN},eq=brightness=${BG_BRIGHTNESS}:saturation=${BG_SATURATION},setsar=1[bg${i}]`
          );
        }
      } else {
        filters.push(`[${cardInput}]scale=${mainW}:-2:flags=lanczos${mainFilterTail}[m${i}f]`);
        filters.push(
          `color=c=black:s=${OUTPUT_W_DYN}x${OUTPUT_H_DYN}:r=${outputFps}:d=${cardDuration.toFixed(3)}[bg${i}]`
        );
      }
      const yOverlayOpt = cropActive ? `'${yExpr}'` : yExpr;
      filters.push(`[bg${i}][m${i}f]overlay=x=${xExpr}:y=${yOverlayOpt}:format=auto,setsar=1[${cardOutput}]`);
    };

    if (isCover || introDuration >= clipDur - 0.02) {
      filters.push(
        `[s${i}raw]scale=${OUTPUT_W_DYN}:${OUTPUT_H_DYN}:force_original_aspect_ratio=increase:flags=lanczos,crop=${OUTPUT_W_DYN}:${OUTPUT_H_DYN},setsar=1[c${i}base]`
      );
    } else if (introDuration > 0) {
      // Split intro and card segments in time so neither branch renders discarded frames.
      filters.push(`[s${i}raw]split=2[s${i}introRaw][s${i}cardRaw]`);
      filters.push(
        `[s${i}introRaw]trim=start=0:end=${introDuration.toFixed(3)},setpts=PTS-STARTPTS,scale=${OUTPUT_W_DYN}:${OUTPUT_H_DYN}:force_original_aspect_ratio=increase:flags=lanczos,crop=${OUTPUT_W_DYN}:${OUTPUT_H_DYN},settb=AVTB,setsar=1[intro${i}]`
      );
      filters.push(`[s${i}cardRaw]trim=start=${introDuration.toFixed(3)},setpts=PTS-STARTPTS[s${i}cardTrim]`);
      appendCardBranch(`s${i}cardTrim`, `c${i}cardRaw`, Math.max(0.02, clipDur - introDuration));
      filters.push(`[c${i}cardRaw]settb=AVTB,setsar=1[c${i}card]`);
      filters.push(`[intro${i}][c${i}card]concat=n=2:v=1:a=0,setsar=1[c${i}base]`);
    } else {
      appendCardBranch(`s${i}raw`, `c${i}base`, clipDur);
    }

    filters.push(`[c${i}base]fps=${outputFps},format=yuv420p,setsar=1[c${i}pre]`);

    const pipIdx = pipInputIndexByClip && pipInputIndexByClip[i];
    const pip = c.pip;
    let composedClipLabel = `c${i}pre`;
    if (pip && pip.enabled && Number.isInteger(pipIdx)) {
      const rect = getPipRect(pip, OUTPUT_W_DYN, OUTPUT_H_DYN);
      const rawOpacity = Number(pip.opacity);
      const opacity = Number.isFinite(rawOpacity) ? Math.max(0.05, Math.min(1, rawOpacity)) : 1;
      const bw = pip.border ? Math.max(1, Math.round(clampFinite(pip.borderWidth, 1, 40, 4) * scaleFactor)) : 0;
      const totW = rect.width + bw * 2;
      const totH = rect.height + bw * 2;
      const br = Math.min(
        Math.floor(Math.min(totW, totH) / 2),
        Math.round(clampFinite(pip.borderRadius, 0, 100, 0) * scaleFactor)
      );
      let pipChain = `[${pipIdx}:v]setpts=${speed !== 1 ? `(PTS-STARTPTS)/${speed}` : 'PTS-STARTPTS'},fps=${outputFps},scale=${rect.width}:${rect.height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${rect.width}:${rect.height},format=rgba`;
      if (bw > 0) {
        pipChain += `,pad=${totW}:${totH}:${bw}:${bw}:white`;
      }
      if (br > 0) {
        filters.push(`${pipChain}[pipbox${i}]`);
        const maskExpr = `255*clip(${br}+0.5-hypot(max(0,max(${br}-X,X-(W-1-${br}))),max(0,max(${br}-Y,Y-(H-1-${br})))),0,1)`;
        filters.push(`color=c=black:s=${totW}x${totH}:r=1:d=1,format=gray,geq=lum='${maskExpr}'[pipmask${i}]`);
        let mergedChain = `[pipbox${i}][pipmask${i}]alphamerge=eof_action=repeat`;
        if (opacity < 0.999) {
          mergedChain += `,colorchannelmixer=aa=${opacity.toFixed(3)}`;
        }
        filters.push(`${mergedChain}[pip${i}]`);
      } else {
        if (opacity < 0.999) {
          pipChain += `,colorchannelmixer=aa=${opacity.toFixed(3)}`;
        }
        filters.push(`${pipChain}[pip${i}]`);
      }
      const ox = Math.max(0, Math.min(OUTPUT_W_DYN - totW, rect.x - bw));
      const oy = Math.max(0, Math.min(OUTPUT_H_DYN - totH, rect.y - bw));
      filters.push(`[${composedClipLabel}][pip${i}]overlay=x=${ox}:y=${oy}:format=auto:eof_action=repeat,setsar=1[c${i}pip]`);
      composedClipLabel = `c${i}pip`;
    }

    if (scrimTop > 0 || scrimBottom > 0) {
      const topH = Math.max(1, Math.round(OUTPUT_H_DYN * 0.26));
      const botH = Math.max(1, Math.round(OUTPUT_H_DYN * 0.32));
      const botStart = OUTPUT_H_DYN - botH;
      const topAlpha = Math.round(scrimTop * 255);
      const botAlpha = Math.round(scrimBottom * 255);
      const scrimExpr = `clip(if(lt(Y,${topH}),${topAlpha}*(1-Y/${topH}),0)+if(gt(Y,${botStart}),${botAlpha}*((Y-${botStart})/${botH}),0),0,255)`;
      filters.push(
        `color=c=black:s=2x${OUTPUT_H_DYN}:r=1:d=1,format=rgba,geq=r=0:g=0:b=0:a='${scrimExpr}',scale=${OUTPUT_W_DYN}:${OUTPUT_H_DYN}:flags=fast_bilinear[scrim${i}]`
      );
      filters.push(`[${composedClipLabel}][scrim${i}]overlay=x=0:y=0:format=auto:eof_action=repeat,setsar=1[c${i}scr]`);
      composedClipLabel = `c${i}scr`;
    }

    if (showProgressBar) {
      const barH = Math.max(2, Math.round(6 * scaleFactor));
      const safeClipDur = Math.max(0.05, clipDur).toFixed(3);
      filters.push(`color=c=${progressBarColor}@0.92:s=${OUTPUT_W_DYN}x${barH}:r=1:d=1,format=rgba[pbar${i}]`);
      filters.push(
        `[${composedClipLabel}][pbar${i}]overlay=x='round(-W+W*min(1,t/${safeClipDur}))':y=0:format=auto:eof_action=repeat,setsar=1[c${i}pb]`
      );
      composedClipLabel = `c${i}pb`;
    }

    const ratingOverlayIdx = ratingOverlayInputIndexByClip && ratingOverlayInputIndexByClip[i];
    if (Number.isInteger(ratingOverlayIdx)) {
      if (OUTPUT_W_DYN === OUTPUT_W && OUTPUT_H_DYN === OUTPUT_H) {
        filters.push(`[${ratingOverlayIdx}:v]format=rgba[rating${i}]`);
      } else {
        filters.push(`[${ratingOverlayIdx}:v]scale=${OUTPUT_W_DYN}:${OUTPUT_H_DYN}:flags=lanczos,format=rgba[rating${i}]`);
      }
      filters.push(`[${composedClipLabel}][rating${i}]overlay=x=0:y=0:format=auto:eof_action=repeat,setsar=1[c${i}ov]`);
      composedClipLabel = `c${i}ov`;
    }

    // Compose clip texts before concat/xfade so transitions move and blend texts with their clip.
    composedClipLabel = appendClipTextFilters(
      filters,
      composedClipLabel,
      c,
      i,
      textFiles,
      scaleFactor,
      textOverlayInputIndexByKey,
      outputFps
    );
    filters.push(`[${composedClipLabel}]null[c${i}]`);
  }

  const clipDurations = clips.map((c) => (Number(c.sourceEnd) - Number(c.sourceStart)) / (Number(c.speed) || 1));

  if (clips.length === 1) {
    filters.push(`[c0]null[vc]`);
    filters.push(`[a0]anull[ac]`);
  } else {
    const links = resolveAllXfades(clips, transitions, clipDurations);

    const groups = [];
    let currentGroup = [0];
    links.forEach((link, i) => {
      if (link.type) {
        groups.push(currentGroup);
        currentGroup = [i + 1];
      } else {
        currentGroup.push(i + 1);
      }
    });
    groups.push(currentGroup);

    const groupLabels = groups.map((indices, g) => {
      if (indices.length === 1) return { v: `c${indices[0]}`, a: `a${indices[0]}` };
      const v = `g${g}v`;
      const a = `g${g}a`;
      const inputs = indices.map((idx) => `[c${idx}][a${idx}]`).join('');
      filters.push(`${inputs}concat=n=${indices.length}:v=1:a=1[${v}][${a}]`);
      return { v, a };
    });

    let curV = groupLabels[0].v;
    let curA = groupLabels[0].a;
    let cumDuration = 0;

    for (let g = 0; g < groups.length - 1; g++) {
      const indices = groups[g];
      const t = links[indices[indices.length - 1]];
      const groupDuration = indices.reduce((sum, idx) => sum + clipDurations[idx], 0);
      const next = groupLabels[g + 1];
      const isLast = g === groups.length - 2;
      const vLabel = isLast ? 'vc' : `gv${g}`;
      const aLabel = isLast ? 'ac' : `ga${g}`;
      const dur = t.duration.toFixed(3);
      const offset = Math.max(0, cumDuration + groupDuration - t.duration).toFixed(3);
      const xfA = `xf${g}a`;
      const xfB = `xf${g}b`;
      filters.push(
        `[${curV}]settb=AVTB,fps=${outputFps},format=yuv420p,setsar=1[${xfA}]`
      );
      filters.push(
        `[${next.v}]settb=AVTB,fps=${outputFps},format=yuv420p,setsar=1[${xfB}]`
      );
      filters.push(
        `[${xfA}][${xfB}]xfade=transition=${t.type}:duration=${dur}:offset=${offset}[${vLabel}]`
      );
      filters.push(
        `[${curA}][${next.a}]acrossfade=d=${dur}:c1=tri:c2=tri[${aLabel}]`
      );

      curV = vLabel;
      curA = aLabel;
      cumDuration += groupDuration - t.duration;
    }

    if (groups.length === 1) {
      filters.push(`[${curV}]null[vc]`);
      filters.push(`[${curA}]anull[ac]`);
    }
  }

  filters.push(`[vc]null[${outV}]`);
  filters.push(`[ac]anull[${outA}]`);

  return filters.join(';');
}

function runPipeline({ inputPaths, clips, transitions, meta, outputPath, onLog, onProgress, exportConfig, pipInputIndexByClip, ratingOverlayInputIndexByClip, textOverlayInputIndexByKey = {} }) {
  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const textFiles = writeTextFiles(clips, runId, textOverlayInputIndexByKey);
  const encoding = getEncodingSettings(exportConfig);
  const { inputOptions, inputSeekOffsets } = buildClipInputOptions(clips, inputPaths, pipInputIndexByClip);
  const filterGraph = buildFilterGraph(
    clips,
    transitions,
    meta,
    textFiles,
    encoding,
    pipInputIndexByClip,
    ratingOverlayInputIndexByClip,
    inputSeekOffsets,
    textOverlayInputIndexByKey
  );

  const clipDurations = clips.map((c) => (Number(c.sourceEnd) - Number(c.sourceStart)) / (Number(c.speed) || 1));
  const resolvedLinks = resolveAllXfades(clips, transitions, clipDurations);
  let totalDuration = clipDurations.reduce((sum, d) => sum + d, 0);
  for (let i = 0; i < resolvedLinks.length; i++) {
    if (resolvedLinks[i].type) totalDuration -= resolvedLinks[i].duration;
  }
  totalDuration = Math.max(0.05, totalDuration);
  const totalFrames = Math.max(1, Math.round(totalDuration * encoding.fps));

  const filterScriptPath = path.join(TEMP_DIR, `filter-${runId}.txt`);
  fs.writeFileSync(filterScriptPath, filterGraph, 'utf8');

  const runner = runFfmpeg({
    inputPaths,
    inputOptions,
    filterGraph,
    filterScriptPath,
    outputPath,
    encoding,
    audioRate: AUDIO_RATE,
    totalDuration,
    totalFrames,
    onLog,
    onProgress,
  });
  const promise = runner.finally(() => {
    cleanupTextFiles(textFiles);
    safeUnlink(filterScriptPath);
  });
  promise._kill = runner._kill;
  return promise;
}

module.exports = {
  buildClipInputOptions,
  buildFilterGraph,
  runPipeline,
  safeUnlink,
  safeUnlinkAll,
  collectPipInputs,
  OUTPUT_W,
  OUTPUT_H,
  FONT_REGISTRY,
  FONT_PICKER_OPTIONS,
  resolveFont,
};
