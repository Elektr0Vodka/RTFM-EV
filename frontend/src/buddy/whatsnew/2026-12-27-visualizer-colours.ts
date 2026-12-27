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
    en: 'A shape for every kind of node',
    nl: 'Een vorm voor elk soort node',
    de: 'Eine Form für jede Art von Knoten',
  },
  text: {
    en: 'Mesh Visualizer now has the colors of your theme and the Node Map, and repeaters, companions, rooms and sensors each have their own shape. Controls opens the legend.',
    nl: 'Mesh-visualisatie heeft nu de kleuren van je thema en de Nodekaart, en repeaters, companions, rooms en sensoren hebben elk een eigen vorm. Bediening opent de legenda.',
    de: 'Die Mesh-Visualisierung hat jetzt die Farben deines Themes und der Knotenkarte, und Repeater, Companions, Räume und Sensoren haben je eine eigene Form. Bedienelemente öffnet die Legende.',
  },
} satisfies WhatsNewEntry;
