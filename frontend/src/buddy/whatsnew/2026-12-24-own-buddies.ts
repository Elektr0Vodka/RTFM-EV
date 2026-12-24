import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:appearance',
  anchors: [settingsBlockAnchor('theme')],
  title: {
    en: "RTFM-EV's own buddies",
    nl: "De eigen buddy's van RTFM-EV",
    de: 'Die eigenen Buddys von RTFM-EV',
  },
  text: {
    en: 'Three buddies of our own are at the top of the buddy list: ElektroVodka, Sarkasper and Richard. They walk to what a line is about, look at what you click, and wander off when nothing happens. With Make your own buddy you build one yourself.',
    nl: "Bovenaan de lijst met buddy's staan drie eigen figuren: ElektroVodka, Sarkasper en Richard. Ze lopen naar waar een regel over gaat, kijken naar wat je aanklikt en lopen weg als er niets gebeurt. Met Maak je eigen buddy bouw je er zelf een.",
    de: 'Ganz oben in der Buddy-Liste stehen drei eigene Figuren: ElektroVodka, Sarkasper und Richard. Sie gehen zu dem, worum es in einer Zeile geht, schauen auf das, was du anklickst, und laufen weg, wenn nichts passiert. Mit Eigenen Buddy bauen baust du selbst einen.',
  },
} satisfies WhatsNewEntry;
