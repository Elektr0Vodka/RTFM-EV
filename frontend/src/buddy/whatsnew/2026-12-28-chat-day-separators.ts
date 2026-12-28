import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'channel',
  anchors: [BUDDY_ANCHORS.chatHeader],
  title: {
    en: 'Days in a chat',
    nl: 'Dagen in een chat',
    de: 'Tage im Chat',
  },
  text: {
    en: 'A line between the messages now shows where a new day starts: Today, Yesterday or the date. It goes by when your radio received the message.',
    nl: 'Een lijn tussen de berichten laat nu zien waar een nieuwe dag begint: Vandaag, Gisteren of de datum. Daarvoor telt wanneer je radio het bericht ontving.',
    de: 'Eine Linie zwischen den Nachrichten zeigt jetzt, wo ein neuer Tag beginnt: Heute, Gestern oder das Datum. Es zählt, wann dein Funkgerät die Nachricht empfangen hat.',
  },
} satisfies WhatsNewEntry;
