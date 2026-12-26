import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:appearance',
  anchors: [settingsBlockAnchor('theme')],
  title: {
    en: 'Warnings are easier to read',
    nl: 'Waarschuwingen beter leesbaar',
    de: 'Warnungen besser lesbar',
  },
  text: {
    en: 'In the Original, Light, iPhone, Paper Grove and Windows 95 themes, warning and error colours changed so the text is easier to read. Light themes now use a darker amber, and Windows 95 a maroon red and a dark brown.',
    nl: 'In de thema’s Original, Light, iPhone, Paper Grove en Windows 95 zijn de kleuren voor waarschuwingen en fouten aangepast, zodat de tekst beter leesbaar is. Lichte thema’s gebruiken nu donkerder amber, Windows 95 kastanjerood en donkerbruin.',
    de: 'In den Themes Original, Light, iPhone, Paper Grove und Windows 95 wurden die Farben für Warnungen und Fehler geändert, damit der Text besser lesbar ist. Helle Themes nutzen jetzt ein dunkleres Bernstein, Windows 95 Kastanienrot und Dunkelbraun.',
  },
} satisfies WhatsNewEntry;
