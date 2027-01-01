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
    en: 'A calmer Mesh Visualizer',
    nl: 'Een rustigere mesh-visualisatie',
    de: 'Eine ruhigere Mesh-Visualisierung',
  },
  text: {
    en: 'In 3D the slow orbit is back. Names jump around less, and Keep every name in place (Controls, Advanced) stops it altogether in Free and 3D. The Node Map has the same for its labels (Layers).',
    nl: 'In 3D is de langzame draaiing terug. Namen verspringen minder, en Elke naam op zijn plek houden (Bediening, Geavanceerd) stopt het helemaal in Vrij en 3D. De Nodekaart heeft hetzelfde voor zijn labels (Lagen).',
    de: 'In 3D ist die langsame Drehung zurück. Namen springen weniger, und Jeden Namen an seinem Platz halten (Bedienelemente, Erweitert) beendet es in Frei und 3D ganz. Die Knotenkarte hat dasselbe für ihre Beschriftungen (Ebenen).',
  },
} satisfies WhatsNewEntry;
