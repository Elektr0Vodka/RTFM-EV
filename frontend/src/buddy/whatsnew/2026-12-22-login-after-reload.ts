import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'repeater',
  // Already logged in in this tab: the dashboard is there instead of the form.
  anchors: [BUDDY_ANCHORS.serverLogin, BUDDY_ANCHORS.chatHeader],
  needs: ['repeater'],
  title: {
    en: 'Repeater login survives a reload',
    nl: 'Repeaterlogin blijft na herladen',
    de: 'Repeater-Login übersteht Neuladen',
  },
  text: {
    en: 'After a confirmed login on a repeater or sensor, its dashboard stays open when you reload the page in the same tab. The password is not kept for this, and nothing is sent until you ask. Log in again brings this form back.',
    nl: 'Na een bevestigde login op een repeater of sensor blijft het dashboard open als je de pagina in hetzelfde tabblad herlaadt. Het wachtwoord wordt hiervoor niet bewaard en er wordt niets verstuurd tot je erom vraagt. Met Opnieuw inloggen krijg je dit formulier terug.',
    de: 'Nach einem bestätigten Login bei einem Repeater oder Sensor bleibt das Dashboard offen, wenn du die Seite im selben Tab neu lädst. Das Passwort wird dafür nicht gespeichert, und nichts wird gesendet, bis du es verlangst. Erneut anmelden bringt dieses Formular zurück.',
  },
} satisfies WhatsNewEntry;
