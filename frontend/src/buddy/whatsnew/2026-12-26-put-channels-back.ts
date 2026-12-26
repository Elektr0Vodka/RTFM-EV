import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  // Settings are not opened: a tour stop only points.
  anchors: [BUDDY_ANCHORS.sidebarHead, BUDDY_ANCHORS.sidebarExpand, BUDDY_ANCHORS.menu],
  title: {
    en: 'Channels back on your radio',
    nl: 'Kanalen terug op je radio',
    de: 'Kanäle zurück aufs Funkgerät',
  },
  text: {
    en: 'RTFM-EV can put the channels back on your radio when you disconnect: the ones that were on it, a default loadout, or both. It is off until you turn it on in Settings > Contacts and channels.',
    nl: 'RTFM-EV kan de kanalen weer op je radio zetten als je de verbinding verbreekt: die erop stonden, een standaard-loadout, of allebei. Het staat uit tot je het aanzet in Instellingen > Contacten en kanalen.',
    de: 'RTFM-EV kann die Kanäle beim Trennen wieder aufs Funkgerät legen: die, die darauf waren, ein Standard-Loadout oder beides. Es ist aus, bis du es unter Einstellungen > Kontakte und Kanäle einschaltest.',
  },
} satisfies WhatsNewEntry;
