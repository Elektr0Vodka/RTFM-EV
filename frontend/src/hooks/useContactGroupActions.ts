import { useRef } from 'react';

import { useConfirm } from '../components/ui/confirm-dialog';
import { useT } from '../i18n';
import type { ContactGroup } from '../types';
import {
  deleteContactGroup,
  findGroupByName,
  mergeContactGroups,
  normalizeGroupName,
  renameContactGroup,
} from '../utils/sidebarLayout';

/**
 * Rename and delete for a contact group, with the questions both need. Shared by
 * every place that edits groups. Neither ever deletes a contact or channel.
 */
export function useContactGroupActions(
  groups: ContactGroup[],
  save: (next: ContactGroup[]) => void | Promise<void>
) {
  const t = useT();
  const confirm = useConfirm();
  // Read after the answer: the groups can change while a question is open.
  const groupsRef = useRef(groups);
  groupsRef.current = groups;

  /** A name another group has (in any case) merges the two, after a yes. */
  const rename = async (id: string, rawName: string) => {
    const group = groupsRef.current.find((g) => g.id === id);
    const name = normalizeGroupName(rawName);
    if (!group || !name || name === group.name) return;
    const other = findGroupByName(groupsRef.current, name, id);
    if (!other) {
      await save(renameContactGroup(groupsRef.current, id, name));
      return;
    }
    const ok = await confirm({
      title: t('contact_group_merge_title'),
      description: t('contact_group_merge_desc', { from: group.name, into: other.name }),
      confirmLabel: t('contact_group_merge_confirm'),
      destructive: true,
    });
    if (!ok) return;
    await save(mergeContactGroups(groupsRef.current, id, other.id));
  };

  const remove = async (id: string) => {
    const group = groupsRef.current.find((g) => g.id === id);
    if (!group) return;
    const ok = await confirm({
      description: t('nav_group_delete_confirm', { name: group.name }),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;
    await save(deleteContactGroup(groupsRef.current, id));
  };

  return { rename, remove };
}
