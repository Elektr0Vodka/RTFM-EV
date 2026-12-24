import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'map',
  anchors: [BUDDY_ANCHORS.mapControls],
  title: {
    en: 'Link walk',
    nl: 'Link walk',
    de: 'Link walk',
  },
  text: {
    en: 'See the observed links of a node and walk from neighbour to neighbour. Click a node on the map and choose More, Link walk from here, or open the Link walk tab in Mesh Health. It only reads what is already stored; nothing is sent.',
    nl: 'Bekijk de waargenomen links van een node en loop van buur naar buur. Klik op een node op de kaart en kies Meer, Link walk vanaf hier, of open het tabblad Link walk in Mesh Health. Het leest alleen wat al is opgeslagen; er wordt niets verstuurd.',
    de: 'Sieh dir die beobachteten Links eines Knotens an und gehe von Nachbar zu Nachbar. Klicke auf einen Knoten auf der Karte und wähle Mehr, Link walk von hier, oder öffne den Tab Link walk in Mesh Health. Es liest nur, was schon gespeichert ist; es wird nichts gesendet.',
  },
} satisfies WhatsNewEntry;
