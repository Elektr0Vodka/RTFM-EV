import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:host-repeater',
  anchors: [settingsBlockAnchor('host-repeater')],
  title: {
    en: 'Made-up hops and airtime per neighbor',
    nl: 'Verzonnen hops en zendtijd per buur',
    de: 'Erfundene Hops und Sendezeit pro Nachbar',
  },
  text: {
    en: 'If you use the host repeater: under More checks in the packet filter you can now drop channel spam that starts with made-up hops, and hold back a neighbor that sends too much. Both are off until you turn them on. The statistics already show the airtime per neighbor.',
    nl: 'Als je de host-repeater gebruikt: onder Meer controles in het pakketfilter kun je nu kanaalspam droppen die met verzonnen hops begint, en een buur tegenhouden die te veel zendt. Beide staan uit tot je ze aanzet. De statistieken tonen de zendtijd per buur al.',
    de: 'Wenn du den Host-Repeater nutzt: Unter Weitere Prüfungen im Paketfilter kannst du jetzt Kanal-Spam verwerfen, der mit erfundenen Hops beginnt, und einen Nachbarn bremsen, der zu viel sendet. Beides ist aus, bis du es einschaltest. Die Statistik zeigt die Sendezeit pro Nachbar schon.',
  },
} satisfies WhatsNewEntry;
