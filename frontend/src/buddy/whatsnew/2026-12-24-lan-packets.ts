import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-lan-observers'), railGroupAnchor('network'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Packets of your LAN observers',
    nl: 'Pakketten van je LAN-observers',
    de: 'Pakete deiner LAN-Observer',
  },
  text: {
    en: 'RTFM-EV can now also read the packets your own observers hear and send. Turn it on under Broker on the LAN Observers page, then pick LAN observers as Source on the Packets page. They stay in the app: never sent, shared or exported.',
    nl: 'RTFM-EV kan nu ook de pakketten lezen die je eigen observers horen en verzenden. Zet het aan onder Broker op de pagina LAN-observers en kies daarna LAN-observers als Bron op de pagina Pakketten. Ze blijven in de app: nooit verzonden, gedeeld of geëxporteerd.',
    de: 'RTFM-EV kann jetzt auch die Pakete lesen, die deine eigenen Observer hören und senden. Schalte es unter Broker auf der Seite LAN-Observer ein und wähle dann LAN-Observer als Quelle auf der Seite Pakete. Sie bleiben in der App: nie gesendet, geteilt oder exportiert.',
  },
} satisfies WhatsNewEntry;
