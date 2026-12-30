import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-event-log'), railGroupAnchor('library'), BUDDY_ANCHORS.menu],
  title: {
    en: 'The Event log moved to Library',
    nl: 'Gebeurtenissen staat nu bij Bibliotheek',
    de: 'Die Ereignisse stehen jetzt unter Bibliothek',
  },
  text: {
    en: 'You find the Event log in the Library group now, not under Monitor.',
    nl: 'Je vindt Gebeurtenissen nu in de groep Bibliotheek, niet meer bij Bewaking.',
    de: 'Du findest die Ereignisse jetzt in der Gruppe Bibliothek, nicht mehr unter Überwachung.',
  },
} satisfies WhatsNewEntry;
