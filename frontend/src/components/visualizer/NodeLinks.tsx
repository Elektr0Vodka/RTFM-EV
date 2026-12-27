import { useT } from '../../i18n';
import { CONTACT_TYPE_CLIENT, CONTACT_TYPE_ROOM, type Contact } from '../../types';
import { getEffectiveLocation } from '../../utils/pathUtils';
import { Button } from '../ui/button';

/** Where a node of the graph can be opened elsewhere in the app. */
export interface NodeRoutes {
  onDetails: (contact: Contact) => void;
  onLinkWalk: (publicKey: string) => void;
  onMap: (contact: Contact) => void;
  onChat: (contact: Contact) => void;
}

export function NodeLinks({ contact, routes }: { contact: Contact; routes: NodeRoutes }) {
  const t = useT();
  const chat =
    contact.type === CONTACT_TYPE_CLIENT
      ? 'map_popup_message'
      : contact.type === CONTACT_TYPE_ROOM
        ? 'map_popup_open_room'
        : 'map_sheet_conversation';
  const links: [label: string, open: () => void][] = [
    ['map_node_details', () => routes.onDetails(contact)],
  ];
  // A contact known by the start of its key only has no Link walk.
  if (contact.public_key.length === 64) {
    links.push(['mesh_health_tab_link_walk', () => routes.onLinkWalk(contact.public_key)]);
  }
  if (getEffectiveLocation(contact)) {
    links.push(['chat_location_show_on_map', () => routes.onMap(contact)]);
  }
  links.push([chat, () => routes.onChat(contact)]);
  return (
    <div className="mt-1 flex flex-wrap gap-1.5 border-t border-border pt-2">
      {links.map(([label, open]) => (
        <Button key={label} variant="outline" size="xs" onClick={open}>
          {t(label)}
        </Button>
      ))}
    </div>
  );
}
