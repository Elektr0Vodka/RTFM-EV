import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:chat',
  anchors: [settingsBlockAnchor('chat-parsing')],
  title: {
    en: 'Link previews wait for you',
    nl: 'Linkvoorbeelden wachten op jou',
    de: 'Linkvorschauen warten auf dich',
  },
  text: {
    en: 'A link now shows Show preview instead of loading one by itself. Press Always for that site once and its previews load on their own again. You can take a site off the list here.',
    nl: 'Een link toont nu Toon voorbeeld in plaats van zelf een voorbeeld te laden. Druk één keer op Altijd voor die site en de voorbeelden laden weer vanzelf. Hier haal je een site van de lijst.',
    de: 'Unter einem Link steht jetzt Vorschau anzeigen, statt dass sie von selbst lädt. Drücke einmal Immer für diese Website, dann laden ihre Vorschauen wieder von selbst. Hier nimmst du eine Website von der Liste.',
  },
} satisfies WhatsNewEntry;
