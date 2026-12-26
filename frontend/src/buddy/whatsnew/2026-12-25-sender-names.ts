import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'channel',
  anchors: [BUDDY_ANCHORS.chatHeader],
  title: {
    en: 'Who sent a channel message',
    nl: 'Wie een kanaalbericht stuurde',
    de: 'Wer eine Kanalnachricht gesendet hat',
  },
  text: {
    en: 'A channel message carries a name and no proof of it. Open the route of a message: Details now has a Sender line that says by name only, or signed. Blocked names, name patterns and bot lists now compare a name the way you read it, without characters you cannot see.',
    nl: 'Een kanaalbericht draagt een naam en geen bewijs ervan. Open de route van een bericht: Details heeft nu een regel Afzender met alleen op naam, of ondertekend. Geblokkeerde namen, naampatronen en botlijsten vergelijken een naam nu zoals je hem leest, zonder tekens die je niet ziet.',
    de: 'Eine Kanalnachricht trägt einen Namen und keinen Beleg dafür. Öffne die Route einer Nachricht: Details hat jetzt eine Zeile Absender mit nur dem Namen nach oder signiert. Blockierte Namen, Namensmuster und Bot-Listen vergleichen einen Namen jetzt so, wie du ihn liest, ohne Zeichen, die man nicht sieht.',
  },
} satisfies WhatsNewEntry;
