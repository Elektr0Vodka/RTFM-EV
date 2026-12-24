import { Fragment, type ReactNode } from 'react';

import { useT, type TFn } from '../../i18n';
import type { useDashboardList } from '../../lib/dashboards/useDashboardList';
import {
  CHANNEL_FINDER_ENTRY,
  NAV_ENTRY_BY_KEY,
  NAV_GROUP_TITLE_KEYS,
  isPageActive,
  navEntryTitleKey,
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
import { SidebarSectionHeader } from './SidebarSectionHeader';
import { ToolFavoriteFrame } from './ToolFavoriteFrame';

/**
 * Name of an entry in "Add ... to favorites" and for the sidebar's search box;
 * the finder's row says what a click does.
 */
export function favoriteName(key: SidebarToolKey, t: TFn): string {
  return t(
    key === CHANNEL_FINDER_ENTRY.key ? 'cracker_popout_window_title' : navEntryTitleKey(key)
  );
}

/** What every tool row needs, whatever the tool. */
export interface ToolRowShared {
  activeConversation: Conversation | null;
  onSelect: (conversation: Conversation) => void;
  showCracker: boolean;
  crackerRunning: boolean;
  onToggleCracker: () => void;
  dashboards: ReturnType<typeof useDashboardList>;
  favorites: readonly SidebarToolKey[];
  onToggleFavorite: (key: SidebarToolKey) => void;
}

/**
 * Single source of truth for a tool row, used for both the full list and the
 * icon-only rail. Name, icon and target come from the page registry; order
 * is data-driven via `toolOrder` (utils/sidebarLayout). `inFavorites` is the
 * second row a favorite has, under Favorites.
 */
function ToolRow({
  toolKey,
  iconOnly,
  shared,
  inFavorites = false,
}: {
  toolKey: SidebarToolKey;
  iconOnly: boolean;
  shared: ToolRowShared;
  inFavorites?: boolean;
}): ReactNode {
  const t = useT();
  const { activeConversation, onSelect, showCracker, crackerRunning, onToggleCracker, dashboards } =
    shared;
  const entry = NAV_ENTRY_BY_KEY[toolKey];
  if (!entry) return null;
  const framed = (row: ReactNode) =>
    iconOnly ? (
      row
    ) : (
      <ToolFavoriteFrame
        name={favoriteName(toolKey, t)}
        favorite={shared.favorites.includes(toolKey)}
        onToggle={() => shared.onToggleFavorite(toolKey)}
        showMark={!inFavorites}
      >
        {row}
      </ToolFavoriteFrame>
    );
  // Room for the star.
  const rowClass = iconOnly ? undefined : 'pr-10';
  if (entry.kind === 'channel-finder') {
    const FinderIcon = CHANNEL_FINDER_ENTRY.icon;
    return framed(
      <SidebarActionRow
        rowKey="tool-cracker"
        active={showCracker}
        toggle
        icon={<FinderIcon className="h-4 w-4" />}
        iconTitle={t(CHANNEL_FINDER_ENTRY.titleKey)}
        label={<ChannelFinderLabel open={showCracker} running={crackerRunning} />}
        onClick={onToggleCracker}
        iconOnly={iconOnly}
        anchored={!inFavorites}
        className={rowClass}
      />
    );
  }
  const { page } = entry;
  const PageIcon = page.icon;
  const row = framed(
    <SidebarActionRow
      rowKey={`tool-${toolKey}`}
      active={isPageActive(page, activeConversation)}
      icon={<PageIcon className="h-4 w-4" />}
      label={t(page.titleKey)}
      onClick={() => onSelect(pageConversation(page.type, t))}
      iconOnly={iconOnly}
      anchored={!inFavorites}
      className={rowClass}
    />
  );
  if (toolKey !== 'dashboards' || iconOnly || inFavorites) return row;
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

/**
 * Tools under their group heading (page registry); each group folds on its own.
 * While searching every group is open, like the sections.
 */
export function ToolGroupRows({
  groups,
  collapsedGroups,
  onToggleGroup,
  isSearching,
  shared,
}: {
  groups: RailToolGroup[];
  collapsedGroups: Record<string, boolean>;
  onToggleGroup: (group: NavGroupId) => void;
  isSearching: boolean;
  shared: ToolRowShared;
}) {
  const t = useT();
  return groups.map(({ group, keys }) => {
    const title = t(NAV_GROUP_TITLE_KEYS[group]);
    const collapsed = !isSearching && collapsedGroups[group] === true;
    return (
      <div key={`tool-group-${group}`} role="group" aria-label={title}>
        <SidebarSectionHeader
          level={2}
          title={title}
          collapsed={collapsed}
          onToggle={() => onToggleGroup(group)}
          isSearching={isSearching}
        />
        {!collapsed &&
          keys.map((k) => <ToolRow key={k} toolKey={k} iconOnly={false} shared={shared} />)}
      </div>
    );
  });
}

/** The favorite tools, in the user's own order (Favorites > Favorite tools). */
export function FavoriteToolRows({
  keys,
  shared,
}: {
  keys: readonly SidebarToolKey[];
  shared: ToolRowShared;
}) {
  return keys.map((k) => (
    <ToolRow key={`fav-tool-${k}`} toolKey={k} iconOnly={false} shared={shared} inFavorites />
  ));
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
