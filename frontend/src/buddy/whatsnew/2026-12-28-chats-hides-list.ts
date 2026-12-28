import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [
    BUDDY_ANCHORS.chatsEntry,
    BUDDY_ANCHORS.sidebarList,
    BUDDY_ANCHORS.sidebarExpand,
    BUDDY_ANCHORS.menu,
  ],
  title: {
    en: 'Hide the chat list with Chats',
    nl: 'Verberg de chatlijst met Chats',
    de: 'Chatliste mit Chats ausblenden',
  },
  text: {
    en: 'Click Chats in the sidebar while a chat is open, and the chat list goes away. Click it again to bring it back. This is for wide screens with the chat list set to Separate column, only with chats.',
    nl: 'Klik op Chats in de zijbalk terwijl een chat open is, en de chatlijst verdwijnt. Klik nog een keer om haar terug te halen. Dit is voor brede schermen met de chatlijst op Aparte kolom, alleen bij chats.',
    de: 'Klicke bei einem offenen Chat in der Seitenleiste auf Chats, und die Chatliste verschwindet. Klicke noch einmal, um sie zurückzuholen. Das gilt für breite Bildschirme, wenn die Chatliste auf Eigene Spalte, nur bei Chats steht.',
  },
} satisfies WhatsNewEntry;
