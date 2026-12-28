import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:appearance',
  anchors: [settingsBlockAnchor('list-rail')],
  title: {
    en: 'Jump through your contacts',
    nl: 'Spring door je contacten',
    de: 'Durch deine Kontakte springen',
  },
  text: {
    en: 'On a computer, Contact Manager has ticks beside the list. Click one to go to a date, a name or another group of the sort order. You can switch them off here.',
    nl: 'Op een computer heeft het Contactenoverzicht streepjes naast de lijst. Klik er een aan om naar een datum, een naam of een andere groep van de sortering te gaan. Je kunt ze hier uitzetten.',
    de: 'Am Computer hat die Kontaktübersicht Striche neben der Liste. Klicke auf einen, um zu einem Datum, einem Namen oder einer anderen Gruppe der Sortierung zu gehen. Hier kannst du sie ausschalten.',
  },
} satisfies WhatsNewEntry;
