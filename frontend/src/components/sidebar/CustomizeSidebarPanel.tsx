import { Pencil, Plus, Trash2 } from 'lucide-react';

import { useT } from '../../i18n';
import {
  NAV_GROUPS,
  NAV_GROUP_TITLE_KEYS,
  groupToolKeys,
  navEntryTitleKey,
  replaceGroupOrder,
  type NavGroupId,
} from '../../navigation/pageRegistry';
import type { ContactGroup } from '../../types';
import {
  ALL_TOOL_KEYS,
  groupSectionKey,
  isToolAvailable,
  type FavoriteGroupKey,
  type SidebarToolKey,
  GROUP_NAME_MAX_LENGTH,
} from '../../utils/sidebarLayout';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { DragList } from './DragList';
import { GroupDragList } from './GroupDragList';
import { OffToolsHint } from './OffToolsHint';
import { favoriteName } from './ToolRows';
import type { SidebarContactGroups } from './useSidebarContactGroups';
import type { SidebarLayout } from './useSidebarLayout';

interface CustomizeSidebarPanelProps {
  layout: SidebarLayout;
  groupEditor: SidebarContactGroups;
  contactGroups: ContactGroup[];
  spamGuardEnabled: boolean;
  wardriveEnabled: boolean;
  /** The chats are in the chat list column: no options that only order chat sections. */
  chatsInColumn: boolean;
  onResetLayout: () => void;
}

/** "Customize sidebar": order and visibility of everything in it, and the contact groups. */
export function CustomizeSidebarPanel({
  layout,
  groupEditor,
  contactGroups,
  spamGuardEnabled,
  wardriveEnabled,
  chatsInColumn,
  onResetLayout,
}: CustomizeSidebarPanelProps) {
  const t = useT();
  const {
    editingGroupId,
    setEditingGroupId,
    groupNameDraft,
    setGroupNameDraft,
    newGroupName,
    setNewGroupName,
    handleCreateGroup,
    handleRenameGroup,
    handleDeleteGroup,
  } = groupEditor;

  // Hidden-entry lookups (visibility toggles).
  const hiddenSectionSet = new Set<string>(layout.hidden.sections);
  const hiddenToolSet = new Set<string>(layout.hidden.tools);
  const hiddenFavoriteSet = new Set<string>(layout.hidden.favorites);

  const availableToolOrder = layout.toolOrder.filter((k) =>
    isToolAvailable(k, { spamGuardEnabled, wardriveEnabled })
  );
  const favoriteToolSet = new Set<string>(layout.favoriteTools);
  // Only the ones that can show; the others keep their place in the stored list.
  const favoriteTools = layout.favoriteTools.filter((k) => availableToolOrder.includes(k));
  const customizeToolGroups = groupToolKeys(availableToolOrder, layout.toolGroupOrder);

  const sectionLabels: Record<string, string> = {
    tools: t('nav_tools_heading'),
    favorites: t('nav_favorites_heading'),
    owned: t('nav_owned_heading'),
    channels: t('nav_channels_heading'),
    contacts: t('nav_contacts_heading'),
    ...Object.fromEntries(contactGroups.map((g) => [groupSectionKey(g.id), g.name])),
  };
  const toolLabels = Object.fromEntries(
    ALL_TOOL_KEYS.map((key) => [key, t(navEntryTitleKey(key))])
  ) as Record<SidebarToolKey, string>;
  const toolGroupTitles = Object.fromEntries(
    NAV_GROUPS.map((group) => [group, t(NAV_GROUP_TITLE_KEYS[group])])
  ) as Record<NavGroupId, string>;
  const favoriteGroupLabels: Record<FavoriteGroupKey, string> = {
    channels: t('nav_favorite_channels'),
    companions: t('nav_favorite_companions'),
    repeaters: t('nav_favorite_repeaters'),
    rooms: t('nav_favorite_room_servers'),
    sensors: t('nav_favorite_sensors'),
    tools: t('nav_favorite_tools'),
  };
  const favoriteStar = {
    favoriteKeys: favoriteToolSet,
    onToggleFavorite: layout.handleToggleFavoriteTool,
    favoriteLabel: (key: SidebarToolKey, isFavorite: boolean) =>
      t(isFavorite ? 'nav_tool_favorite_remove' : 'nav_tool_favorite_add', {
        name: favoriteName(key, t),
      }),
  };

  return (
    <div
      role="group"
      aria-label={t('nav_customize_sidebar')}
      className="px-3 py-3 border-b border-border space-y-4"
    >
      {chatsInColumn ? (
        <p className="text-xs text-muted-foreground">{t('nav_customize_chats_in_column')}</p>
      ) : (
        <div>
          <div className="text-micro uppercase tracking-wider text-muted-foreground mb-1.5">
            {t('nav_section_order')}
          </div>
          <DragList
            items={layout.sectionOrder}
            labels={sectionLabels}
            onReorder={layout.handleReorderSections}
            moveUpLabel={t('nav_move_up')}
            moveDownLabel={t('nav_move_down')}
            hiddenKeys={hiddenSectionSet}
            onToggleHidden={(k) => layout.handleToggleHidden('sections', k)}
            showLabel={t('nav_show_entry')}
            hideLabel={t('nav_hide_entry')}
          />
        </div>
      )}
      <div>
        <div className="text-micro uppercase tracking-wider text-muted-foreground mb-1.5">
          {t('nav_tool_order')}
        </div>
        {/* One list per group: tools reorder within their group, and
            the groups themselves move as whole blocks. */}
        <GroupDragList
          groups={customizeToolGroups.map(({ group }) => group)}
          titles={toolGroupTitles}
          onReorder={layout.handleReorderToolGroups}
          moveUpLabel={(group) => t('nav_move_group_up', { group })}
          moveDownLabel={(group) => t('nav_move_group_down', { group })}
          renderBody={(group) => (
            <DragList
              items={customizeToolGroups.find((g) => g.group === group)?.keys ?? []}
              labels={toolLabels}
              onReorder={(next) =>
                layout.handleReorderTools(replaceGroupOrder(layout.toolOrder, group, next))
              }
              moveUpLabel={t('nav_move_up')}
              moveDownLabel={t('nav_move_down')}
              hiddenKeys={hiddenToolSet}
              onToggleHidden={(k) => layout.handleToggleHidden('tools', k)}
              showLabel={t('nav_show_entry')}
              hideLabel={t('nav_hide_entry')}
              {...favoriteStar}
            />
          )}
        />
        <OffToolsHint spamGuardEnabled={spamGuardEnabled} wardriveEnabled={wardriveEnabled} />
      </div>
      <div hidden={chatsInColumn}>
        <div className="text-micro uppercase tracking-wider text-muted-foreground mb-1.5">
          {t('nav_favorites_order')}
        </div>
        <DragList
          items={layout.favoritesOrder}
          labels={favoriteGroupLabels}
          onReorder={layout.handleReorderFavoriteGroups}
          moveUpLabel={t('nav_move_up')}
          moveDownLabel={t('nav_move_down')}
          hiddenKeys={hiddenFavoriteSet}
          onToggleHidden={(k) => layout.handleToggleHidden('favorites', k)}
          showLabel={t('nav_show_entry')}
          hideLabel={t('nav_hide_entry')}
        />
      </div>
      <div>
        <div className="text-micro uppercase tracking-wider text-muted-foreground mb-1.5">
          {t('nav_favorite_tools')}
        </div>
        {favoriteTools.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('nav_favorite_tools_empty')}</p>
        ) : (
          <DragList
            items={favoriteTools}
            labels={toolLabels}
            onReorder={layout.handleReorderFavoriteTools}
            moveUpLabel={t('nav_move_up')}
            moveDownLabel={t('nav_move_down')}
            {...favoriteStar}
          />
        )}
      </div>
      <div>
        <div className="text-micro uppercase tracking-wider text-muted-foreground mb-1.5">
          {t('nav_contact_groups_heading')}
        </div>
        {contactGroups.length === 0 && (
          <p className="text-xs text-muted-foreground mb-1.5">{t('nav_contact_groups_empty')}</p>
        )}
        <ul className="space-y-1 mb-1.5" role="list">
          {contactGroups.map((group) => (
            <li
              key={group.id}
              className="flex items-center gap-2 rounded px-2 py-1.5 bg-background border border-border"
            >
              {editingGroupId === group.id ? (
                <Input
                  autoFocus
                  value={groupNameDraft}
                  maxLength={GROUP_NAME_MAX_LENGTH}
                  onChange={(e) => setGroupNameDraft(e.target.value)}
                  onBlur={() => handleRenameGroup(group.id, groupNameDraft)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      // Must not press a button of the merge question.
                      e.preventDefault();
                      handleRenameGroup(group.id, groupNameDraft);
                    }
                    if (e.key === 'Escape') setEditingGroupId(null);
                  }}
                  className="h-7 text-compact flex-1"
                  aria-label={t('nav_group_rename_label', { name: group.name })}
                />
              ) : (
                <span className="text-compact flex-1 truncate">{group.name}</span>
              )}
              <Button
                variant="ghost"
                size="icon-xs"
                type="button"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setEditingGroupId(group.id);
                  setGroupNameDraft(group.name);
                }}
                aria-label={t('nav_group_rename_label', { name: group.name })}
                title={t('nav_group_rename_label', { name: group.name })}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                type="button"
                className="text-muted-foreground hover:text-destructive"
                onClick={() => handleDeleteGroup(group.id)}
                aria-label={t('nav_group_delete_label', { name: group.name })}
                title={t('nav_group_delete_label', { name: group.name })}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-1.5">
          <Input
            value={newGroupName}
            maxLength={GROUP_NAME_MAX_LENGTH}
            onChange={(e) => setNewGroupName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreateGroup();
            }}
            placeholder={t('nav_group_name_placeholder')}
            aria-label={t('nav_group_name_placeholder')}
            className="h-7 text-compact flex-1"
          />
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="text-sm"
            onClick={handleCreateGroup}
            disabled={!newGroupName.trim()}
            aria-label={t('nav_group_create')}
            title={t('nav_group_create')}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
      <Button variant="outline" size="sm" className="w-full" onClick={onResetLayout}>
        {t('nav_reset_to_defaults')}
      </Button>
    </div>
  );
}
