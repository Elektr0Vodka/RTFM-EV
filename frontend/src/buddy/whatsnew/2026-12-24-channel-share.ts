import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'channel',
  anchors: [BUDDY_ANCHORS.chatHeader],
  title: {
    en: 'Share a channel',
    nl: 'Een kanaal delen',
    de: 'Einen Kanal teilen',
  },
  text: {
    en: 'Click the channel name to open its info: Share channel has a QR code, Copy link and Save QR image. The link holds the channel key, so anyone who has it can read the channel.',
    nl: 'Klik op de kanaalnaam voor de info: onder Kanaal delen staan een QR-code, Link kopiëren en QR-afbeelding opslaan. De link bevat de kanaalsleutel, dus wie de link heeft, kan het kanaal lezen.',
    de: 'Ein Klick auf den Kanalnamen öffnet die Info: unter Kanal teilen gibt es einen QR-Code, Link kopieren und QR-Bild speichern. Der Link enthält den Kanalschlüssel, wer ihn hat, kann den Kanal lesen.',
  },
} satisfies WhatsNewEntry;
