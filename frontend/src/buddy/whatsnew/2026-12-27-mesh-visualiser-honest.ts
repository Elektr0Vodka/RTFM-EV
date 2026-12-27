import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [
    toolAnchor('tool-visualizer'),
    railGroupAnchor('visualizer'),
    BUDDY_ANCHORS.sidebarTools,
    BUDDY_ANCHORS.menu,
  ],
  title: {
    en: 'A more honest Mesh Visualizer',
    nl: 'Een eerlijkere Mesh-visualisatie',
    de: 'Eine ehrlichere Mesh-Visualisierung',
  },
  text: {
    en: 'Mesh Visualizer no longer draws the route a packet still had to go, so you may see fewer lines. It opens flat, with 3D as a switch. The feed and the controls open beside it.',
    nl: 'Mesh-visualisatie tekent niet meer de route die een pakket nog moest afleggen, dus je ziet misschien minder lijnen. Hij opent plat, met 3D als schakelaar. De feed en de bediening openen ernaast.',
    de: 'Mesh-Visualisierung zeichnet nicht mehr die Route, die ein Paket noch vor sich hatte, also siehst du vielleicht weniger Linien. Er öffnet flach, mit 3D als Schalter. Feed und Bedienelemente öffnen daneben.',
  },
} satisfies WhatsNewEntry;
