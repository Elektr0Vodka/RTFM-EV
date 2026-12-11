import { useRef, useState } from 'react';

import type { ContactGroup, FavoriteSortOrder } from '../../types';
import { useT } from '../../i18n';
import {
  createContactGroup,
  deleteContactGroup,
  loadGroupCollapsed,
  renameContactGroup,
  saveGroupCollapsed,
} from '../../utils/sidebarLayout';
import { useConfirm } from '../ui/confirm-dialog';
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
  const confirm = useConfirm();
  // Per-group collapse state (client-local, like every other section).
  const [groupCollapsed, setGroupCollapsed] = useState<Record<string, boolean>>(loadGroupCollapsed);
  // Inline rename/create UI state for the Customize panel's "Contact groups" list.
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [newGroupName, setNewGroupName] = useState('');

  const handleCreateGroup = () => {
    const name = newGroupName.trim();
    if (!name) return;
    const next = [...contactGroups, createContactGroup(name)];
    setNewGroupName('');
    void onSaveSidebarOrder?.({ contact_groups: next });
  };
  const handleRenameGroup = (id: string, name: string) => {
    const next = renameContactGroup(contactGroups, id, name);
    setEditingGroupId(null);
    void onSaveSidebarOrder?.({ contact_groups: next });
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
  // Read after the answer: the groups can change while the question is open.
  const contactGroupsRef = useRef(contactGroups);
  contactGroupsRef.current = contactGroups;
  const handleDeleteGroup = async (id: string, name: string) => {
    const ok = await confirm({
      description: t('nav_group_delete_confirm', { name }),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;
    const next = deleteContactGroup(contactGroupsRef.current, id);
    void onSaveSidebarOrder?.({ contact_groups: next });
  };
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
