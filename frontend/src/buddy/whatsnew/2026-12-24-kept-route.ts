import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'contact-info',
  anchors: [BUDDY_ANCHORS.keepRoute],
  needs: ['contact'],
  title: {
    en: 'Keep or forget a route',
    nl: 'Een route behouden of vergeten',
    de: 'Eine Route behalten oder vergessen',
  },
  text: {
    en: 'A contact with a route now has Keep this route and Forget route on its contact page. Keep this route writes your routing override back when the radio replaced it. Forget route clears it, and the next message goes by flood.',
    nl: 'Een contact met een route heeft nu Deze route behouden en Route vergeten op de contactpagina. Deze route behouden schrijft je routing-override terug als de radio hem verving. Route vergeten wist hem, en het volgende bericht gaat via flood.',
    de: 'Ein Kontakt mit einer Route hat jetzt Diese Route behalten und Route vergessen auf der Kontaktseite. Diese Route behalten schreibt deinen Routing-Override zurück, wenn das Funkgerät ihn ersetzt hat. Route vergessen löscht ihn, und die nächste Nachricht geht per Flood.',
  },
} satisfies WhatsNewEntry;
