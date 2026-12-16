import {
  DEFAULT_TEXT_STYLE,
  nextId,
  type TextAnimationSpec,
  type TransformSpec,
} from './projectDefaults.ts';
import { hydrateOrMigrateJsonPref, writeAppPref } from './prefsStorage.ts';
import type { BackgroundSpec } from './colorAdjustments.ts';
import type { TransitionSpec } from './transitions.ts';

const STORAGE_KEY = 'codecut-custom-templates-v1';
const STYLE_KEYS = Object.keys(DEFAULT_TEXT_STYLE);

let cachedCustomTemplates: CustomTemplate[] = [];
const customTemplatesListeners = new Set<() => void>();

function notifyCustomTemplatesListeners(): void {
  customTemplatesListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore
    }
  });
}

export interface SerializedTemplateText {
  id: string;
  phase: 'intro' | 'main' | 'outro';
  text: string;
  x: number;
  y: number;
  size: number;
  font: string;
  color: string;
  align: string;
  animation: TextAnimationSpec | null;
  delaySec: number;
  themeRole?: string;
  dataKey?: string;
  dataLabel?: string;
  autoRank?: string | boolean;
  autoLabel?: string;
  [key: string]: unknown;
}

export interface CustomTemplate {
  id: string;
  isCustom: boolean;
  category: string;
  name: string;
  badge: string;
  description?: string;
  font?: string;
  color?: string;
  blur?: number;
  blurEnabled?: boolean;
  background?: BackgroundSpec;
  scrimTop?: number;
  scrimBottom?: number;
  progressBar?: boolean;
  progressBarColor?: string | null;
  frameBorder?: boolean;
  frameBorderColor?: string | null;
  clipSequence?: string[];
  mainVideoLayout?: string;
  defaultTransition?: TransitionSpec;
  transform?: TransformSpec;
  texts: SerializedTemplateText[];
  outroTexts?: SerializedTemplateText[];
  [key: string]: unknown;
}

export interface CustomTemplateSourceClip {
  templatePhase?: string;
  videoLayout?: string;
  speed?: number;
  transform?: Record<string, unknown>;
  texts?: Array<Record<string, unknown>>;
}

export interface CustomTemplateSourceMeta {
  blur?: number;
  blurEnabled?: boolean;
  background?: BackgroundSpec;
  scrimTop?: number;
  scrimBottom?: number;
  progressBar?: boolean;
  progressBarColor?: string | null;
  frameBorder?: boolean;
  frameBorderColor?: string | null;
}

export interface CreateCustomTemplateInput {
  id?: string | null;
  name?: string;
  clips?: CustomTemplateSourceClip[];
  transitions?: Array<{ type?: string; durationSec?: number } | null | undefined>;
  meta?: CustomTemplateSourceMeta | null;
}

function isValidCustomTemplate(item: unknown): item is CustomTemplate {
  if (!item || typeof item !== 'object') return false;
  const record = item as Record<string, unknown>;
  return Boolean(record.id && record.name && Array.isArray(record.texts));
}

function parseCustomTemplatesList(raw: unknown): CustomTemplate[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.filter(isValidCustomTemplate);
}

export async function hydrateCustomTemplates(): Promise<CustomTemplate[]> {
  const loaded = await hydrateOrMigrateJsonPref<CustomTemplate[]>({
    key: 'custom-templates',
    legacyStorageKey: STORAGE_KEY,
    parse: parseCustomTemplatesList,
    fallback: [],
  });
  cachedCustomTemplates = loaded;
  notifyCustomTemplatesListeners();
  return [...cachedCustomTemplates];
}

export function subscribeCustomTemplates(listener: () => void): () => void {
  customTemplatesListeners.add(listener);
  return () => {
    customTemplatesListeners.delete(listener);
  };
}

export function loadCustomTemplates(): CustomTemplate[] {
  return [...cachedCustomTemplates];
}

export function findCustomTemplateById(id: string | null | undefined): CustomTemplate | null {
  if (!id) return null;
  return loadCustomTemplates().find((item) => item.id === id) || null;
}

export function saveCustomTemplates(templates: CustomTemplate[]): boolean {
  const safe = Array.isArray(templates) ? templates.filter(isValidCustomTemplate) : [];
  cachedCustomTemplates = safe;
  notifyCustomTemplatesListeners();
  void writeAppPref('custom-templates', JSON.stringify(safe)).catch((error) => {
    console.warn('[prefs] No se pudieron guardar las plantillas personalizadas:', error);
  });
  return true;
}

function serializeTemplateText(
  text: Record<string, unknown>,
  phase: 'intro' | 'main' | 'outro',
  clipSpeed = 1,
): SerializedTemplateText {
  const style: Record<string, unknown> = {};
  for (const key of STYLE_KEYS) {
    if (text[key] !== undefined) style[key] = text[key];
  }
  const animObj = text.animation && typeof text.animation === 'object'
    ? (text.animation as Record<string, unknown>)
    : null;
  const anim: TextAnimationSpec | null = animObj && typeof animObj.type === 'string'
    ? { type: animObj.type, duration: Number(animObj.duration) || 0.5 }
    : null;
  const autoRank = typeof text.autoRank === 'string' || typeof text.autoRank === 'boolean'
    ? text.autoRank
    : undefined;
  const autoLabel = typeof text.autoLabel === 'string' && text.autoLabel
    ? text.autoLabel
    : undefined;
  return {
    id: nextId('ctext'),
    phase,
    text: typeof text.text === 'string' ? text.text : '',
    x: Number(text.x) || 540,
    y: Number(text.y) || 960,
    size: Number(text.size) || 60,
    font: typeof text.font === 'string' && text.font ? text.font : 'inter',
    color: typeof text.color === 'string' && text.color ? text.color : '#ffffff',
    align: typeof text.align === 'string' && text.align ? text.align : 'center',
    animation: anim,
    delaySec: Math.max(0, Math.round(((Number(text.startOffset) || 0) / (Number(clipSpeed) || 1)) * 10) / 10),
    ...(typeof text.themeRole === 'string' && text.themeRole ? { themeRole: text.themeRole } : {}),
    ...(typeof text.dataKey === 'string' && text.dataKey ? { dataKey: text.dataKey } : {}),
    ...(typeof text.dataLabel === 'string' && text.dataLabel ? { dataLabel: text.dataLabel } : {}),
    ...(autoRank ? { autoRank } : {}),
    ...(autoLabel ? { autoLabel } : {}),
    ...style,
  };
}

export function createCustomTemplateFromProject({
  id = null,
  name,
  clips,
  transitions,
  meta,
}: CreateCustomTemplateInput): CustomTemplate {
  const safeName = String(name || '').trim() || 'Plantilla personalizada';
  const safeClips = Array.isArray(clips) ? clips : [];
  const introClip = safeClips.find((c) => c.templatePhase === 'intro')
    || (safeClips.length > 1 && safeClips[0]?.videoLayout === 'cover' ? safeClips[0] : null);
  const mainClip = safeClips.find((c) => c !== introClip && c.templatePhase !== 'outro') || safeClips[0] || null;
  const outroClip = safeClips.find((c) => c.templatePhase === 'outro') || null;

  const texts: SerializedTemplateText[] = [];
  const clipSequence: string[] = [];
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
  const firstMainText = mainClip?.texts?.[0];

  return {
    id: id || nextId('custom-tpl'),
    isCustom: true,
    category: 'custom',
    name: safeName,
    badge: 'Personalizada',
    description: `${texts.length} textos${outroTexts?.length ? ' + cierre CTA' : ''} guardados desde tu proyecto.`,
    font: typeof firstMainText?.font === 'string' && firstMainText.font ? firstMainText.font : 'montserrat',
    color: typeof firstMainText?.color === 'string' && firstMainText.color ? firstMainText.color : '#ffffff',
    blur: meta?.blur ?? 30,
    blurEnabled: meta?.blurEnabled !== false,
    ...(meta?.background ? { background: meta.background } : {}),
    scrimTop: meta?.scrimTop ?? 0,
    scrimBottom: meta?.scrimBottom ?? 0,
    progressBar: Boolean(meta?.progressBar),
    progressBarColor: meta?.progressBarColor ?? null,
    frameBorder: Boolean(meta?.frameBorder),
    frameBorderColor: meta?.frameBorderColor ?? null,
    clipSequence: clipSequence.length > 0 ? clipSequence : ['main'],
    mainVideoLayout: mainClip?.videoLayout === 'cover' ? 'cover' : undefined,
    defaultTransition: firstTransition && firstTransition.type
      ? { type: firstTransition.type, durationSec: Number(firstTransition.durationSec) || 0 }
      : undefined,
    transform: mainClip?.transform
      ? {
          x: Number(mainClip.transform.x) || 0,
          y: Number(mainClip.transform.y) || 0,
          scale: Number(mainClip.transform.scale) || 1,
        }
      : { x: 0, y: 0, scale: 1 },
    texts,
    ...(outroTexts?.length ? { outroTexts } : {}),
  };
}

export function renameCustomTemplate(
  list: CustomTemplate[] | null | undefined,
  id: string,
  nextName: string,
): CustomTemplate[] {
  const safeName = String(nextName || '').trim();
  const safeList = list || [];
  if (!safeName) return safeList;
  return safeList.map((item) => (item.id === id ? { ...item, name: safeName } : item));
}

export function updateCustomTemplateFromProject(
  list: CustomTemplate[] | null | undefined,
  id: string,
  projectData: Omit<CreateCustomTemplateInput, 'id' | 'name'>,
): CustomTemplate[] {
  const safeList = list || [];
  const existing = safeList.find((item) => item.id === id);
  if (!existing) return safeList;
  const updated = createCustomTemplateFromProject({
    ...projectData,
    id: existing.id,
    name: existing.name,
  });
  return safeList.map((item) => (item.id === id ? updated : item));
}

export function parseImportedTemplates(rawJson: string): CustomTemplate[] {
  const parsed: unknown = JSON.parse(rawJson);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list
    .filter((item): item is Record<string, unknown> => (
      Boolean(item && typeof item === 'object' && typeof (item as Record<string, unknown>).name === 'string' && Array.isArray((item as Record<string, unknown>).texts))
    ))
    .map((item) => ({
      ...(item as unknown as CustomTemplate),
      id: nextId('custom-tpl'),
      isCustom: true,
      category: 'custom',
      badge: typeof item.badge === 'string' && item.badge ? item.badge : 'Importada',
    }));
}
