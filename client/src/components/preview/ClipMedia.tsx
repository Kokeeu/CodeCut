import {
  useEffect,
  useState,
  type CSSProperties,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { FONT_CSS } from '../../lib/fonts.ts';
import CollaborativeRatingOverlay from '../CollaborativeRatingOverlay.tsx';
import { getAnimation, getKaraokeActiveWordIndex, getKaraokeHighlight, getKaraokeTokens, getPreviewOutAnimationStyle } from '../../lib/textAnimations.ts';
import { isStyledBadgeText, renderStyledBadgePreview, resolveAutoFitFontSize } from '../../lib/textBadgeOverlay.ts';
import { getPipRect, getTextAlignTransform } from '../../lib/pipLayout.ts';
import { BG_BRIGHTNESS, BG_SATURATION, type TextStyleDefaults } from '../../lib/projectDefaults.ts';
import { getCroppedCoverStyle, getCroppedMainLayout, hasCrop, normalizeCrop } from '../../lib/crop.ts';
import type { ProjectClip, ProjectMeta, ProjectText } from '../../lib/projectDocument.ts';
import type { ProjectMediaFile } from '../../hooks/useProjectState.ts';

type StyledProjectText = ProjectText & Partial<TextStyleDefaults>;

export interface ClipMediaProps {
  clip: ProjectClip | null | undefined;
  fileUrl: string | null | undefined;
  videoRef?: RefObject<HTMLVideoElement>;
  bgCanvasRef?: RefObject<HTMLCanvasElement>;
  pipRef?: RefObject<HTMLVideoElement>;
  meta?: ProjectMeta | null;
  displayScale: number;
  files?: ProjectMediaFile[];
  currentOffset: number;
  interactive?: boolean;
  preloading?: boolean;
  selectedTextId?: string | null;
  onSelectText?: (textId: string | null) => void;
  onEditTextInline?: (textId: string) => void;
  startTextDrag?: (event: ReactPointerEvent<HTMLDivElement>, textId: string) => void;
  textRefs?: MutableRefObject<Record<string, HTMLDivElement>>;
  onPlay?: () => void;
  onPause?: () => void;
}

const OUTPUT_HEIGHT = 1920;
const OUTPUT_WIDTH = 1080;
const MAIN_VIDEO_Y = 360;

function hexToRgba(hex: string | null | undefined, alpha: number): string {
  const value = hex || '#000000';
  const red = parseInt(value.slice(1, 3), 16);
  const green = parseInt(value.slice(3, 5), 16);
  const blue = parseInt(value.slice(5, 7), 16);
  return `rgba(${red},${green},${blue},${alpha})`;
}

export default function ClipMedia({
  clip, fileUrl, videoRef, bgCanvasRef, pipRef, meta, displayScale, files,
  currentOffset, interactive, preloading = false, selectedTextId, onSelectText, onEditTextInline, startTextDrag, textRefs,
  onPlay, onPause,
}: ClipMediaProps) {
  const [videoSize, setVideoSize] = useState({ width: 0, height: 0 });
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

  useEffect(() => {
    const v = videoRef?.current;
    if (v && v.videoWidth > 0 && v.videoHeight > 0) {
      setVideoSize({ width: v.videoWidth, height: v.videoHeight });
    } else {
      setVideoSize({ width: 0, height: 0 });
    }
  }, [fileUrl, videoRef]);

  if (!clip) return null;
  const transform = clip.transform || { x: 0, y: 0, scale: 1 };
  const crop = normalizeCrop(clip.crop);
  const cropActive = hasCrop(crop);
  const texts = clip.texts || [];
  const speed = Number(clip.speed) || 1;
  const clipSourceStart = Number(clip.sourceStart) || 0;
  const clipSourceDur = Math.max(0, (Number(clip.sourceEnd) || 0) - clipSourceStart);
  const introActive = clip.videoLayout === 'cover'
    || (typeof clip.introEnd === 'number' && Number.isFinite(clip.introEnd) && clipSourceStart + currentOffset < clip.introEnd);
  const blurPx = (Number(meta?.blur) || 0) * displayScale;
  const previewBrightness = 1 + BG_BRIGHTNESS;
  const scrimTop = Math.max(0, Math.min(0.85, Number(meta?.scrimTop) || 0));
  const scrimBottom = Math.max(0, Math.min(0.85, Number(meta?.scrimBottom) || 0));
  const showProgressBar = Boolean(meta?.progressBar);
  const progressBarColor = meta?.progressBarColor || '#22d3ee';
  const showFrameBorder = Boolean(meta?.frameBorder) && !introActive;
  const frameBorderCss = meta?.frameBorderColor ? hexToRgba(meta.frameBorderColor, 0.6) : 'rgba(255,255,255,0.28)';
  const clipProgress = clipSourceDur > 0 ? Math.max(0, Math.min(1, currentOffset / clipSourceDur)) : 0;

  const coverCropStyle = cropActive
    ? getCroppedCoverStyle({
        crop,
        naturalWidth: videoSize.width,
        naturalHeight: videoSize.height,
        displayScale,
        outputWidth: OUTPUT_WIDTH,
        outputHeight: OUTPUT_HEIGHT,
      })
    : null;

  const mainCropLayout = !introActive && cropActive
    ? getCroppedMainLayout({
        crop,
        naturalWidth: videoSize.width,
        naturalHeight: videoSize.height,
        transform,
        displayScale,
        outputWidth: OUTPUT_WIDTH,
        mainY: MAIN_VIDEO_Y,
      })
    : null;

  return (
    <>
      {fileUrl && meta?.blurEnabled !== false && (
        <canvas
          ref={bgCanvasRef}
          width={108}
          height={192}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full pointer-events-none"
          style={{ filter: `blur(${blurPx}px) brightness(${previewBrightness}) saturate(${BG_SATURATION})` }}
        />
      )}
      {meta?.blurEnabled === false && (
        <div className="absolute inset-0 bg-black pointer-events-none" />
      )}
      {fileUrl ? (
        <div
          className="pointer-events-none"
          style={introActive ? {
            position: 'absolute',
            inset: 0,
            overflow: 'hidden',
          } : mainCropLayout ? (mainCropLayout.wrapperStyle as unknown as CSSProperties) : {
            position: 'absolute',
            inset: 0,
            overflow: 'hidden',
          }}
        >
          <video
            ref={videoRef}
            src={fileUrl}
            preload="auto"
            crossOrigin="anonymous"
            playsInline
            muted={preloading || Boolean(clip.audio?.mute)}
            onPlay={onPlay}
            onPause={onPause}
            onLoadedMetadata={(event) => {
              const { videoWidth, videoHeight } = event.currentTarget;
              if (videoWidth > 0 && videoHeight > 0) {
                setVideoSize({ width: videoWidth, height: videoHeight });
              }
            }}
            className="pointer-events-none"
            style={introActive ? ((coverCropStyle as unknown as CSSProperties | null) || {
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
            }) : mainCropLayout ? {
              ...(mainCropLayout.videoStyle as unknown as CSSProperties),
              ...(showFrameBorder ? { boxShadow: `0 0 0 ${Math.max(1, 3 * displayScale)}px ${frameBorderCss}` } : {}),
            } : {
              position: 'absolute',
              width: `${OUTPUT_WIDTH * Math.max(0.1, Math.min(10, transform.scale || 1)) * displayScale}px`,
              maxWidth: 'none',
              left: '50%',
              top: `${MAIN_VIDEO_Y * displayScale}px`,
              transform: `translateX(-50%) translate(${transform.x * displayScale}px, ${transform.y * displayScale}px)`,
              ...(showFrameBorder ? {
                border: `${Math.max(1, 3 * displayScale)}px solid ${frameBorderCss}`,
                boxSizing: 'content-box',
                marginTop: `-${Math.max(1, 3 * displayScale)}px`,
              } : {}),
            }}
          />
        </div>
      ) : null}
      {clip.pip?.enabled && clip.pip.fileId && (() => {
        const pip = clip.pip;
        if (!pip) return null;
        const pipFile = files?.find((file) => file.id === pip.fileId);
        if (!pipFile?.url) return null;
        const rect = getPipRect(pip, OUTPUT_WIDTH, OUTPUT_HEIGHT);
        const bw = pip.border ? Math.max(1, Number(pip.borderWidth) || 4) : 0;
        const totW = rect.width + bw * 2;
        const totH = rect.height + bw * 2;
        const boxLeft = Math.max(0, Math.min(OUTPUT_WIDTH - totW, rect.x - bw));
        const boxTop = Math.max(0, Math.min(OUTPUT_HEIGHT - totH, rect.y - bw));
        const br = Math.max(0, Number(pip.borderRadius ?? 8));
        return (
          <video
            ref={pipRef}
            src={pipFile.url}
            preload="auto"
            crossOrigin="anonymous"
            playsInline
            muted
            className="pointer-events-none"
            style={{
              position: 'absolute',
              width: `${rect.width * displayScale}px`,
              height: `${rect.height * displayScale}px`,
              left: `${boxLeft * displayScale}px`,
              top: `${boxTop * displayScale}px`,
              opacity: Math.max(0, Math.min(1, pip.opacity ?? 1)),
              border: bw > 0 ? `${bw * displayScale}px solid white` : 'none',
              borderRadius: `${br * displayScale}px`,
              objectFit: 'cover',
              boxSizing: 'content-box',
              zIndex: 12,
            }}
          />
        );
      })()}
      {!preloading && scrimTop > 0 && (
        <div
          className="absolute top-0 left-0 right-0 pointer-events-none"
          style={{
            height: '26%',
            background: `linear-gradient(to bottom, rgba(0,0,0,${scrimTop}), rgba(0,0,0,0))`,
            zIndex: 14,
          }}
        />
      )}
      {!preloading && scrimBottom > 0 && (
        <div
          className="absolute bottom-0 left-0 right-0 pointer-events-none"
          style={{
            height: '32%',
            background: `linear-gradient(to top, rgba(0,0,0,${scrimBottom}), rgba(0,0,0,0))`,
            zIndex: 14,
          }}
        />
      )}
      {!preloading && showProgressBar && (
        <div
          className="absolute top-0 left-0 pointer-events-none"
          style={{
            height: `${Math.max(2, 6 * displayScale)}px`,
            width: `${(clipProgress * 100).toFixed(2)}%`,
            backgroundColor: hexToRgba(progressBarColor, 0.92),
            zIndex: 16,
          }}
        />
      )}
      {!preloading && meta?.collaborativeRanking?.enabled && (
        <CollaborativeRatingOverlay
          participants={meta.collaborativeRanking.participants || []}
          rating={clip.collaborativeRating}
          scale={displayScale}
          themeId={meta.themeId}
        />
      )}
      {!preloading && texts.map((rawText) => {
        const text = rawText as StyledProjectText;
        if (text.hidden) return null;
        const startOffset = Math.max(0, Number(text.startOffset) || 0);
        const endOffset = text.endOffset == null
          ? clipSourceDur
          : Math.min(clipSourceDur, Math.max(0, Number(text.endOffset)));
        const isVisible = endOffset > startOffset && currentOffset >= startOffset && currentOffset <= endOffset;
        const selected = interactive && text.id === selectedTextId;
        if (!isVisible && !selected) return null;

        let animationStyle: Record<string, unknown> = {};
        const rawTextContent = String(text.text || '');
        const resolvedBaseText = text.uppercase ? rawTextContent.toUpperCase() : rawTextContent;
        let displayText = resolvedBaseText;
        let karaokeHighlight = '';
        let karaokeActiveWordIdx = -1;
        const isKaraoke = text.animation?.type === 'karaoke' && isVisible;

        if (text.animation?.type && isVisible) {
          const animation = getAnimation(text.animation.type);
          const elapsed = Math.max(0, (currentOffset - startOffset) / speed);
          const duration = Math.max(0.1, Number(text.animation.duration) || 0.5);
          const progress = Math.max(0, Math.min(1, elapsed / duration));

          if (animation.isTypewriter) {
            displayText = resolvedBaseText.slice(0, Math.floor(progress * resolvedBaseText.length));
          } else if (animation.isKaraoke) {
            karaokeHighlight = getKaraokeHighlight(resolvedBaseText, progress);
            karaokeActiveWordIdx = getKaraokeActiveWordIndex(resolvedBaseText, progress);
          } else if (animation.getPreviewStyle) {
            animationStyle = animation.getPreviewStyle(progress, text.x, text.y, resolvedBaseText, displayScale) || {};
          }
        }

        const remainingSec = Math.max(0, (endOffset - currentOffset) / speed);
        const outStyle = isVisible && text.outAnimation?.type
          ? getPreviewOutAnimationStyle(text.outAnimation, remainingSec, displayScale)
          : {};

        const alignTransform = getTextAlignTransform(text.align || 'left');
        const transforms = [
          alignTransform !== 'none' ? alignTransform : null,
          typeof animationStyle.transform === 'string' && animationStyle.transform ? animationStyle.transform : null,
          typeof outStyle.transform === 'string' && outStyle.transform ? outStyle.transform : null,
          text.rotation ? `rotate(${text.rotation}deg)` : null,
        ].filter((value): value is string => Boolean(value));
        const {
          transform: _transform,
          _karaokeHighlight,
          _visibleText,
          opacity: animOpacity,
          ...rawAnimationProperties
        } = animationStyle;
        const animationProperties = rawAnimationProperties as unknown as CSSProperties;
        const baseOpacity = !isVisible && selected ? 0.3 : (typeof animOpacity === 'number' ? animOpacity : 1);
        const outOpacityMultiplier = typeof outStyle.opacityMultiplier === 'number' ? outStyle.opacityMultiplier : 1;
        const finalOpacity = baseOpacity * outOpacityMultiplier;

        const styledBadge = !isKaraoke && isStyledBadgeText(text, meta?.themeId)
          ? renderStyledBadgePreview(text, { themeId: meta?.themeId, scale: 2, fontsTick })
          : null;

        if (styledBadge) {
          const badgeBoxStyle: CSSProperties = {
            position: 'absolute',
            left: `${(text.x || 0) * displayScale}px`,
            top: `${(text.y || 0) * displayScale}px`,
            width: `${styledBadge.boxWidth * displayScale}px`,
            height: `${styledBadge.boxHeight * displayScale}px`,
            cursor: interactive ? 'move' : 'default',
            userSelect: 'none',
            outline: selected ? '1.5px dashed #1688ff' : 'none',
            outlineOffset: '4px',
            zIndex: selected ? 30 : 20,
            transformOrigin: text.align === 'center' ? 'center top' : (text.align === 'right' ? 'right top' : 'left top'),
            transform: transforms.length ? transforms.join(' ') : undefined,
            pointerEvents: interactive ? 'auto' : 'none',
            ...animationProperties,
            opacity: finalOpacity,
          };
          return (
            <div
              key={text.id}
              data-text-item={interactive ? true : undefined}
              ref={interactive && textRefs ? (element) => {
                if (element) textRefs.current[text.id] = element;
                else delete textRefs.current[text.id];
              } : undefined}
              onPointerDown={interactive && startTextDrag ? (event) => startTextDrag(event, text.id) : undefined}
              onClick={interactive ? (event) => {
                event.stopPropagation();
                onSelectText?.(text.id);
              } : undefined}
              onDoubleClick={interactive ? (event) => {
                event.stopPropagation();
                onSelectText?.(text.id);
                onEditTextInline?.(text.id);
              } : undefined}
              style={badgeBoxStyle}
            >
              <img
                src={styledBadge.dataUrl}
                alt=""
                aria-hidden="true"
                draggable={false}
                style={{
                  position: 'absolute',
                  left: `${-styledBadge.bleedLeft * displayScale}px`,
                  top: `${-styledBadge.bleedTop * displayScale}px`,
                  width: `${styledBadge.logicalWidth * displayScale}px`,
                  height: `${styledBadge.logicalHeight * displayScale}px`,
                  maxWidth: 'none',
                  pointerEvents: 'none',
                  userSelect: 'none',
                }}
              />
            </div>
          );
        }

        const lineHeightRatio = Math.max(0.8, Math.min(2.5, Number(text.lineHeight) || 1.2));
        const letterSpacingPx = (Number(text.letterSpacing) || 0) * displayScale;
        const maxWidthPx = Number(text.maxWidth) > 0 ? Math.max(40, Number(text.maxWidth)) * displayScale : 0;
        const fittedSize = resolveAutoFitFontSize(text, rawTextContent);
        const hasBg = Boolean(text.bgEnabled);
        const hasAccentBar = hasBg && Boolean(text.bgAccentBar);
        const accentBarW = hasAccentBar ? Math.max(2, Math.round(6 * displayScale)) : 0;
        const padX = Number(text.bgPaddingX ?? text.bgPadding ?? 12) * displayScale;
        const padLeft = padX + (hasAccentBar ? accentBarW + 6 * displayScale : 0);
        const padY = Number(text.bgPaddingY ?? text.bgPadding ?? 12) * displayScale;
        const bgBorderWidth = hasBg ? Math.max(0, Math.min(8, Number(text.bgBorderWidth) || 0)) * displayScale : 0;
        const useGradient = Boolean(text.gradientEnabled && text.gradientColor && !isKaraoke);

        const textStyle: CSSProperties = {
          position: 'absolute',
          left: `${(text.x || 0) * displayScale}px`,
          top: `${(text.y || 0) * displayScale}px`,
          color: text.color || '#ffffff',
          fontFamily: (text.font ? FONT_CSS[text.font] : undefined) || FONT_CSS.inter,
          fontSize: `${fittedSize * displayScale}px`,
          fontWeight: Number(text.fontWeight) || 700,
          lineHeight: lineHeightRatio,
          letterSpacing: letterSpacingPx ? `${letterSpacingPx}px` : '0px',
          fontFeatureSettings: 'normal',
          width: maxWidthPx ? 'max-content' : undefined,
          maxWidth: maxWidthPx ? `${maxWidthPx}px` : undefined,
          boxSizing: maxWidthPx ? 'content-box' : undefined,
          cursor: interactive ? 'move' : 'default',
          userSelect: 'none',
          whiteSpace: maxWidthPx ? 'pre-wrap' : 'pre',
          wordBreak: maxWidthPx ? 'break-word' : undefined,
          overflowWrap: maxWidthPx ? 'break-word' : undefined,
          textAlign: (text.align || 'left') as CSSProperties['textAlign'],
          outline: selected ? '1.5px dashed #1688ff' : 'none',
          outlineOffset: '4px',
          zIndex: selected ? 30 : 20,
          transformOrigin: text.align === 'center' ? 'center top' : (text.align === 'right' ? 'right top' : 'left top'),
          transform: transforms.length ? transforms.join(' ') : undefined,
          pointerEvents: interactive ? 'auto' : 'none',
          overflow: hasAccentBar ? 'hidden' : undefined,
          ...animationProperties,
          opacity: finalOpacity,
        };
        if (text.strokeEnabled && (text.strokeWidth ?? 0) > 0) {
          textStyle.WebkitTextStroke = `${(text.strokeWidth || 2) * 2 * displayScale}px ${text.strokeColor || '#000000'}`;
          textStyle.paintOrder = 'stroke fill';
        }
        if (text.shadowEnabled) {
          const sx = (Number(text.shadowOffsetX) || 0) * displayScale;
          const sy = (Number.isFinite(Number(text.shadowOffsetY)) ? Number(text.shadowOffsetY) : 3) * displayScale;
          const sb = Math.max(0, Number(text.shadowBlur ?? 12)) * displayScale;
          textStyle.textShadow = `${sx}px ${sy}px ${sb}px ${text.shadowColor || '#000000'}`;
        } else if (!hasBg && !(text.strokeEnabled && (text.strokeWidth ?? 0) > 0)) {
          textStyle.textShadow = '0 2px 8px rgba(0,0,0,0.7)';
        }
        if (hasBg) {
          textStyle.backgroundColor = hexToRgba(text.bgColor || '#000000', text.bgOpacity ?? 0.7);
          textStyle.padding = `${padY}px ${padX}px ${padY}px ${padLeft}px`;
          textStyle.borderRadius = `${(text.bgRadius ?? 8) * displayScale}px`;
          if (bgBorderWidth > 0) {
            textStyle.border = `${Math.max(1, bgBorderWidth)}px solid ${text.bgBorderColor || '#22d3ee'}`;
          }
        }
        const gradientInnerStyle: CSSProperties | undefined = useGradient
          ? {
              backgroundImage: `linear-gradient(135deg, ${text.color || '#ffffff'}, ${text.gradientColor})`,
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }
          : undefined;

        const renderKaraokeBody = () => {
          if (text.karaokeBgEnabled) {
            const { parts, wordIndexes } = getKaraokeTokens(displayText);
            const activePartIdx = karaokeActiveWordIdx >= 0 ? wordIndexes[karaokeActiveWordIdx] : -1;
            const pillBg = hexToRgba(text.karaokeBgColor || text.karaokeColor || '#22d3ee', 0.9);
            return (
              <span>
                {parts.map((part, idx) => {
                  const isWord = /\S/.test(part);
                  if (!isWord) return <span key={idx}>{part}</span>;
                  const isActiveWord = idx === activePartIdx;
                  const isSpoken = activePartIdx >= 0 && idx < activePartIdx;
                  return (
                    <span
                      key={idx}
                      style={isActiveWord ? {
                        backgroundColor: pillBg,
                        color: text.color || '#ffffff',
                        padding: `${Math.max(1, 3 * displayScale)}px ${Math.max(2, 6 * displayScale)}px`,
                        borderRadius: `${Math.max(2, 6 * displayScale)}px`,
                      } : {
                        opacity: isSpoken ? 1 : 0.35,
                      }}
                    >
                      {part}
                    </span>
                  );
                })}
              </span>
            );
          }
          return (
            <span style={{ position: 'relative', display: 'inline-block' }}>
              <span style={{ opacity: 0.35 }}>{displayText}</span>
              {karaokeHighlight && (
                <span style={{ position: 'absolute', left: 0, top: 0, color: text.karaokeColor || text.color || '#ffffff' }}>
                  {karaokeHighlight}
                </span>
              )}
            </span>
          );
        };

        return (
          <div
            key={text.id}
            data-text-item={interactive ? true : undefined}
            ref={interactive && textRefs ? (element) => {
              if (element) textRefs.current[text.id] = element;
              else delete textRefs.current[text.id];
            } : undefined}
            onPointerDown={interactive && startTextDrag ? (event) => startTextDrag(event, text.id) : undefined}
            onClick={interactive ? (event) => {
              event.stopPropagation();
              onSelectText?.(text.id);
            } : undefined}
            onDoubleClick={interactive ? (event) => {
              event.stopPropagation();
              onSelectText?.(text.id);
              onEditTextInline?.(text.id);
            } : undefined}
            style={textStyle}
          >
            {hasAccentBar && (
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: `${accentBarW}px`,
                  backgroundColor: text.bgAccentColor || text.bgBorderColor || '#22d3ee',
                }}
              />
            )}
            {isKaraoke ? renderKaraokeBody() : (
              gradientInnerStyle ? <span style={gradientInnerStyle}>{displayText}</span> : displayText
            )}
          </div>
        );
      })}
    </>
  );
}
