import { useRef, useEffect } from 'react';
import { FONT_CSS } from '../lib/fonts.js';
import CollaborativeRatingOverlay from './CollaborativeRatingOverlay.jsx';
import { BG_BRIGHTNESS, BG_SATURATION } from '../lib/projectDefaults.js';

const EXPORT_H = 1920;
const EXPORT_W = 1080;
const MAIN_Y = 360;

function hexToRgba(hex, alpha) {
  const value = hex || '#000000';
  const red = parseInt(value.slice(1, 3), 16);
  const green = parseInt(value.slice(3, 5), 16);
  const blue = parseInt(value.slice(5, 7), 16);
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
  transform,
  height = 520,
  isActive = false,
  onClick,
  showPlaceholder = true,
  videoPlaceholder,
  participants,
  collaborativeRating,
  themeId,
}) {
  const videoRef = useRef(null);
  const bgRef = useRef(null);
  const cardW = height * (9 / 16);
  const ds = height / EXPORT_H;
  const t = transform || { x: 0, y: 0, scale: 1 };
  const fontFamily = FONT_CSS[font] || FONT_CSS.inter;
  const blurPx = (Number(blur) || 0) * ds;
  const previewBrightness = 1 + BG_BRIGHTNESS;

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
      {videoUrl && blurEnabled !== false && (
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
      {!videoUrl && previewImage && blurEnabled !== false && (
        <img
          src={previewImage}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          style={{ filter: `blur(${blurPx}px) brightness(${previewBrightness}) saturate(${BG_SATURATION})` }}
        />
      )}
      {(!videoUrl || blurEnabled === false) && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: !videoUrl && blurEnabled !== false
              ? 'radial-gradient(circle at 30% 22%, rgba(30, 58, 108, 0.55), rgba(8, 15, 30, 0.94) 68%)'
              : '#000000',
          }}
        />
      )}

      {!videoUrl && videoPlaceholder && (
        <div
          className="absolute left-0 w-full pointer-events-none overflow-hidden"
          style={videoPlaceholder === 'cover'
            ? {
                top: 0,
                height: '100%',
                background: 'linear-gradient(155deg, rgba(56, 86, 134, 0.72) 0%, rgba(16, 28, 52, 0.88) 52%, rgba(8, 14, 28, 0.96) 100%)',
              }
            : {
                top: `${MAIN_Y * ds}px`,
                height: `${EXPORT_W * 9 / 16 * ds}px`,
                background: 'linear-gradient(135deg, rgba(71, 105, 156, 0.85) 0%, rgba(23, 37, 66, 0.94) 100%)',
                borderTop: '1px solid rgba(255,255,255,0.14)',
                borderBottom: '1px solid rgba(255,255,255,0.14)',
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
          style={{
            position: 'absolute',
            width: `${EXPORT_W * t.scale * ds}px`,
            maxWidth: 'none',
            left: '50%',
            top: `${MAIN_Y * ds}px`,
            transform: `translateX(-50%) translate(${t.x * ds}px, ${t.y * ds}px)`,
          }}
        />
      ) : showPlaceholder ? (
        <div className="absolute inset-0 flex items-center justify-center text-slate-600 text-sm pointer-events-none">
          Sin video
        </div>
      ) : null}

      {texts && texts.length > 0 && texts.map((tx) => {
        const align = tx.align || 'left';
        const transforms = [
          align === 'center' ? 'translateX(-50%)' : align === 'right' ? 'translateX(-100%)' : null,
          tx.rotation ? `rotate(${tx.rotation}deg)` : null,
        ].filter(Boolean);
        const style = {
          position: 'absolute',
          left: `${(tx.x || 0) * ds}px`,
          top: `${(tx.y || 0) * ds}px`,
          transformOrigin: align === 'center' ? 'center top' : align === 'right' ? 'right top' : 'left top',
          transform: transforms.length ? transforms.join(' ') : undefined,
          color: tx.color || color,
          fontFamily: FONT_CSS[tx.font] || fontFamily,
          fontSize: `${(tx.size || 60) * ds}px`,
          fontWeight: 700,
          lineHeight: 1.2,
          whiteSpace: 'pre',
          textAlign: align,
          zIndex: 20,
        };
        if (tx.strokeEnabled && tx.strokeWidth > 0) {
          style.WebkitTextStroke = `${Math.max(0.5, (tx.strokeWidth || 2) * ds * 2)}px ${tx.strokeColor || '#000000'}`;
          style.paintOrder = 'stroke fill';
        } else if (!tx.bgEnabled) {
          style.textShadow = '0 2px 8px rgba(0,0,0,0.75)';
        }
        if (tx.bgEnabled) {
          style.backgroundColor = hexToRgba(tx.bgColor || '#000000', tx.bgOpacity ?? 0.7);
          style.padding = `${(tx.bgPadding ?? 12) * ds}px`;
          style.borderRadius = `${(tx.bgRadius ?? 8) * ds}px`;
        }
        return (
          <div key={tx.id} className="pointer-events-none" style={style}>
            {tx.text}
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
