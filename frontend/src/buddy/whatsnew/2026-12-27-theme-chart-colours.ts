import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:appearance',
  anchors: [settingsBlockAnchor('theme')],
  title: {
    en: 'Your own chart colors',
    nl: 'Eigen kleuren voor grafieken',
    de: 'Eigene Farben für Diagramme',
  },
  text: {
    en: 'A theme you make can now set the colors of charts, packet types and node types too. The editor shows an example of each, and warns when two colors are hard to tell apart.',
    nl: 'Een thema dat je zelf maakt kan nu ook de kleuren van grafieken, pakkettypes en nodetypes instellen. De editor toont van elk een voorbeeld en waarschuwt als twee kleuren moeilijk uit elkaar te houden zijn.',
    de: 'Ein eigenes Thema kann jetzt auch die Farben von Diagrammen, Pakettypen und Knotentypen setzen. Der Editor zeigt zu jedem ein Beispiel und warnt, wenn zwei Farben schwer zu unterscheiden sind.',
  },
} satisfies WhatsNewEntry;
