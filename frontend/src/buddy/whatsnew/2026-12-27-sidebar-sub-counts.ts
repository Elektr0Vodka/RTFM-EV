import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [BUDDY_ANCHORS.sidebarList, BUDDY_ANCHORS.sidebarExpand, BUDDY_ANCHORS.menu],
  title: {
    en: 'Counts on sidebar sub-headings',
    nl: 'Tellers op de tussenkoppen',
    de: 'Zähler an den Unterüberschriften',
  },
  text: {
    en: 'Groups such as Favorite repeaters now show their own counts. The solid number is unread messages, the light one is chats you have not opened yet. Point at a number to see which it is.',
    nl: 'Groepen zoals Favoriete repeaters tonen nu eigen tellers. Het volle getal is ongelezen berichten, het lichte zijn chats die je nog niet hebt geopend. Wijs een getal aan om te zien welk het is.',
    de: 'Gruppen wie Favorisierte Repeater zeigen jetzt eigene Zähler. Die kräftige Zahl sind ungelesene Nachrichten, die helle noch nicht geöffnete Chats. Zeige auf eine Zahl, um zu sehen, welche es ist.',
  },
} satisfies WhatsNewEntry;
