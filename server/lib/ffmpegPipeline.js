const { getAtempoChain } = require('./speed.js');
const { getAnimation, getTypewriterSegments, getKaraokeSegments } = require('./textAnimations.js');
const { getEncodingSettings } = require('./exportConfig.js');
const { runFfmpeg } = require('./ffmpegRunner.js');
const { normalizeCrop, hasCrop, buildFfmpegCropFilter } = require('./crop.js');

const path = require('path');
const fs = require('fs');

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

const TEMP_DIR = path.join(__dirname, '..', 'temp');
if (!fs.existsSync(TEMP_DIR)) {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
}

const FONTS_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const FONT_REGISTRY = {
  inter: path.join(FONTS_DIR, 'Inter-Bold.ttf'),
  montserrat: path.join(FONTS_DIR, 'Montserrat-Bold.ttf'),
  bebasneue: path.join(FONTS_DIR, 'BebasNeue-Regular.ttf'),
  poppins: path.join(FONTS_DIR, 'Poppins-Bold.ttf'),
  oswald: path.join(FONTS_DIR, 'Oswald-Bold.ttf'),
  pacifico: path.join(FONTS_DIR, 'Pacifico-Regular.ttf'),
  anton: path.join(FONTS_DIR, 'Anton-Regular.ttf'),
};
const FONT_FALLBACK = (() => {
  const candidates = [
    'C:\\Windows\\Fonts\\arialbd.ttf',
    'C:\\Windows\\Fonts\\Arial Bold.ttf',
    'C:\\Windows\\Fonts\\arial.ttf',
    'C:\\Windows\\Fonts\\Arial.ttf',
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return candidates[0];
})();

const FONT_PICKER_OPTIONS = [
  { value: 'inter', label: 'Inter' },
  { value: 'montserrat', label: 'Montserrat' },
  { value: 'bebasneue', label: 'Bebas Neue' },
  { value: 'poppins', label: 'Poppins' },
  { value: 'oswald', label: 'Oswald' },
  { value: 'pacifico', label: 'Pacifico' },
  { value: 'anton', label: 'Anton' },
  { value: 'arial', label: 'Arial (system)' },
];

const INPUT_READ_PAD_SEC = 0.5;
const MULTI_CLIP_DECODER_THREADS = 2;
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
      const clipDur = rawDuration / (Number(clip.speed) || 1);
      inputOptions[pipIdx] = {
        ...(capThreads ? { threads: capThreads } : {}),
        ...(clipDur > 0 ? { durationSec: clipDur + INPUT_READ_PAD_SEC } : {}),
      };
    }
  });

  return { inputOptions, inputSeekOffsets };
}

function escapeFilterPath(p) {
  return String(p).replace(/\\/g, '/').replace(/:/g, '\\:');
}

function escapeFilterPathQuoted(p) {
  return String(p).replace(/\\/g, '/');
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

function colorToHex(color) {
  if (!color) return '0xFFFFFF';
  const v = String(color).trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(v)) return '0x' + v.toUpperCase();
  return '0xFFFFFF';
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

function writeTextFiles(clips, runId) {
  const map = {};
  clips.forEach((clip, ci) => {
    (clip.texts || []).forEach((t, ti) => {
      const content = t && t.text != null ? String(t.text) : '';
      if (!content.trim()) return;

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

function getPipRect(pip, outputW, outputH) {
  const sizePercent = Number(pip && pip.size) || 30;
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

function appendClipTextFilters(filters, startLabel, clip, ci, textFiles, scaleFactor) {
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
    const ty = Math.round((Number(t.y) || 0) * scaleFactor);
    const fcolor = colorToHex(t.color);
    const ffile = escapeFilterPathQuoted(resolveFont(t.font));
    const align = t.align || 'left';

    let xExpr = getDrawtextX(align, tx);
    let yExpr = String(ty);
    let sizeExpr = String(size);
    const animType = t.animation && t.animation.type;

    if (animType && animType !== 'typewriter' && animType !== 'karaoke') {
      const animDur = Math.max(0.05, Number(t.animation.duration) || 0.5);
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
      if (t.strokeEnabled && t.strokeWidth > 0) {
        opts += `:borderw=${Math.round((Number(t.strokeWidth) || 2) * scaleFactor)}:bordercolor=${colorToHex(t.strokeColor)}`;
      } else {
        opts += `:shadowcolor=black@0.75:shadowx=${Math.round(3 * scaleFactor)}:shadowy=${Math.round(3 * scaleFactor)}`;
      }
      if (includeBox && t.bgEnabled) {
        const bgPadding = Math.round((Number(t.bgPadding) || 12) * scaleFactor);
        const bgOpacity = Number(t.bgOpacity ?? 0.7);
        const bgColorHex = colorToHex(t.bgColor).replace('0x', '');
        const bgAlpha = Math.round(bgOpacity * 255).toString(16).padStart(2, '0');
        opts += `:box=1:boxborderw=${bgPadding}:boxcolor=0x${bgColorHex}${bgAlpha}`;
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
      const enableExpr = `between(t,${enableStart},${enableEnd})`;
      const baseOut = `vt${ci}_${ti}_base`;
      let baseOpts = `textfile='${escapeFilterPath(baseFp)}':x=${escapeDrawtextExpr(xExpr)}:y=${escapeDrawtextExpr(yExpr)}:fontsize=${escapeDrawtextExpr(sizeExpr)}:fontcolor=${fcolor}@0.35:fontfile='${ffile}':enable='${escapeDrawtextExpr(enableExpr)}'`;
      baseOpts = appendDrawtextStyle(baseOpts);
      filters.push(`[${prevLabel}]drawtext=${baseOpts}[${baseOut}]`);
      prevLabel = baseOut;

      const segments = getKaraokeSegments(content, startOff, animDur, totalDur);
      segments.forEach((seg, si) => {
        const fp = textFiles && textFiles[`c${ci}-t${ti}-k${si}`];
        if (!fp) return;
        const segStart = seg.startTime.toFixed(3);
        const segEnd = seg.endTime.toFixed(3);
        const out = `vt${ci}_${ti}_k${si}`;
        const hlEnable = si === segments.length - 1
          ? `between(t,${segStart},${segEnd})`
          : `gte(t,${segStart})*lt(t,${segEnd})`;
        let hlOpts = `textfile='${escapeFilterPath(fp)}':x=${escapeDrawtextExpr(xExpr)}:y=${escapeDrawtextExpr(yExpr)}:fontsize=${escapeDrawtextExpr(sizeExpr)}:fontcolor=${fcolor}:fontfile='${ffile}':enable='${escapeDrawtextExpr(hlEnable)}'`;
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

function buildFilterGraph(clips, transitions, meta, textFiles, exportConfig, pipInputIndexByClip, ratingOverlayInputIndexByClip, inputSeekOffsets = []) {
  const filters = [];
  const outV = 'vout';
  const outA = 'aout';
  const blurSigma = Math.max(0, Math.min(200, Number(meta && meta.blur) || 0));
  const blurEnabled = !(meta && meta.blurEnabled === false);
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

    let videoFilter = `[${i}:v]trim=start=${s}:end=${e},setpts=PTS-STARTPTS`;
    if (speed !== 1) {
      videoFilter += `,setpts=PTS/${speed}`;
    }
    if (cropActive) {
      videoFilter += `,${buildFfmpegCropFilter(crop)}`;
    }
    videoFilter += `,fps=${outputFps},format=yuv420p,setsar=1[s${i}raw]`;
    filters.push(videoFilter);

    const audio = c.audio || { volume: 1, mute: false, fadeIn: 0, fadeOut: 0 };
    const clipDur = (Number(c.sourceEnd) - Number(c.sourceStart)) / speed;

    let audioFilter;
    if (c.hasAudio === false) {
      audioFilter = `anullsrc=channel_layout=stereo:sample_rate=${AUDIO_RATE},atrim=duration=${clipDur.toFixed(3)},asetpts=PTS-STARTPTS`;
    } else {
      audioFilter = `[${i}:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS,aresample=${AUDIO_RATE}`;
      if (speed !== 1) {
        const atempoChain = getAtempoChain(speed);
        if (atempoChain.length > 0) {
          audioFilter += `,${atempoChain.join(',')}`;
        }
      }
    }
    if (audio.mute) {
      audioFilter += `,volume=0`;
    } else {
      if (audio.volume !== 1) {
        const safeVolume = Math.max(0, Math.min(1, audio.volume));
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
    const introDuration = c.videoLayout === 'cover' ? clipDur : Number.isFinite(c.introEnd)
      ? Math.max(0, Math.min(clipDur, (c.introEnd - Number(c.sourceStart)) / speed))
      : 0;
    if (introDuration > 0) {
      filters.push(`[s${i}raw]split=2[s${i}card][s${i}intro]`);
      filters.push(`[s${i}intro]scale=${OUTPUT_W_DYN}:${OUTPUT_H_DYN}:force_original_aspect_ratio=increase:flags=lanczos,crop=${OUTPUT_W_DYN}:${OUTPUT_H_DYN},setsar=1[intro${i}]`);
    }
    const cardInput = introDuration > 0 ? `s${i}card` : `s${i}raw`;
    const mainW = Math.max(2, Math.round(MAIN_MAX_W * tr.scale));
    const xExpr = `(W-w)/2${fmtSigned(tr.x * scaleFactor)}`;
    const yExpr = cropActive
      ? `${MAIN_Y_DYN}+max(0,(${MAIN_SLOT_H_DYN}-h)/2)${fmtSigned(tr.y * scaleFactor)}`
      : `${MAIN_Y_DYN}${fmtSigned(tr.y * scaleFactor)}`;
    if (blurEnabled) {
      filters.push(`[${cardInput}]split=2[m${i}][bgr${i}]`);
      filters.push(`[m${i}]scale=${mainW}:-2:flags=lanczos,setsar=1[m${i}f]`);
      const bgBlur = blurSigma > 0 ? `,gblur=sigma=${blurSigma}` : '';
      filters.push(
        `[bgr${i}]scale=${OUTPUT_W_DYN}:${OUTPUT_H_DYN}:force_original_aspect_ratio=increase:flags=lanczos,crop=${OUTPUT_W_DYN}:${OUTPUT_H_DYN}${bgBlur},eq=brightness=${BG_BRIGHTNESS}:saturation=${BG_SATURATION}[bg${i}]`
      );
    } else {
      filters.push(`[${cardInput}]scale=${mainW}:-2:flags=lanczos,setsar=1[m${i}f]`);
      filters.push(
        `color=c=black:s=${OUTPUT_W_DYN}x${OUTPUT_H_DYN}:r=${outputFps}:d=${clipDur.toFixed(3)}[bg${i}]`
      );
    }
    const cardOutput = introDuration > 0 ? `c${i}card` : `c${i}pre`;
    const yOverlayOpt = cropActive ? `'${yExpr}'` : yExpr;
    filters.push(`[bg${i}][m${i}f]overlay=x=${xExpr}:y=${yOverlayOpt},setsar=1[${cardOutput}]`);
    if (introDuration > 0) {
      filters.push(`[c${i}card][intro${i}]overlay=x=0:y=0:enable='lt(t,${introDuration.toFixed(3)})',setsar=1[c${i}pre]`);
    }

    const pipIdx = pipInputIndexByClip && pipInputIndexByClip[i];
    const pip = c.pip;
    let composedClipLabel = `c${i}pre`;
    if (pip && pip.enabled && Number.isInteger(pipIdx)) {
      const rect = getPipRect(pip, OUTPUT_W_DYN, OUTPUT_H_DYN);
      const opacity = Math.max(0.05, Math.min(1, Number(pip.opacity) ?? 1));
      const bw = pip.border ? Math.max(1, Math.round((Number(pip.borderWidth) || 4) * (OUTPUT_W_DYN / OUTPUT_W))) : 0;
      let pipChain = `[${pipIdx}:v]setpts=PTS-STARTPTS,fps=${outputFps},scale=${rect.width}:${rect.height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${rect.width}:${rect.height},format=rgba`;
      if (opacity < 0.999) {
        pipChain += `,colorchannelmixer=aa=${opacity.toFixed(3)}`;
      }
      if (bw > 0) {
        pipChain += `,pad=${rect.width + bw * 2}:${rect.height + bw * 2}:${bw}:${bw}:white`;
      }
      pipChain += `[pip${i}]`;
      filters.push(pipChain);
      const ox = bw > 0 ? Math.max(0, rect.x - bw) : rect.x;
      const oy = bw > 0 ? Math.max(0, rect.y - bw) : rect.y;
      filters.push(`[c${i}pre][pip${i}]overlay=x=${ox}:y=${oy}:format=auto:eof_action=repeat,setsar=1[c${i}pip]`);
      composedClipLabel = `c${i}pip`;
    }

    const ratingOverlayIdx = ratingOverlayInputIndexByClip && ratingOverlayInputIndexByClip[i];
    if (Number.isInteger(ratingOverlayIdx)) {
      filters.push(`[${ratingOverlayIdx}:v]scale=${OUTPUT_W_DYN}:${OUTPUT_H_DYN}:flags=lanczos,format=rgba[rating${i}]`);
      filters.push(`[${composedClipLabel}][rating${i}]overlay=x=0:y=0:format=auto:eof_action=repeat,setsar=1[c${i}ov]`);
      composedClipLabel = `c${i}ov`;
    }

    // Compose clip texts before concat/xfade so transitions move and blend texts with their clip.
    composedClipLabel = appendClipTextFilters(filters, composedClipLabel, c, i, textFiles, scaleFactor);
    filters.push(`[${composedClipLabel}]null[c${i}]`);
  }

  const clipDurations = clips.map((c) => (Number(c.sourceEnd) - Number(c.sourceStart)) / (Number(c.speed) || 1));

  if (clips.length === 1) {
    filters.push(`[c0]null[vc]`);
    filters.push(`[a0]anull[ac]`);
  } else {
    let curV = 'c0';
    let curA = 'a0';
    let cumDuration = 0;

    for (let i = 0; i < clips.length - 1; i++) {
      const nextV = `c${i + 1}`;
      const nextA = `a${i + 1}`;
      const t = resolveXfade(
        transitions && transitions[`${clips[i].id}|${clips[i + 1].id}`],
        clipDurations[i],
        clipDurations[i + 1]
      );
      const isLast = i === clips.length - 2;
      const vLabel = isLast ? 'vc' : `vc${i}`;
      const aLabel = isLast ? 'ac' : `ac${i}`;
      const hasTransition = Boolean(t.type);

      if (!hasTransition) {
        filters.push(
          `[${curV}][${curA}][${nextV}][${nextA}]concat=n=2:v=1:a=1[${vLabel}][${aLabel}]`
        );
      } else {
        const dur = t.duration.toFixed(3);
        const offset = Math.max(0, cumDuration + clipDurations[i] - t.duration).toFixed(3);
        const xfA = `xf${i}a`;
        const xfB = `xf${i}b`;
        filters.push(
          `[${curV}]settb=AVTB,fps=${outputFps},format=yuv420p,setsar=1[${xfA}]`
        );
        filters.push(
          `[${nextV}]settb=AVTB,fps=${outputFps},format=yuv420p,setsar=1[${xfB}]`
        );
        filters.push(
          `[${xfA}][${xfB}]xfade=transition=${t.type}:duration=${dur}:offset=${offset}[${vLabel}]`
        );
        filters.push(
          `[${curA}][${nextA}]acrossfade=d=${dur}:c1=tri:c2=tri[${aLabel}]`
        );
      }

      curV = vLabel;
      curA = aLabel;
      cumDuration += clipDurations[i];
      if (hasTransition) cumDuration -= t.duration;
    }
  }

  filters.push(`[vc]null[${outV}]`);
  filters.push(`[ac]anull[${outA}]`);

  return filters.join(';');
}

function runPipeline({ inputPaths, clips, transitions, meta, outputPath, onLog, onProgress, exportConfig, pipInputIndexByClip, ratingOverlayInputIndexByClip }) {
  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const textFiles = writeTextFiles(clips, runId);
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
    inputSeekOffsets
  );

  const clipDurations = clips.map((c) => (Number(c.sourceEnd) - Number(c.sourceStart)) / (Number(c.speed) || 1));
  let totalDuration = clipDurations.reduce((sum, d) => sum + d, 0);
  for (let i = 0; i < clips.length - 1; i++) {
    const t = resolveXfade(
      transitions && transitions[`${clips[i].id}|${clips[i + 1].id}`],
      clipDurations[i],
      clipDurations[i + 1]
    );
    if (t.type) totalDuration -= t.duration;
  }
  totalDuration = Math.max(0.05, totalDuration);
  const totalFrames = Math.max(1, Math.round(totalDuration * encoding.fps));

  const runner = runFfmpeg({
    inputPaths,
    inputOptions,
    filterGraph,
    outputPath,
    encoding,
    audioRate: AUDIO_RATE,
    totalDuration,
    totalFrames,
    onLog,
    onProgress,
  });
  const promise = runner.finally(() => cleanupTextFiles(textFiles));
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
  FONT_PICKER_OPTIONS,
  resolveFont,
};
