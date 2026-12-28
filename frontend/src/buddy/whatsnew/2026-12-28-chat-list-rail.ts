import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'channel',
  anchors: [BUDDY_ANCHORS.chatList],
  title: {
    en: 'Jump through your chats',
    nl: 'Spring door je chats',
    de: 'Durch deine Chats springen',
  },
  text: {
    en: 'On a computer, a long chat list now has ticks on its right edge. Click one to go to your favorites, a date or a part of the alphabet. They fade when you do not use them.',
    nl: 'Op een computer heeft een lange chatlijst nu streepjes op de rechterrand. Klik er een aan om naar je favorieten, een datum of een deel van het alfabet te gaan. Ze vervagen als je ze niet gebruikt.',
    de: 'Am Computer hat eine lange Chatliste jetzt Striche am rechten Rand. Klicke auf einen, um zu deinen Favoriten, einem Datum oder einem Teil des Alphabets zu gehen. Sie verblassen, wenn du sie nicht benutzt.',
  },
} satisfies WhatsNewEntry;
