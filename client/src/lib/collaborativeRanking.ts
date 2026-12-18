import { getTemplateTheme } from './templateThemes.ts';
import { getExportEncodingSummary } from './exportSettings.ts';

const EXPORT_W = 1080;
const EXPORT_H = 1920;

export const MAX_COLLABORATIVE_PARTICIPANTS = 6;

export interface CollaborativeRankingColors {
  cardBg: string;
  totalBg: string;
  totalBorder: string;
  totalGlow: string;
}

export interface CollaborativeParticipantLike {
  id: string;
  name?: string;
  image?: string | null;
  accent?: string | null;
}

export interface CollaborativeLayout {
  columns: number;
  gap: number;
  left: number;
  width: number;
  cardWidth: number;
  cardHeight: number;
  top: number;
  rowGap: number;
  totalHeight: number;
  totalY: number;
  avatarSize: number;
  nameSize: number;
  scoreSize: number;
}

export interface CollaborativeCardRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CollaborativeOverlayMeta {
  themeId?: string | null;
  collaborativeRanking?: {
    enabled?: boolean;
    participants?: CollaborativeParticipantLike[];
  } | null;
}

export interface CollaborativeOverlayClip {
  collaborativeRating?: {
    enabled?: boolean;
    scores?: Record<string, unknown>;
    total?: unknown;
  } | null;
}

const DEFAULT_RANKING_COLORS: CollaborativeRankingColors = {
  cardBg: 'rgba(5, 10, 28, 0.90)',
  totalBg: 'rgba(10, 8, 30, 0.96)',
  totalBorder: '#22d3ee',
  totalGlow: 'rgba(22, 136, 255, 0.52)',
};

export function getCollaborativeThemeColors(themeId?: string | null): CollaborativeRankingColors {
  const theme = getTemplateTheme(themeId);
  return theme?.ranking ? { ...DEFAULT_RANKING_COLORS, ...theme.ranking } : DEFAULT_RANKING_COLORS;
}

export function clampRating(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(10, Math.max(0, number));
}

export function formatRating(value: unknown): string {
  return clampRating(value).toFixed(1);
}

export function getCollaborativeTotal(
  participants: CollaborativeParticipantLike[] = [],
  scores: Record<string, unknown> = {},
): number {
  return participants
    .slice(0, MAX_COLLABORATIVE_PARTICIPANTS)
    .reduce((total, participant) => total + clampRating(scores?.[participant.id]), 0);
}

export function clampCollaborativeTotal(value: unknown, participantCount: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  const maximum = Math.max(0, Math.min(MAX_COLLABORATIVE_PARTICIPANTS, participantCount || 0)) * 10;
  return Math.min(maximum, Math.max(0, number));
}

export function formatCollaborativeTotal(
  participants: CollaborativeParticipantLike[],
  scores?: Record<string, unknown>,
  manualTotal?: unknown,
): string {
  const total = manualTotal === undefined || manualTotal === null || manualTotal === ''
    ? getCollaborativeTotal(participants, scores)
    : clampCollaborativeTotal(manualTotal, participants.length);
  return total.toFixed(1);
}

export function getCollaborativeLayout(count: number): CollaborativeLayout {
  const safeCount = Math.max(1, Math.min(MAX_COLLABORATIVE_PARTICIPANTS, count || 1));
  const compact = safeCount > 4;
  const columns = compact ? 3 : safeCount;
  const rows = Math.ceil(safeCount / columns);
  const gap = compact ? 18 : 22;
  const left = 54;
  const width = 972;
  const cardWidth = (width - gap * (columns - 1)) / columns;
  const cardHeight = compact ? 168 : safeCount === 4 ? 290 : 308;
  const top = compact ? 1172 : 1180;
  const rowGap = compact ? 14 : 0;
  const totalHeight = compact ? 92 : 98;
  const totalY = top + rows * cardHeight + (rows - 1) * rowGap + 20;
  const avatarSize = compact ? 76 : safeCount === 4 ? 104 : safeCount === 3 ? 122 : 138;
  const nameSize = compact ? 25 : safeCount === 4 ? 28 : 32;
  const scoreSize = compact ? 44 : safeCount === 4 ? 58 : 72;
  return {
    columns,
    gap,
    left,
    width,
    cardWidth,
    cardHeight,
    top,
    rowGap,
    totalHeight,
    totalY,
    avatarSize,
    nameSize,
    scoreSize,
  };
}

export function getCollaborativeCardRect(index: number, layout: CollaborativeLayout): CollaborativeCardRect {
  const column = index % layout.columns;
  const row = Math.floor(index / layout.columns);
  return {
    x: layout.left + column * (layout.cardWidth + layout.gap),
    y: layout.top + row * (layout.cardHeight + layout.rowGap),
    width: layout.cardWidth,
    height: layout.cardHeight,
  };
}

function loadImage(src?: string | null): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const safeRadius = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + safeRadius, y);
  ctx.arcTo(x + width, y, x + width, y + height, safeRadius);
  ctx.arcTo(x + width, y + height, x, y + height, safeRadius);
  ctx.arcTo(x, y + height, x, y, safeRadius);
  ctx.arcTo(x, y, x + width, y, safeRadius);
  ctx.closePath();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  initialSize: number,
  minSize: number,
): number {
  let size = initialSize;
  while (size > minSize) {
    ctx.font = `800 ${size}px Inter, Arial, sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}

export async function resizeParticipantImage(file: Blob | null | undefined, size = 320): Promise<string | null> {
  if (!file) return null;
  const source = await new Promise<string | null>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(file);
  });
  const image = await loadImage(source);
  if (!image) throw new Error('La imagen no es válida.');
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  ctx.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

export async function renderCollaborativeOverlays(
  meta: CollaborativeOverlayMeta | null | undefined,
  clips: CollaborativeOverlayClip[],
  exportConfig?: Parameters<typeof getExportEncodingSummary>[0],
): Promise<Array<Blob | null>> {
  const overlays: Array<Blob | null> = [];
  const avatars = new Map<string, Promise<HTMLImageElement | null>>();
  for (const clip of clips) {
    overlays.push(await renderCollaborativeOverlay(meta, clip, exportConfig, avatars));
  }
  return overlays;
}

export async function renderCollaborativeOverlay(
  meta: CollaborativeOverlayMeta | null | undefined,
  clip: CollaborativeOverlayClip | null | undefined,
  exportConfig?: Parameters<typeof getExportEncodingSummary>[0],
  avatars = new Map<string, Promise<HTMLImageElement | null>>(),
): Promise<Blob | null> {
  const ranking = meta?.collaborativeRanking;
  const rating = clip?.collaborativeRating;
  if (!ranking?.enabled || !rating?.enabled) return null;
  const participants = (ranking.participants || []).slice(0, MAX_COLLABORATIVE_PARTICIPANTS);
  if (participants.length === 0) return null;

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback fonts if readiness rejects.
    }
  }

  const summary = getExportEncodingSummary(exportConfig);
  const scale = Math.max(0.5, Math.min(4, (summary.width || EXPORT_W) / EXPORT_W));
  const images = await Promise.all(participants.map(({ image }) => {
    if (!image) return null;
    const cached = avatars.get(image);
    if (cached) return cached;
    const loading = loadImage(image);
    avatars.set(image, loading);
    return loading;
  }));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(EXPORT_W * scale);
  canvas.height = Math.round(EXPORT_H * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);
  const layout = getCollaborativeLayout(participants.length);
  const themeColors = getCollaborativeThemeColors(meta?.themeId);

  participants.forEach((participant, index) => {
    const rect = getCollaborativeCardRect(index, layout);
    const accent = participant.accent || '#1688ff';
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = themeColors.cardBg;
    roundedRect(ctx, rect.x, rect.y, rect.width, rect.height, 28);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    roundedRect(ctx, rect.x + 2, rect.y + 2, rect.width - 4, rect.height - 4, 26);
    ctx.stroke();

    const compact = participants.length > 4;
    const avatarX = compact ? rect.x + 24 : rect.x + (rect.width - layout.avatarSize) / 2;
    const avatarY = compact ? rect.y + (rect.height - layout.avatarSize) / 2 : rect.y + 24;
    const avatarRadius = layout.avatarSize / 2;
    ctx.beginPath();
    ctx.arc(avatarX + avatarRadius, avatarY + avatarRadius, avatarRadius + 5, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX + avatarRadius, avatarY + avatarRadius, avatarRadius, 0, Math.PI * 2);
    ctx.clip();
    const avatarImage = images[index];
    if (avatarImage) {
      ctx.drawImage(avatarImage, avatarX, avatarY, layout.avatarSize, layout.avatarSize);
    } else {
      ctx.fillStyle = '#111827';
      ctx.fillRect(avatarX, avatarY, layout.avatarSize, layout.avatarSize);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${Math.round(layout.avatarSize * 0.42)}px Inter, Arial, sans-serif`;
      ctx.fillText((participant.name || '?').trim().charAt(0).toUpperCase() || '?', avatarX + avatarRadius, avatarY + avatarRadius + 2);
    }
    ctx.restore();

    const name = (participant.name || `Participante ${index + 1}`).trim().toUpperCase();
    const score = formatRating(rating.scores?.[participant.id]);
    ctx.textAlign = compact ? 'left' : 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ffffff';
    if (compact) {
      const textX = avatarX + layout.avatarSize + 22;
      const nameSize = fitText(ctx, name, rect.x + rect.width - textX - 18, layout.nameSize, 19);
      ctx.font = `800 ${nameSize}px Inter, Arial, sans-serif`;
      ctx.fillText(name, textX, rect.y + 72);
      ctx.font = `800 ${layout.scoreSize}px Inter, Arial, sans-serif`;
      ctx.fillText(score, textX, rect.y + 137);
    } else {
      const nameSize = fitText(ctx, name, rect.width - 32, layout.nameSize, 20);
      ctx.font = `800 ${nameSize}px Inter, Arial, sans-serif`;
      ctx.fillText(name, rect.x + rect.width / 2, avatarY + layout.avatarSize + 48);
      ctx.font = `800 ${layout.scoreSize}px Inter, Arial, sans-serif`;
      ctx.fillText(score, rect.x + rect.width / 2, rect.y + rect.height - 26);
    }
    ctx.restore();
  });

  const totalText = `TOTAL ${formatCollaborativeTotal(participants, rating.scores, rating.total)}`;
  const totalWidth = Math.max(390, Math.min(610, 210 + totalText.length * 25));
  const totalX = (EXPORT_W - totalWidth) / 2;
  const totalHeight = layout.totalHeight || 98;
  const totalY = Math.min(layout.totalY, EXPORT_H - totalHeight - 160);
  const totalRadius = totalHeight / 2;
  ctx.save();
  ctx.shadowColor = themeColors.totalGlow;
  ctx.shadowBlur = 28;
  ctx.fillStyle = themeColors.totalBg;
  roundedRect(ctx, totalX, totalY, totalWidth, totalHeight, totalRadius);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = themeColors.totalBorder;
  ctx.lineWidth = 5;
  roundedRect(ctx, totalX + 2.5, totalY + 2.5, totalWidth - 5, totalHeight - 5, totalRadius - 2.5);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 46px Inter, Arial, sans-serif';
  ctx.fillText(totalText, EXPORT_W / 2, totalY + totalHeight / 2 + 2);
  ctx.restore();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  canvas.width = 0;
  canvas.height = 0;
  return blob;
}
