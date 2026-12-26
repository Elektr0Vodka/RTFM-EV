import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:appearance',
  anchors: [settingsBlockAnchor('cockpit')],
  title: {
    en: 'Cockpit',
    nl: 'Cockpit',
    de: 'Cockpit',
  },
  text: {
    en: 'A new page under Monitor: your buddy flies a small ship, and every streak and instrument is what your own radio hears. Here you can make it the screensaver of the app and choose what the chat screen may show. It is off until you switch it on, and it never sends anything.',
    nl: 'Een nieuwe pagina onder Monitor: je buddy vliegt een klein schip, en elke streep en elk instrument is wat je eigen radio hoort. Hier maak je er de schermbeveiliging van de app van en kies je wat het chatscherm mag tonen. Hij staat uit tot je hem aanzet, en hij verstuurt nooit iets.',
    de: 'Eine neue Seite unter Monitor: dein Buddy fliegt ein kleines Schiff, und jeder Streifen und jedes Instrument ist das, was dein eigenes Funkgerät hört. Hier machst du es zum Bildschirmschoner der App und wählst, was der Chat-Bildschirm zeigen darf. Er ist aus, bis du ihn einschaltest, und er sendet nie etwas.',
  },
} satisfies WhatsNewEntry;
