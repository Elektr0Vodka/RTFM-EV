import { fanoutAnchor, settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:integrations',
  anchors: [fanoutAnchor('apprise'), settingsBlockAnchor('fanout')],
  needs: ['apprise'],
  title: {
    en: 'Apprise: only when I am mentioned',
    nl: 'Apprise: alleen als ik genoemd word',
    de: 'Apprise: nur wenn ich erwähnt werde',
  },
  text: {
    en: 'Edit an Apprise integration to find Only channel messages that mention me. Channel alerts then come only for messages with @[your radio name]. Direct messages are not affected.',
    nl: 'Bewerk een Apprise-koppeling voor de optie Alleen kanaalberichten die mij vermelden. Je krijgt dan alleen kanaalmeldingen voor berichten met @[naam van je radio]. Voor directe berichten verandert er niets.',
    de: 'Bearbeite eine Apprise-Integration, dort steht Nur Kanalnachrichten, die mich erwähnen. Kanal-Meldungen kommen dann nur für Nachrichten mit @[Name deines Funkgeräts]. Direktnachrichten sind nicht betroffen.',
  },
} satisfies WhatsNewEntry;
