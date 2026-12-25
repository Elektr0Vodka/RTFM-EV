import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-lan-observers'), railGroupAnchor('network'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Look through your observers',
    nl: 'Kijk door je observers',
    de: 'Schau durch deine Observer',
  },
  text: {
    en: 'Packets and parts of Mesh Health can now show what one of your LAN observers hears, or several together with your own radio. Turn on Viewpoints under Broker on the LAN Observers page and a switch appears in the top bar. You always start at your own radio, and what you see through an observer cannot be shared or exported.',
    nl: 'Pakketten en delen van Mesh Health kunnen nu tonen wat een van je LAN-observers hoort, of meerdere samen met je eigen radio. Zet Kijkpunten aan onder Broker op de pagina LAN-observers en er komt een schakelaar in de bovenbalk. Je begint altijd bij je eigen radio, en wat je door een observer ziet kun je niet delen of exporteren.',
    de: 'Pakete und Teile von Mesh Health können jetzt zeigen, was einer deiner LAN-Observer hört, oder mehrere zusammen mit deinem eigenen Funkgerät. Schalte Blickpunkte unter Broker auf der Seite LAN-Observer ein, dann erscheint ein Schalter in der oberen Leiste. Du beginnst immer bei deinem eigenen Funkgerät, und was du durch einen Observer siehst, lässt sich nicht teilen oder exportieren.',
  },
} satisfies WhatsNewEntry;
