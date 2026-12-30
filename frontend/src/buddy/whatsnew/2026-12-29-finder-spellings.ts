import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [
    toolAnchor('tool-cracker'),
    railGroupAnchor('cracker'),
    BUDDY_ANCHORS.sidebarTools,
    BUDDY_ANCHORS.menu,
  ],
  title: {
    en: 'Channels with capitals and spaces',
    nl: 'Kanalen met hoofdletters en spaties',
    de: 'Kanäle mit Großbuchstaben und Leerzeichen',
  },
  text: {
    en: 'The Channel Finder now also finds names like #Test and #Den Haag. They are other channels than #test and #denhaag. Search methods has the switch: Other spellings.',
    nl: 'De Kanaalzoeker vindt nu ook namen als #Test en #Den Haag. Dat zijn andere kanalen dan #test en #denhaag. De schakelaar staat bij Zoekmethoden: Andere schrijfwijzen.',
    de: 'Der Kanalfinder findet jetzt auch Namen wie #Test und #Den Haag. Das sind andere Kanäle als #test und #denhaag. Der Schalter steht unter Suchmethoden: Andere Schreibweisen.',
  },
} satisfies WhatsNewEntry;
