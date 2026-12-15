import { clampRating, type CollaborativeParticipantLike } from './collaborativeRanking.ts';

export const COLLABORATIVE_FIELDS = ['heading', 'position', 'song', 'artist'] as const;
export type CollaborativeField = (typeof COLLABORATIVE_FIELDS)[number];
export type CollaborativeFilenameFormat = 'artist-song' | 'song-artist' | 'song';
export type CollaborativeRankOrder = 'ascending' | 'descending' | 'manual';

const LEGACY_Y = [105, 205, 1010, 1100];
const PLACEHOLDERS: Record<string, string> = { song: 'TÍTULO DE LA CANCIÓN', artist: 'ARTISTA' };
const STYLE_KEYS = [
  'x', 'y', 'size', 'font', 'color', 'align', 'animation', 'themeRole',
  'bgEnabled', 'bgColor', 'bgPadding', 'bgRadius', 'bgOpacity',
  'strokeEnabled', 'strokeColor', 'strokeWidth', 'rotation',
] as const;

export interface CollaborativeTextLike {
  id?: string;
  text?: string;
  x?: number;
  y?: number;
  collaborativeField?: string;
  [key: string]: unknown;
}

export interface CollaborativeRatingState {
  enabled?: boolean;
  scores?: Record<string, string | number>;
  total?: number | string | null;
  [key: string]: unknown;
}

export interface CollaborativeClipLike {
  id: string;
  fileId?: string;
  texts?: CollaborativeTextLike[];
  collaborativeRating?: CollaborativeRatingState | null;
  [key: string]: unknown;
}

export interface CollaborativeRankingMeta {
  enabled?: boolean;
  title?: string;
  defaultArtist?: string;
  rankOrder?: string;
  filenameFormat?: string;
  participants?: CollaborativeParticipantLike[];
  [key: string]: unknown;
}

export interface CollaborativeDocumentLike {
  clips: CollaborativeClipLike[];
  meta?: {
    collaborativeRanking?: CollaborativeRankingMeta | null;
    [key: string]: unknown;
  };
}

export interface ParsedSongFilename {
  song: string;
  artist: string;
  subject: string;
}

export interface CollaborativeRowPatch {
  clipId: string;
  fields?: Record<string, string>;
  scores?: Record<string, unknown>;
  automaticTotal?: boolean;
}

export interface CollaborativeUpdatePatch {
  settings?: {
    title?: string;
    defaultArtist?: string;
    rankOrder?: string;
    filenameFormat?: string;
  };
  rows?: CollaborativeRowPatch[];
  styleSourceClipId?: string;
  automaticTotals?: boolean;
}

function isCollaborativeField(value: unknown): value is CollaborativeField {
  return typeof value === 'string' && (COLLABORATIVE_FIELDS as readonly string[]).includes(value);
}

export function bindCollaborativeFields<T extends CollaborativeClipLike>(clip: T): T {
  if (!clip.collaborativeRating || clip.texts?.some((text) => text.collaborativeField)) return clip;
  let changed = false;
  const texts = (clip.texts || []).map((text) => {
    const index = text.x === 540 && typeof text.y === 'number' ? LEGACY_Y.indexOf(text.y) : -1;
    if (index < 0) return text;
    changed = true;
    return { ...text, collaborativeField: COLLABORATIVE_FIELDS[index] };
  });
  return changed ? { ...clip, texts } : clip;
}

export function getCollaborativeFields(clip: CollaborativeClipLike): Partial<Record<CollaborativeField, CollaborativeTextLike>> {
  const fields: Partial<Record<CollaborativeField, CollaborativeTextLike>> = {};
  for (const text of bindCollaborativeFields(clip).texts || []) {
    if (isCollaborativeField(text.collaborativeField)) fields[text.collaborativeField] = text;
  }
  return fields;
}

export function copyCollaborativeStyle<T extends CollaborativeClipLike>(clip: T, source: CollaborativeClipLike): T {
  const styles = getCollaborativeFields(source);
  return {
    ...clip,
    texts: (clip.texts || []).map((text) => {
      const style = isCollaborativeField(text.collaborativeField) ? styles[text.collaborativeField] : undefined;
      return style ? {
        ...text,
        ...Object.fromEntries(STYLE_KEYS.filter((key) => style[key] !== undefined).map((key) => [key, style[key]])),
      } : text;
    }),
  };
}

export function parseSongFilename(name: unknown, format: string = 'artist-song'): ParsedSongFilename {
  const base = String(name || '').replace(/\.(mp4|mov|webm|mkv|m4v|avi|mpg|mpeg|ogv|3gp|mts|m2ts)$/i, '')
    .replace(/^\d{1,3}\s*[-.)_]\s*/, '').replace(/_/g, ' ').trim();
  if (format === 'song') return { song: base, artist: '', subject: base };
  const parts = base.split(/\s+[-–—]\s+/);
  if (parts.length < 2) return { song: base, artist: '', subject: base };
  return format === 'song-artist'
    ? { song: parts.slice(0, -1).join(' - '), artist: parts[parts.length - 1] ?? '', subject: parts[0] }
    : { artist: parts[0], song: parts.slice(1).join(' - '), subject: parts[0] };
}

export function isEmptySongField(field: string, value: unknown): boolean {
  return !String(value || '').trim() || String(value).trim().toUpperCase() === PLACEHOLDERS[field];
}

export function buildFilenameRows(
  clips: CollaborativeClipLike[],
  fileById: Record<string, { name?: string } | undefined>,
  format?: string,
  replaceExisting = false,
  defaultArtist = '',
): Array<{ clipId: string; fields: Record<string, string> }> {
  const songFields: Array<'song' | 'artist'> = ['song', 'artist'];
  return clips.filter((clip) => clip.collaborativeRating).map((clip) => {
    const fields = getCollaborativeFields(clip);
    const parsed = parseSongFilename(clip.fileId ? fileById[clip.fileId]?.name : '', format);
    if (!parsed.song) return { clipId: clip.id, fields: {} };
    if (!parsed.artist) parsed.artist = defaultArtist.trim();
    return {
      clipId: clip.id,
      fields: Object.fromEntries(songFields.filter((field) => (
        fields[field] && (replaceExisting
          ? parsed[field] !== fields[field]?.text
          : Boolean(parsed[field]) && isEmptySongField(field, fields[field]?.text))
      )).map((field) => [field, parsed[field]])),
    };
  });
}

export function syncCollaborativeDocument<T extends CollaborativeDocumentLike>(document: T): T {
  const ranking = document.meta?.collaborativeRanking;
  if (!ranking?.enabled) return document;
  const count = document.clips.filter((clip) => clip.collaborativeRating).length;
  let index = 0;
  let changed = false;
  const clips = document.clips.map((original) => {
    if (!original.collaborativeRating) {
      if (typeof ranking.title !== 'string') return original;
      let introChanged = false;
      const introTexts = (original.texts || []).map((text) => {
        if (text.collaborativeField !== 'heading' || text.text === ranking.title) return text;
        introChanged = true;
        return { ...text, text: ranking.title };
      });
      if (!introChanged) return original;
      changed = true;
      return { ...original, texts: introTexts };
    }
    const clip = bindCollaborativeFields(original);
    index += 1;
    let textChanged = false;
    const texts = (clip.texts || []).map((text) => {
      let value = text.text;
      if (text.collaborativeField === 'heading' && typeof ranking.title === 'string') value = ranking.title;
      if (text.collaborativeField === 'position' && (ranking.rankOrder === 'ascending' || ranking.rankOrder === 'descending')) {
        value = `#${String(ranking.rankOrder === 'descending' ? count - index + 1 : index).padStart(2, '0')}`;
      }
      if (value === text.text) return text;
      textChanged = true;
      return { ...text, text: value };
    });
    if (clip !== original || textChanged) changed = true;
    return textChanged ? { ...clip, texts } : clip;
  });
  return changed ? { ...document, clips } : document;
}

export function updateCollaborativeDocument<T extends CollaborativeDocumentLike>(
  document: T,
  { settings = {}, rows = [], styleSourceClipId, automaticTotals = false }: CollaborativeUpdatePatch,
): T {
  if (!document.meta?.collaborativeRanking?.enabled) return document;
  const ranking: CollaborativeRankingMeta = { ...document.meta.collaborativeRanking };
  if (typeof settings.title === 'string') ranking.title = settings.title;
  if (typeof settings.defaultArtist === 'string') ranking.defaultArtist = settings.defaultArtist;
  if (settings.rankOrder && ['ascending', 'descending', 'manual'].includes(settings.rankOrder)) {
    ranking.rankOrder = settings.rankOrder;
  }
  if (settings.filenameFormat && ['artist-song', 'song-artist', 'song'].includes(settings.filenameFormat)) {
    ranking.filenameFormat = settings.filenameFormat;
  }
  const participants = new Set((ranking.participants || []).map((participant) => participant.id));
  const patches = new Map(rows.map((row) => [row.clipId, row]));
  const source = document.clips.find((clip) => clip.id === styleSourceClipId);
  const clips = document.clips.map((original) => {
    if (!original.collaborativeRating) return original;
    const bound = bindCollaborativeFields(original);
    const clip = source ? copyCollaborativeStyle(bound, source) : bound;
    const patch = patches.get(clip.id);
    const scores: Record<string, string | number> = { ...(clip.collaborativeRating?.scores || {}) };
    for (const [id, value] of Object.entries(patch?.scores || {})) {
      if (participants.has(id)) scores[id] = value === '' ? '' : String(clampRating(value));
    }
    return {
      ...clip,
      texts: (clip.texts || []).map((text) => {
        const field = text.collaborativeField;
        return field && typeof patch?.fields?.[field] === 'string'
          ? { ...text, text: patch.fields[field] }
          : text;
      }),
      collaborativeRating: {
        ...clip.collaborativeRating,
        scores,
        ...(automaticTotals || patch?.automaticTotal ? { total: null } : {}),
      },
    };
  });
  return syncCollaborativeDocument({ ...document, clips, meta: { ...document.meta, collaborativeRanking: ranking } });
}

export function parseTsvRows(value: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const input = value.replace(/\r\n?/g, '\n');
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (char === '"' && (quoted || cell === '')) {
      if (quoted && input[index + 1] === '"') { cell += '"'; index += 1; }
      else quoted = !quoted;
    } else if (!quoted && (char === '\t' || char === '\n')) {
      row.push(cell.trim());
      cell = '';
      if (char === '\n') { rows.push(row); row = []; }
    } else cell += char;
  }
  if (quoted) throw new Error('Hay comillas sin cerrar en los datos pegados.');
  row.push(cell.trim());
  rows.push(row);
  while (rows.length && rows[rows.length - 1].every((cellValue) => cellValue === '')) rows.pop();
  return rows;
}

export function parseCollaborativePaste(
  value: string,
  clips: CollaborativeClipLike[],
  participants: CollaborativeParticipantLike[],
): Array<{ clipId: string; fields: Record<string, string>; scores: Record<string, string> }> {
  const rows = parseTsvRows(value);
  if (/^(canción|cancion|song|título|titulo)$/i.test(rows[0]?.[0] || '') && /^(artista|artist)$/i.test(rows[0]?.[1] || '')) rows.shift();
  if (!rows.length) throw new Error('Pega al menos una fila con datos.');
  if (rows.length > clips.length) throw new Error(`Hay ${rows.length} filas y solo ${clips.length} canciones en el Top.`);
  return rows.map((cells, index) => {
    if (cells.length > participants.length + 2) throw new Error(`La fila ${index + 1} tiene columnas de más. Usa canción, artista y una nota por participante.`);
    const scores: Record<string, string> = {};
    cells.slice(2).forEach((cellValue, participantIndex) => {
      if (cellValue === '') return;
      const normalized = cellValue.replace(',', '.');
      if (!/^\d+(\.\d+)?$/.test(normalized) || Number(normalized) > 10) {
        throw new Error(`La nota de ${participants[participantIndex].name} en la fila ${index + 1} debe estar entre 0 y 10.`);
      }
      scores[participants[participantIndex].id] = String(Number(normalized));
    });
    const fields: Record<string, string> = {};
    if (cells[0]) fields.song = cells[0];
    if (cells[1]) fields.artist = cells[1];
    const existing = getCollaborativeFields(clips[index]);
    if (Object.keys(fields).some((field) => !isCollaborativeField(field) || !existing[field])) {
      throw new Error(`El clip ${index + 1} tiene textos eliminados o sin reconocer. Vuelve a aplicar Top Colaborativo para recuperarlos antes de pegar.`);
    }
    return { clipId: clips[index].id, fields, scores };
  });
}
