import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  // Settings are not opened: a tour stop only points.
  anchors: [BUDDY_ANCHORS.sidebarHead, BUDDY_ANCHORS.sidebarExpand, BUDDY_ANCHORS.menu],
  title: {
    en: 'Channels can stay on your radio',
    nl: 'Kanalen kunnen op je radio blijven staan',
    de: 'Kanäle können auf dem Funkgerät bleiben',
  },
  text: {
    en: 'RTFM-EV can leave the channels on your radio while it is connected, so other apps on the same radio keep seeing them. It is off until you turn it on in Settings > Contacts and channels.',
    nl: 'RTFM-EV kan de kanalen op je radio laten staan zolang het verbonden is, zodat andere apps op dezelfde radio ze blijven zien. Het staat uit tot je het aanzet in Instellingen > Contacten en kanalen.',
    de: 'RTFM-EV kann die Kanäle auf deinem Funkgerät lassen, solange es verbunden ist. Andere Apps am selben Funkgerät sehen sie dann weiterhin. Es ist aus, bis du es unter Einstellungen > Kontakte und Kanäle einschaltest.',
  },
} satisfies WhatsNewEntry;
