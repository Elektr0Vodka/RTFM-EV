import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:appearance',
  anchors: [settingsBlockAnchor('theme')],
  title: {
    en: 'New and livelier desktop buddies',
    nl: 'Nieuwe en levendigere bureaubladmaatjes',
    de: 'Neue und lebendigere Desktop-Assistenten',
  },
  text: {
    en: 'ElektroVodka, Sarkasper and Richard are our own buddies, and with Make your own buddy you build one yourself. All the others are drawn sharper, react and point, and 20 of them move their mouth when they speak. Size and Movement set how large a buddy is and how much it moves. The list is below the themes, once you have used the Windows 95 theme.',
    nl: 'ElektroVodka, Sarkasper en Richard zijn onze eigen maatjes, en met Maak je eigen buddy bouw je er zelf een. Alle andere zijn scherper getekend, reageren en wijzen, en 20 ervan bewegen hun mond als ze praten. Met Grootte en Beweging kies je hoe groot een maatje is en hoeveel het beweegt. De lijst staat onder de thema's, zodra je het thema Windows 95 hebt gebruikt.',
    de: 'ElektroVodka, Sarkasper und Richard sind unsere eigenen Assistenten, und mit Eigenen Buddy bauen baust du selbst einen. Alle anderen sind schärfer gezeichnet, reagieren und zeigen, und 20 davon bewegen beim Sprechen den Mund. Mit Größe und Bewegung legst du fest, wie groß ein Assistent ist und wie viel er sich bewegt. Die Liste steht unter den Designs, sobald du das Design Windows 95 benutzt hast.',
  },
} satisfies WhatsNewEntry;
