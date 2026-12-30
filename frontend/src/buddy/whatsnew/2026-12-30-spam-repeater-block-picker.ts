import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:protection',
  anchors: [settingsBlockAnchor('spam-guard')],
  title: {
    en: 'Block a repeater from its page',
    nl: 'Een repeater blokkeren vanaf zijn pagina',
    de: 'Einen Repeater von seiner Seite aus sperren',
  },
  text: {
    en: 'If you use Spam Guard: a repeater’s contact page now has Block this repeater in Spam Guard, and on the Blocking by source repeater tab you can choose a repeater from a list. Before you confirm you see which hash gets blocked and which other repeaters share it.',
    nl: 'Als je Spam Guard gebruikt: de contactpagina van een repeater heeft nu Deze repeater blokkeren in Spam Guard, en op het tabblad Blokkeren op bronrepeater kies je een repeater uit een lijst. Voor je bevestigt zie je welke hash geblokkeerd wordt en welke andere repeaters die delen.',
    de: 'Wenn du Spam Guard nutzt: Die Kontaktseite eines Repeaters hat jetzt Diesen Repeater in Spam Guard sperren, und im Tab Sperren nach Quellrepeater wählst du einen Repeater aus einer Liste. Vor dem Bestätigen siehst du, welcher Hash gesperrt wird und welche anderen Repeater ihn teilen.',
  },
} satisfies WhatsNewEntry;
