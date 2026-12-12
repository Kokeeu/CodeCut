import { DEFAULT_TEXT_STYLE, nextId } from './projectDefaults.js';
import { getCollaborativeFields, isEmptySongField, parseSongFilename } from './collaborativeProject.js';
import { resolveTemplateWithTheme } from './templateThemes.js';

const STYLE_KEYS = Object.keys(DEFAULT_TEXT_STYLE);

export const DEFAULT_OUTRO_TEXTS = [
  {
    id: 'tpl-outro-1',
    phase: 'outro',
    themeRole: 'pill-accent',
    text: '¿CUÁL FUE TU FAVORITO?',
    x: 540,
    y: 660,
    size: 32,
    font: 'montserrat',
    color: '#060b15',
    align: 'center',
    bgEnabled: true,
    bgColor: '#22d3ee',
    bgPadding: 14,
    bgRadius: 10,
    bgOpacity: 0.96,
    animation: { type: 'scale-in', duration: 0.35 },
    delaySec: 0,
  },
  {
    id: 'tpl-outro-2',
    phase: 'outro',
    themeRole: 'hero',
    text: 'SÍGUEME PARA MÁS',
    x: 540,
    y: 770,
    size: 104,
    font: 'anton',
    color: '#ffffff',
    align: 'center',
    strokeEnabled: true,
    strokeColor: '#060b15',
    strokeWidth: 5,
    animation: { type: 'slide-up', duration: 0.4 },
    delaySec: 0.1,
  },
  {
    id: 'tpl-outro-3',
    phase: 'outro',
    themeRole: 'pill-dark',
    text: 'GUARDA Y COMENTA ABAJO',
    x: 540,
    y: 960,
    size: 34,
    font: 'montserrat',
    color: '#e2e8f0',
    align: 'center',
    bgEnabled: true,
    bgColor: '#060b15',
    bgPadding: 14,
    bgRadius: 10,
    bgOpacity: 0.82,
    animation: { type: 'fade-in', duration: 0.4 },
    delaySec: 0.25,
  },
];

export function resolveTemplatePhase(template, clipIndex = 0, includeIntro = true, options = {}) {
  const clipCount = Number.isInteger(options.clipCount) ? options.clipCount : 0;
  if (options.includeOutro && clipCount >= 2 && clipIndex === clipCount - 1) {
    return 'outro';
  }
  const sequence = template?.clipSequence;
  if (!sequence || sequence.length === 0) return null;
  if (!includeIntro) {
    return sequence.find((phase) => phase !== 'intro' && phase !== 'outro') || sequence[sequence.length - 1];
  }
  return sequence[Math.min(clipIndex, sequence.length - 1)];
}

function pickTextStyle(text) {
  const style = { ...DEFAULT_TEXT_STYLE };
  for (const key of STYLE_KEYS) {
    if (text[key] !== undefined) style[key] = text[key];
  }
  return style;
}

export function resolveAutoText(text, options = {}) {
  const mainIndex = Number.isInteger(options.mainIndex) ? options.mainIndex : 0;
  const mainCount = Math.max(1, Number.isInteger(options.mainCount) ? options.mainCount : 1);
  if (text.autoRank === 'descending') {
    return `#${String(Math.max(1, mainCount - mainIndex)).padStart(2, '0')}`;
  }
  if (text.autoRank === 'ascending') {
    return `#${String(mainIndex + 1).padStart(2, '0')}`;
  }
  if (text.autoLabel === 'opening') {
    return `OPENING #${String(mainIndex + 1).padStart(2, '0')}`;
  }
  if (text.autoLabel === 'scene') {
    return `${String(mainIndex + 1).padStart(2, '0')}  •  ESCENA`;
  }
  return text.text;
}

export function resequenceTemplateClips(clips) {
  if (!Array.isArray(clips) || clips.length === 0) return clips;
  const mainCount = clips.filter((clip) => clip.templatePhase !== 'intro' && clip.templatePhase !== 'outro').length || clips.length;
  let mainIndex = 0;
  let changed = false;

  const next = clips.map((clip) => {
    if (clip.templatePhase === 'intro' || clip.templatePhase === 'outro') return clip;
    const index = mainIndex;
    mainIndex += 1;
    let clipChanged = false;
    const texts = (clip.texts || []).map((text) => {
      if (!text.autoRank && !text.autoLabel) return text;
      const value = resolveAutoText(text, { mainIndex: index, mainCount });
      if (value === text.text) return text;
      clipChanged = true;
      return { ...text, text: value };
    });
    if (!clipChanged) return clip;
    changed = true;
    return { ...clip, texts };
  });

  return changed ? next : clips;
}

function resolveTextAnimation(animation, availableOutputSec) {
  if (!animation || !animation.type) return null;
  const baseDur = Math.max(0.1, Number(animation.duration) || 0.5);
  if (animation.type === 'karaoke' || animation.type === 'typewriter') {
    const capped = Math.min(baseDur, Math.max(0.4, availableOutputSec * 0.85));
    return { type: animation.type, duration: Math.round(capped * 10) / 10 };
  }
  const capped = Math.min(baseDur, Math.max(0.15, availableOutputSec * 0.6));
  return { type: animation.type, duration: Math.round(capped * 10) / 10 };
}

export function applyClipTemplate(clip, rawTemplate, clipIndex = 0, participants = [], options = {}) {
  const template = options.themeId ? resolveTemplateWithTheme(rawTemplate, options.themeId) : rawTemplate;
  const duration = Math.max(0.1, (Number(clip.sourceEnd) || 0) - (Number(clip.sourceStart) || 0));
  const speed = Number(clip.speed) || 1;
  const includeIntro = options.includeIntro !== false;
  const phase = resolveTemplatePhase(template, clipIndex, includeIntro, options);
  const isIntro = phase === 'intro';
  const isOutro = phase === 'outro';
  const isCollaborativeSong = Boolean(template.collaborativeRanking) && !isIntro && !isOutro;
  const rawOutroSource = template.outroTexts?.length ? template.outroTexts : DEFAULT_OUTRO_TEXTS;
  const themedOutroTexts = isOutro
    ? resolveTemplateWithTheme({ ...template, texts: rawOutroSource }, options.themeId).texts
    : [];
  const texts = isOutro
    ? themedOutroTexts
    : phase
      ? template.texts.filter((text) => text.phase === phase)
      : template.texts;
  const previousFields = template.collaborativeRanking ? getCollaborativeFields(clip) : {};
  const song = isCollaborativeSong ? parseSongFilename(options.fileName, options.filenameFormat) : {};
  if (isCollaborativeSong && !song.artist) song.artist = options.defaultArtist || '';

  return {
    ...clip,
    introEnd: undefined,
    templatePhase: phase || undefined,
    videoLayout: isIntro || isOutro ? 'cover' : (template.mainVideoLayout || undefined),
    collaborativeRating: isCollaborativeSong
      ? {
          enabled: true,
          ...clip.collaborativeRating,
          scores: Object.fromEntries(participants.map((participant) => [
            participant.id,
            clip.collaborativeRating?.scores?.[participant.id] ?? '',
          ])),
        }
      : null,
    transform: template.transform ? { ...template.transform } : clip.transform,
    texts: texts.map((text) => {
      const delaySource = Math.max(0, Number(text.delaySec) || 0) * speed;
      const startOffset = Math.min(delaySource, Math.max(0, duration - 0.25));
      const availableOutputSec = Math.max(0.1, (duration - startOffset) / speed);

      let resolvedText = resolveAutoText(text, options);
      if (isCollaborativeSong && ['song', 'artist'].includes(text.collaborativeField)) {
        resolvedText = isEmptySongField(text.collaborativeField, previousFields[text.collaborativeField]?.text)
          ? (song[text.collaborativeField] || text.text)
          : (previousFields[text.collaborativeField]?.text ?? text.text);
      } else if (template.collaborativeRanking && text.collaborativeField) {
        if (text.collaborativeField === 'heading' && typeof options.title === 'string') {
          resolvedText = options.title;
        } else {
          resolvedText = previousFields[text.collaborativeField]?.text ?? resolvedText;
        }
      }
      if (!template.collaborativeRanking && text.dataKey && !text.autoRank && !text.autoLabel) {
        const previousValue = options.previousData?.[text.dataKey];
        if (typeof previousValue === 'string' && previousValue.trim()) resolvedText = previousValue;
      }

      return {
        ...pickTextStyle(text),
        id: nextId('text'),
        text: resolvedText,
        ...(text.collaborativeField ? { collaborativeField: text.collaborativeField } : {}),
        ...(text.themeRole ? { themeRole: text.themeRole } : {}),
        ...(text.dataKey ? { dataKey: text.dataKey } : {}),
        ...(text.dataLabel ? { dataLabel: text.dataLabel } : {}),
        ...(text.autoRank ? { autoRank: text.autoRank } : {}),
        ...(text.autoLabel ? { autoLabel: text.autoLabel } : {}),
        x: text.x,
        y: text.y,
        size: text.size,
        font: text.font || template.font,
        color: text.color || template.color,
        align: text.align || 'left',
        startOffset,
        endOffset: duration,
        animation: resolveTextAnimation(text.animation, availableOutputSec),
      };
    }),
  };
}

export function sliceClipTexts(texts, start, end) {
  return (texts || []).map((text) => ({
    ...text,
    id: nextId('text'),
    startOffset: Math.max(0, (text.startOffset ?? 0) - start),
    endOffset: Math.min(end - start, (text.endOffset ?? end) - start),
  })).filter((text) => text.endOffset > text.startOffset);
}
