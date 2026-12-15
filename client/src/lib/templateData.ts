import { TEMPLATES } from './projectDefaults.ts';
import { isEmptySongField } from './collaborativeProject.ts';

export interface ClipDataTextLike {
  dataKey?: string;
  autoRank?: unknown;
  autoLabel?: unknown;
  text?: string;
}

export interface ClipDataSource {
  texts?: ClipDataTextLike[];
}

const DEFAULT_TEXTS = new Map<string, Set<string>>();

function normalizeText(value: unknown): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

for (const template of TEMPLATES) {
  for (const text of template.texts || []) {
    if (!text.dataKey || !text.text) continue;
    let bucket = DEFAULT_TEXTS.get(text.dataKey);
    if (!bucket) {
      bucket = new Set<string>();
      DEFAULT_TEXTS.set(text.dataKey, bucket);
    }
    bucket.add(normalizeText(text.text));
  }
}

export function collectClipData(clip: ClipDataSource | null | undefined): Record<string, string> {
  const data: Record<string, string> = {};
  for (const text of clip?.texts || []) {
    if (!text.dataKey || text.autoRank || text.autoLabel) continue;
    if (typeof text.text !== 'string' || !text.text.trim()) continue;
    data[text.dataKey] = text.text;
  }
  return data;
}

export function isPlaceholderDataText(dataKey: string, value: unknown): boolean {
  if (isEmptySongField(dataKey, value)) return true;
  const defaults = DEFAULT_TEXTS.get(dataKey);
  return Boolean(defaults && defaults.has(normalizeText(value)));
}
