import type { WhatsNewEntry } from './index';

export default {
  // The notice only exists while a room's clock is wrong, so nothing to point at.
  page: null,
  anchors: [],
  title: {
    en: "Notice when a room's clock went back",
    nl: 'Melding als de klok van een room terugspringt',
    de: 'Hinweis, wenn die Uhr eines Raums zurückspringt',
  },
  text: {
    en: 'A room server whose clock jumped back stops delivering new posts. Its conversation now says so and offers Resync history. Nothing is sent until you click it.',
    nl: 'Een roomserver waarvan de klok is teruggesprongen levert geen nieuwe berichten meer. Het gesprek meldt dat nu en biedt Geschiedenis opnieuw ophalen aan. Er wordt niets verstuurd tot je daarop klikt.',
    de: 'Ein Room-Server mit zurückgesprungener Uhr liefert keine neuen Beiträge mehr. Die Unterhaltung sagt das jetzt und bietet Verlauf neu abrufen an. Nichts wird gesendet, bis du darauf klickst.',
  },
} satisfies WhatsNewEntry;
