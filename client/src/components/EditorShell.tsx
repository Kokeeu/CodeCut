import type { ReactNode } from 'react';
import ResizeHandle from './ResizeHandle.tsx';

export interface EditorShellProps {
  toolRail?: ReactNode;
  assetPanel?: ReactNode;
  canvas?: ReactNode;
  timeline?: ReactNode;
  inspector?: ReactNode;
  isDesktop?: boolean;
  isTablet?: boolean;
  leftOpen: boolean;
  rightOpen: boolean;
  leftWidth: number;
  rightWidth: number;
  onLeftWidthChange: (width: number) => void;
  onRightWidthChange: (width: number) => void;
  onLeftWidthReset?: () => void;
  onRightWidthReset?: () => void;
  leftOverlayOpen: boolean;
  rightOverlayOpen: boolean;
  onCloseLeftOverlay: () => void;
  onCloseRightOverlay: () => void;
}

export default function EditorShell({
  toolRail,
  assetPanel,
  canvas,
  timeline,
  inspector,
  isDesktop = true,
  isTablet = true,
  leftOpen,
  rightOpen,
  leftWidth,
  rightWidth,
  onLeftWidthChange,
  onRightWidthChange,
  onLeftWidthReset,
  onRightWidthReset,
  leftOverlayOpen,
  rightOverlayOpen,
  onCloseLeftOverlay,
  onCloseRightOverlay,
}: EditorShellProps) {
  return (
    <div className="flex-1 min-h-0 flex overflow-hidden relative">
      {isTablet && <div className="flex shrink-0">{toolRail}</div>}

      {isDesktop && leftOpen && (
        <>
          <aside className="flex shrink-0 min-w-0" style={{ width: leftWidth }}>
            {assetPanel}
          </aside>
          <ResizeHandle
            orientation="vertical"
            value={leftWidth}
            min={240}
            max={380}
            onChange={onLeftWidthChange}
            onReset={onLeftWidthReset}
            label="Redimensionar biblioteca"
          />
        </>
      )}

      <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {canvas}
        {timeline}
      </main>

      {isDesktop && rightOpen && (
        <>
          <ResizeHandle
            orientation="vertical"
            value={rightWidth}
            min={300}
            max={440}
            onChange={onRightWidthChange}
            onReset={onRightWidthReset}
            label="Redimensionar inspector"
            reverse
          />
          <aside className="flex shrink-0 min-w-0" style={{ width: rightWidth }}>
            {inspector}
          </aside>
        </>
      )}

      {!isDesktop && isTablet && leftOverlayOpen && (
        <div className="absolute inset-0 z-50">
          <button type="button" className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" onClick={onCloseLeftOverlay} aria-label="Cerrar biblioteca" />
          <aside role="dialog" aria-modal="true" aria-label="Biblioteca" className="absolute left-[72px] top-0 bottom-0 w-[min(360px,calc(100vw-72px))] animate-slide-in-left shadow-panel-lg">
            {assetPanel}
          </aside>
        </div>
      )}

      {!isDesktop && isTablet && rightOverlayOpen && (
        <div className="absolute inset-0 z-50">
          <button type="button" className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" onClick={onCloseRightOverlay} aria-label="Cerrar inspector" />
          <aside role="dialog" aria-modal="true" aria-label="Inspector" className="absolute right-0 top-0 bottom-0 w-[min(400px,calc(100vw-72px))] animate-slide-in-right shadow-panel-lg">
            {inspector}
          </aside>
        </div>
      )}
    </div>
  );
}
