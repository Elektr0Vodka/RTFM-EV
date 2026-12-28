import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-event-log'), railGroupAnchor('monitor'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Attachments in the Event log',
    nl: 'Bijlagen in het gebeurtenissenlog',
    de: 'Anhänge im Ereignisprotokoll',
  },
  text: {
    en: 'You can add files, web addresses and paths to an event, under its note. Uploaded files are not part of the database backup, so copy their folder too.',
    nl: 'Je kunt bestanden, webadressen en paden aan een gebeurtenis toevoegen, onder de notitie. Geüploade bestanden zitten niet in de back-up van de database, dus kopieer hun map ook.',
    de: 'Du kannst einem Ereignis Dateien, Webadressen und Pfade hinzufügen, unter der Notiz. Hochgeladene Dateien sind nicht Teil der Datenbanksicherung, kopiere also auch ihren Ordner.',
  },
} satisfies WhatsNewEntry;
