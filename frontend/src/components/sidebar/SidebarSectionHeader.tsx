import type { ReactNode } from 'react';
import { CheckCheck, ChevronDown, ChevronRight } from 'lucide-react';

import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { MentionAt } from '../MentionAt';
import { Button } from '../ui/button';
import { sortOrderDescription, sortOrderLabel, type SectionSort } from './sidebarSort';

/**
 * The two heading levels of the sidebar; the entries under them are the third.
 * One set of classes for every section, so a heading never looks weaker than
 * what it holds: 1 is a section (Favorites, Tools), 2 a group inside one
 * (Favorite channels, Monitor, Repeaters). `sidebar-heading-1` and `-2` are the
 * hooks for a theme with headings of its own (MCEU).
 *
 * Names are written in small caps. Faked small caps (shrunken capitals) are off:
 * in a font without its own, as most reading and theme fonts are, the name shows
 * as written at the same size.
 */
const LEVELS = {
  1: {
    ariaLevel: 2,
    row: 'sidebar-heading-1 mt-1 min-h-9',
    foldable: 'bg-accent/60 hover:bg-accent pointer-coarse:min-h-12',
    label: 'dd-section-label text-base font-bold',
  },
  2: {
    ariaLevel: 3,
    row: 'sidebar-heading-2 min-h-8',
    foldable: 'hover:bg-accent/60 pointer-coarse:min-h-11',
    label: 'text-base font-medium',
  },
} as const;

interface SidebarSectionHeaderProps {
  /** 1 = a section of the sidebar, 2 = a group inside a section. */
  level?: keyof typeof LEVELS;
  title: string;
  collapsed?: boolean;
  /** Absent: the section cannot be folded, and its heading is a plain title. */
  onToggle?: () => void;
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

/** Heading of a sidebar section or group: title or fold button, counts, sort and "mark read". */
export function SidebarSectionHeader({
  level = 1,
  title,
  collapsed = false,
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
  const look = LEVELS[level];
  const labelClass = cn(
    'sidebar-heading-label flex min-w-0 items-center gap-1 rounded text-left',
    '[font-synthesis-small-caps:none] [font-variant-caps:small-caps]',
    look.label
  );
  const name = <span className="min-w-0 truncate leading-tight">{title}</span>;

  return (
    <div
      className={cn(
        'relative flex flex-wrap items-center px-3 py-1 text-foreground transition-colors',
        look.row,
        onToggle && look.foldable
      )}
    >
      {/* As wide as the whole name at least: the controls go to a second line
          before the name does. A name wider than the sidebar is cut off with an
          ellipsis; the button's title has all of it. */}
      <div className="flex min-w-0 grow basis-[min-content] items-center">
        <div role="heading" aria-level={look.ariaLevel} className="flex min-w-0">
          {onToggle ? (
            // The button's ::before fills the row, so all of it folds the section.
            <button
              type="button"
              className={cn(
                labelClass,
                'before:absolute before:inset-0',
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
                <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              {name}
            </button>
          ) : (
            <span className={labelClass} title={title}>
              {name}
            </span>
          )}
        </div>
        {totalCount > 0 && (
          <span
            className="ml-1.5 text-micro font-semibold tabular-nums text-muted-foreground/70"
            aria-label={t('a11y_total_count', { count: totalCount })}
          >
            {totalCount}
          </span>
        )}
      </div>
      {(sort || unreadCount > 0 || newCount > 0 || action || onClear) && (
        <div className="relative ml-auto flex shrink-0 items-center gap-1.5 pl-1.5">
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
              title={t('a11y_new_count', { count: newCount })}
            >
              {newCount}
            </span>
          )}
          {unreadCount > 0 && (
            <span
              className={cn(
                'text-micro font-semibold px-1.5 py-0.5 rounded-full min-w-[18px] text-center',
                highlightUnread
                  ? 'bg-badge-mention text-badge-mention-foreground'
                  : 'bg-badge-unread/90 text-badge-unread-foreground'
              )}
              aria-label={t('a11y_unread_count', { count: unreadCount })}
              title={t('a11y_unread_count', { count: unreadCount })}
            >
              {highlightUnread && <MentionAt />}
              {unreadCount}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
