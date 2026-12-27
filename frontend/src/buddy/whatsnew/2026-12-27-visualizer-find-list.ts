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
    en: 'Find a node in the mesh',
    nl: 'Vind een node in de mesh',
    de: 'Finde einen Knoten im Mesh',
  },
  text: {
    en: 'In Mesh Visualizer you can now search a node by name or key. The rest dims, and Escape takes you back. List shows the same nodes as a table.',
    nl: 'In Mesh-visualisatie kun je nu een node zoeken op naam of sleutel. De rest dimt, en met Escape ga je terug. Lijst toont dezelfde nodes als tabel.',
    de: 'In der Mesh-Visualisierung kannst du jetzt einen Knoten nach Name oder Schlüssel suchen. Der Rest wird gedimmt, und Escape führt zurück. Liste zeigt dieselben Knoten als Tabelle.',
  },
} satisfies WhatsNewEntry;
