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
    en: 'Play back the last hours',
    nl: 'Speel de laatste uren terug',
    de: 'Gib die letzten Stunden wieder',
  },
  text: {
    en: 'Play back in Mesh Visualizer shows how packets went through the mesh, up to 24 hours back. Your events stand on the time bar: press one to go there.',
    nl: 'Terugspelen in Mesh-visualisatie laat zien hoe pakketten door de mesh gingen, tot 24 uur terug. Je gebeurtenissen staan op de tijdbalk: druk op een om erheen te gaan.',
    de: 'Wiedergeben in der Mesh-Visualisierung zeigt, wie Pakete durch das Mesh gingen, bis zu 24 Stunden zurück. Deine Ereignisse stehen auf der Zeitleiste: Drücke auf eines, um dorthin zu gehen.',
  },
} satisfies WhatsNewEntry;
