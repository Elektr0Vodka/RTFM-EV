import { ShieldBan } from 'lucide-react';

import { useT } from '../../i18n';
import { SidebarActionRow } from './SidebarActionRow';

/**
 * "Blocked (n)" as an icon, for the collapsed rail and the collapsed chat list
 * strip, which have no filter pills: a link to the Contact Manager's Blocked view.
 */
export function BlockedContactsEntry({ count, onOpen }: { count: number; onOpen: () => void }) {
  const t = useT();
  return (
    <SidebarActionRow
      rowKey="blocked-contacts"
      anchored={false}
      icon={<ShieldBan className="h-4 w-4" />}
      label={t('contacts_page_blocked_toggle', { count })}
      onClick={onOpen}
      iconOnly
      className="text-muted-foreground"
    />
  );
}
