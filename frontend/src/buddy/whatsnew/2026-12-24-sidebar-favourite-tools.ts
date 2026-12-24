import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [
    BUDDY_ANCHORS.sidebarTools,
    BUDDY_ANCHORS.sidebarExpand,
    BUDDY_ANCHORS.sidebarList,
    BUDDY_ANCHORS.menu,
  ],
  title: {
    en: 'Favorite tools',
    nl: 'Favoriete hulpmiddelen',
    de: 'Favorisierte Werkzeuge',
  },
  text: {
    en: 'Give a tool a star and it also shows under Favorites, even if you hide it under Tools. The star is at the end of the row; on a touch screen, hold the tool. The headings of the sidebar now show what belongs under what.',
    nl: 'Geef een hulpmiddel een ster en het staat ook onder Favorieten, zelfs als je het onder Hulpmiddelen verbergt. De ster staat aan het eind van de rij; op een aanraakscherm houd je het hulpmiddel ingedrukt. De koppen in de zijbalk laten nu zien wat waaronder valt.',
    de: 'Gib einem Werkzeug einen Stern, und es steht auch unter Favoriten, selbst wenn du es unter Werkzeuge ausblendest. Der Stern ist am Ende der Zeile; auf einem Touchscreen hältst du das Werkzeug gedrückt. Die Überschriften der Seitenleiste zeigen jetzt, was worunter gehört.',
  },
} satisfies WhatsNewEntry;
