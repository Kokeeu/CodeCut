export type LyricsMode = 'karaoke' | 'subtitle';

export interface ParseTimedLyricsOptions {
  mode?: LyricsMode | string;
  karaokeColor?: string;
}

export interface TimedLyricText {
  text: string;
  x: number;
  y: number;
  size: number;
  font: string;
  color: string;
  align: 'center';
  maxWidth: number;
  strokeEnabled: boolean;
  strokeColor: string;
  strokeWidth: number;
  startOffset: number;
  endOffset: number;
  animation: { type: string; duration: number };
  karaokeColor?: string;
  outAnimation?: { type: string; duration: number };
}

interface RawLyricEntry {
  start: number;
  end: number | null;
  text: string;
}

function parseLrcTimestamp(minStr: string, secStr: string): number {
  const mins = Number(minStr) || 0;
  const secs = Number(secStr) || 0;
  return Math.max(0, mins * 60 + secs);
}

function parseSrtTimestamp(raw: string | undefined): number | null {
  const match = String(raw || '').trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!match) return null;
  const h = Number(match[1]) || 0;
  const m = Number(match[2]) || 0;
  const s = Number(match[3]) || 0;
  const ms = Number(match[4].padEnd(3, '0')) || 0;
  return h * 3600 + m * 60 + s + ms / 1000;
}

export function parseTimedLyrics(
  rawInput: unknown,
  clipDuration: number,
  { mode = 'karaoke', karaokeColor = '#22d3ee' }: ParseTimedLyricsOptions = {},
): TimedLyricText[] {
  const input = String(rawInput || '').trim();
  const safeDur = Math.max(0.5, Number(clipDuration) || 10);
  if (!input) return [];

  const entries: RawLyricEntry[] = [];

  // 1. Try SRT blocks: 00:00:01,000 --> 00:00:03,500
  const srtBlocks = input.split(/\r?\n\s*\r?\n/);
  const hasSrt = srtBlocks.some((block) => /-->/.test(block));
  if (hasSrt) {
    for (const block of srtBlocks) {
      const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const timeIdx = lines.findIndex((l) => l.includes('-->'));
      if (timeIdx < 0) continue;
      const [startRaw, endRaw] = lines[timeIdx].split('-->').map((s) => s.trim().split(/\s+/)[0]);
      const start = parseSrtTimestamp(startRaw);
      const end = parseSrtTimestamp(endRaw);
      const text = lines.slice(timeIdx + 1).join('\n').trim();
      if (start == null || !text) continue;
      entries.push({ start, end: end != null && end > start ? end : null, text });
    }
  } else {
    // 2. Try LRC lines: [00:12.50] lyric line
    const lrcLines = input.split(/\r?\n/);
    const lrcRegex = /\[(\d{1,2}):(\d{2}(?:\.\d{1,3})?)\]/g;
    let foundLrc = false;
    for (const rawLine of lrcLines) {
      const matches = [...rawLine.matchAll(lrcRegex)];
      if (matches.length === 0) continue;
      foundLrc = true;
      const text = rawLine.replace(lrcRegex, '').trim();
      if (!text) continue;
      for (const m of matches) {
        entries.push({ start: parseLrcTimestamp(m[1], m[2]), end: null, text });
      }
    }

    // 3. Fallback: plain multi-line text evenly distributed over the clip
    if (!foundLrc) {
      const plainLines = lrcLines.map((l) => l.trim()).filter(Boolean);
      if (plainLines.length === 0) return [];
      const slice = safeDur / plainLines.length;
      plainLines.forEach((text, i) => {
        entries.push({
          start: i * slice,
          end: (i + 1) * slice,
          text,
        });
      });
    }
  }

  if (entries.length === 0) return [];
  entries.sort((a, b) => a.start - b.start);

  // Normalize offset if timestamps start past the clip duration (e.g. LRC from mid-song)
  const firstStart = entries[0].start;
  const shift = firstStart >= safeDur - 0.5 ? firstStart : 0;

  const result: TimedLyricText[] = [];
  for (let idx = 0; idx < entries.length && result.length < 28; idx += 1) {
    const entry = entries[idx];
    const startOffset = Math.max(0, Math.round((entry.start - shift) * 10) / 10);
    const nextStart = entries[idx + 1] ? Math.max(0, entries[idx + 1].start - shift) : safeDur;
    const rawEnd = entry.end != null ? entry.end - shift : nextStart;
    const endOffset = Math.min(safeDur, Math.max(startOffset + 0.3, Math.round(rawEnd * 10) / 10));
    if (startOffset >= safeDur - 0.1) continue;
    const span = Math.max(0.3, endOffset - startOffset);
    result.push({
      text: entry.text,
      x: 540,
      y: 1120,
      size: 54,
      font: 'montserrat',
      color: '#ffffff',
      align: 'center',
      maxWidth: 920,
      strokeEnabled: true,
      strokeColor: '#060b15',
      strokeWidth: 4,
      startOffset,
      endOffset,
      ...(mode === 'karaoke'
        ? {
            animation: { type: 'karaoke', duration: Math.round(span * 0.9 * 10) / 10 },
            karaokeColor,
          }
        : {
            animation: { type: 'fade-in', duration: Math.min(0.25, Math.round(span * 0.25 * 10) / 10) },
            outAnimation: { type: 'fade-out', duration: Math.min(0.2, Math.round(span * 0.2 * 10) / 10) },
          }),
    });
  }
  return result;
}
