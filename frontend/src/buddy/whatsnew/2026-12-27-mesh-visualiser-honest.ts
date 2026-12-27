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
    en: 'A Mesh Visualizer you can trust',
    nl: 'Een Mesh-visualisatie die klopt',
    de: 'Eine Mesh-Visualisierung, die stimmt',
  },
  text: {
    en: 'The graph in Mesh Visualizer now only draws links a packet really travelled, so you may see fewer lines. It opens flat, with 3D as a switch. The feed and the controls open beside it.',
    nl: 'De grafiek in Mesh-visualisatie tekent nu alleen verbindingen die een pakket echt heeft afgelegd, dus je ziet misschien minder lijnen. Hij opent plat, met 3D als schakelaar. De feed en de bediening openen ernaast.',
    de: 'Der Graph in Mesh-Visualisierung zeichnet jetzt nur Verbindungen, die ein Paket wirklich genommen hat, also siehst du vielleicht weniger Linien. Er öffnet flach, mit 3D als Schalter. Feed und Bedienelemente öffnen daneben.',
  },
} satisfies WhatsNewEntry;
