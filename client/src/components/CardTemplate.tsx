import { useRef, useEffect, useState, type CSSProperties, type MouseEventHandler } from 'react';
import { FONT_CSS } from '../lib/fonts.ts';
import CollaborativeRatingOverlay from './CollaborativeRatingOverlay.tsx';
import { BG_BRIGHTNESS, BG_SATURATION, type TemplateTextDef, type TransformSpec } from '../lib/projectDefaults.ts';
import {
  getPreviewBackgroundCss,
  normalizeBackgroundSpec,
  type BackgroundSpec,
} from '../lib/colorAdjustments.ts';
import {
  isStyledBadgeText,
  renderStyledBadgePreview,
  resolveAutoFitFontSize,
  type OverlayTextLike,
} from '../lib/textBadgeOverlay.ts';
import type { CollaborativeParticipantLike } from '../lib/collaborativeRanking.ts';
import type { CollaborativeRatingState } from '../lib/collaborativeProject.ts';
import type { ProjectText } from '../lib/projectDocument.ts';
import type { SerializedTemplateText } from '../lib/customTemplates.ts';

const EXPORT_H = 1920;
const EXPORT_W = 1080;
const MAIN_Y = 360;

export type CardTemplateText =
  | ProjectText
  | TemplateTextDef
  | SerializedTemplateText
  | (OverlayTextLike & { id: string; x?: number; y?: number });

export interface CardTemplateProps {
  videoUrl?: string | null;
  previewImage?: string | null;
  texts?: CardTemplateText[] | null;
  headerText?: string | null;
  animeTitle?: string | null;
  openingNumber?: string | null;
  songName?: string | null;
  artistName?: string | null;
  font?: string;
  color?: string;
  blur?: number;
  blurEnabled?: boolean;
  background?: Partial<BackgroundSpec> | null;
  scrimTop?: number;
  scrimBottom?: number;
  progressBar?: boolean;
  progressBarColor?: string | null;
  frameBorder?: boolean;
  frameBorderColor?: string | null;
  transform?: TransformSpec | null;
  height?: number;
  isActive?: boolean;
  onClick?: MouseEventHandler<HTMLDivElement>;
  showPlaceholder?: boolean;
  videoPlaceholder?: string | boolean | null;
  participants?: CollaborativeParticipantLike[];
  collaborativeRating?: CollaborativeRatingState | null;
  themeId?: string | null;
}

function hexToRgba(hex: string | null | undefined, alpha: number): string {
  const value = String(hex || '#000000').replace(/^#/, '');
  const safe = /^[0-9a-fA-F]{6}$/.test(value) ? value : '000000';
  const red = parseInt(safe.slice(0, 2), 16);
  const green = parseInt(safe.slice(2, 4), 16);
  const blue = parseInt(safe.slice(4, 6), 16);
  return `rgba(${red},${green},${blue},${alpha})`;
}

export default function CardTemplate({
  videoUrl,
  previewImage,
  texts,
  headerText,
  animeTitle,
  openingNumber,
  songName,
  artistName,
  font = 'inter',
  color = '#ffffff',
  blur = 30,
  blurEnabled = true,
  background = null,
  scrimTop = 0,
  scrimBottom = 0,
  progressBar = false,
  progressBarColor = null,
  frameBorder = false,
  frameBorderColor = null,
  transform,
  height = 520,
  isActive = false,
  onClick,
  showPlaceholder = true,
  videoPlaceholder,
  participants,
  collaborativeRating,
  themeId,
}: CardTemplateProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const bgRef = useRef<HTMLVideoElement>(null);
  const [fontsTick, setFontsTick] = useState(0);

  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return undefined;
    let cancelled = false;
    const bump = () => {
      if (!cancelled) setFontsTick((n) => n + 1);
    };
    document.fonts.ready?.then(bump).catch(() => {});
    document.fonts.addEventListener?.('loadingdone', bump);
    return () => {
      cancelled = true;
      document.fonts.removeEventListener?.('loadingdone', bump);
    };
  }, []);
  const cardW = height * (9 / 16);
  const ds = height / EXPORT_H;
  const t = transform || { x: 0, y: 0, scale: 1 };
  const fontFamily = FONT_CSS[font] || FONT_CSS.inter;
  const blurPx = (Number(blur) || 0) * ds;
  const previewBrightness = 1 + BG_BRIGHTNESS;
  const safeScrimTop = Math.max(0, Math.min(0.85, Number(scrimTop) || 0));
  const safeScrimBottom = Math.max(0, Math.min(0.85, Number(scrimBottom) || 0));
  const frameBorderCss = frameBorderColor ? hexToRgba(frameBorderColor, 0.65) : 'rgba(255,255,255,0.28)';
  const bgSpec = normalizeBackgroundSpec(background, blurEnabled);
  const effectivePlaceholder = bgSpec.mode === 'cover' ? 'cover' : videoPlaceholder;

  useEffect(() => {
    const v = videoRef.current;
    const bg = bgRef.current;
    if (!v) return;
    if (isActive) {
      v.play().catch(() => {});
      if (bg) bg.play().catch(() => {});
    } else {
      v.pause();
      if (bg) bg.pause();
    }
  }, [isActive]);

  const hasBottomText = animeTitle || openingNumber || songName || artistName;

  return (
    <div
      onClick={onClick}
      className="relative bg-black rounded-xl overflow-hidden ring-1 ring-white/10 shrink-0"
      style={{
        height: `${height}px`,
        width: `${cardW}px`,
        cursor: onClick ? 'pointer' : 'default',
        boxShadow: '0 14px 36px -12px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.05)',
      }}
    >
      {videoUrl && bgSpec.mode === 'blur' && (
        <video
          ref={bgRef}
          src={videoUrl}
          muted
          autoPlay={isActive}
          playsInline
          preload={isActive ? 'auto' : 'none'}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          style={{ filter: `blur(${blurPx}px) brightness(${previewBrightness}) saturate(${BG_SATURATION})` }}
        />
      )}
      {!videoUrl && previewImage && bgSpec.mode === 'blur' && (
        <img
          src={previewImage}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          style={{ filter: `blur(${blurPx}px) brightness(${previewBrightness}) saturate(${BG_SATURATION})` }}
        />
      )}
      {(bgSpec.mode === 'solid' || bgSpec.mode === 'gradient' || (!videoUrl && !previewImage && bgSpec.mode === 'blur')) && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: bgSpec.mode === 'solid' || bgSpec.mode === 'gradient'
              ? getPreviewBackgroundCss(bgSpec)
              : 'radial-gradient(circle at 30% 22%, rgba(30, 58, 108, 0.55), rgba(8, 15, 30, 0.94) 68%)',
          }}
        />
      )}

      {!videoUrl && effectivePlaceholder && (
        <div
          className="absolute left-0 w-full pointer-events-none overflow-hidden"
          style={effectivePlaceholder === 'cover'
            ? {
                top: 0,
                height: '100%',
                background: 'linear-gradient(155deg, rgba(56, 86, 134, 0.72) 0%, rgba(16, 28, 52, 0.88) 52%, rgba(8, 14, 28, 0.96) 100%)',
              }
            : {
                top: `${MAIN_Y * ds}px`,
                height: `${EXPORT_W * 9 / 16 * ds}px`,
                background: 'linear-gradient(135deg, rgba(71, 105, 156, 0.85) 0%, rgba(23, 37, 66, 0.94) 100%)',
                borderTop: frameBorder ? `${Math.max(1, 3 * ds)}px solid ${frameBorderCss}` : '1px solid rgba(255,255,255,0.14)',
                borderBottom: frameBorder ? `${Math.max(1, 3 * ds)}px solid ${frameBorderCss}` : '1px solid rgba(255,255,255,0.14)',
              }}
        >
          {previewImage && (
            <img
              src={previewImage}
              alt=""
              aria-hidden="true"
              className="w-full h-full object-cover"
            />
          )}
        </div>
      )}

      {safeScrimTop > 0 && (
        <div
          className="absolute top-0 left-0 right-0 pointer-events-none"
          style={{
            height: '26%',
            background: `linear-gradient(to bottom, rgba(0,0,0,${safeScrimTop}), rgba(0,0,0,0))`,
            zIndex: 14,
          }}
        />
      )}
      {safeScrimBottom > 0 && (
        <div
          className="absolute bottom-0 left-0 right-0 pointer-events-none"
          style={{
            height: '32%',
            background: `linear-gradient(to top, rgba(0,0,0,${safeScrimBottom}), rgba(0,0,0,0))`,
            zIndex: 14,
          }}
        />
      )}
      {progressBar && (
        <div
          className="absolute top-0 left-0 pointer-events-none"
          style={{
            height: `${Math.max(2, 6 * ds)}px`,
            width: '58%',
            backgroundColor: hexToRgba(progressBarColor || '#22d3ee', 0.92),
            zIndex: 16,
          }}
        />
      )}

      {headerText && (
        <div
          className="absolute top-[7%] left-1/2 -translate-x-1/2 text-center px-3 pointer-events-none"
          style={{
            color,
            fontFamily,
            fontSize: `${30 * ds * 2}px`,
            fontWeight: 700,
            textShadow: '0 2px 8px rgba(0,0,0,0.7)',
            maxWidth: '92%',
            lineHeight: 1.2,
          }}
        >
          {headerText}
        </div>
      )}

      {videoUrl ? (
        <video
          ref={videoRef}
          src={videoUrl}
          playsInline
          muted
          autoPlay={isActive}
          preload={isActive ? 'auto' : 'none'}
          className="pointer-events-none"
          style={bgSpec.mode === 'cover' ? {
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
          } : {
            position: 'absolute',
            width: `${EXPORT_W * t.scale * ds}px`,
            maxWidth: 'none',
            left: '50%',
            top: `${MAIN_Y * ds}px`,
            transform: `translateX(-50%) translate(${t.x * ds}px, ${t.y * ds}px)`,
          }}
        />
      ) : showPlaceholder ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4 pointer-events-none">
          <span className="text-sm font-semibold text-ink">Sin video</span>
          <span className="text-[11px] text-ink-muted mt-1">Importa uno desde Medios para verlo aquí.</span>
        </div>
      ) : null}

      {texts && texts.length > 0 && texts.map((rawTx) => {
        const tx = rawTx as OverlayTextLike & { id: string; x?: number; y?: number };
        const align: 'left' | 'center' | 'right' = tx.align === 'center' || tx.align === 'right' ? tx.align : 'left';
        const transforms = [
          align === 'center' ? 'translateX(-50%)' : align === 'right' ? 'translateX(-100%)' : null,
          tx.rotation ? `rotate(${tx.rotation}deg)` : null,
        ].filter(Boolean);
        const styledBadge = isStyledBadgeText(tx, themeId)
          ? renderStyledBadgePreview(tx, { themeId, scale: 1.5, fontsTick })
          : null;
        if (styledBadge) {
          return (
            <div
              key={tx.id}
              className="pointer-events-none"
              style={{
                position: 'absolute',
                left: `${(tx.x || 0) * ds}px`,
                top: `${(tx.y || 0) * ds}px`,
                width: `${styledBadge.boxWidth * ds}px`,
                height: `${styledBadge.boxHeight * ds}px`,
                transformOrigin: align === 'center' ? 'center top' : align === 'right' ? 'right top' : 'left top',
                transform: transforms.length ? transforms.join(' ') : undefined,
                zIndex: 20,
              }}
            >
              <img
                src={styledBadge.dataUrl}
                alt=""
                aria-hidden="true"
                draggable={false}
                style={{
                  position: 'absolute',
                  left: `${-styledBadge.bleedLeft * ds}px`,
                  top: `${-styledBadge.bleedTop * ds}px`,
                  width: `${styledBadge.logicalWidth * ds}px`,
                  height: `${styledBadge.logicalHeight * ds}px`,
                  maxWidth: 'none',
                  pointerEvents: 'none',
                }}
              />
            </div>
          );
        }
        const rawText = String(tx.text || '');
        const displayText = tx.uppercase ? rawText.toUpperCase() : rawText;
        const fittedSize = resolveAutoFitFontSize(tx, rawText);
        const maxWidthPx = Number(tx.maxWidth) > 0 ? Math.max(40, Number(tx.maxWidth)) * ds : 0;
        const hasBg = Boolean(tx.bgEnabled);
        const hasAccentBar = hasBg && Boolean(tx.bgAccentBar);
        const accentBarW = hasAccentBar ? Math.max(1.5, Math.round(6 * ds)) : 0;
        const padX = Number(tx.bgPaddingX ?? tx.bgPadding ?? 12) * ds;
        const padLeft = padX + (hasAccentBar ? accentBarW + 6 * ds : 0);
        const padY = Number(tx.bgPaddingY ?? tx.bgPadding ?? 12) * ds;
        const bgBorderWidth = hasBg ? Math.max(0, Math.min(8, Number(tx.bgBorderWidth) || 0)) * ds : 0;
        const letterSpacingPx = (Number(tx.letterSpacing) || 0) * ds;
        const style: CSSProperties = {
          position: 'absolute',
          left: `${(tx.x || 0) * ds}px`,
          top: `${(tx.y || 0) * ds}px`,
          transformOrigin: align === 'center' ? 'center top' : align === 'right' ? 'right top' : 'left top',
          transform: transforms.length ? transforms.join(' ') : undefined,
          color: tx.color || color,
          fontFamily: (tx.font ? FONT_CSS[tx.font] : undefined) || fontFamily,
          fontSize: `${fittedSize * ds}px`,
          fontWeight: Number(tx.fontWeight) || 700,
          lineHeight: Number(tx.lineHeight) || 1.2,
          letterSpacing: letterSpacingPx ? `${letterSpacingPx}px` : '0px',
          fontFeatureSettings: 'normal',
          width: maxWidthPx ? 'max-content' : undefined,
          maxWidth: maxWidthPx ? `${maxWidthPx}px` : undefined,
          boxSizing: maxWidthPx ? 'content-box' : undefined,
          whiteSpace: maxWidthPx ? 'pre-wrap' : 'pre',
          wordBreak: maxWidthPx ? 'break-word' : undefined,
          overflowWrap: maxWidthPx ? 'break-word' : undefined,
          textAlign: align,
          overflow: hasAccentBar ? 'hidden' : undefined,
          zIndex: 20,
        };
        if (tx.strokeEnabled && (tx.strokeWidth ?? 0) > 0) {
          style.WebkitTextStroke = `${Math.max(0.5, (tx.strokeWidth || 2) * ds * 2)}px ${tx.strokeColor || '#000000'}`;
          style.paintOrder = 'stroke fill';
        }
        if (tx.shadowEnabled) {
          const sx = (Number(tx.shadowOffsetX) || 0) * ds;
          const sy = (Number.isFinite(Number(tx.shadowOffsetY)) ? Number(tx.shadowOffsetY) : 3) * ds;
          const sb = Math.max(0, Number(tx.shadowBlur ?? 12)) * ds;
          style.textShadow = `${sx}px ${sy}px ${sb}px ${tx.shadowColor || '#000000'}`;
        } else if (!hasBg && !(tx.strokeEnabled && (tx.strokeWidth ?? 0) > 0)) {
          style.textShadow = '0 2px 8px rgba(0,0,0,0.75)';
        }
        if (hasBg) {
          style.backgroundColor = hexToRgba(tx.bgColor || '#000000', tx.bgOpacity ?? 0.7);
          style.padding = `${padY}px ${padX}px ${padY}px ${padLeft}px`;
          style.borderRadius = `${(tx.bgRadius ?? 8) * ds}px`;
          if (bgBorderWidth > 0) {
            style.border = `${Math.max(0.75, bgBorderWidth)}px solid ${tx.bgBorderColor || '#22d3ee'}`;
          }
        }
        const gradientInnerStyle: CSSProperties | undefined = tx.gradientEnabled && tx.gradientColor
          ? {
              backgroundImage: `linear-gradient(135deg, ${tx.color || '#ffffff'}, ${tx.gradientColor})`,
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }
          : undefined;
        return (
          <div key={tx.id} className="pointer-events-none" style={style}>
            {hasAccentBar && (
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: `${accentBarW}px`,
                  backgroundColor: tx.bgAccentColor || tx.bgBorderColor || '#22d3ee',
                }}
              />
            )}
            {gradientInnerStyle ? <span style={gradientInnerStyle}>{displayText}</span> : displayText}
          </div>
        );
      })}

      {collaborativeRating?.enabled && (
        <CollaborativeRatingOverlay
          participants={participants || []}
          rating={collaborativeRating}
          scale={ds}
          themeId={themeId}
        />
      )}

      {!texts && hasBottomText && (
        <div
          className="absolute bottom-[6%] left-1/2 -translate-x-1/2 text-center px-3 pointer-events-none"
          style={{
            color,
            fontFamily,
            textShadow: '0 2px 8px rgba(0,0,0,0.7)',
            maxWidth: '92%',
            lineHeight: 1.4,
          }}
        >
          {animeTitle && <div style={{ fontSize: `${20 * ds * 2}px`, fontWeight: 700, marginBottom: 2 }}>{animeTitle}</div>}
          {openingNumber && <div style={{ fontSize: `${14 * ds * 2}px`, opacity: 0.9 }}>{openingNumber}</div>}
          {songName && <div style={{ fontSize: `${14 * ds * 2}px`, opacity: 0.9 }}>{songName}</div>}
          {artistName && <div style={{ fontSize: `${14 * ds * 2}px`, opacity: 0.9 }}>{artistName}</div>}
        </div>
      )}
    </div>
  );
}
