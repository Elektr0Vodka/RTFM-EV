import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-lan-observers'), railGroupAnchor('network'), BUDDY_ANCHORS.menu],
  title: {
    en: 'One link, and more of Mesh Health, through your observers',
    nl: 'Eén link, en meer van Meshgezondheid, door je observers',
    de: 'Ein einzelner Link und mehr vom Mesh-Zustand durch deine Observer',
  },
  text: {
    en: 'With Viewpoints on, Open link on the Node Map and in Link walk shows what your LAN observers reported about one link. Mesh Health now also shows Adverts, Clocks, Prefix collisions and Relay reception through them. It is only for looking.',
    nl: 'Met Kijkpunten aan toont Link openen op de Nodekaart en in Link walk wat je LAN-observers over één link meldden. Meshgezondheid toont door hen nu ook Adverts, Klokken, Prefix-botsingen en Ontvangst per relay. Het is alleen om te kijken.',
    de: 'Mit Blickpunkten zeigt Link öffnen auf der Knotenkarte und in Link walk, was deine LAN-Observer über einen Link gemeldet haben. Der Mesh-Zustand zeigt durch sie jetzt auch Adverts, Uhren, Präfix-Kollisionen und Empfang je Relay. Es ist nur zum Ansehen.',
  },
} satisfies WhatsNewEntry;
