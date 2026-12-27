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
    en: 'A mesh graph you can read',
    nl: 'Een mesh-grafiek die je kunt lezen',
    de: 'Ein Mesh-Graph, den man lesen kann',
  },
  text: {
    en: 'Mesh Visualizer now puts your radio in the middle and every node on the ring of its hops. Names no longer overlap: zoom in for more. A +5 means five companions are folded there.',
    nl: 'Mesh-visualisatie zet je radio nu in het midden en elke node op de ring van zijn hops. Namen vallen niet meer over elkaar: zoom in voor meer. Een +5 betekent dat daar vijf companions zijn ingevouwen.',
    de: 'Mesh-Visualisierung setzt dein Funkgerät jetzt in die Mitte und jeden Knoten auf den Ring seiner Hops. Namen überlappen nicht mehr: Zoome hinein für mehr. Ein +5 heißt, dass dort fünf Companions eingeklappt sind.',
  },
} satisfies WhatsNewEntry;
