import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [BUDDY_ANCHORS.sidebarTools, BUDDY_ANCHORS.sidebarList, BUDDY_ANCHORS.menu],
  title: {
    en: 'Sidebar width',
    nl: 'Breedte van de zijbalk',
    de: 'Breite der Seitenleiste',
  },
  text: {
    en: 'On a computer or tablet, drag the right edge of the sidebar to make it wider or narrower. Double-click the edge for the normal width. The width is saved in this browser.',
    nl: 'Sleep op een computer of tablet aan de rechterrand van de zijbalk om hem breder of smaller te maken. Dubbelklik op de rand voor de normale breedte. De breedte wordt in deze browser bewaard.',
    de: 'Ziehe auf einem Computer oder Tablet am rechten Rand der Seitenleiste, um sie breiter oder schmaler zu machen. Ein Doppelklick auf den Rand stellt die normale Breite her. Die Breite wird in diesem Browser gespeichert.',
  },
} satisfies WhatsNewEntry;
