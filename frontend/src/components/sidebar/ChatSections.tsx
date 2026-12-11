import { Fragment, type ReactNode } from 'react';
import { ArrowDownUp } from 'lucide-react';

import { useT } from '../../i18n';
import type { ContactGroup, FavoriteSortOrder, SidebarFavoriteSortOrders } from '../../types';
import type { ContactPill } from '../../utils/contactPillPreference';
import type { FavoriteGroupKey } from '../../utils/sidebarLayout';
import { Button } from '../ui/button';
import { SegmentedPills } from '../ui/segmented';
import { Select } from '../ui/select';
import { SidebarSectionHeader } from './SidebarSectionHeader';
import { groupSort, type SectionSort } from './sidebarSort';
import type { CollapseState } from './sidebarStorage';
import type { ConversationRow } from './sidebarTypes';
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
}: {
  title: string;
  rows: ConversationRow[];
  shared: ChatSectionShared;
  collapsed: boolean;
  onToggle: () => void;
  sort?: SectionSort;
  action?: ReactNode;
}) {
  const unreadCount = getSectionUnreadCount(rows);
  const newCount = shared.countNew(identitiesOf(rows));
  return (
    <SidebarSectionHeader
      title={title}
      collapsed={collapsed}
      onToggle={onToggle}
      isSearching={shared.isSearching}
      sort={sort}
      unreadCount={unreadCount}
      highlightUnread={sectionHasMention(rows)}
      action={action}
      totalCount={rows.length}
      newCount={newCount}
      onClear={unreadCount > 0 || newCount > 0 ? () => shared.onClear(rows) : null}
    />
  );
}

// Label and fold state of each favorite type group.
const FAVORITE_GROUP_META: Record<
  FavoriteGroupKey,
  { labelKey: string; collapseKey: keyof CollapseState }
> = {
  channels: { labelKey: 'nav_favorite_channels', collapseKey: 'favChannels' },
  companions: { labelKey: 'nav_favorite_companions', collapseKey: 'favContacts' },
  repeaters: { labelKey: 'nav_favorite_repeaters', collapseKey: 'favRepeaters' },
  rooms: { labelKey: 'nav_favorite_room_servers', collapseKey: 'favRooms' },
  sensors: { labelKey: 'nav_favorite_sensors', collapseKey: 'favSensors' },
};

/** Favorites, split by type; each type folds and sorts on its own. */
export function FavoritesSection({
  rows,
  shared,
  order,
  hidden,
  sortOrders,
  onToggleSort,
  collapsed,
  onToggle,
}: {
  rows: SidebarRows;
  shared: ChatSectionShared;
  order: FavoriteGroupKey[];
  hidden: string[];
  sortOrders: SidebarFavoriteSortOrders;
  onToggleSort: (group: FavoriteGroupKey) => void;
  collapsed: CollapseState;
  onToggle: (section: keyof CollapseState) => void;
}) {
  const t = useT();
  const { isSearching, renderRow } = shared;
  return (
    <div>
      <RowsHeader
        title={t('nav_favorites_heading')}
        rows={rows.favoriteRows}
        shared={shared}
        collapsed={collapsed.favorites}
        onToggle={() => onToggle('favorites')}
      />
      {(isSearching || !collapsed.favorites) && (
        <>
          {order.map((group) => {
            if (hidden.includes(group)) return null;
            const groupRows = rows.favoriteRowsByGroup[group];
            if (groupRows.length === 0) return null;
            const meta = FAVORITE_GROUP_META[group];
            const groupCollapsed = collapsed[meta.collapseKey];
            return (
              <Fragment key={`fav-grp-${group}`}>
                <SidebarSectionHeader
                  title={t(meta.labelKey)}
                  collapsed={groupCollapsed}
                  onToggle={() => onToggle(meta.collapseKey)}
                  isSearching={isSearching}
                  sort={groupSort(sortOrders[group], () => onToggleSort(group))}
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

/** Contacts of every type, with the type pills and the "Heard on" SF filter. */
export function ContactsSection({
  rows,
  shared,
  collapsed,
  onToggle,
  sort,
}: ChatSectionProps & { sort: SectionSort }) {
  const t = useT();
  const { isSearching, renderRow } = shared;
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
          {rows.contactPillBuckets.length > 1 && (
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
          {rows.effectiveContactPill === 'all'
            ? rows.contactPillBuckets.map((bucket) => {
                const bucketRows = bucket.rows.filter(rows.sfVisible);
                if (bucketRows.length === 0) return null;
                return (
                  <div key={`grp-${bucket.pill}`}>
                    {rows.contactPillBuckets.length > 1 && (
                      <div className="px-3 pt-2 pb-0.5 text-micro uppercase tracking-wider text-muted-foreground/70">
                        {bucket.label}
                      </div>
                    )}
                    {bucketRows.map(renderRow)}
                  </div>
                );
              })
            : rows.activeContactRows.map(renderRow)}
        </>
      )}
    </div>
  );
}

/** Nodes this radio owns, bucketed by type. */
export function OwnedSection({ rows, shared, collapsed, onToggle }: ChatSectionProps) {
  const t = useT();
  const { isSearching, renderRow } = shared;
  return (
    <div>
      <RowsHeader
        title={t('nav_owned_heading')}
        rows={rows.ownedRows}
        shared={shared}
        collapsed={collapsed}
        onToggle={onToggle}
      />
      {(isSearching || !collapsed) &&
        rows.ownedBuckets.map((bucket) => (
          <div key={`owned-${bucket.pill}`}>
            {rows.ownedBuckets.length > 1 && (
              <div className="px-3 pt-2 pb-0.5 text-micro uppercase tracking-wider text-muted-foreground/70">
                {bucket.label}
              </div>
            )}
            {bucket.rows.map(renderRow)}
          </div>
        ))}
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
