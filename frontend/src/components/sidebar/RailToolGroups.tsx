import { memo, useId, useLayoutEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { LucideIcon } from 'lucide-react';

import { useT } from '../../i18n';
import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../../buddy/buddyAnchors';
import {
  CHANNEL_FINDER_ENTRY,
  NAV_ENTRY_BY_KEY,
  NAV_GROUP_ICONS,
  NAV_GROUP_TITLE_KEYS,
  navEntryIcon,
  navEntryTitleKey,
  pageConversation,
  type NavGroupId,
  type SidebarToolKey,
} from '../../navigation/pageRegistry';
import type { Conversation } from '../../types';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { useOverlay } from '../ui/overlay';
import { ChannelFinderLabel } from './ChannelFinderLabel';

/** Space kept between a flyout and the top or bottom of the window. */
const EDGE_PX = 8;

export interface RailToolGroup {
  group: NavGroupId;
  keys: SidebarToolKey[];
}

interface RailToolGroupsProps {
  /** Groups in the user's order, each with its visible tools in the user's order. */
  groups: readonly RailToolGroup[];
  activeConversation: Conversation | null;
  onSelect: (conversation: Conversation) => void;
  finderOpen: boolean;
  finderRunning: boolean;
  onToggleFinder: () => void;
}

/** The tool whose page is open, sub-pages (one dashboard, one tab) included. */
function isOpenTool(key: SidebarToolKey, conversation: Conversation | null): boolean {
  const entry = NAV_ENTRY_BY_KEY[key];
  return entry.kind === 'page' && conversation?.type === entry.page.type;
}

// The same look as the other icons of the rail (theme styles hang on
// `border-l-2`), a little higher because there are fewer of them.
const railButtonClass = (active: boolean) =>
  cn(
    'h-auto w-full rounded-none border-l-2 border-transparent px-0 py-2.5 focus-visible:ring-inset focus-visible:ring-offset-0 aria-expanded:bg-accent',
    active && 'bg-accent border-l-primary'
  );

function RailIcon({ icon: Icon, dot = false }: { icon: LucideIcon; dot?: boolean }) {
  return (
    <span className="relative inline-flex" aria-hidden="true">
      <Icon className="h-4 w-4" />
      {dot && (
        <span
          className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-primary"
          data-testid="rail-group-dot"
        />
      )}
    </span>
  );
}

/**
 * The menu beside a group icon. Drawn in <body>: the rail clips what sticks
 * out, and a theme may turn it into its own stacking context (iOS glass).
 */
function GroupFlyout({ title, children }: { title: string; children: ReactNode }) {
  const { open, triggerRef, contentRef, closeAndReturn } = useOverlay('GroupFlyout');
  const headingId = useId();
  const [top, setTop] = useState(0);

  // Level with the icon, moved up when the bottom of the window is in the way.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const trigger = triggerRef.current;
      const panel = contentRef.current;
      if (!trigger || !panel) return;
      const lowest = window.innerHeight - EDGE_PX - panel.offsetHeight;
      setTop(Math.max(EDGE_PX, Math.min(trigger.getBoundingClientRect().top, lowest)));
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, triggerRef, contentRef]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      closeAndReturn();
    } else if (event.key === 'Tab') {
      // The menu sits at the end of <body>: Tab goes on from the icon instead.
      triggerRef.current?.focus();
    }
  };

  return createPortal(
    <DropdownMenuContent
      aria-labelledby={headingId}
      data-slot="rail-flyout"
      className="fixed left-13 max-h-[calc(100dvh-1rem)] w-56 overflow-y-auto"
      style={{ top }}
      onKeyDown={onKeyDown}
    >
      <DropdownMenuLabel id={headingId} className="py-1.5">
        {title}
      </DropdownMenuLabel>
      {children}
    </DropdownMenuContent>,
    document.body
  );
}

/**
 * The tools in the collapsed sidebar, one icon per group (setting "Collapsed
 * sidebar": Groups). An icon opens a menu with the group's tools; a group with
 * one visible tool is that tool. A memo boundary: unread counts redraw the
 * sidebar, not this.
 */
export const RailToolGroups = memo(function RailToolGroups({
  groups,
  activeConversation,
  onSelect,
  finderOpen,
  finderRunning,
  onToggleFinder,
}: RailToolGroupsProps) {
  const t = useT();

  const choose = (key: SidebarToolKey) => {
    const entry = NAV_ENTRY_BY_KEY[key];
    if (entry.kind === 'page') onSelect(pageConversation(entry.page.type, t));
    else onToggleFinder();
  };
  const withFinderState = (name: string) =>
    finderRunning ? t('nav_rail_finder_running', { name }) : name;

  return (
    <div data-buddy-anchor={BUDDY_ANCHORS.railGroups}>
      {groups.map(({ group, keys }) => {
        const hasFinder = keys.includes(CHANNEL_FINDER_ENTRY.key);

        if (keys.length === 1) {
          const key = keys[0];
          const active = isOpenTool(key, activeConversation);
          const name = t(navEntryTitleKey(key));
          const label = hasFinder ? withFinderState(name) : name;
          return (
            <Button
              key={group}
              variant="ghost"
              className={railButtonClass(active || (hasFinder && finderOpen))}
              aria-label={label}
              title={label}
              aria-current={active ? 'page' : undefined}
              aria-pressed={hasFinder ? finderOpen : undefined}
              data-buddy-anchor={toolAnchor(`tool-${key}`)}
              onClick={() => choose(key)}
            >
              <RailIcon icon={navEntryIcon(key)} dot={hasFinder && finderRunning} />
            </Button>
          );
        }

        const title = t(NAV_GROUP_TITLE_KEYS[group]);
        const label = hasFinder ? withFinderState(title) : title;
        const active = keys.some((key) => isOpenTool(key, activeConversation));
        return (
          <DropdownMenu key={group}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className={railButtonClass(active)}
                aria-label={label}
                title={label}
                aria-current={active ? 'true' : undefined}
                data-buddy-anchor={keys.map(railGroupAnchor).join(' ')}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowRight') return;
                  event.preventDefault();
                  // A click without a pointer, so focus goes into the menu.
                  const button = event.currentTarget;
                  if (button.getAttribute('aria-expanded') !== 'true') button.click();
                }}
              >
                <RailIcon icon={NAV_GROUP_ICONS[group]} dot={hasFinder && finderRunning} />
              </Button>
            </DropdownMenuTrigger>
            <GroupFlyout title={title}>
              {keys.map((key) => {
                const open = isOpenTool(key, activeConversation);
                const isFinder = key === CHANNEL_FINDER_ENTRY.key;
                const marked = open || (isFinder && finderOpen);
                const ToolIcon = navEntryIcon(key);
                return (
                  <DropdownMenuItem
                    key={key}
                    className={cn('py-2 text-compact', marked && 'bg-accent font-medium')}
                    aria-current={open ? 'page' : undefined}
                    onClick={() => choose(key)}
                  >
                    <ToolIcon
                      className={cn(
                        'h-4 w-4 shrink-0',
                        marked ? 'text-primary' : 'text-muted-foreground'
                      )}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {isFinder ? (
                        <ChannelFinderLabel open={finderOpen} running={finderRunning} />
                      ) : (
                        t(navEntryTitleKey(key))
                      )}
                    </span>
                  </DropdownMenuItem>
                );
              })}
            </GroupFlyout>
          </DropdownMenu>
        );
      })}
    </div>
  );
});
