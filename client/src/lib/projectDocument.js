import { DEFAULT_META, DEFAULT_TRANSITION, TEMPLATES } from './projectDefaults.js';
import { loadCustomTemplates } from './customTemplates.js';
import { sanitizeTransition } from './transitions.js';
import { normalizeCrop } from './crop.js';
import { applyThemeToDocument } from './templateThemes.js';
import { getCollaborativeFields, syncCollaborativeDocument, updateCollaborativeDocument } from './collaborativeProject.js';
import { resequenceTemplateClips } from './clipTemplates.js';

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

function alignTextsToTrim(texts, oldDuration, newDuration) {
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

export function createEmptyDocument() {
  return {
    clips: [],
    transitions: [],
    meta: { ...DEFAULT_META },
  };
}

export function normalizeTransitions(raw, clipCount) {
  const transitions = (raw || []).map((transition) => sanitizeTransition(transition));
  const expected = Math.max(0, clipCount - 1);
  while (transitions.length < expected) transitions.push({ ...DEFAULT_TRANSITION });
  transitions.length = expected;
  return transitions;
}

function updateClip(clips, clipId, update) {
  return clips.map((clip) => (
    clip.id === clipId ? { ...clip, ...update } : clip
  ));
}

export function reduceProjectDocument(document, action) {
  let next = reduceDocumentAction(document, action);
  if (RESEQUENCE_ACTIONS.has(action.type) && (next.clips !== document.clips || next.meta?.rankOrder !== document.meta?.rankOrder)) {
    const resequenced = resequenceTemplateClips(next.clips, next.meta?.rankOrder || null);
    if (resequenced !== next.clips) next = { ...next, clips: resequenced };
  }
  if (action.type === 'text/updated' && typeof action.patch.text === 'string' && next.meta?.collaborativeRanking?.enabled) {
    const clip = document.clips.find((item) => item.id === action.clipId);
    const fields = clip ? getCollaborativeFields(clip) : {};
    const settings = fields.heading?.id === action.textId ? { title: action.patch.text }
      : fields.position?.id === action.textId ? { rankOrder: 'manual' } : null;
    if (settings) next = updateCollaborativeDocument(next, { settings });
  }
  return syncCollaborativeDocument(next);
}

function reduceDocumentAction(document, action) {
  switch (action.type) {
    case 'ranking/updated':
      return updateCollaborativeDocument(document, action.patch);

    case 'meta/replaced':
      return { ...document, meta: action.meta };

    case 'clip/first-added':
      if (document.clips.length > 0) return document;
      return { ...document, clips: [action.clip], transitions: [] };

    case 'clip/added':
      return {
        ...document,
        clips: [...document.clips, action.clip],
        transitions: document.clips.length === 0
          ? []
          : [...document.transitions, { ...DEFAULT_TRANSITION }],
      };

    case 'clip/deleted': {
      const index = document.clips.findIndex((clip) => clip.id === action.clipId);
      if (index < 0 || document.clips.length <= 1) return document;
      const clips = document.clips.filter((clip) => clip.id !== action.clipId);
      const transitions = [...document.transitions];
      transitions.splice(index === 0 ? 0 : index - 1, 1);
      return { ...document, clips, transitions };
    }

    case 'clip/duplicated': {
      const index = document.clips.findIndex((clip) => clip.id === action.sourceClipId);
      if (index < 0) return document;
      const clips = [...document.clips];
      clips.splice(index + 1, 0, action.clip);
      const transitions = [...document.transitions];
      transitions.splice(index, 0, { ...DEFAULT_TRANSITION });
      return { ...document, clips, transitions };
    }

    case 'clips/reordered': {
      const oldIds = document.clips.map((clip) => clip.id);
      const newIds = action.clips.map((clip) => clip.id);
      if (oldIds.length !== newIds.length) {
        return {
          ...document,
          clips: action.clips,
          transitions: normalizeTransitions(document.transitions, action.clips.length),
        };
      }
      const transitions = [];
      for (let index = 0; index < newIds.length - 1; index += 1) {
        const oldIndex = oldIds.indexOf(newIds[index]);
        const nextOldIndex = oldIds.indexOf(newIds[index + 1]);
        if (oldIndex >= 0 && oldIndex === nextOldIndex - 1 && oldIndex < document.transitions.length) {
          transitions.push(document.transitions[oldIndex] || { ...DEFAULT_TRANSITION });
        } else {
          transitions.push({ ...DEFAULT_TRANSITION });
        }
      }
      return { ...document, clips: action.clips, transitions };
    }

    case 'clip/updated':
      return {
        ...document,
        clips: updateClip(document.clips, action.clipId, action.patch),
      };

    case 'clip/trimmed': {
      const maximum = Number.isFinite(action.maxDuration) ? action.maxDuration : action.sourceEnd;
      const sourceStart = Math.max(0, Math.min(action.sourceStart, maximum - 0.1));
      const sourceEnd = Math.max(sourceStart + 0.05, Math.min(action.sourceEnd, maximum));
      const newDuration = sourceEnd - sourceStart;
      return {
        ...document,
        clips: document.clips.map((clip) => {
          if (clip.id !== action.clipId) return clip;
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
      const cropsById = action.cropsById || {};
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
          clip.id === action.clipId
            ? {
                ...clip,
                collaborativeRating: {
                  enabled: true,
                  scores: {},
                  ...(clip.collaborativeRating || {}),
                  ...action.patch,
                },
              }
            : clip
        )),
      };

    case 'text/added':
      return {
        ...document,
        clips: document.clips.map((clip) => (
          clip.id === action.clipId
            ? { ...clip, texts: [...(clip.texts || []), action.text] }
            : clip
        )),
      };

    case 'text/updated':
      return {
        ...document,
        clips: document.clips.map((clip) => {
          if (clip.id !== action.clipId) return clip;
          return {
            ...clip,
            texts: (clip.texts || []).map((text) => {
              if (text.id !== action.textId) return text;
              if (typeof action.patch.text !== 'string') return { ...text, ...action.patch };
              const { autoRank: _autoRank, autoLabel: _autoLabel, ...rest } = text;
              return { ...rest, ...action.patch };
            }),
          };
        }),
      };

    case 'texts/reordered': {
      const order = new Map((action.textIds || []).map((id, index) => [id, index]));
      return {
        ...document,
        clips: document.clips.map((clip) => {
          if (clip.id !== action.clipId) return clip;
          const texts = [...(clip.texts || [])]
            .sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER));
          return { ...clip, texts };
        }),
      };
    }

    case 'texts/style-applied': {
      if (!action.style) return document;
      const { dataKey, copyGroupId, themeRole } = action;
      if (!dataKey && !copyGroupId && !themeRole) return document;
      const matches = (text) => (
        (dataKey && text.dataKey === dataKey)
        || (copyGroupId && text.copyGroupId === copyGroupId)
        || (!dataKey && !copyGroupId && themeRole && text.themeRole === themeRole)
      );
      return {
        ...document,
        clips: document.clips.map((clip) => ({
          ...clip,
          texts: (clip.texts || []).map((text) => (
            matches(text) ? { ...text, ...action.style } : text
          )),
        })),
      };
    }

    case 'text/copied-to-all': {
      const { sourceClipId, sourceTextId, copyGroupId, clonesByClipId } = action;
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
            const nextTexts = [...clip.texts];
            nextTexts[existingIdx] = {
              ...clone,
              id: clip.texts[existingIdx].id,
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
      return {
        ...document,
        clips: document.clips.map((clip) => ({
          ...clip,
          texts: (clip.texts || []).map((text) => {
            if (text.dataKey !== action.dataKey) return text;
            const { autoRank: _autoRank, autoLabel: _autoLabel, ...rest } = text;
            return { ...rest, text: action.text };
          }),
        })),
      };
    }

    case 'texts/batch-updated': {
      const updatesByClip = action.updatesByClip || {};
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
                return { ...rest, ...patch };
              }
              return { ...text, ...patch };
            }),
          };
        }),
      };
    }

    case 'meta/rank-order-updated': {
      const nextOrder = action.rankOrder || 'descending';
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
          clip.id === action.clipId
            ? { ...clip, texts: (clip.texts || []).filter((text) => text.id !== action.textId) }
            : clip
        )),
      };

    case 'clip/split': {
      const index = document.clips.findIndex((clip) => clip.id === action.clipId);
      if (index < 0) return document;
      const clips = [...document.clips];
      clips.splice(index, 1, action.leftClip, action.rightClip);
      const transitions = [...document.transitions];
      transitions.splice(index, 0, { ...DEFAULT_TRANSITION });
      return { ...document, clips, transitions };
    }

    case 'transition/updated': {
      if (action.index < 0 || action.index >= Math.max(0, document.clips.length - 1)) return document;
      const transitions = [...document.transitions];
      transitions[action.index] = sanitizeTransition(action.transition);
      return { ...document, transitions };
    }

    case 'transitions/all-updated': {
      const count = Math.max(0, document.clips.length - 1);
      if (count === 0) return document;
      const sanitized = sanitizeTransition(action.transition);
      const transitions = Array.from({ length: count }, () => ({ ...sanitized }));
      return { ...document, transitions };
    }

    case 'template/applied':
      return {
        ...document,
        clips: action.clips,
        meta: action.meta,
        ...(action.transitions
          ? { transitions: normalizeTransitions(action.transitions, action.clips.length) }
          : {}),
      };

    case 'theme/applied':
      return applyThemeToDocument(document, action.themeId, [...TEMPLATES, ...loadCustomTemplates()]);

    case 'document/replaced':
      return {
        clips: action.document.clips || [],
        transitions: normalizeTransitions(
          action.document.transitions,
          (action.document.clips || []).length
        ),
        meta: action.document.meta || { ...DEFAULT_META },
      };

    default:
      return document;
  }
}
