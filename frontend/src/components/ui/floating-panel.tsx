import * as React from 'react';
import { X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useT } from '../../i18n';
import { Button } from './button';

export interface FloatingPanelProps extends Omit<React.HTMLAttributes<HTMLElement>, 'title'> {
  title: React.ReactNode;
  /** Shows a close button in the header. */
  onClose?: () => void;
  /** Extra header content, left of the close button (a reset link, a count). */
  headerExtra?: React.ReactNode;
}

/**
 * A non-modal panel that floats over a canvas (the map): a header with the
 * title and a close button, and a body that scrolls inside the height the
 * caller gives it (`max-h-*` or the container). `role="dialog"`, named by its
 * title. Dismissal (Escape, a click elsewhere) stays with the caller, which
 * knows what counts as "elsewhere" (see `useDismiss`).
 */
const FloatingPanel = React.forwardRef<HTMLElement, FloatingPanelProps>(
  ({ title, onClose, headerExtra, className, children, id, ...props }, ref) => {
    const t = useT();
    const autoId = React.useId();
    const titleId = `${id ?? autoId}-title`;
    return (
      <section
        ref={ref}
        id={id}
        role="dialog"
        aria-modal={false}
        aria-labelledby={titleId}
        tabIndex={-1}
        data-slot="floating-panel"
        className={cn(
          'pointer-events-auto flex w-80 max-w-full flex-col rounded-md border border-border bg-popover text-popover-foreground shadow-lg outline-hidden',
          className
        )}
        {...props}
      >
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border py-1.5 pl-3 pr-1.5">
          <h2 id={titleId} className="truncate text-sm font-semibold">
            {title}
          </h2>
          <div className="flex items-center gap-1">
            {headerExtra}
            {onClose && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('common_close')}
                title={t('common_close')}
                onClick={onClose}
              >
                <X size={16} aria-hidden />
              </Button>
            )}
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">{children}</div>
      </section>
    );
  }
);
FloatingPanel.displayName = 'FloatingPanel';

export { FloatingPanel };
