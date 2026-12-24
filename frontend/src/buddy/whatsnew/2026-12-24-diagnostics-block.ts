import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:about',
  anchors: [BUDDY_ANCHORS.diagnostics],
  title: {
    en: 'Diagnostics for a bug report',
    nl: 'Diagnosegegevens voor een foutmelding',
    de: 'Diagnosedaten für einen Fehlerbericht',
  },
  text: {
    en: 'A short block about this installation that you can copy into a GitHub issue, without keys, positions, messages or contact names. "Report a bug" opens a dialog for it. A screenshot you add can show private things, so check it first.',
    nl: 'Een kort blok over deze installatie dat je in een GitHub-issue kunt plakken, zonder sleutels, posities, berichten of contactnamen. "Een bug melden" opent er een venster voor. Een screenshot dat je toevoegt kan privézaken tonen, dus controleer het eerst.',
    de: 'Ein kurzer Block über diese Installation zum Einfügen in ein GitHub-Issue, ohne Schlüssel, Positionen, Nachrichten oder Kontaktnamen. „Fehler melden“ öffnet dafür einen Dialog. Ein hinzugefügter Screenshot kann Privates zeigen, also prüfe ihn vorher.',
  },
} satisfies WhatsNewEntry;
