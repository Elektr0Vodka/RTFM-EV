import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';

import { cn } from '@/lib/utils';
import {
  OverlayContent,
  OverlayRoot,
  OverlayTrigger,
  useOverlay,
  type OverlayContentProps,
  type OverlayRootProps,
  type OverlayTriggerProps,
} from './overlay';

/**
 * A menu of actions or choices under a button.
 *
 *   <DropdownMenu>
 *     <DropdownMenuTrigger asChild><button ...>...</button></DropdownMenuTrigger>
 *     <DropdownMenuContent className="right-0 mt-1 w-48">
 *       <DropdownMenuItem onClick={...}>Rename</DropdownMenuItem>
 *     </DropdownMenuContent>
 *   </DropdownMenu>
 *
 * Arrow keys, Home and End move between items; Enter or Space on the trigger
 * opens it with focus on the first item; Escape closes it and puts focus back
 * on the trigger; a press outside closes it; Tab leaves and closes it. A panel
 * that would stick out of the screen is moved back in.
 */
function DropdownMenu(props: OverlayRootProps) {
  return <OverlayRoot kind="menu" {...props} />;
}

function DropdownMenuTrigger(props: OverlayTriggerProps) {
  return <OverlayTrigger {...props} />;
}

/** Placement comes from the caller (`right-0 mt-1`, `bottom-full`, ...). */
function DropdownMenuContent(props: OverlayContentProps) {
  return (
    <OverlayContent
      baseClassName="absolute z-50 rounded-md border border-border bg-popover p-1 shadow-lg"
      {...props}
    />
  );
}

type DropdownMenuItemProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Use the single child element (a link, say) as the item. */
  asChild?: boolean;
  /** `menuitemradio` or `menuitemcheckbox` for choices; pair with aria-checked. */
  role?: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox';
  /** Leave the menu open after a click. */
  keepOpen?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
};

const ITEM_CLASS =
  'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

function DropdownMenuItem({
  asChild,
  role = 'menuitem',
  keepOpen,
  className,
  onClick,
  ...props
}: DropdownMenuItemProps) {
  const ctx = useOverlay('DropdownMenuItem');
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      type={asChild ? undefined : 'button'}
      role={role}
      tabIndex={-1}
      className={cn(ITEM_CLASS, className)}
      {...props}
      onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
        onClick?.(event);
        if (!keepOpen && !event.defaultPrevented) ctx.closeAndReturn();
      }}
    />
  );
}

function DropdownMenuSeparator({ className }: { className?: string }) {
  return <div role="separator" className={cn('my-1 border-t border-border', className)} />;
}

function DropdownMenuLabel({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('px-2 py-1 text-tiny font-medium text-muted-foreground', className)}
      {...props}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
};
