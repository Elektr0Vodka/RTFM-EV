import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-event-log'), railGroupAnchor('library'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Your own category for automatic events',
    nl: 'Een eigen categorie voor automatische gebeurtenissen',
    de: 'Eine eigene Kategorie für automatische Ereignisse',
  },
  text: {
    en: 'On the Automatic tab of the Event log, each source now has a Category choice. Pick one of yours or make a new one, and take the events already in the log along.',
    nl: 'Op het tabblad Automatisch van Gebeurtenissen heeft elke bron nu een keuze Categorie. Kies er een van jezelf of maak een nieuwe, en neem de bestaande gebeurtenissen mee.',
    de: 'Im Reiter Automatisch der Ereignisse hat jede Quelle jetzt eine Auswahl Kategorie. Nimm eine eigene oder lege eine neue an und verschiebe die vorhandenen Ereignisse mit.',
  },
} satisfies WhatsNewEntry;
