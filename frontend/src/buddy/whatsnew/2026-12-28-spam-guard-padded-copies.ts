import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:protection',
  anchors: [settingsBlockAnchor('spam-guard')],
  title: {
    en: 'Copies with added spaces',
    nl: 'Kopieën met extra spaties',
    de: 'Kopien mit zusätzlichen Leerzeichen',
  },
  text: {
    en: "If you use Spam Guard: Duplicate suppression now also catches a copy that uses the sender's own name and only has spaces added after the text. Sending your own message again still works.",
    nl: 'Als je Spam Guard gebruikt: Duplicaatonderdrukking vangt nu ook een kopie die de eigen naam van de afzender gebruikt en alleen extra spaties achter de tekst heeft. Je eigen bericht opnieuw sturen werkt nog steeds.',
    de: 'Wenn du Spam Guard nutzt: Die Duplikatunterdrückung erkennt jetzt auch eine Kopie, die den Namen des Absenders selbst trägt und nur zusätzliche Leerzeichen nach dem Text hat. Deine eigene Nachricht erneut zu senden funktioniert weiterhin.',
  },
} satisfies WhatsNewEntry;
