import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-lan-observers'), railGroupAnchor('network'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Channels as your observers hear them',
    nl: 'Kanalen zoals je observers ze horen',
    de: 'Kanäle, wie deine Observer sie hören',
  },
  text: {
    en: 'With Viewpoints on, a channel can show the messages your LAN observers heard, also those your own radio missed, and the message search finds them. They are plain text and never notify. Whether you may add a node that only an observer heard as a contact, or reply to such a message, is up to you: two switches under Viewpoints, both off.',
    nl: "Met Kijkpunten aan kan een kanaal de berichten tonen die je LAN-observers hoorden, ook die je eigen radio miste, en het zoeken in berichten vindt ze. Het is gewone tekst en er komt nooit een melding. Of je een node die alleen een observer hoorde als contact mag toevoegen, of zo'n bericht mag beantwoorden, bepaal je zelf: twee schakelaars onder Kijkpunten, allebei uit.",
    de: 'Mit Blickpunkten kann ein Kanal die Nachrichten zeigen, die deine LAN-Observer gehört haben, auch die, die dein eigenes Funkgerät verpasst hat, und die Nachrichtensuche findet sie. Sie sind reiner Text und lösen nie eine Benachrichtigung aus. Ob du einen Node, den nur ein Observer gehört hat, als Kontakt hinzufügen oder auf so eine Nachricht antworten darfst, entscheidest du: zwei Schalter unter Blickpunkte, beide aus.',
  },
} satisfies WhatsNewEntry;
