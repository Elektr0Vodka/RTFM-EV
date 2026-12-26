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
    en: 'The SNMP page of a repeater on a DMC dev build from 26 December 2026 or later now shows the made-up hops and airtime gate rules and what they dropped. Firmware without these counters reads unknown.',
    nl: 'De SNMP-pagina van een repeater met een DMC-dev-build van 26 december 2026 of later toont nu de regels verzonnen hops en zendtijdpoort en wat ze weggooiden. Firmware zonder deze tellers leest als onbekend.',
    de: 'Die SNMP-Seite eines Repeaters mit einem DMC-Dev-Build vom 26. Dezember 2026 oder neuer zeigt jetzt die Regeln erfundene Hops und Sendezeitsperre und was sie verworfen haben. Firmware ohne diese Zähler liest sich als unbekannt.',
  },
} satisfies WhatsNewEntry;
