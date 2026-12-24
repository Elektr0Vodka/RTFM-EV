import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:data',
  anchors: [settingsBlockAnchor('db-new-contacts')],
  title: {
    en: 'Limits on new contacts and old adverts',
    nl: 'Limieten voor nieuwe contacten en oude adverts',
    de: 'Limits für neue Kontakte und alte Adverts',
  },
  text: {
    en: 'Adverts create at most 500 new contacts per hour; you set the number under New contacts. An advert with an older time than the last one from its node now changes nothing, and the contact page says so when that happens. Mesh Health > Adverts shows the counts.',
    nl: 'Adverts maken per uur hooguit 500 nieuwe contacten; het aantal stel je in onder Nieuwe contacten. Een advert met een oudere tijd dan de laatste van die node verandert nu niets, en de contactpagina meldt het als dat gebeurt. Mesh Health > Adverts toont de tellers.',
    de: 'Adverts legen pro Stunde höchstens 500 neue Kontakte an; die Zahl stellst du unter Neue Kontakte ein. Ein Advert mit älterer Zeit als das letzte seines Knotens ändert jetzt nichts, und die Kontaktseite sagt es, wenn das passiert. Mesh Health > Adverts zeigt die Zähler.',
  },
} satisfies WhatsNewEntry;
