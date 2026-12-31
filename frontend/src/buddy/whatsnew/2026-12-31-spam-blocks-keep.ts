import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:protection',
  anchors: [settingsBlockAnchor('spam-guard')],
  title: {
    en: 'Blocks that stay',
    nl: 'Blokkades die blijven',
    de: 'Sperren, die bleiben',
  },
  text: {
    en: 'If you use Spam Guard: every block can now stay until you remove it, your own and automatic ones. Without that choice they end by themselves, as before.',
    nl: 'Als je Spam Guard gebruikt: elke blokkade kan nu blijven tot je haar verwijdert, die van jou en automatische. Zonder die keuze eindigen ze vanzelf, zoals eerst.',
    de: 'Wenn du Spam Guard nutzt: Jede Sperre kann jetzt bleiben, bis du sie entfernst, deine eigenen und automatische. Ohne diese Wahl enden sie von selbst, wie bisher.',
  },
} satisfies WhatsNewEntry;
