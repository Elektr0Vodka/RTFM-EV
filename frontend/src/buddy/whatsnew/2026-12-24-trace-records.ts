import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-trace'), railGroupAnchor('trace'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Records for your traces',
    nl: 'Records voor je traces',
    de: 'Rekorde für deine Traces',
  },
  text: {
    en: 'Trace has a new Records tab: your longest trace, the farthest node, the weakest link that still worked and more. It fills by itself with every trace that comes home from now on. Nothing is sent from that tab.',
    nl: 'Trace heeft een nieuw tabblad Records: je langste trace, de verste node, de zwakste verbinding die nog werkte en meer. Het vult zichzelf met elke trace die vanaf nu terugkomt. Vanaf dat tabblad wordt niets verstuurd.',
    de: 'Trace hat einen neuen Reiter Rekorde: dein längster Trace, der entfernteste Node, die schwächste Verbindung, die noch ging, und mehr. Er füllt sich von selbst mit jedem Trace, der ab jetzt zurückkommt. Von diesem Reiter wird nichts gesendet.',
  },
} satisfies WhatsNewEntry;
