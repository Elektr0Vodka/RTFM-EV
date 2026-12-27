import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [BUDDY_ANCHORS.sidebarList, BUDDY_ANCHORS.sidebarExpand, BUDDY_ANCHORS.menu],
  title: {
    en: 'New sidebar titles',
    nl: 'Nieuwe titels in de zijbalk',
    de: 'Neue Titel in der Seitenleiste',
  },
  text: {
    en: 'The titles in the sidebar are a bit larger and in small capitals instead of all capitals. A font without small capitals shows them as written. DarkDutch and the MCEU themes keep their own titles.',
    nl: 'De titels in de zijbalk zijn iets groter en staan in kleinkapitalen in plaats van hoofdletters. Een lettertype zonder kleinkapitalen toont ze gewoon zoals geschreven. DarkDutch en de MCEU-thema’s houden hun eigen titels.',
    de: 'Die Titel in der Seitenleiste sind etwas größer und stehen in Kapitälchen statt in Großbuchstaben. Eine Schrift ohne Kapitälchen zeigt sie wie geschrieben. DarkDutch und die MCEU-Designs behalten ihre eigenen Titel.',
  },
} satisfies WhatsNewEntry;
