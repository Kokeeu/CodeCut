import { DEFAULT_TEXT_STYLE, nextId } from './projectDefaults.js';

const STORAGE_KEY = 'codecut-custom-templates-v1';
const STYLE_KEYS = Object.keys(DEFAULT_TEXT_STYLE);

export function loadCustomTemplates() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item === 'object' && item.id && item.name && Array.isArray(item.texts));
  } catch {
    return [];
  }
}

export function findCustomTemplateById(id) {
  if (!id) return null;
  return loadCustomTemplates().find((item) => item.id === id) || null;
}

export function saveCustomTemplates(templates) {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(templates));
    return true;
  } catch {
    return false;
  }
}

function serializeTemplateText(text, phase, clipSpeed = 1) {
  const style = {};
  for (const key of STYLE_KEYS) {
    if (text[key] !== undefined) style[key] = text[key];
  }
  return {
    id: nextId('ctext'),
    phase,
    text: text.text || '',
    x: Number(text.x) || 540,
    y: Number(text.y) || 960,
    size: Number(text.size) || 60,
    font: text.font || 'inter',
    color: text.color || '#ffffff',
    align: text.align || 'center',
    animation: text.animation ? { ...text.animation } : null,
    delaySec: Math.max(0, Math.round(((Number(text.startOffset) || 0) / (Number(clipSpeed) || 1)) * 10) / 10),
    ...(text.themeRole ? { themeRole: text.themeRole } : {}),
    ...(text.dataKey ? { dataKey: text.dataKey } : {}),
    ...(text.dataLabel ? { dataLabel: text.dataLabel } : {}),
    ...(text.autoRank ? { autoRank: text.autoRank } : {}),
    ...(text.autoLabel ? { autoLabel: text.autoLabel } : {}),
    ...style,
  };
}

export function createCustomTemplateFromProject({ id = null, name, clips, transitions, meta }) {
  const safeName = String(name || '').trim() || 'Plantilla personalizada';
  const safeClips = Array.isArray(clips) ? clips : [];
  const introClip = safeClips.find((c) => c.templatePhase === 'intro')
    || (safeClips.length > 1 && safeClips[0]?.videoLayout === 'cover' ? safeClips[0] : null);
  const mainClip = safeClips.find((c) => c !== introClip && c.templatePhase !== 'outro') || safeClips[0] || null;
  const outroClip = safeClips.find((c) => c.templatePhase === 'outro') || null;

  const texts = [];
  const clipSequence = [];
  if (introClip && introClip !== mainClip) {
    clipSequence.push('intro');
    (introClip.texts || []).forEach((t) => texts.push(serializeTemplateText(t, 'intro', introClip.speed)));
  }
  if (mainClip) {
    clipSequence.push('main');
    (mainClip.texts || []).forEach((t) => texts.push(serializeTemplateText(t, 'main', mainClip.speed)));
  }
  const outroTexts = outroClip
    ? (outroClip.texts || []).map((t) => serializeTemplateText(t, 'outro', outroClip.speed))
    : undefined;

  const firstTransition = (transitions || []).find((t) => t && t.type && t.type !== 'none') || null;

  return {
    id: id || nextId('custom-tpl'),
    isCustom: true,
    category: 'custom',
    name: safeName,
    badge: 'Personalizada',
    description: `${texts.length} textos${outroTexts?.length ? ' + cierre CTA' : ''} guardados desde tu proyecto.`,
    font: mainClip?.texts?.[0]?.font || 'montserrat',
    color: mainClip?.texts?.[0]?.color || '#ffffff',
    blur: meta?.blur ?? 30,
    blurEnabled: meta?.blurEnabled !== false,
    scrimTop: meta?.scrimTop ?? 0,
    scrimBottom: meta?.scrimBottom ?? 0,
    progressBar: Boolean(meta?.progressBar),
    progressBarColor: meta?.progressBarColor ?? null,
    frameBorder: Boolean(meta?.frameBorder),
    frameBorderColor: meta?.frameBorderColor ?? null,
    clipSequence: clipSequence.length > 0 ? clipSequence : ['main'],
    mainVideoLayout: mainClip?.videoLayout === 'cover' ? 'cover' : undefined,
    defaultTransition: firstTransition ? { ...firstTransition } : undefined,
    transform: mainClip?.transform ? { ...mainClip.transform } : { x: 0, y: 0, scale: 1 },
    texts,
    ...(outroTexts?.length ? { outroTexts } : {}),
  };
}

export function renameCustomTemplate(list, id, nextName) {
  const safeName = String(nextName || '').trim();
  if (!safeName) return list;
  return (list || []).map((item) => (item.id === id ? { ...item, name: safeName } : item));
}

export function updateCustomTemplateFromProject(list, id, projectData) {
  const existing = (list || []).find((item) => item.id === id);
  if (!existing) return list;
  const updated = createCustomTemplateFromProject({
    ...projectData,
    id: existing.id,
    name: existing.name,
  });
  return (list || []).map((item) => (item.id === id ? updated : item));
}

export function parseImportedTemplates(rawJson) {
  const parsed = JSON.parse(rawJson);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list
    .filter((item) => item && typeof item === 'object' && typeof item.name === 'string' && Array.isArray(item.texts))
    .map((item) => ({
      ...item,
      id: nextId('custom-tpl'),
      isCustom: true,
      category: 'custom',
      badge: item.badge || 'Importada',
    }));
}
