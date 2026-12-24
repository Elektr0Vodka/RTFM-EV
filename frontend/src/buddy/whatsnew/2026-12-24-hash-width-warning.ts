import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [
    toolAnchor('tool-mesh-health'),
    railGroupAnchor('mesh-health'),
    BUDDY_ANCHORS.sidebarTools,
    BUDDY_ANCHORS.menu,
  ],
  title: {
    en: 'Narrow path hash warning',
    nl: 'Waarschuwing bij smalle padhash',
    de: 'Warnung bei schmalem Pfad-Hash',
  },
  text: {
    en: 'Mesh Health > Adverts now marks your radio width in the Hash mode chart and lists nodes that use fewer bytes per hop. They get a warning sign there and on their contact page. Hops on their packets can be mistaken for another node.',
    nl: 'Meshgezondheid > Adverts markeert nu de breedte van je radio in de grafiek Hashmodus en noemt de nodes die minder bytes per hop gebruiken. Ze krijgen daar en op hun contactpagina een waarschuwingsteken. Hops op hun pakketten kunnen voor een andere node worden aangezien.',
    de: 'Mesh-Zustand > Adverts markiert jetzt die Breite deines Funkgeräts im Hash-Modus-Diagramm und nennt Knoten, die weniger Bytes pro Hop nutzen. Sie bekommen dort und auf ihrer Kontaktseite ein Warnzeichen. Hops auf ihren Paketen können mit einem anderen Knoten verwechselt werden.',
  },
} satisfies WhatsNewEntry;
