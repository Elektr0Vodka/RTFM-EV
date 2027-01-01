import { type ReactNode, useId, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

import { useT } from '../../i18n';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';

/** One choice per group, per browser. Only a choice that differs from the default is stored. */
const STORAGE_PREFIX = 'rtfm-spam-group-';

function readCollapsed(id: string, fallback: boolean): boolean {
  try {
    const stored = localStorage.getItem(STORAGE_PREFIX + id);
    return stored === null ? fallback : stored === 'closed';
  } catch {
    return fallback;
  }
}

function storeCollapsed(id: string, collapsed: boolean, fallback: boolean): void {
  try {
    if (collapsed === fallback) localStorage.removeItem(STORAGE_PREFIX + id);
    else localStorage.setItem(STORAGE_PREFIX + id, collapsed ? 'closed' : 'open');
  } catch {
    // Storage blocked: the choice lasts until the page reloads.
  }
}

/** The Show more button of a list, with how many entries are still hidden. */
export function SpamShowMore({ remaining, onClick }: { remaining: number; onClick: () => void }) {
  const t = useT();
  if (remaining <= 0) return null;
  return (
    <Button type="button" size="sm" variant="ghost" onClick={onClick}>
      {t('spam_show_more', { count: remaining })}
    </Button>
  );
}

/**
 * A RichGuard list under a heading that shows its count and folds it away.
 * The list itself is the children; `remaining` and `onShowMore` add the Show
 * more button, whether the list is cut here or read in pages from the server.
 */
export function SpamListGroup({
  id,
  title,
  count,
  level: Heading = 'h3',
  actions,
  remaining = 0,
  onShowMore,
  defaultCollapsed = false,
  className,
  testId,
  children,
}: {
  /** Names the group in the browser's storage. */
  id: string;
  title: string;
  /** Entries in the whole list; left out while it is not known yet. */
  count?: number;
  level?: 'h3' | 'h4' | 'h5';
  /** Controls beside the heading, for the list below it. */
  actions?: ReactNode;
  remaining?: number;
  onShowMore?: () => void;
  defaultCollapsed?: boolean;
  className?: string;
  testId?: string;
  children: ReactNode;
}) {
  const bodyId = useId();
  const [collapsed, setCollapsed] = useState(() => readCollapsed(id, defaultCollapsed));
  const Chevron = collapsed ? ChevronRight : ChevronDown;

  const toggle = () => {
    storeCollapsed(id, !collapsed, defaultCollapsed);
    setCollapsed(!collapsed);
  };

  return (
    <section className={cn('space-y-2', className)} data-testid={testId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading
          className={cn(
            'min-w-0 text-sm text-foreground',
            Heading === 'h3' ? 'font-semibold' : 'font-medium'
          )}
        >
          <Button
            type="button"
            variant="ghost"
            size="inline"
            aria-expanded={!collapsed}
            aria-controls={bodyId}
            onClick={toggle}
            className="justify-start gap-1.5 text-left [font:inherit]"
          >
            <Chevron className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>
              {title}
              {count !== undefined && ' '}
              {count !== undefined && (
                <span className="font-normal text-muted-foreground">({count})</span>
              )}
            </span>
          </Button>
        </Heading>
        {!collapsed && actions && (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
      <div id={bodyId} className="space-y-2" hidden={collapsed}>
        {!collapsed && (
          <>
            {children}
            {onShowMore && <SpamShowMore remaining={remaining} onClick={onShowMore} />}
          </>
        )}
      </div>
    </section>
  );
}
