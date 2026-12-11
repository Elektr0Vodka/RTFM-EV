import { Fragment, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

import { useT } from '../../i18n';
import type { useDashboardList } from '../../lib/dashboards/useDashboardList';
import {
  CHANNEL_FINDER_ENTRY,
  NAV_ENTRY_BY_KEY,
  NAV_GROUP_TITLE_KEYS,
  isPageActive,
  pageConversation,
  type NavGroupId,
} from '../../navigation/pageRegistry';
import type { Conversation } from '../../types';
import { handleKeyboardActivate } from '../../utils/a11y';
import type { SidebarToolKey } from '../../utils/sidebarLayout';
import { cn } from '@/lib/utils';
import { ChannelFinderLabel } from './ChannelFinderLabel';
import type { RailToolGroup } from './RailToolGroups';
import { SidebarActionRow } from './SidebarActionRow';

/** What every tool row needs, whatever the tool. */
export interface ToolRowShared {
  activeConversation: Conversation | null;
  onSelect: (conversation: Conversation) => void;
  showCracker: boolean;
  crackerRunning: boolean;
  onToggleCracker: () => void;
  dashboards: ReturnType<typeof useDashboardList>;
}

/**
 * Single source of truth for a tool row, used for both the full list and the
 * icon-only rail. Name, icon and target come from the page registry; order
 * is data-driven via `toolOrder` (utils/sidebarLayout).
 */
function ToolRow({
  toolKey,
  iconOnly,
  shared,
}: {
  toolKey: SidebarToolKey;
  iconOnly: boolean;
  shared: ToolRowShared;
}): ReactNode {
  const t = useT();
  const { activeConversation, onSelect, showCracker, crackerRunning, onToggleCracker, dashboards } =
    shared;
  const entry = NAV_ENTRY_BY_KEY[toolKey];
  if (!entry) return null;
  if (entry.kind === 'channel-finder') {
    const FinderIcon = CHANNEL_FINDER_ENTRY.icon;
    return (
      <SidebarActionRow
        rowKey="tool-cracker"
        active={showCracker}
        toggle
        icon={<FinderIcon className="h-4 w-4" />}
        iconTitle={t(CHANNEL_FINDER_ENTRY.titleKey)}
        label={<ChannelFinderLabel open={showCracker} running={crackerRunning} />}
        onClick={onToggleCracker}
        iconOnly={iconOnly}
      />
    );
  }
  const { page } = entry;
  const PageIcon = page.icon;
  const row = (
    <SidebarActionRow
      rowKey={`tool-${toolKey}`}
      active={isPageActive(page, activeConversation)}
      icon={<PageIcon className="h-4 w-4" />}
      label={t(page.titleKey)}
      onClick={() => onSelect(pageConversation(page.type, t))}
      iconOnly={iconOnly}
    />
  );
  if (toolKey !== 'dashboards' || iconOnly) return row;
  // One indented row per user dashboard (the built-in one is not listed yet).
  return (
    <Fragment>
      {row}
      {dashboards
        .filter((d) => d.builtin === null)
        .map((d) => {
          const active = activeConversation?.type === 'dashboard' && activeConversation.id === d.id;
          return (
            <div
              key={`tool-dashboard-${d.id}`}
              data-active={active ? 'true' : undefined}
              className={cn(
                'sidebar-action-row cursor-pointer truncate border-l-2 border-transparent py-1.5 pl-9 pr-3 text-compact text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
                active && 'bg-accent border-l-primary text-foreground'
              )}
              role="button"
              tabIndex={0}
              aria-current={active ? 'page' : undefined}
              title={d.name}
              onKeyDown={handleKeyboardActivate}
              onClick={() => onSelect({ type: 'dashboard', id: d.id, name: d.name })}
            >
              {d.name}
            </div>
          );
        })}
    </Fragment>
  );
}

/** Tools under their group heading (page registry); each group folds on its own. */
export function ToolGroupRows({
  groups,
  collapsedGroups,
  onToggleGroup,
  shared,
}: {
  groups: RailToolGroup[];
  collapsedGroups: Record<string, boolean>;
  onToggleGroup: (group: NavGroupId) => void;
  shared: ToolRowShared;
}) {
  const t = useT();
  return groups.map(({ group, keys }) => {
    const title = t(NAV_GROUP_TITLE_KEYS[group]);
    const collapsed = collapsedGroups[group] === true;
    return (
      <div key={`tool-group-${group}`} role="group" aria-label={title}>
        <button
          type="button"
          className="sidebar-tool-group flex w-full items-center gap-1.5 px-3 pb-1 pt-2 text-left text-tiny font-medium text-muted-foreground transition-colors hover:text-foreground"
          aria-expanded={!collapsed}
          onClick={() => onToggleGroup(group)}
          title={t(collapsed ? 'nav_expand_section' : 'nav_collapse_section', {
            section: title,
          })}
        >
          {collapsed ? (
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3 w-3" aria-hidden="true" />
          )}
          <span className="truncate">{title}</span>
        </button>
        {!collapsed &&
          keys.map((k) => <ToolRow key={k} toolKey={k} iconOnly={false} shared={shared} />)}
      </div>
    );
  });
}

/** Rail with every tool: no room for headings, so a thin rule between groups. */
export function ToolIcons({ groups, shared }: { groups: RailToolGroup[]; shared: ToolRowShared }) {
  const t = useT();
  return groups.map(({ group, keys }, i) => (
    <div key={`tool-icons-${group}`} role="group" aria-label={t(NAV_GROUP_TITLE_KEYS[group])}>
      {i > 0 && <div className="mx-2 my-1 border-t border-border" aria-hidden="true" />}
      {keys.map((k) => (
        <ToolRow key={k} toolKey={k} iconOnly shared={shared} />
      ))}
    </div>
  ));
}
