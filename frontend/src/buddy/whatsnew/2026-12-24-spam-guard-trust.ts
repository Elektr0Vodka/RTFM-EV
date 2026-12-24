import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:protection',
  anchors: [settingsBlockAnchor('spam-guard')],
  title: {
    en: 'Who Spam Guard trusts',
    nl: 'Wie Spam Guard vertrouwt',
    de: 'Wem Spam Guard vertraut',
  },
  text: {
    en: 'If you use Spam Guard: Trusted contacts now means your favorites, pinned contacts and people you exchanged direct messages with. During a lockdown, people it knows get through from the repeaters they are usually heard from. Anyone missing? Make them a favorite, or add them to Trusted names.',
    nl: 'Als je Spam Guard gebruikt: Vertrouwde contacten zijn nu je favorieten, vastgezette contacten en mensen met wie je directe berichten hebt uitgewisseld. Tijdens een lockdown komen bekende mensen door via de repeaters waar ze meestal van worden gehoord. Mis je iemand? Maak er een favoriet van, of zet de naam bij Vertrouwde namen.',
    de: 'Wenn du Spam Guard nutzt: Vertraute Kontakte sind jetzt deine Favoriten, angeheftete Kontakte und Personen, mit denen du Direktnachrichten ausgetauscht hast. Während eines Lockdowns kommen bekannte Personen über die Repeater durch, über die sie meist gehört werden. Fehlt jemand? Markiere den Kontakt als Favorit oder setze den Namen auf Vertrauenswürdige Namen.',
  },
} satisfies WhatsNewEntry;
