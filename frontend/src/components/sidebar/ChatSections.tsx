import { Fragment, type ReactNode } from 'react';
import { ArrowDownUp } from 'lucide-react';

import { useT } from '../../i18n';
import type { ContactGroup, FavoriteSortOrder, SidebarFavoriteSortOrders } from '../../types';
import type { ContactPill } from '../../utils/contactPillPreference';
import type { FavoriteChatGroupKey, FavoriteGroupKey } from '../../utils/sidebarLayout';
import { Button } from '../ui/button';
import { SegmentedPills } from '../ui/segmented';
import { Select } from '../ui/select';
import { SidebarSectionHeader } from './SidebarSectionHeader';
import { groupSort, type SectionSort } from './sidebarSort';
import type { CollapseState } from './sidebarStorage';
import type { ContactPillBucket, ConversationRow } from './sidebarTypes';
import {
  getSectionUnreadCount,
  identitiesOf,
  sectionHasMention,
  type SidebarRows,
} from './useSidebarRows';

/** What every chat section needs, whatever its rows. */
export interface ChatSectionShared {
  isSearching: boolean;
  renderRow: (row: ConversationRow) => ReactNode;
  /** How many of these chats are new since the user last looked. */
  countNew: (identities: string[]) => number;
  /** Mark the unread chats of a section read and all its rows seen. */
  onClear: (rows: ConversationRow[]) => void;
  /** Folded node types inside Contacts and Owned, keyed `<section>:<type>`. */
  typeGroupCollapsed: Record<string, boolean>;
  onToggleTypeGroup: (key: string) => void;
}

/** The unread, mention and new counts a heading shows for the rows it holds. */
function rowCounts(rows: ConversationRow[], shared: ChatSectionShared) {
  return {
    unreadCount: getSectionUnreadCount(rows),
    highlightUnread: sectionHasMention(rows),
    newCount: shared.countNew(identitiesOf(rows.filter((row) => !row.blocked))),
  };
}

/** Section heading with the unread, mention and new counts of its rows. */
function RowsHeader({
  title,
  rows,
  shared,
  collapsed,
  onToggle,
  sort,
  action,
  extraCount = 0,
}: {
  title: string;
  rows: ConversationRow[];
  shared: ChatSectionShared;
  collapsed: boolean;
  onToggle: () => void;
  sort?: SectionSort;
  action?: ReactNode;
  /** Entries of the section that are not chats. */
  extraCount?: number;
}) {
  const counts = rowCounts(rows, shared);
  return (
    <SidebarSectionHeader
      title={title}
      collapsed={collapsed}
      onToggle={onToggle}
      isSearching={shared.isSearching}
      sort={sort}
      {...counts}
      action={action}
      totalCount={rows.length + extraCount}
      onClear={counts.unreadCount > 0 || counts.newCount > 0 ? () => shared.onClear(rows) : null}
    />
  );
}

// Label and fold state of each favorite type group.
const FAVORITE_GROUP_META: Record<
  FavoriteChatGroupKey,
  { labelKey: string; collapseKey: keyof CollapseState }
> = {
  channels: { labelKey: 'nav_favorite_channels', collapseKey: 'favChannels' },
  companions: { labelKey: 'nav_favorite_companions', collapseKey: 'favContacts' },
  repeaters: { labelKey: 'nav_favorite_repeaters', collapseKey: 'favRepeaters' },
  rooms: { labelKey: 'nav_favorite_room_servers', collapseKey: 'favRooms' },
  sensors: { labelKey: 'nav_favorite_sensors', collapseKey: 'favSensors' },
};

/**
 * Favorites: the chats split by type, each folding and sorting on its own, and
 * the favorite menu entries, in the order the user gave them.
 */
export function FavoritesSection({
  rows,
  shared,
  order,
  hidden,
  sortOrders,
  onToggleSort,
  collapsed,
  onToggle,
  chatsElsewhere = false,
  toolCount,
  renderTools,
}: {
  rows: SidebarRows;
  shared: ChatSectionShared;
  order: FavoriteGroupKey[];
  hidden: string[];
  sortOrders: SidebarFavoriteSortOrders;
  onToggleSort: (group: FavoriteChatGroupKey) => void;
  collapsed: CollapseState;
  onToggle: (section: keyof CollapseState) => void;
  /** The chat list column has the chats: only the menu entries are left here. */
  chatsElsewhere?: boolean;
  /** How many favorite menu entries there are to show; 0 leaves their group out. */
  toolCount: number;
  renderTools: () => ReactNode;
}) {
  const t = useT();
  const { isSearching, renderRow } = shared;
  return (
    <div>
      <RowsHeader
        title={t('nav_favorites_heading')}
        rows={chatsElsewhere ? [] : rows.favoriteRows}
        shared={shared}
        collapsed={collapsed.favorites}
        onToggle={() => onToggle('favorites')}
        extraCount={toolCount}
      />
      {(isSearching || !collapsed.favorites) && (
        <>
          {order.map((group) => {
            if (hidden.includes(group)) return null;
            if (group === 'tools') {
              if (toolCount === 0) return null;
              return (
                <Fragment key="fav-grp-tools">
                  <SidebarSectionHeader
                    level={2}
                    title={t('nav_favorite_tools')}
                    collapsed={collapsed.favTools}
                    onToggle={() => onToggle('favTools')}
                    isSearching={isSearching}
                  />
                  {!collapsed.favTools && renderTools()}
                </Fragment>
              );
            }
            if (chatsElsewhere) return null;
            const groupRows = rows.favoriteRowsByGroup[group];
            if (groupRows.length === 0) return null;
            const meta = FAVORITE_GROUP_META[group];
            const groupCollapsed = collapsed[meta.collapseKey];
            return (
              <Fragment key={`fav-grp-${group}`}>
                <SidebarSectionHeader
                  level={2}
                  title={t(meta.labelKey)}
                  collapsed={groupCollapsed}
                  onToggle={() => onToggle(meta.collapseKey)}
                  isSearching={isSearching}
                  sort={groupSort(sortOrders[group], () => onToggleSort(group))}
                  {...rowCounts(groupRows, shared)}
                />
                {(isSearching || !groupCollapsed) && groupRows.map(renderRow)}
              </Fragment>
            );
          })}
        </>
      )}
    </div>
  );
}

/** The rows of a section under a heading per node type, each folding on its own. */
function TypeGroups({
  section,
  buckets,
  shared,
}: {
  section: 'contacts' | 'owned' | 'blocked';
  buckets: { pill: ContactPillBucket['pill']; label: string; rows: ConversationRow[] }[];
  shared: ChatSectionShared;
}) {
  // One type needs no heading.
  if (buckets.length <= 1) return buckets.flatMap((bucket) => bucket.rows.map(shared.renderRow));
  return buckets
    .filter((bucket) => bucket.rows.length > 0)
    .map((bucket) => {
      const key = `${section}:${bucket.pill}`;
      const collapsed = shared.typeGroupCollapsed[key] === true;
      return (
        <div key={key}>
          <SidebarSectionHeader
            level={2}
            title={bucket.label}
            collapsed={collapsed}
            onToggle={() => shared.onToggleTypeGroup(key)}
            isSearching={shared.isSearching}
            {...rowCounts(bucket.rows, shared)}
          />
          {(shared.isSearching || !collapsed) && bucket.rows.map(shared.renderRow)}
        </div>
      );
    });
}

interface ChatSectionProps {
  rows: SidebarRows;
  shared: ChatSectionShared;
  collapsed: boolean;
  onToggle: () => void;
}

/** Channels that are neither a favorite nor in a contact group. */
export function ChannelsSection({
  rows,
  shared,
  collapsed,
  onToggle,
  sort,
  onOpenChannelImportExport,
}: ChatSectionProps & { sort: SectionSort; onOpenChannelImportExport?: () => void }) {
  const t = useT();
  return (
    <div>
      <RowsHeader
        title={t('nav_channels_heading')}
        rows={rows.channelRows}
        shared={shared}
        collapsed={collapsed}
        onToggle={onToggle}
        sort={sort}
        action={
          onOpenChannelImportExport ? (
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground/60 hover:text-foreground"
              onClick={(e) => {
                e.stopPropagation();
                onOpenChannelImportExport();
              }}
              aria-label={t('nav_channel_io_aria')}
              title={t('nav_channel_io_title')}
            >
              <ArrowDownUp className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          ) : null
        }
      />
      {(shared.isSearching || !collapsed) && rows.channelRows.map(shared.renderRow)}
    </div>
  );
}

/** Contacts of every type, with the filter pills and the "Heard on" SF filter. */
export function ContactsSection({
  rows,
  shared,
  collapsed,
  onToggle,
  sort,
  unmatchedBlocks,
  onManageBlocked,
}: ChatSectionProps & {
  sort: SectionSort;
  /** Block list entries that match no contact: only the Contact Manager has them. */
  unmatchedBlocks: number;
  onManageBlocked: () => void;
}) {
  const t = useT();
  const { isSearching, renderRow } = shared;
  const pill = rows.effectiveContactPill;
  const grouped = pill === 'all' || pill === 'blocked';
  return (
    <div>
      <RowsHeader
        title={t('nav_contacts_heading')}
        rows={rows.activeContactRows}
        shared={shared}
        collapsed={collapsed}
        onToggle={onToggle}
        sort={sort}
      />
      {(isSearching || !collapsed) && (
        <>
          {(rows.contactPillBuckets.length > 1 || rows.blockedRows.length > 0) && (
            <SegmentedPills
              ariaLabel={t('a11y_contacts_filter')}
              options={rows.contactPillOptions}
              value={rows.effectiveContactPill}
              onChange={(v) => rows.handleContactPill(v as ContactPill)}
            />
          )}
          {rows.showContactSfFilter && (
            <div className="flex items-center gap-2 px-3 pt-1.5 text-tiny text-muted-foreground">
              <label htmlFor="sidebar-contact-sf">{t('nav_contacts_sf_filter')}</label>
              <Select
                fieldSize="xs"
                id="sidebar-contact-sf"
                className="h-6 px-1 text-tiny w-auto"
                value={rows.effectiveContactSf}
                onChange={(e) => rows.handleContactSf(e.target.value)}
              >
                <option value="all">{t('nav_contacts_sf_all')}</option>
                {rows.contactSfOptions.map((sf) => (
                  <option key={sf} value={String(sf)}>
                    {sf === 0 ? t('nav_contacts_sf_unknown') : `SF${sf}`}
                  </option>
                ))}
              </Select>
            </div>
          )}
          {grouped ? (
            <TypeGroups
              section={pill === 'blocked' ? 'blocked' : 'contacts'}
              buckets={(pill === 'blocked' ? rows.blockedBuckets : rows.contactPillBuckets).map(
                (bucket) => ({ ...bucket, rows: bucket.rows.filter(rows.sfVisible) })
              )}
              shared={shared}
            />
          ) : (
            rows.activeContactRows.map(renderRow)
          )}
          {pill === 'blocked' && (
            <Button
              type="button"
              variant="link"
              size="inline"
              data-testid="sidebar-blocked-manage"
              className="w-full justify-start whitespace-normal rounded-none px-3 py-1.5 text-left text-tiny text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"
              onClick={onManageBlocked}
            >
              {unmatchedBlocks > 0
                ? t('nav_blocked_unmatched', { count: unmatchedBlocks })
                : t('nav_blocked_manage')}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

/** Nodes this radio owns, bucketed by type. */
export function OwnedSection({ rows, shared, collapsed, onToggle }: ChatSectionProps) {
  const t = useT();
  return (
    <div>
      <RowsHeader
        title={t('nav_owned_heading')}
        rows={rows.ownedRows}
        shared={shared}
        collapsed={collapsed}
        onToggle={onToggle}
      />
      {(shared.isSearching || !collapsed) && (
        <TypeGroups section="owned" buckets={rows.ownedBuckets} shared={shared} />
      )}
    </div>
  );
}

/**
 * One user-defined contact group as its own collapsible section. A group with no
 * visible members (all filtered out, or the group's members were removed) simply
 * doesn't render.
 */
export function ContactGroupSection({
  group,
  rows,
  shared,
  collapsed,
  onToggle,
  onToggleSort,
}: ChatSectionProps & { group: ContactGroup; onToggleSort: () => void }) {
  const groupRows = rows.groupRowsOf(group);
  if (groupRows.length === 0) return null;
  const sortOrder: FavoriteSortOrder = group.sort_order === 'recent' ? 'recent' : 'alpha';
  return (
    <div>
      <RowsHeader
        title={group.name}
        rows={groupRows}
        shared={shared}
        collapsed={collapsed}
        onToggle={onToggle}
        sort={groupSort(sortOrder, onToggleSort)}
      />
      {(shared.isSearching || !collapsed) && groupRows.map(shared.renderRow)}
    </div>
  );
}
