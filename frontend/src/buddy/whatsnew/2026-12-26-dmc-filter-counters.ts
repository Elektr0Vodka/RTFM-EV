import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-snmp'), railGroupAnchor('network'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Two more filter counters over SNMP',
    nl: 'Twee filtertellers erbij via SNMP',
    de: 'Zwei weitere Filterzähler per SNMP',
  },
  text: {
    en: 'The SNMP page of a repeater on DMC firmware v1.19.0.1 now shows the made-up hops and airtime gate rules and what they dropped. Older firmware reads unknown.',
    nl: 'De SNMP-pagina van een repeater met DMC-firmware v1.19.0.1 toont nu de regels verzonnen hops en zendtijdpoort en wat ze weggooiden. Oudere firmware leest als onbekend.',
    de: 'Die SNMP-Seite eines Repeaters mit DMC-Firmware v1.19.0.1 zeigt jetzt die Regeln erfundene Hops und Sendezeitsperre und was sie verworfen haben. Ältere Firmware liest sich als unbekannt.',
  },
} satisfies WhatsNewEntry;
