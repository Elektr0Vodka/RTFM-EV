import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-lan-observers'), railGroupAnchor('network'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Observers on your own network',
    nl: 'Observers op je eigen netwerk',
    de: 'Observer in deinem eigenen Netzwerk',
  },
  text: {
    en: 'The new LAN Observers page reads the status and settings of your own observers from the MQTT broker on your network. It is off until you fill in your broker, and it only reads: nothing goes back to the broker or onto the mesh.',
    nl: 'De nieuwe pagina LAN-observers leest de status en instellingen van je eigen observers van de MQTT-broker op je netwerk. Het staat uit tot je je broker invult, en het leest alleen: er gaat niets terug naar de broker of het mesh op.',
    de: 'Die neue Seite LAN-Observer liest Status und Einstellungen deiner eigenen Observer vom MQTT-Broker in deinem Netzwerk. Sie ist aus, bis du deinen Broker einträgst, und sie liest nur: Nichts geht zurück an den Broker oder ins Mesh.',
  },
} satisfies WhatsNewEntry;
