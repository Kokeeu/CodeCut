import {
  DEFAULT_TEXT_STYLE,
  nextId,
  type TemplateDef,
  type TemplateTextDef,
  type TextStyleDefaults,
  type TransformSpec,
} from './projectDefaults.ts';
import { getCollaborativeFields, isEmptySongField, parseSongFilename, type CollaborativeClipLike } from './collaborativeProject.ts';
import { resolveTemplateWithTheme } from './templateThemes.ts';
import type { CollaborativeParticipantLike } from './collaborativeRanking.ts';

const STYLE_KEYS = Object.keys(DEFAULT_TEXT_STYLE) as Array<keyof TextStyleDefaults>;

export interface RankOrderOption {
  value: 'descending' | 'ascending' | 'plain-descending' | 'plain-ascending';
  label: string;
}

export const RANK_ORDER_OPTIONS: RankOrderOption[] = [
  { value: 'descending', label: 'Cuenta regresiva (#05 → #01)' },
  { value: 'ascending', label: 'Ascendente (#01 → #05)' },
  { value: 'plain-descending', label: 'Numérico regresivo (5. → 1.)' },
  { value: 'plain-ascending', label: 'Numérico ascendente (1. → 5.)' },
];

export const DEFAULT_OUTRO_TEXTS: TemplateTextDef[] = [
  {
    id: 'tpl-outro-1',
    phase: 'outro',
    themeRole: 'pill-accent',
    badgeStyle: 'auto',
    text: '¿CUÁL FUE TU FAVORITO?',
    x: 540,
    y: 632,
    size: 28,
    font: 'spacegrotesk',
    color: '#060b15',
    align: 'center',
    uppercase: true,
    letterSpacing: 2.5,
    bgEnabled: true,
    bgColor: '#22d3ee',
    bgPaddingX: 24,
    bgPaddingY: 9,
    bgRadius: 999,
    bgOpacity: 0.96,
    animation: { type: 'pop', duration: 0.35 },
    outAnimation: { type: 'fade-out', duration: 0.2 },
    delaySec: 0,
  },
  {
    id: 'tpl-outro-2',
    phase: 'outro',
    themeRole: 'hero',
    text: 'SÍGUEME PARA MÁS',
    x: 540,
    y: 750,
    size: 104,
    font: 'anton',
    color: '#ffffff',
    align: 'center',
    maxWidth: 920,
    autoFit: true,
    strokeEnabled: true,
    strokeColor: '#060b15',
    strokeWidth: 4,
    shadowEnabled: true,
    shadowColor: '#060b15',
    shadowBlur: 16,
    shadowOffsetY: 5,
    animation: { type: 'slide-up', duration: 0.4 },
    outAnimation: { type: 'fade-out', duration: 0.2 },
    delaySec: 0.1,
  },
  {
    id: 'tpl-outro-3',
    phase: 'outro',
    themeRole: 'pill-dark',
    badgeStyle: 'auto',
    text: 'GUARDA Y COMENTA ABAJO',
    x: 540,
    y: 950,
    size: 30,
    font: 'jetbrainsmono',
    color: '#e2e8f0',
    align: 'center',
    uppercase: true,
    letterSpacing: 2,
    bgEnabled: true,
    bgColor: '#060b15',
    bgPaddingX: 22,
    bgPaddingY: 10,
    bgRadius: 10,
    bgOpacity: 0.84,
    bgBorderWidth: 1.5,
    bgBorderColor: '#22d3ee',
    animation: { type: 'fade-in', duration: 0.4 },
    outAnimation: { type: 'fade-out', duration: 0.2 },
    delaySec: 0.25,
  },
];

export interface ResolvePhaseOptions {
  forcedPhase?: string | null;
  clipCount?: number;
  includeOutro?: boolean;
}

export interface ResolveAutoTextOptions {
  mainIndex?: number;
  mainCount?: number;
  rankOrder?: string | null;
}

export interface ApplyClipTemplateOptions extends ResolvePhaseOptions, ResolveAutoTextOptions {
  themeId?: string | null;
  includeIntro?: boolean;
  fileName?: string;
  filenameFormat?: string;
  defaultArtist?: string;
  title?: string;
  previousData?: Record<string, string>;
  autofillFromFile?: boolean;
}

export interface TemplateClipLike extends CollaborativeClipLike {
  sourceStart?: number;
  sourceEnd?: number;
  speed?: number;
  templatePhase?: string;
  transform?: TransformSpec;
  texts?: Array<{
    id: string;
    text?: string;
    autoRank?: unknown;
    autoLabel?: unknown;
    startOffset?: number;
    endOffset?: number | null;
    [key: string]: unknown;
  }>;
}

export function resolveTemplatePhase(
  template: Pick<TemplateDef, 'clipSequence'> | null | undefined,
  clipIndex = 0,
  includeIntro = true,
  options: ResolvePhaseOptions = {},
): string | null {
  if (options.forcedPhase) return options.forcedPhase;
  const clipCount = Number.isInteger(options.clipCount) ? (options.clipCount as number) : 0;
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

function pickTextStyle(text: Record<string, unknown>): TextStyleDefaults {
  const style: Record<string, unknown> = { ...DEFAULT_TEXT_STYLE };
  for (const key of STYLE_KEYS) {
    if (text[key] !== undefined) style[key] = text[key];
  }
  return style as unknown as TextStyleDefaults;
}

export function resolveAutoText(
  text: { text?: string; autoRank?: unknown; autoLabel?: unknown },
  options: ResolveAutoTextOptions = {},
): string {
  const mainIndex = Number.isInteger(options.mainIndex) ? (options.mainIndex as number) : 0;
  const mainCount = Math.max(1, Number.isInteger(options.mainCount) ? (options.mainCount as number) : 1);
  const rankMode = options.rankOrder || text.autoRank;
  if (text.autoRank) {
    if (rankMode === 'ascending') {
      return `#${String(mainIndex + 1).padStart(2, '0')}`;
    }
    if (rankMode === 'plain-descending') {
      return `${Math.max(1, mainCount - mainIndex)}.`;
    }
    if (rankMode === 'plain-ascending') {
      return `${mainIndex + 1}.`;
    }
    return `#${String(Math.max(1, mainCount - mainIndex)).padStart(2, '0')}`;
  }
  if (text.autoLabel === 'opening') {
    return `OPENING #${String(mainIndex + 1).padStart(2, '0')}`;
  }
  if (text.autoLabel === 'scene') {
    return `${String(mainIndex + 1).padStart(2, '0')}  •  ESCENA`;
  }
  if (text.autoLabel === 'round') {
    return `ROUND #${String(mainIndex + 1).padStart(2, '0')}`;
  }
  if (text.autoLabel === 'top-count') {
    return `TOP ${mainCount}`;
  }
  return text.text ?? '';
}

export function resequenceTemplateClips<T extends TemplateClipLike>(
  clips: T[],
  rankOrder: string | null = null,
): T[] {
  if (!Array.isArray(clips) || clips.length === 0) return clips;
  const mainCount = clips.filter((clip) => clip.templatePhase !== 'intro' && clip.templatePhase !== 'outro').length || clips.length;
  let mainIndex = 0;
  let changed = false;

  const next = clips.map((clip) => {
    const isIntroOrOutro = clip.templatePhase === 'intro' || clip.templatePhase === 'outro';
    const index = isIntroOrOutro ? 0 : mainIndex;
    if (!isIntroOrOutro) mainIndex += 1;

    let clipChanged = false;
    const texts = (clip.texts || []).map((text) => {
      if (isIntroOrOutro) {
        if (text.autoLabel !== 'top-count') return text;
        const value = resolveAutoText(text, { mainIndex: 0, mainCount });
        if (value === text.text) return text;
        clipChanged = true;
        return { ...text, text: value };
      }
      if (!text.autoRank && !text.autoLabel) return text;
      const value = resolveAutoText(text, { mainIndex: index, mainCount, rankOrder });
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

function resolveTextAnimation(
  animation: { type?: string; duration?: number } | null | undefined,
  availableOutputSec: number,
): { type: string; duration: number } | null {
  if (!animation || !animation.type) return null;
  const baseDur = Math.max(0.1, Number(animation.duration) || 0.5);
  if (animation.type === 'karaoke' || animation.type === 'typewriter') {
    const capped = Math.min(baseDur, Math.max(0.4, availableOutputSec * 0.85));
    return { type: animation.type, duration: Math.round(capped * 10) / 10 };
  }
  const capped = Math.min(baseDur, Math.max(0.15, availableOutputSec * 0.6));
  return { type: animation.type, duration: Math.round(capped * 10) / 10 };
}

export function applyClipTemplate<T extends TemplateClipLike>(
  clip: T,
  rawTemplate: TemplateDef,
  clipIndex = 0,
  participants: CollaborativeParticipantLike[] = [],
  options: ApplyClipTemplateOptions = {},
): T {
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
    ? (themedOutroTexts || [])
    : phase
      ? (template.texts || []).filter((text) => text.phase === phase)
      : (template.texts || []);
  const previousFields = template.collaborativeRanking ? getCollaborativeFields(clip) : {};
  const parsedFromFile = !isOutro && options.fileName
    ? parseSongFilename(options.fileName, options.filenameFormat || 'artist-song')
    : { song: '', artist: '', subject: '' };
  const song = { ...parsedFromFile };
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
      if (isCollaborativeSong && (text.collaborativeField === 'song' || text.collaborativeField === 'artist')) {
        const field = text.collaborativeField;
        resolvedText = isEmptySongField(field, previousFields[field]?.text)
          ? (song[field] || text.text)
          : (previousFields[field]?.text ?? text.text);
      } else if (template.collaborativeRanking && text.collaborativeField) {
        if (text.collaborativeField === 'heading' && typeof options.title === 'string') {
          resolvedText = options.title;
        } else {
          const cf = text.collaborativeField as keyof typeof previousFields;
          resolvedText = previousFields[cf]?.text ?? resolvedText;
        }
      }
      if (!template.collaborativeRanking && text.dataKey && !text.autoRank && !text.autoLabel) {
        const previousValue = options.previousData?.[text.dataKey];
        if (typeof previousValue === 'string' && previousValue.trim()) {
          resolvedText = previousValue;
        } else if (options.autofillFromFile !== false && !isIntro && !isOutro) {
          if (text.dataKey === 'song' && song.song) resolvedText = song.song;
          else if (text.dataKey === 'artist' && song.artist) resolvedText = song.artist;
          else if (text.dataKey === 'header' && song.song) {
            resolvedText = song.artist ? `${song.song} — ${song.artist}` : song.song;
          }
        }
      }

      return {
        ...pickTextStyle(text as unknown as Record<string, unknown>),
        id: nextId('text'),
        text: resolvedText,
        ...(text.collaborativeField ? { collaborativeField: text.collaborativeField } : {}),
        ...(text.themeRole ? { themeRole: text.themeRole } : {}),
        ...(text.dataKey ? { dataKey: text.dataKey } : {}),
        ...(text.dataLabel ? { dataLabel: text.dataLabel } : {}),
        ...(text.autoRank ? { autoRank: options.rankOrder || text.autoRank } : {}),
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

export function sliceClipTexts<T extends { startOffset?: number; endOffset?: number | null; [key: string]: unknown }>(
  texts: T[] | null | undefined,
  start: number,
  end: number,
): Array<T & { id: string; startOffset: number; endOffset: number }> {
  return (texts || []).map((text) => ({
    ...text,
    id: nextId('text'),
    startOffset: Math.max(0, (text.startOffset ?? 0) - start),
    endOffset: Math.min(end - start, (text.endOffset ?? end) - start),
  })).filter((text) => text.endOffset > text.startOffset);
}
