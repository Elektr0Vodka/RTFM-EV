import type { ReactNode } from 'react';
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
  onSettings,
  onRemove,
  onMove,
  onResize,
  children,
}: CardFrameProps) {
  const t = useT();
  const icon = 'h-4 w-4';
  const name = label ?? title;
  return (
    <section
      className={cn(
        'flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card',
        editing && 'ring-1 ring-primary/30'
      )}
      aria-label={name}
    >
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
      <div className="min-h-0 flex-1 overflow-auto p-3">{children}</div>
    </section>
  );
}
