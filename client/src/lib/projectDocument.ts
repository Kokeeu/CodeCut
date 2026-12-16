import {
  DEFAULT_META,
  DEFAULT_TRANSITION,
  TEMPLATES,
  type AudioSpec,
  type PipSpec,
  type TextAnimationSpec,
  type TransformSpec,
} from './projectDefaults.ts';
import { loadCustomTemplates } from './customTemplates.ts';
import { sanitizeTransition } from './transitions.ts';
import { normalizeCrop } from './crop.ts';
import { applyThemeToDocument } from './templateThemes.ts';
import {
  getCollaborativeFields,
  syncCollaborativeDocument,
  updateCollaborativeDocument,
  type CollaborativeRankingMeta,
  type CollaborativeRatingState,
  type CollaborativeUpdatePatch,
} from './collaborativeProject.ts';
import { resequenceTemplateClips } from './clipTemplates.ts';
import type { TransitionSpec } from './transitions.ts';

export interface ProjectText {
  id: string;
  text?: string;
  x?: number;
  y?: number;
  size?: number;
  font?: string;
  color?: string;
  align?: string;
  startOffset?: number;
  endOffset?: number | null;
  animation?: TextAnimationSpec | null;
  outAnimation?: TextAnimationSpec | null;
  hidden?: boolean;
  dataKey?: string;
  dataLabel?: string;
  copyGroupId?: string;
  themeRole?: string;
  collaborativeField?: string;
  autoRank?: unknown;
  autoLabel?: unknown;
  [key: string]: unknown;
}

export interface ProjectClip {
  id: string;
  fileId?: string;
  sourceStart?: number;
  sourceEnd?: number;
  introEnd?: number;
  speed?: number;
  templatePhase?: string;
  videoLayout?: string;
  transform?: TransformSpec;
  audio?: AudioSpec;
  pip?: PipSpec;
  texts?: ProjectText[];
  crop?: unknown;
  collaborativeRating?: CollaborativeRatingState | null;
  [key: string]: unknown;
}

export interface ProjectMeta {
  blur?: number;
  blurEnabled?: boolean;
  scrimTop?: number;
  scrimBottom?: number;
  progressBar?: boolean;
  progressBarColor?: string | null;
  frameBorder?: boolean;
  frameBorderColor?: string | null;
  templateId?: string | null;
  themeId?: string | null;
  rankOrder?: string;
  collaborativeRanking?: CollaborativeRankingMeta | null;
  [key: string]: unknown;
}

export interface ProjectDocument {
  clips: ProjectClip[];
  transitions: TransitionSpec[];
  meta: ProjectMeta;
}

export interface ProjectAction {
  type: string;
  [key: string]: unknown;
}

const RESEQUENCE_ACTIONS = new Set([
  'clip/first-added',
  'clip/added',
  'clip/deleted',
  'clip/duplicated',
  'clips/reordered',
  'clip/split',
  'clip/updated',
  'meta/rank-order-updated',
]);

function alignTextsToTrim(
  texts: ProjectText[] | undefined,
  oldDuration: number,
  newDuration: number,
): ProjectText[] | undefined {
  if (!Array.isArray(texts) || texts.length === 0) return texts;
  const safeNew = Math.max(0.05, newDuration);
  return texts.map((text) => {
    const reachedOldEnd = text.endOffset == null || Number(text.endOffset) >= oldDuration - 0.05;
    const nextEnd = reachedOldEnd
      ? safeNew
      : Math.min(safeNew, Math.max(0.05, Number(text.endOffset) || safeNew));
    const maxStart = Math.max(0, nextEnd - 0.05);
    const nextStart = Math.max(0, Math.min(Number(text.startOffset) || 0, maxStart));
    return {
      ...text,
      startOffset: nextStart,
      endOffset: nextEnd,
    };
  });
}

export function createEmptyDocument(): ProjectDocument {
  return {
    clips: [],
    transitions: [],
    meta: { ...DEFAULT_META },
  };
}

export function normalizeTransitions(raw: unknown, clipCount: number): TransitionSpec[] {
  const transitions = ((raw as TransitionSpec[] | undefined) || []).map((transition) => sanitizeTransition(transition));
  const expected = Math.max(0, clipCount - 1);
  while (transitions.length < expected) transitions.push({ ...DEFAULT_TRANSITION });
  transitions.length = expected;
  return transitions;
}

function updateClip(clips: ProjectClip[], clipId: string, update: Record<string, unknown>): ProjectClip[] {
  return clips.map((clip) => (
    clip.id === clipId ? { ...clip, ...update } : clip
  ));
}

export function reduceProjectDocument(document: ProjectDocument, action: ProjectAction): ProjectDocument {
  let next = reduceDocumentAction(document, action);
  if (RESEQUENCE_ACTIONS.has(action.type) && (next.clips !== document.clips || next.meta?.rankOrder !== document.meta?.rankOrder)) {
    const resequenced = resequenceTemplateClips(next.clips, next.meta?.rankOrder || null);
    if (resequenced !== next.clips) next = { ...next, clips: resequenced };
  }
  const patch = action.patch as { text?: unknown } | undefined;
  if (action.type === 'text/updated' && typeof patch?.text === 'string' && next.meta?.collaborativeRanking?.enabled) {
    const clip = document.clips.find((item) => item.id === (action.clipId as string));
    const fields = clip ? getCollaborativeFields(clip) : {};
    const settings = fields.heading?.id === action.textId ? { title: patch.text }
      : fields.position?.id === action.textId ? { rankOrder: 'manual' } : null;
    if (settings) next = updateCollaborativeDocument(next, { settings });
  }
  return syncCollaborativeDocument(next);
}

function reduceDocumentAction(document: ProjectDocument, action: ProjectAction): ProjectDocument {
  switch (action.type) {
    case 'ranking/updated':
      return updateCollaborativeDocument(document, action.patch as CollaborativeUpdatePatch);

    case 'meta/replaced':
      return { ...document, meta: action.meta as ProjectMeta };

    case 'clip/first-added':
      if (document.clips.length > 0) return document;
      return { ...document, clips: [action.clip as ProjectClip], transitions: [] };

    case 'clip/added':
      return {
        ...document,
        clips: [...document.clips, action.clip as ProjectClip],
        transitions: document.clips.length === 0
          ? []
          : [...document.transitions, { ...DEFAULT_TRANSITION }],
      };

    case 'clip/deleted': {
      const index = document.clips.findIndex((clip) => clip.id === (action.clipId as string));
      if (index < 0 || document.clips.length <= 1) return document;
      const clips = document.clips.filter((clip) => clip.id !== (action.clipId as string));
      const transitions = [...document.transitions];
      transitions.splice(index === 0 ? 0 : index - 1, 1);
      return { ...document, clips, transitions };
    }

    case 'clip/duplicated': {
      const index = document.clips.findIndex((clip) => clip.id === (action.sourceClipId as string));
      if (index < 0) return document;
      const clips = [...document.clips];
      clips.splice(index + 1, 0, action.clip as ProjectClip);
      const transitions = [...document.transitions];
      transitions.splice(index, 0, { ...DEFAULT_TRANSITION });
      return { ...document, clips, transitions };
    }

    case 'clips/reordered': {
      const oldIds = document.clips.map((clip) => clip.id);
      const newClips = action.clips as ProjectClip[];
      const newIds = newClips.map((clip) => clip.id);
      if (oldIds.length !== newIds.length) {
        return {
          ...document,
          clips: newClips,
          transitions: normalizeTransitions(document.transitions, newClips.length),
        };
      }
      const transitions: TransitionSpec[] = [];
      for (let index = 0; index < newIds.length - 1; index += 1) {
        const oldIndex = oldIds.indexOf(newIds[index]);
        const nextOldIndex = oldIds.indexOf(newIds[index + 1]);
        if (oldIndex >= 0 && oldIndex === nextOldIndex - 1 && oldIndex < document.transitions.length) {
          transitions.push(document.transitions[oldIndex] || { ...DEFAULT_TRANSITION });
        } else {
          transitions.push({ ...DEFAULT_TRANSITION });
        }
      }
      return { ...document, clips: newClips, transitions };
    }

    case 'clip/updated':
      return {
        ...document,
        clips: updateClip(document.clips, action.clipId as string, action.patch as Record<string, unknown>),
      };

    case 'clip/trimmed': {
      const maximum = Number.isFinite(action.maxDuration) ? (action.maxDuration as number) : (action.sourceEnd as number);
      const sourceStart = Math.max(0, Math.min(Number(action.sourceStart), maximum - 0.1));
      const sourceEnd = Math.max(sourceStart + 0.05, Math.min(Number(action.sourceEnd), maximum));
      const newDuration = sourceEnd - sourceStart;
      return {
        ...document,
        clips: document.clips.map((clip) => {
          if (clip.id !== (action.clipId as string)) return clip;
          const oldDuration = Math.max(0, (Number(clip.sourceEnd) || 0) - (Number(clip.sourceStart) || 0));
          return {
            ...clip,
            sourceStart,
            sourceEnd,
            texts: alignTextsToTrim(clip.texts, oldDuration, newDuration),
          };
        }),
      };
    }

    case 'clips/crops-updated': {
      const cropsById = (action.cropsById || {}) as Record<string, unknown>;
      return {
        ...document,
        clips: document.clips.map((clip) => (
          Object.prototype.hasOwnProperty.call(cropsById, clip.id)
            ? { ...clip, crop: normalizeCrop(cropsById[clip.id]) }
            : clip
        )),
      };
    }

    case 'clip/rating-updated':
      return {
        ...document,
        clips: document.clips.map((clip) => (
          clip.id === (action.clipId as string)
            ? {
                ...clip,
                collaborativeRating: {
                  enabled: true,
                  scores: {},
                  ...(clip.collaborativeRating || {}),
                  ...(action.patch as Record<string, unknown>),
                },
              }
            : clip
        )),
      };

    case 'text/added':
      return {
        ...document,
        clips: document.clips.map((clip) => (
          clip.id === (action.clipId as string)
            ? { ...clip, texts: [...(clip.texts || []), action.text as ProjectText] }
            : clip
        )),
      };

    case 'text/updated':
      return {
        ...document,
        clips: document.clips.map((clip) => {
          if (clip.id !== (action.clipId as string)) return clip;
          const patch = action.patch as Record<string, unknown>;
          return {
            ...clip,
            texts: (clip.texts || []).map((text) => {
              if (text.id !== (action.textId as string)) return text;
              if (typeof patch.text !== 'string') return { ...text, ...patch };
              const { autoRank: _autoRank, autoLabel: _autoLabel, ...rest } = text;
              return { ...rest, ...patch } as ProjectText;
            }),
          };
        }),
      };

    case 'texts/reordered': {
      const order = new Map(((action.textIds || []) as string[]).map((id, index) => [id, index]));
      return {
        ...document,
        clips: document.clips.map((clip) => {
          if (clip.id !== (action.clipId as string)) return clip;
          const texts = [...(clip.texts || [])]
            .sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER));
          return { ...clip, texts };
        }),
      };
    }

    case 'texts/style-applied': {
      if (!action.style) return document;
      const style = action.style as Record<string, unknown>;
      const dataKey = action.dataKey as string | undefined;
      const copyGroupId = action.copyGroupId as string | undefined;
      const themeRole = action.themeRole as string | undefined;
      if (!dataKey && !copyGroupId && !themeRole) return document;
      const matches = (text: ProjectText) => (
        (dataKey && text.dataKey === dataKey)
        || (copyGroupId && text.copyGroupId === copyGroupId)
        || (!dataKey && !copyGroupId && themeRole && text.themeRole === themeRole)
      );
      return {
        ...document,
        clips: document.clips.map((clip) => ({
          ...clip,
          texts: (clip.texts || []).map((text) => (
            matches(text) ? { ...text, ...style } : text
          )),
        })),
      };
    }

    case 'text/copied-to-all': {
      const sourceClipId = action.sourceClipId as string;
      const sourceTextId = action.sourceTextId as string;
      const copyGroupId = action.copyGroupId as string | undefined;
      const clonesByClipId = action.clonesByClipId as Record<string, ProjectText> | undefined;
      if (!copyGroupId || !clonesByClipId) return document;
      return {
        ...document,
        clips: document.clips.map((clip) => {
          if (clip.id === sourceClipId) {
            return {
              ...clip,
              texts: (clip.texts || []).map((text) => (
                text.id === sourceTextId ? { ...text, copyGroupId } : text
              )),
            };
          }
          const clone = clonesByClipId[clip.id];
          if (!clone) return clip;
          const existingIdx = (clip.texts || []).findIndex((text) => text.copyGroupId === copyGroupId);
          if (existingIdx >= 0) {
            const nextTexts = [...(clip.texts || [])];
            nextTexts[existingIdx] = {
              ...clone,
              id: (clip.texts as ProjectText[])[existingIdx].id,
            };
            return { ...clip, texts: nextTexts };
          }
          return {
            ...clip,
            texts: [...(clip.texts || []), clone],
          };
        }),
      };
    }

    case 'texts/content-synced': {
      if (!action.dataKey || typeof action.text !== 'string') return document;
      const dataKey = action.dataKey as string;
      const textValue = action.text;
      return {
        ...document,
        clips: document.clips.map((clip) => ({
          ...clip,
          texts: (clip.texts || []).map((text) => {
            if (text.dataKey !== dataKey) return text;
            const { autoRank: _autoRank, autoLabel: _autoLabel, ...rest } = text;
            return { ...rest, text: textValue } as ProjectText;
          }),
        })),
      };
    }

    case 'texts/batch-updated': {
      const updatesByClip = (action.updatesByClip || {}) as Record<string, Record<string, Record<string, unknown>>>;
      return {
        ...document,
        clips: document.clips.map((clip) => {
          const textUpdates = updatesByClip[clip.id];
          if (!textUpdates) return clip;
          return {
            ...clip,
            texts: (clip.texts || []).map((text) => {
              const patch = textUpdates[text.id];
              if (!patch) return text;
              if (typeof patch.text === 'string') {
                const { autoRank: _autoRank, autoLabel: _autoLabel, ...rest } = text;
                return { ...rest, ...patch } as ProjectText;
              }
              return { ...text, ...patch };
            }),
          };
        }),
      };
    }

    case 'meta/rank-order-updated': {
      const nextOrder = (action.rankOrder as string | undefined) || 'descending';
      return {
        ...document,
        meta: {
          ...document.meta,
          rankOrder: nextOrder,
        },
        clips: document.clips.map((clip) => ({
          ...clip,
          texts: (clip.texts || []).map((text) => (
            text.autoRank ? { ...text, autoRank: nextOrder } : text
          )),
        })),
      };
    }

    case 'text/deleted':
      return {
        ...document,
        clips: document.clips.map((clip) => (
          clip.id === (action.clipId as string)
            ? { ...clip, texts: (clip.texts || []).filter((text) => text.id !== (action.textId as string)) }
            : clip
        )),
      };

    case 'clip/split': {
      const index = document.clips.findIndex((clip) => clip.id === (action.clipId as string));
      if (index < 0) return document;
      const clips = [...document.clips];
      clips.splice(index, 1, action.leftClip as ProjectClip, action.rightClip as ProjectClip);
      const transitions = [...document.transitions];
      transitions.splice(index, 0, { ...DEFAULT_TRANSITION });
      return { ...document, clips, transitions };
    }

    case 'transition/updated': {
      const index = action.index as number;
      if (index < 0 || index >= Math.max(0, document.clips.length - 1)) return document;
      const transitions = [...document.transitions];
      transitions[index] = sanitizeTransition(action.transition as TransitionSpec);
      return { ...document, transitions };
    }

    case 'transitions/all-updated': {
      const count = Math.max(0, document.clips.length - 1);
      if (count === 0) return document;
      const sanitized = sanitizeTransition(action.transition as TransitionSpec);
      const transitions = Array.from({ length: count }, () => ({ ...sanitized }));
      return { ...document, transitions };
    }

    case 'template/applied': {
      const clips = action.clips as ProjectClip[];
      return {
        ...document,
        clips,
        meta: action.meta as ProjectMeta,
        ...(action.transitions
          ? { transitions: normalizeTransitions(action.transitions, clips.length) }
          : {}),
      };
    }

    case 'theme/applied':
      return applyThemeToDocument(document, action.themeId as string, [...TEMPLATES, ...loadCustomTemplates()]);

    case 'document/replaced': {
      const replaced = action.document as ProjectDocument;
      return {
        clips: replaced.clips || [],
        transitions: normalizeTransitions(
          replaced.transitions,
          (replaced.clips || []).length
        ),
        meta: replaced.meta || { ...DEFAULT_META },
      };
    }

    default:
      return document;
  }
}

