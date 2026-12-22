import { BUDDY_ANCHORS, tabAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  // The form itself is not opened: a tour stop only points.
  anchors: [
    BUDDY_ANCHORS.sidebarHead,
    BUDDY_ANCHORS.sidebarExpand,
    tabAnchor('chats'),
    BUDDY_ANCHORS.menu,
  ],
  title: {
    en: 'A location for a new contact',
    nl: 'Een locatie voor een nieuw contact',
    de: 'Ein Standort für einen neuen Kontakt',
  },
  text: {
    en: 'Add channel/contact in the sidebar now takes a location when you add a contact by hand: type or paste it, or pick it on the map. It is used only while the node advertises no position of its own.',
    nl: 'Bij Kanaal/contact toevoegen in de zijbalk kun je nu een locatie opgeven als je zelf een contact toevoegt: typ of plak hem, of kies hem op de kaart. Hij telt alleen zolang de node zelf geen positie uitzendt.',
    de: 'Bei Kanal/Kontakt hinzufügen in der Seitenleiste kannst du jetzt einen Standort angeben, wenn du einen Kontakt von Hand anlegst: eintippen, einfügen oder auf der Karte wählen. Er gilt nur, solange der Node keine eigene Position sendet.',
  },
} satisfies WhatsNewEntry;
