import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-event-log'), railGroupAnchor('monitor'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Event marks: more places',
    nl: 'Markeringen: op meer plekken',
    de: 'Markierungen: an mehr Stellen',
  },
  text: {
    en: 'You can now mark a moment straight from a graph, see marks in the large graph and in shared images, and export or import your events. Still nothing is switched on by itself.',
    nl: 'Je kunt nu een moment direct vanuit een grafiek markeren, ziet markeringen in de grote grafiek en in gedeelde afbeeldingen, en kunt je gebeurtenissen exporteren of importeren. Er wordt nog steeds niets vanzelf aangezet.',
    de: 'Du kannst jetzt einen Moment direkt aus einem Diagramm markieren, siehst Markierungen im großen Diagramm und in geteilten Bildern und kannst deine Ereignisse exportieren oder importieren. Weiterhin wird nichts von selbst eingeschaltet.',
  },
} satisfies WhatsNewEntry;
