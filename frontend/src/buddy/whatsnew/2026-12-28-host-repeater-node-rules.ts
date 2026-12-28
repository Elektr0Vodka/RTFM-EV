import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:host-repeater',
  anchors: [settingsBlockAnchor('host-repeater')],
  title: {
    en: 'Hold back one node or one conversation',
    nl: 'Eén node of één gesprek afremmen',
    de: 'Einen Node oder ein Gespräch bremsen',
  },
  text: {
    en: 'If you use the host repeater: under More checks in the packet filter you can now block the adverts and logins of a node by its public key, give every conversation its own packet budget, and stop logins to many nodes or requests nobody answers. All of it is off until you turn it on.',
    nl: 'Als je de host-repeater gebruikt: onder Meer controles in het pakketfilter kun je nu de adverts en logins van een node blokkeren op de publieke sleutel, elk gesprek een eigen pakketbudget geven, en logins bij veel nodes of verzoeken die niemand beantwoordt tegenhouden. Alles staat uit tot je het aanzet.',
    de: 'Wenn du den Host-Repeater nutzt: Unter Weitere Prüfungen im Paketfilter kannst du jetzt die Adverts und Logins eines Nodes anhand seines öffentlichen Schlüssels blockieren, jedem Gespräch ein eigenes Paketbudget geben und Logins bei vielen Nodes oder Anfragen, die niemand beantwortet, aufhalten. Alles ist aus, bis du es einschaltest.',
  },
} satisfies WhatsNewEntry;
