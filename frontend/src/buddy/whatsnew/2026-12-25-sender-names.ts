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
    en: 'A channel message carries a name and no proof of it. Open the route of a message: Details now has a Sender line that says by name only, or signed. Names are also stored without characters you cannot see, so a look-alike made that way no longer slips past your lists.',
    nl: 'Een kanaalbericht draagt een naam en geen bewijs ervan. Open de route van een bericht: Details heeft nu een regel Afzender met alleen op naam, of ondertekend. Namen worden ook opgeslagen zonder tekens die je niet ziet, zodat een op die manier gemaakte dubbelganger niet meer langs je lijsten glipt.',
    de: 'Eine Kanalnachricht trägt einen Namen und keinen Beleg dafür. Öffne die Route einer Nachricht: Details hat jetzt eine Zeile Absender mit nur dem Namen nach oder signiert. Namen werden auch ohne Zeichen gespeichert, die man nicht sieht, sodass ein so gebauter Doppelgänger nicht mehr an deinen Listen vorbeikommt.',
  },
} satisfies WhatsNewEntry;
