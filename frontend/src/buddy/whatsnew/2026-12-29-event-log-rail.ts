import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:appearance',
  anchors: [settingsBlockAnchor('list-rail')],
  title: {
    en: 'Jump rail on the Event log',
    nl: 'Springbalk bij Gebeurtenissen',
    de: 'Sprungleiste bei den Ereignissen',
  },
  text: {
    en: 'A long Event log now has ticks on the right edge, one per day. Click one to go to that day. Desktop only; the Jump rail setting switches it off.',
    nl: 'Een lange lijst bij Gebeurtenissen heeft nu streepjes op de rechterrand, één per dag. Klik erop om naar die dag te gaan. Alleen op de computer; de instelling Springbalk zet hem uit.',
    de: 'Eine lange Ereignisliste hat jetzt Striche am rechten Rand, einen pro Tag. Ein Klick springt zu diesem Tag. Nur am Computer; die Einstellung Sprungleiste schaltet sie aus.',
  },
} satisfies WhatsNewEntry;
