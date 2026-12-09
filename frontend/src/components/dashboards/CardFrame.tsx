import { useEffect, useRef, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronsDownUp,
  ChevronsLeftRight,
  ChevronsRightLeft,
  ChevronsUpDown,
  GripHorizontal,
  Settings2,
  Trash2,
} from 'lucide-react';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import type { MoveDirection } from '../../lib/dashboards/layout';

/** CSS class of the drag handle (the title bar in edit mode). */
export const CARD_DRAG_HANDLE = 'dashboard-card-drag';

interface CardFrameProps {
  title: string;
  /** Name of this card in its edit buttons and region label; defaults to `title`. */
  label?: string;
  editing: boolean;
  /** Below the desktop breakpoint: reorder and height only. */
  narrow: boolean;
  hasSettings: boolean;
  /** 'own': the card draws its own border and heading; the frame shows only in edit mode. */
  chrome?: 'frame' | 'own';
  /** Reports the height the card needs to show all of its content, in pixels. */
  onContentHeight?: (px: number) => void;
  onSettings: () => void;
  onRemove: () => void;
  onMove: (dir: MoveDirection) => void;
  onResize: (dw: number, dh: number) => void;
  children: ReactNode;
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}

/** Common card chrome: title, and in edit mode the move, resize, settings and remove buttons. */
export function CardFrame({
  title,
  label,
  editing,
  narrow,
  hasSettings,
  chrome = 'frame',
  onContentHeight,
  onSettings,
  onRemove,
  onMove,
  onResize,
  children,
}: CardFrameProps) {
  const t = useT();
  const icon = 'h-4 w-4';
  const name = label ?? title;
  const bare = chrome === 'own' && !editing;
  const sectionRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const reportRef = useRef(onContentHeight);
  useEffect(() => {
    reportRef.current = onContentHeight;
  });
  const measuring = onContentHeight !== undefined;

  useEffect(() => {
    const section = sectionRef.current;
    const scroller = scrollRef.current;
    const content = contentRef.current;
    if (!measuring || !section || !scroller || !content) return;
    const report = () => {
      const style = getComputedStyle(scroller);
      const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
      // Header, toolbar and borders: everything in the frame around the scroll area.
      const chromePx = section.offsetHeight - scroller.clientHeight;
      reportRef.current?.(Math.max(0, chromePx) + padY + content.offsetHeight);
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(content);
    return () => observer.disconnect();
  }, [measuring, bare]);

  return (
    <section
      ref={sectionRef}
      className={cn(
        'flex h-full flex-col overflow-hidden',
        !bare && 'rounded-lg border border-border bg-card',
        bare && 'dashboard-own-card',
        editing && 'ring-1 ring-primary/30'
      )}
      aria-label={name}
    >
      {!bare && (
        <header
          className={cn(
            'flex shrink-0 items-center gap-1 border-b border-border px-3 py-1.5',
            editing && !narrow && `${CARD_DRAG_HANDLE} cursor-move select-none`
          )}
        >
          {editing && !narrow && (
            <GripHorizontal className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          )}
          <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{title}</h3>
        </header>
      )}
      {editing && (
        <div
          className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-border px-1 py-0.5"
          role="toolbar"
          aria-label={t('dashboards_card_controls', { title: name })}
        >
          <IconButton label={t('dashboards_move_up', { title: name })} onClick={() => onMove('up')}>
            <ArrowUp className={icon} aria-hidden="true" />
          </IconButton>
          <IconButton
            label={t('dashboards_move_down', { title: name })}
            onClick={() => onMove('down')}
          >
            <ArrowDown className={icon} aria-hidden="true" />
          </IconButton>
          {!narrow && (
            <>
              <IconButton
                label={t('dashboards_move_left', { title: name })}
                onClick={() => onMove('left')}
              >
                <ArrowLeft className={icon} aria-hidden="true" />
              </IconButton>
              <IconButton
                label={t('dashboards_move_right', { title: name })}
                onClick={() => onMove('right')}
              >
                <ArrowRight className={icon} aria-hidden="true" />
              </IconButton>
              <IconButton
                label={t('dashboards_wider', { title: name })}
                onClick={() => onResize(1, 0)}
              >
                <ChevronsLeftRight className={icon} aria-hidden="true" />
              </IconButton>
              <IconButton
                label={t('dashboards_narrower', { title: name })}
                onClick={() => onResize(-1, 0)}
              >
                <ChevronsRightLeft className={icon} aria-hidden="true" />
              </IconButton>
            </>
          )}
          <IconButton
            label={t('dashboards_taller', { title: name })}
            onClick={() => onResize(0, 1)}
          >
            <ChevronsUpDown className={icon} aria-hidden="true" />
          </IconButton>
          <IconButton
            label={t('dashboards_shorter', { title: name })}
            onClick={() => onResize(0, -1)}
          >
            <ChevronsDownUp className={icon} aria-hidden="true" />
          </IconButton>
          <span className="flex-1" />
          {hasSettings && (
            <IconButton label={t('dashboards_card_settings', { title: name })} onClick={onSettings}>
              <Settings2 className={icon} aria-hidden="true" />
            </IconButton>
          )}
          <IconButton label={t('dashboards_remove_card', { title: name })} onClick={onRemove}>
            <Trash2 className={icon} aria-hidden="true" />
          </IconButton>
        </div>
      )}
      <div
        ref={scrollRef}
        className={cn(
          'min-h-0 flex-1 overflow-auto',
          !bare && 'p-3',
          bare && !measuring && 'dashboard-own-content'
        )}
      >
        {/* Measured cards get an unstretched wrapper; others keep h-full layouts working. */}
        {measuring ? (
          <div ref={contentRef} className={cn(bare && 'dashboard-own-content')}>
            {children}
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}
