import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:appearance',
  anchors: [settingsBlockAnchor('theme')],
  title: {
    en: 'The MCEU look is finished',
    nl: 'Het MCEU-uiterlijk is af',
    de: 'Der MCEU-Look ist fertig',
  },
  text: {
    en: 'The MCEU themes now have the analyzer layout everywhere. New installs start with them. Yours keeps its theme: to switch, pick MCEU Light, MCEU Dark or MCEU Light/Dark (follows your system) under Theme.',
    nl: "De MCEU-thema's hebben nu overal de indeling van de analyzer. Nieuwe installaties beginnen ermee. De jouwe houdt zijn thema: wil je wisselen, kies dan onder Thema MCEU Light, MCEU Dark of MCEU Light/Dark (volgt je systeem).",
    de: 'Die MCEU-Themes haben jetzt überall das Layout des Analyzers. Neue Installationen starten damit. Deine behält ihr Theme: Zum Wechseln wählst du unter Theme MCEU Light, MCEU Dark oder MCEU Light/Dark (folgt dem System).',
  },
} satisfies WhatsNewEntry;
