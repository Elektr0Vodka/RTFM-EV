import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'channel',
  // On a phone the button is in the header's More actions menu.
  anchors: [BUDDY_ANCHORS.chatSmaz, BUDDY_ANCHORS.chatHeader],
  needs: ['channel'],
  title: {
    en: 'Send compressed',
    nl: 'Gecomprimeerd versturen',
    de: 'Komprimiert senden',
  },
  text: {
    en: 'Send compressed (SMAZ) in the chat header makes a longer message fit in one packet. On a phone it is under More actions. You choose it per chat. Receivers whose app does not read SMAZ see unreadable text, so use it where everyone can.',
    nl: 'Met Gecomprimeerd versturen (SMAZ) in de chatkop past een langer bericht in één pakket. Op een telefoon staat het onder Meer acties. Je kiest het per chat. Wie een app heeft die geen SMAZ leest, ziet onleesbare tekst, dus gebruik het waar iedereen dat kan.',
    de: 'Mit Komprimiert senden (SMAZ) im Chat-Kopf passt eine längere Nachricht in ein Paket. Auf dem Handy steht es unter Weitere Aktionen. Du wählst es pro Chat. Wer eine App ohne SMAZ hat, sieht unlesbaren Text, also nutze es dort, wo alle es lesen können.',
  },
} satisfies WhatsNewEntry;
