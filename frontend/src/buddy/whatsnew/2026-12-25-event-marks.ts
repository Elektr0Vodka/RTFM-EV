import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-event-log'), railGroupAnchor('library'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Event log',
    nl: 'Gebeurtenissen',
    de: 'Ereignisse',
  },
  text: {
    en: 'New under Library: write down a firmware update, a new antenna or an outage, and see it as a mark on your graphs. The flag button on a graph switches the marks on; it appears after your first event. Nothing is recorded by itself.',
    nl: 'Nieuw bij Bibliotheek: schrijf een firmware-update, een nieuwe antenne of een storing op en zie het als markering op je grafieken. De vlagknop op een grafiek zet de markeringen aan; die verschijnt na je eerste gebeurtenis. Er wordt niets vanzelf vastgelegd.',
    de: 'Neu unter Bibliothek: Schreib ein Firmware-Update, eine neue Antenne oder einen Ausfall auf und sieh es als Markierung in deinen Diagrammen. Die Fahnen-Schaltfläche an einem Diagramm schaltet die Markierungen ein; sie erscheint nach deinem ersten Ereignis. Nichts wird von selbst festgehalten.',
  },
} satisfies WhatsNewEntry;
