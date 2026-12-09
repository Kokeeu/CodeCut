import { TEMPLATES } from './projectDefaults.js';
import { isEmptySongField } from './collaborativeProject.js';

const DEFAULT_TEXTS = new Map();

for (const template of TEMPLATES) {
  for (const text of template.texts || []) {
    if (!text.dataKey || !text.text) continue;
    if (!DEFAULT_TEXTS.has(text.dataKey)) DEFAULT_TEXTS.set(text.dataKey, new Set());
    DEFAULT_TEXTS.get(text.dataKey).add(normalizeText(text.text));
  }
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function collectClipData(clip) {
  const data = {};
  for (const text of clip?.texts || []) {
    if (!text.dataKey || text.autoRank || text.autoLabel) continue;
    if (typeof text.text !== 'string' || !text.text.trim()) continue;
    data[text.dataKey] = text.text;
  }
  return data;
}

export function isPlaceholderDataText(dataKey, value) {
  if (isEmptySongField(dataKey, value)) return true;
  const defaults = DEFAULT_TEXTS.get(dataKey);
  return Boolean(defaults && defaults.has(normalizeText(value)));
}
