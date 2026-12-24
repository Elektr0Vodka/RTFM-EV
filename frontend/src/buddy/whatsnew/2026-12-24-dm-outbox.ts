import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'contact',
  anchors: [BUDDY_ANCHORS.composer],
  needs: ['contact'],
  title: {
    en: 'Send later',
    nl: 'Later verzenden',
    de: 'Später senden',
  },
  text: {
    en: 'The clock button next to Send keeps a direct message in the Outbox until the contact is heard again, or until a time you set. Waiting messages show above the message box, with Send now and Cancel. Without an acknowledgement a message is tried again a few times, then marked failed.',
    nl: 'De klokknop naast Verzenden bewaart een direct bericht in Postvak uit tot het contact weer gehoord wordt, of tot een tijdstip dat je kiest. Wachtende berichten staan boven het berichtvak, met Nu verzenden en Annuleren. Zonder bevestiging volgen nog een paar pogingen, daarna is het bericht mislukt.',
    de: 'Die Uhr-Schaltfläche neben Senden hält eine Direktnachricht im Postausgang, bis der Kontakt wieder gehört wird oder bis zu einer Zeit, die du wählst. Wartende Nachrichten stehen über dem Nachrichtenfeld, mit Jetzt senden und Abbrechen. Ohne Bestätigung folgen noch einige Versuche, danach gilt die Nachricht als fehlgeschlagen.',
  },
} satisfies WhatsNewEntry;
