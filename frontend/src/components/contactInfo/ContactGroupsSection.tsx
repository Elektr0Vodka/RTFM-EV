import { useState } from 'react';
import { type TFn } from '../../i18n';
import { useContactGroupActions } from '../../hooks/useContactGroupActions';
import {
  addGroupMember,
  createContactGroup,
  findGroupByName,
  GROUP_NAME_MAX_LENGTH,
  normalizeGroupName,
  toggleGroupMember,
} from '../../utils/sidebarLayout';
import type { ContactGroup } from '../../types';
import { Checkbox } from '../ui/checkbox';
import { SectionLabel } from './ContactInfoParts';
import { Button } from '../ui/button';
import { GroupEditRow } from '../contacts/GroupEditRow';

/**
 * Group membership editor shared by contact info (here) and channel info
 * (ChannelInfoPane): a checkbox per existing group plus an inline "create a
 * new group and add this item" row. Membership is a full-list toggle (see
 * utils/sidebarLayout toggleGroupMember) handed to the caller, which persists
 * it server-side (app_settings.contact_groups).
 */
export function ContactGroupsSection({
  t,
  contactKey,
  contactGroups,
  onUpdateContactGroups,
}: {
  t: TFn;
  contactKey: string;
  contactGroups: ContactGroup[];
  onUpdateContactGroups: (next: ContactGroup[]) => void | Promise<void>;
}) {
  const [newGroupName, setNewGroupName] = useState('');
  const normalizedKey = contactKey.toLowerCase();
  const actions = useContactGroupActions(contactGroups, onUpdateContactGroups);

  const createAndAdd = () => {
    const name = normalizeGroupName(newGroupName);
    if (!name) return;
    // A name already in use (in any case) means that group, not a second one.
    const existing = findGroupByName(contactGroups, name);
    const group = existing ?? createContactGroup(name);
    void onUpdateContactGroups(
      addGroupMember(
        existing ? contactGroups : [...contactGroups, group],
        group.id,
        'contact',
        contactKey
      )
    );
    setNewGroupName('');
  };

  return (
    <div className="px-5 py-3 border-b border-border">
      <SectionLabel>{t('contact_groups_heading')}</SectionLabel>
      {contactGroups.length === 0 ? (
        <p className="text-xs text-muted-foreground mb-2">{t('nav_contact_groups_empty')}</p>
      ) : (
        <div className="space-y-1.5 mb-2">
          {contactGroups.map((group) => (
            <GroupEditRow
              key={group.id}
              name={group.name}
              onRename={(name) => void actions.rename(group.id, name)}
              onDelete={() => void actions.remove(group.id)}
            >
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox
                  checked={group.contact_keys.includes(normalizedKey)}
                  onChange={() =>
                    void onUpdateContactGroups(
                      toggleGroupMember(contactGroups, group.id, 'contact', contactKey)
                    )
                  }
                />
                <span className="truncate">{group.name}</span>
              </label>
            </GroupEditRow>
          ))}
        </div>
      )}
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={newGroupName}
          maxLength={GROUP_NAME_MAX_LENGTH}
          onChange={(e) => setNewGroupName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') createAndAdd();
          }}
          placeholder={t('nav_group_name_placeholder')}
          aria-label={t('nav_group_name_placeholder')}
          className="w-full text-sm rounded border border-border bg-background px-2 py-1"
        />
        <Button
          variant="outline"
          size="2xs"
          type="button"
          className="border-border bg-transparent"
          disabled={!newGroupName.trim()}
          onClick={createAndAdd}
        >
          {t('contact_group_create_and_add')}
        </Button>
      </div>
    </div>
  );
}
