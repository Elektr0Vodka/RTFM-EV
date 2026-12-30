import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:protection',
  anchors: [settingsBlockAnchor('spam-guard')],
  title: {
    en: 'A pattern for everyone',
    nl: 'Een patroon voor iedereen',
    de: 'Ein Muster für alle',
  },
  text: {
    en: 'If you use Spam Guard: under Block a pattern yourself you now choose Who it lets through. Nobody means known people and trusted names are stopped too, for at most 7 days. An empty list of Trusted contacts now says why.',
    nl: 'Als je Spam Guard gebruikt: bij Zelf een patroon blokkeren kies je nu Wie het doorlaat. Niemand houdt ook bekende mensen en vertrouwde namen tegen, hooguit 7 dagen. Een lege lijst Vertrouwde contacten zegt nu waarom.',
    de: 'Wenn du Spam Guard nutzt: Unter Selbst ein Muster sperren wählst du jetzt Wen es durchlässt. Niemanden stoppt auch bekannte Personen und vertrauenswürdige Namen, höchstens 7 Tage. Eine leere Liste Vertraute Kontakte sagt jetzt, warum.',
  },
} satisfies WhatsNewEntry;
