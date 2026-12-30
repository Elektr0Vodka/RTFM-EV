import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-event-log'), railGroupAnchor('library'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Your events over time',
    nl: 'Je gebeurtenissen in de tijd',
    de: 'Deine Ereignisse im Zeitverlauf',
  },
  text: {
    en: 'The Event log has a new tab, Overview: a row per category with every event and how long it lasted. It also shows what you hide on graphs. Press an event to open it.',
    nl: 'Gebeurtenissen heeft een nieuw tabblad, Overzicht: een rij per categorie met elke gebeurtenis en hoe lang die duurde. Ook wat je op grafieken verbergt staat erin. Druk op een gebeurtenis om hem te openen.',
    de: 'Ereignisse hat einen neuen Reiter, Übersicht: eine Zeile je Kategorie mit jedem Ereignis und seiner Dauer. Auch was du in Diagrammen ausblendest, steht darin. Drücke auf ein Ereignis, um es zu öffnen.',
  },
} satisfies WhatsNewEntry;
