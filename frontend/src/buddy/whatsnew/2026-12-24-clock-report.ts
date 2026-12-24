import type { WhatsNewEntry } from './index';

export default {
  // The tour has no Mesh Health page: point at its menu row instead.
  page: null,
  anchors: ['tool-mesh-health', 'rail-group:mesh-health', 'tab-more', 'nav-menu'],
  title: {
    en: 'Node clocks at a glance',
    nl: 'Alle nodeklokken in één overzicht',
    de: 'Alle Knotenuhren auf einen Blick',
  },
  text: {
    en: 'Mesh Health has a new Clocks tab: how far each node is from this server. Sync clocks... sets your tracked repeaters; it logs in over the mesh and only starts after you confirm.',
    nl: 'Mesh Health heeft een nieuw tabblad Klokken: hoe ver elke node afwijkt van deze server. Klokken synchroniseren... zet je gevolgde repeaters; het logt in via de mesh en begint pas na je bevestiging.',
    de: 'Mesh Health hat einen neuen Tab Uhren: wie weit jeder Knoten von diesem Server abweicht. Uhren synchronisieren... stellt deine verfolgten Repeater; es meldet sich über das Mesh an und beginnt erst nach deiner Bestätigung.',
  },
} satisfies WhatsNewEntry;
