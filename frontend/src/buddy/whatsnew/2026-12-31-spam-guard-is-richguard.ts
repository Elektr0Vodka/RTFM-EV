import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:protection',
  anchors: [settingsBlockAnchor('spam-guard')],
  title: {
    en: 'Spam Guard is now RichGuard',
    nl: 'Spam Guard heet nu RichGuard',
    de: 'Spam Guard heißt jetzt RichGuard',
  },
  text: {
    en: 'Only the name changed: your settings, blocks and lists are as they were. Searching for "spam" still finds it.',
    nl: 'Alleen de naam is veranderd: je instellingen, blokkades en lijsten zijn zoals ze waren. Zoeken op "spam" vindt het nog steeds.',
    de: 'Nur der Name ist neu: Deine Einstellungen, Sperren und Listen sind unverändert. Die Suche nach "spam" findet es weiterhin.',
  },
} satisfies WhatsNewEntry;
