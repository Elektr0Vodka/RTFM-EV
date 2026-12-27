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
    en: 'The mesh of the last 24 hours',
    nl: 'Het mesh van de laatste 24 uur',
    de: 'Das Mesh der letzten 24 Stunden',
  },
  text: {
    en: 'Mesh Visualizer can draw every link stored in the last hour, day, week or month. Thick lines were used more, faint ones longer ago. Dashed is a guess.',
    nl: 'Mesh-visualisatie kan elke verbinding tekenen die in het laatste uur, de laatste dag, week of maand is opgeslagen. Dikke lijnen zijn vaker gebruikt, vage langer geleden. Gestreept is een gok.',
    de: 'Mesh-Visualisierung kann jede Verbindung zeichnen, die in der letzten Stunde, am letzten Tag, in der letzten Woche oder im letzten Monat gespeichert wurde. Dicke Linien wurden öfter genutzt, blasse vor längerer Zeit. Gestrichelt ist geraten.',
  },
} satisfies WhatsNewEntry;
