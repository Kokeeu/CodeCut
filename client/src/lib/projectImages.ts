import type { ClipImageLayer } from './imageLayers.ts';

interface ImageDocument {
  clips?: Array<{ imageLayers?: ClipImageLayer[] }>;
  imageAssets?: string[];
}

function mapSources<T extends ImageDocument>(document: T, resolve: (src: string) => string): T {
  const clips = document.clips?.map((clip) => {
    if (!clip.imageLayers?.length) return clip;
    const imageLayers = clip.imageLayers.map((layer) => {
      const src = resolve(layer.src);
      return src === layer.src ? layer : { ...layer, src };
    });
    return { ...clip, imageLayers };
  });
  return { ...document, clips };
}

export function packProjectImages<T extends ImageDocument>(document: T): T {
  const seen = new Set<string>();
  const indices = new Map<string, number>();
  for (const clip of document.clips ?? []) {
    for (const layer of clip.imageLayers ?? []) {
      const src = layer.src;
      if (!src?.startsWith('data:image/')) continue;
      if (seen.has(src) && !indices.has(src)) indices.set(src, indices.size);
      seen.add(src);
    }
  }
  if (!indices.size) return document;
  const packed = mapSources(document, (src) => {
    const index = indices.get(src);
    return index === undefined ? src : `inline:${index}`;
  });
  return { ...packed, imageAssets: Array.from(indices.keys()) };
}

export function unpackProjectImages<T extends ImageDocument>(document: T): T {
  const assets = document.imageAssets;
  if (!assets) return document;
  const restored = mapSources(document, (src) => {
    if (typeof src !== 'string' || !src.startsWith('inline:')) return src;
    const index = src.slice('inline:'.length);
    const value = Array.isArray(assets) && /^\d+$/.test(index) ? assets[Number(index)] : null;
    if (typeof value !== 'string' || !value.startsWith('data:image/')) {
      throw new Error('Falta una imagen incrustada en el proyecto.');
    }
    return value;
  });
  delete restored.imageAssets;
  return restored;
}
