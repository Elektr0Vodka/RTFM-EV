import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:host-repeater',
  anchors: [settingsBlockAnchor('host-repeater')],
  title: {
    en: 'New hop limits in three filter templates',
    nl: 'Nieuwe hoplimieten in drie filtersjablonen',
    de: 'Neue Hop-Limits in drei Filtervorlagen',
  },
  text: {
    en: 'If you use the host repeater: the filter templates for a busy city repeater, a high site and an entry area have new hop limits. A filter you already use stays as it is. Choose the template again and save to get them.',
    nl: 'Als je de host-repeater gebruikt: de filtersjablonen voor een drukke stadsrepeater, een hoge locatie en een instapgebied hebben nieuwe hoplimieten. Een filter dat je al gebruikt, blijft zoals het is. Kies het sjabloon opnieuw en sla op om ze te krijgen.',
    de: 'Wenn du den Host-Repeater nutzt: Die Filtervorlagen für einen belebten Stadt-Repeater, einen hohen Standort und ein Einstiegsgebiet haben neue Hop-Limits. Ein Filter, den du schon nutzt, bleibt, wie er ist. Wähle die Vorlage erneut und speichere, um sie zu bekommen.',
  },
} satisfies WhatsNewEntry;
