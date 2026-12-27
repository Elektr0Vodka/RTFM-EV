import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [BUDDY_ANCHORS.sidebarList, BUDDY_ANCHORS.sidebarExpand, BUDDY_ANCHORS.menu],
  title: {
    en: 'Blocked is now a filter',
    nl: 'Geblokkeerd is nu een filter',
    de: 'Blockiert ist jetzt ein Filter',
  },
  text: {
    en: 'While a contact is blocked, Contacts has a Blocked button next to All that lists the blocked contacts. It replaces the old Blocked row. Unblock on the contact page or in the Contact Manager.',
    nl: 'Zolang er een contact geblokkeerd is, staat bij Contacten naast Alle een knop Geblokkeerd met die contacten. Die vervangt de oude regel Geblokkeerd. Deblokkeren doe je op de contactpagina of in het Contactenoverzicht.',
    de: 'Solange ein Kontakt blockiert ist, hat Kontakte neben Alle den Schalter Blockiert mit diesen Kontakten. Er ersetzt die alte Zeile Blockiert. Entsperren geht auf der Kontaktseite oder in der Kontaktübersicht.',
  },
} satisfies WhatsNewEntry;
