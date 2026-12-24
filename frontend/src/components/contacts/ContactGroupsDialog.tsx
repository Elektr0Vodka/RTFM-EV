// Contacts page "Edit groups" dialog: rename and delete the contact groups.
import { useContactGroupActions } from '../../hooks/useContactGroupActions';
import { useT } from '../../i18n';
import type { ContactGroup } from '../../types';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { GroupEditRow } from './GroupEditRow';

export function ContactGroupsDialog({
  open,
  onOpenChange,
  groups,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: ContactGroup[];
  onSave: (next: ContactGroup[]) => void | Promise<void>;
}) {
  const t = useT();
  const actions = useContactGroupActions(groups, onSave);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('contacts_page_groups_title')}</DialogTitle>
          <DialogDescription>{t('contacts_page_groups_desc')}</DialogDescription>
        </DialogHeader>
        {groups.length === 0 ? (
          <p className="text-sm italic text-muted-foreground">{t('contacts_page_groups_empty')}</p>
        ) : (
          // min-w-0: a long name truncates instead of widening the dialog.
          <ul className="min-w-0 space-y-1">
            {groups.map((group) => (
              <li key={group.id} className="rounded border border-border px-2 py-1">
                <GroupEditRow
                  name={group.name}
                  onRename={(name) => void actions.rename(group.id, name)}
                  onDelete={() => void actions.remove(group.id)}
                >
                  <span className="block truncate text-sm">{group.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t('contacts_page_groups_members', {
                      contacts: group.contact_keys.length,
                      channels: group.channel_keys.length,
                    })}
                  </span>
                </GroupEditRow>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
