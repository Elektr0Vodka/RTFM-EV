import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-lan-observers'), railGroupAnchor('network'), BUDDY_ANCHORS.menu],
  needs: ['lanObservers'],
  title: {
    en: 'What the filter of your repeater dropped',
    nl: 'Wat het filter van je repeater weggooide',
    de: 'Was der Filter deines Repeaters verworfen hat',
  },
  text: {
    en: 'The page of a LAN observer can show what its packet filter dropped, per rule and over time. It is off until you turn on Read filter statistics under Broker on LAN Observers.',
    nl: 'De pagina van een LAN-observer kan tonen wat zijn pakketfilter weggooide, per regel en in de tijd. Het staat uit tot je Filterstatistieken lezen aanzet onder Broker bij LAN-observers.',
    de: 'Die Seite eines LAN-Observers kann zeigen, was sein Paketfilter verworfen hat, je Regel und über die Zeit. Das ist aus, bis du Filterstatistik lesen unter Broker bei LAN-Observer einschaltest.',
  },
} satisfies WhatsNewEntry;
