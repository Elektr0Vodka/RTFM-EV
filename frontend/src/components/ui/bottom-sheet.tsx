import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useT } from '../../i18n';
import { Button } from './button';

export type BottomSheetSnap = 'half' | 'full';

export interface BottomSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  /** Read by screen readers only. */
  description?: string;
  /** Height: half the screen (default) or most of it. */
  snap?: BottomSheetSnap;
  onSnapChange?: (snap: BottomSheetSnap) => void;
  /** Portal target instead of document.body (a fullscreen element). */
  container?: HTMLElement | null;
  className?: string;
  children?: React.ReactNode;
}

/** A drag on the handle of at least this many pixels changes the snap. */
const DRAG_STEP_PX = 40;

/**
 * A non-modal sheet from the bottom with two snap points: half the screen
 * (what is behind it stays visible and usable, a map) and most of it. Drag the
 * handle up or down, or press it, to change the height; drag down from half
 * height, Escape or the close button closes it. A press outside does not
 * close it, so the page behind can be used while it is open.
 */
export function BottomSheet({
  open,
  onOpenChange,
  title,
  description,
  snap: snapProp,
  onSnapChange,
  container,
  className,
  children,
}: BottomSheetProps) {
  const t = useT();
  const [ownSnap, setOwnSnap] = React.useState<BottomSheetSnap>('half');
  const snap = snapProp ?? ownSnap;
  const setSnap = (next: BottomSheetSnap) => {
    if (snapProp === undefined) setOwnSnap(next);
    onSnapChange?.(next);
  };
  const dragStart = React.useRef<number | null>(null);
  const [dragDy, setDragDy] = React.useState(0);

  const endDrag = (dy: number) => {
    dragStart.current = null;
    setDragDy(0);
    if (dy <= -DRAG_STEP_PX) setSnap('full');
    else if (dy >= DRAG_STEP_PX) {
      if (snap === 'full') setSnap('half');
      else onOpenChange(false);
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <DialogPrimitive.Portal container={container ?? undefined}>
        <DialogPrimitive.Content
          data-slot="bottom-sheet"
          data-snap={snap}
          // The page behind stays usable: presses and focus there keep it open.
          onInteractOutside={(e) => e.preventDefault()}
          className={cn(
            'fixed inset-x-0 bottom-0 z-50 flex flex-col rounded-t-lg border-t border-border bg-background shadow-lg transition-[height] duration-200 ease-out',
            snap === 'full' ? 'h-[85dvh]' : 'h-[50dvh]',
            className
          )}
          style={{
            paddingBottom: 'var(--safe-area-bottom)',
            paddingLeft: 'var(--safe-area-left)',
            paddingRight: 'var(--safe-area-right)',
            transform: dragDy ? `translateY(${Math.max(dragDy, -40)}px)` : undefined,
          }}
        >
          <Button
            variant="ghost"
            className="mx-auto h-6 w-24 shrink-0 touch-none rounded-full p-0 pointer-coarse:h-8"
            aria-label={snap === 'full' ? t('bottom_sheet_smaller') : t('bottom_sheet_larger')}
            title={snap === 'full' ? t('bottom_sheet_smaller') : t('bottom_sheet_larger')}
            data-testid="bottom-sheet-handle"
            onClick={() => setSnap(snap === 'full' ? 'half' : 'full')}
            onPointerDown={(e) => {
              dragStart.current = e.clientY;
              e.currentTarget.setPointerCapture?.(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (dragStart.current != null) setDragDy(e.clientY - dragStart.current);
            }}
            onPointerUp={(e) => {
              if (dragStart.current == null) return;
              const dy = e.clientY - dragStart.current;
              // A real drag decides here; a press without movement is a click.
              if (Math.abs(dy) >= DRAG_STEP_PX) {
                e.preventDefault();
                endDrag(dy);
              } else {
                dragStart.current = null;
                setDragDy(0);
              }
            }}
          >
            <span aria-hidden className="block h-1.5 w-12 rounded-full bg-muted-foreground/40" />
          </Button>
          <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-2">
            <DialogPrimitive.Title className="truncate text-base font-semibold">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9"
                aria-label={t('common_close')}
                title={t('common_close')}
              >
                <X size={18} aria-hidden />
              </Button>
            </DialogPrimitive.Close>
          </div>
          <DialogPrimitive.Description className="sr-only">
            {description ?? ''}
          </DialogPrimitive.Description>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
