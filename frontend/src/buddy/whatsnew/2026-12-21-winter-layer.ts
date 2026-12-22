import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:appearance',
  anchors: [settingsBlockAnchor('winter')],
  title: {
    en: 'Winter',
    nl: 'Winter',
    de: 'Winter',
  },
  text: {
    en: 'From 1 December to 6 January it snows in the app, with a snowman and a small game. Winter fun switches it on or off, and each part has its own switch. It stays off while your system asks for less motion.',
    nl: 'Van 1 december tot en met 6 januari sneeuwt het in de app, met een sneeuwpop en een klein spel. Winterpret zet het aan of uit, en elk onderdeel heeft een eigen schakelaar. Het blijft uit zolang je systeem om minder beweging vraagt.',
    de: 'Vom 1. Dezember bis 6. Januar schneit es in der App, mit einem Schneemann und einem kleinen Spiel. Winterspaß schaltet es ein oder aus, und jeder Teil hat einen eigenen Schalter. Es bleibt aus, solange dein System weniger Bewegung verlangt.',
  },
} satisfies WhatsNewEntry;
