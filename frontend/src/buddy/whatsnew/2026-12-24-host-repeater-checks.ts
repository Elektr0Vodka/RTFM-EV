import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:host-repeater',
  anchors: [settingsBlockAnchor('host-repeater')],
  title: {
    en: 'More checks for the host repeater',
    nl: 'Meer controles voor de host-repeater',
    de: 'Weitere Prüfungen für den Host-Repeater',
  },
  text: {
    en: 'If you use the host repeater: under More checks in the packet filter you find a loop check, an advert time check, a hop limit without a region and a channel whitelist. All are off until you turn them on. Blocked channels now apply to group data too.',
    nl: 'Als je de host-repeater gebruikt: onder Meer controles in het pakketfilter staan een loopcontrole, een controle van de adverttijd, een hoplimiet zonder regio en een kanaal-whitelist. Alles staat uit tot je het aanzet. Geblokkeerde kanalen gelden nu ook voor groepsdata.',
    de: 'Wenn du den Host-Repeater nutzt: Unter Weitere Prüfungen im Paketfilter findest du eine Schleifenprüfung, eine Prüfung der Advert-Zeit, ein Hop-Limit ohne Region und eine Kanal-Whitelist. Alles ist aus, bis du es einschaltest. Blockierte Kanäle gelten jetzt auch für Gruppendaten.',
  },
} satisfies WhatsNewEntry;
