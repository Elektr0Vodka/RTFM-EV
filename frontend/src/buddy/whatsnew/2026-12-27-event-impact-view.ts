import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-event-log'), railGroupAnchor('library'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Compare before and after',
    nl: 'Vergelijk voor en na',
    de: 'Vorher und nachher vergleichen',
  },
  text: {
    en: 'In the Event log, an event now has Compare before and after: your stored noise floor, packets, battery and more on both sides of it. It shows a difference, not a cause.',
    nl: 'Bij Gebeurtenissen heeft een gebeurtenis nu Vergelijk voor en na: je bewaarde ruisvloer, pakketten, batterij en meer aan beide kanten ervan. Het toont een verschil, geen oorzaak.',
    de: 'Unter Ereignisse hat ein Ereignis jetzt Vorher und nachher vergleichen: dein gespeichertes Grundrauschen, Pakete, Akku und mehr auf beiden Seiten davon. Gezeigt wird ein Unterschied, keine Ursache.',
  },
} satisfies WhatsNewEntry;
