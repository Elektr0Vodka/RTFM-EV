import { useState } from 'react';

import type { ContactGroup, FavoriteSortOrder } from '../../types';
import { useT } from '../../i18n';
import { useContactGroupActions } from '../../hooks/useContactGroupActions';
import {
  createContactGroup,
  findGroupByName,
  loadGroupCollapsed,
  normalizeGroupName,
  saveGroupCollapsed,
} from '../../utils/sidebarLayout';
import { toast } from '../ui/sonner';
import type { SidebarProps } from './sidebarTypes';

/**
 * User-defined contact groups: create, rename, delete, sort and fold. The edit
 * drafts live here and not in the Customize panel, so closing the panel keeps them.
 */
export function useSidebarContactGroups(
  contactGroups: ContactGroup[],
  onSaveSidebarOrder: SidebarProps['onSaveSidebarOrder']
) {
  const t = useT();
  const actions = useContactGroupActions(contactGroups, (next) =>
    onSaveSidebarOrder?.({ contact_groups: next })
  );
  // Per-group collapse state (client-local, like every other section).
  const [groupCollapsed, setGroupCollapsed] = useState<Record<string, boolean>>(loadGroupCollapsed);
  // Inline rename/create UI state for the Customize panel's "Contact groups" list.
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [newGroupName, setNewGroupName] = useState('');

  const handleCreateGroup = () => {
    const name = normalizeGroupName(newGroupName);
    if (!name) return;
    const existing = findGroupByName(contactGroups, name);
    if (existing) {
      toast.info(t('contact_group_exists', { name: existing.name }));
      return;
    }
    const next = [...contactGroups, createContactGroup(name)];
    setNewGroupName('');
    void onSaveSidebarOrder?.({ contact_groups: next });
  };
  const handleRenameGroup = (id: string, name: string) => {
    setEditingGroupId(null);
    return actions.rename(id, name);
  };
  const handleGroupSortToggle = (id: string) => {
    const next = contactGroups.map((g) =>
      g.id === id
        ? {
            ...g,
            sort_order: (g.sort_order === 'recent' ? 'alpha' : 'recent') as FavoriteSortOrder,
          }
        : g
    );
    void onSaveSidebarOrder?.({ contact_groups: next });
  };
  const handleDeleteGroup = (id: string) => actions.remove(id);
  const handleToggleGroupCollapse = (id: string) => {
    setGroupCollapsed((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      saveGroupCollapsed(next);
      return next;
    });
  };

  return {
    groupCollapsed,
    editingGroupId,
    setEditingGroupId,
    groupNameDraft,
    setGroupNameDraft,
    newGroupName,
    setNewGroupName,
    handleCreateGroup,
    handleRenameGroup,
    handleGroupSortToggle,
    handleDeleteGroup,
    handleToggleGroupCollapse,
  };
}

export type SidebarContactGroups = ReturnType<typeof useSidebarContactGroups>;
