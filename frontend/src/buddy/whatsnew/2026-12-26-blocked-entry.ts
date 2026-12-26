import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [BUDDY_ANCHORS.sidebarList, BUDDY_ANCHORS.sidebarExpand, BUDDY_ANCHORS.menu],
  title: {
    en: 'Where blocked contacts went',
    nl: 'Waar geblokkeerde contacten zijn',
    de: 'Wo blockierte Kontakte sind',
  },
  text: {
    en: 'While a contact is blocked, the sidebar has a "Blocked" row under Contacts. It opens the list of who is blocked, with Unblock. Ctrl+K marks blocked contacts too.',
    nl: 'Zolang er een contact geblokkeerd is, staat onder Contacten in de zijbalk een regel "Geblokkeerd". Die opent de lijst van wie geblokkeerd is, met Deblokkeren. Ctrl+K markeert ze ook.',
    de: 'Solange ein Kontakt blockiert ist, hat die Seitenleiste unter Kontakte eine Zeile "Blockiert". Sie öffnet die Liste der Blockierten, mit Entsperren. Strg+K markiert sie auch.',
  },
} satisfies WhatsNewEntry;
