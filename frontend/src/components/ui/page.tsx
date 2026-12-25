import * as React from 'react';
import { ArrowLeft } from 'lucide-react';

import { cn } from '@/lib/utils';
import { PageLeadingContext } from './page-leading';

// The scaffold every full-page view uses: a PageShell root, a PageHeader bar and
// a PageBody scroll area. See "Page scaffold" in frontend/AGENTS.md.
//
// The header keeps the classes the MCEU theme hooks onto (`themes-mceu.css`,
// "MCEU: page head"): a `border-b border-border px-4` bar holding an
// `h2.font-semibold.text-base` title. Do not rename them. Hand-written heads are
// matched on the same classes; the `data-slot` hooks are for this component only.

/** Page root: a column that fills the pane. */
function PageShell({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div data-slot="page" className={cn('flex h-full min-h-0 flex-col', className)} {...props} />
  );
}

interface PageHeaderProps {
  /** The page title, rendered as the page's h2. */
  title: React.ReactNode;
  /** The page's navigation icon (the one the sidebar shows for it). */
  icon?: React.ComponentType<{
    className?: string;
    'aria-hidden'?: boolean | 'true' | 'false';
    'data-slot'?: string;
  }>;
  /** One line under the title. */
  subtitle?: React.ReactNode;
  /** Hide the subtitle below the md breakpoint, where space is short. */
  subtitleHiddenOnMobile?: boolean;
  /** Small inline content after the title: a count, a status chip. */
  titleAddon?: React.ReactNode;
  /** Shows a back button before the title. */
  onBack?: () => void;
  /** Accessible name and tooltip of the back button. Required with onBack. */
  backLabel?: string;
  backTestId?: string;
  /** Buttons and controls at the end of the title row. */
  actions?: React.ReactNode;
  /** A PageTabs strip, on its own row below the title. */
  tabs?: React.ReactNode;
  /** Extra rows below the title (and tabs): filters, a time range. */
  children?: React.ReactNode;
  className?: string;
  titleClassName?: string;
  'data-testid'?: string;
}

/** The bar at the top of a page: back, icon, title, subtitle, actions, tabs. */
function PageHeader({
  title,
  icon: Icon,
  subtitle,
  subtitleHiddenOnMobile = false,
  titleAddon,
  onBack,
  backLabel,
  backTestId,
  actions,
  tabs,
  children,
  className,
  titleClassName,
  'data-testid': testId,
}: PageHeaderProps) {
  const leading = React.useContext(PageLeadingContext);
  return (
    <div
      data-slot="page-header"
      data-testid={testId}
      className={cn('shrink-0 border-b border-border px-4 py-2.5', className)}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* Content-sized: when title and subtitle do not fit beside the actions,
            the actions wrap to their own line instead of squeezing the text. */}
        <div className="min-w-0 flex-auto">
          <div className="flex min-w-0 items-center gap-2">
            {!onBack && leading}
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label={backLabel}
                title={backLabel}
                data-testid={backTestId}
                className="-ml-1 inline-flex shrink-0 items-center justify-center rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-10 pointer-coarse:min-w-10"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            {Icon && (
              <Icon
                data-slot="page-icon"
                className="h-4 w-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            )}
            {/* The addons wrap below a long title rather than pushing it out of view. */}
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <h2
                data-slot="page-title"
                className={cn(
                  'min-w-0 max-w-full truncate font-semibold text-base text-foreground',
                  titleClassName
                )}
              >
                {title}
              </h2>
              {titleAddon}
            </div>
          </div>
          {subtitle && (
            <p
              data-slot="page-subtitle"
              className={cn(
                'text-xs text-muted-foreground',
                Icon && 'pl-6',
                subtitleHiddenOnMobile && 'hidden md:block'
              )}
            >
              {subtitle}
            </p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {tabs && <div className="mt-2">{tabs}</div>}
      {children && <div className="mt-2">{children}</div>}
    </div>
  );
}

interface PageBodyProps extends React.ComponentProps<'div'> {
  /** Standard padding (p-4). Off for full-bleed content: maps, lists, canvases. */
  padded?: boolean;
  /** The body scrolls vertically. Off when the content manages its own scrolling. */
  scroll?: boolean;
}

/** The area under the header. Scrolls and carries the standard padding. */
function PageBody({ className, padded = true, scroll = true, ...props }: PageBodyProps) {
  return (
    <div
      data-slot="page-body"
      className={cn('min-h-0 flex-1', scroll && 'overflow-y-auto', padded && 'p-4', className)}
      {...props}
    />
  );
}

export { PageShell, PageHeader, PageBody };
