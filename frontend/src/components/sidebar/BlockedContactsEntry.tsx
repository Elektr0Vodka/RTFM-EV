import { ShieldBan } from 'lucide-react';

import { useT } from '../../i18n';
import { SidebarActionRow } from './SidebarActionRow';

/**
 * "Blocked (n)": the way to the contacts that blocking took out of the lists.
 * A link to the Contact Manager's Blocked view, not a list of its own.
 */
export function BlockedContactsEntry({
  count,
  onOpen,
  iconOnly = false,
}: {
  count: number;
  onOpen: () => void;
  iconOnly?: boolean;
}) {
  const t = useT();
  return (
    <SidebarActionRow
      rowKey="blocked-contacts"
      anchored={false}
      icon={<ShieldBan className="h-4 w-4" />}
      label={t('contacts_page_blocked_toggle', { count })}
      onClick={onOpen}
      iconOnly={iconOnly}
      className="text-muted-foreground"
    />
  );
}
