import type { ReactNode } from 'react';
import { CheckCheck, ChevronDown, ChevronRight } from 'lucide-react';

import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { sortOrderDescription, sortOrderLabel, type SectionSort } from './sidebarSort';

interface SidebarSectionHeaderProps {
  title: string;
  collapsed: boolean;
  onToggle: () => void;
  /** While searching every section is open and cannot be folded. */
  isSearching: boolean;
  /** Sort control: a top-level section, a favorites sub-group or a contact group. */
  sort?: SectionSort | null;
  unreadCount?: number;
  highlightUnread?: boolean;
  action?: ReactNode;
  totalCount?: number;
  newCount?: number;
  /** Mark everything in the section read and seen. Absent: nothing to clear. */
  onClear?: (() => void) | null;
}

/** Heading of a sidebar section: fold button, counts, sort and "mark read". */
export function SidebarSectionHeader({
  title,
  collapsed,
  onToggle,
  isSearching,
  sort = null,
  unreadCount = 0,
  highlightUnread = false,
  action = null,
  totalCount = 0,
  newCount = 0,
  onClear = null,
}: SidebarSectionHeaderProps) {
  const t = useT();
  const effectiveCollapsed = isSearching ? false : collapsed;

  return (
    <div className="flex justify-between items-center px-3 py-2 pt-3.5">
      <button
        className={cn(
          'dd-section-label flex items-center gap-1.5 text-micro uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors rounded',
          isSearching && 'cursor-default'
        )}
        aria-expanded={!effectiveCollapsed}
        onClick={() => {
          if (!isSearching) onToggle();
        }}
        title={t(effectiveCollapsed ? 'nav_expand_section' : 'nav_collapse_section', {
          section: title,
        })}
      >
        {effectiveCollapsed ? (
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>{title}</span>
      </button>
      {totalCount > 0 && (
        <span
          className="ml-1.5 text-micro font-semibold tabular-nums text-muted-foreground/70"
          aria-label={t('a11y_total_count', { count: totalCount })}
        >
          {totalCount}
        </span>
      )}
      {(sort || unreadCount > 0 || newCount > 0 || action || onClear) && (
        <div className="ml-auto flex items-center gap-1.5">
          {action}
          {sort && (
            <button
              className="bg-transparent text-muted-foreground/60 px-1 py-0.5 text-micro rounded hover:text-foreground transition-colors whitespace-nowrap"
              onClick={sort.onToggle}
              aria-label={t('chat_sort_aria', {
                section: title,
                description: sortOrderDescription(sort.next, t),
              })}
              title={t('chat_sort_title', {
                current: sortOrderDescription(sort.order, t),
                next: sortOrderDescription(sort.next, t),
              })}
            >
              {sortOrderLabel(sort.order, t)}
            </button>
          )}
          {onClear && (
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground/60 hover:text-foreground"
              onClick={(e) => {
                e.stopPropagation();
                onClear();
              }}
              aria-label={t('nav_section_mark_read_seen')}
              title={t('nav_section_mark_read_seen')}
            >
              <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
          {newCount > 0 && (
            <span
              className="text-micro font-medium px-1.5 py-0.5 rounded-full bg-badge-new/15 text-badge-new"
              aria-label={t('a11y_new_count', { count: newCount })}
            >
              {newCount}
            </span>
          )}
          {unreadCount > 0 && (
            <span
              className={cn(
                'text-micro font-medium px-1.5 py-0.5 rounded-full',
                highlightUnread
                  ? 'bg-badge-mention text-badge-mention-foreground'
                  : 'bg-secondary text-muted-foreground'
              )}
              aria-label={t('a11y_unread_count', { count: unreadCount })}
            >
              {unreadCount}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
