import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:appearance',
  anchors: [settingsBlockAnchor('cockpit')],
  title: {
    en: 'Start the cockpit screensaver now',
    nl: 'De cockpit-schermbeveiliging nu starten',
    de: 'Den Cockpit-Bildschirmschoner jetzt starten',
  },
  text: {
    en: 'You no longer have to wait for the idle time: "Start screensaver now" starts the cockpit once, here, on the Cockpit page, or with "Start cockpit screensaver" in Ctrl+K. It changes no setting and also works while the screensaver is off. Any key, click or touch ends it.',
    nl: 'Je hoeft niet meer op de wachttijd te wachten: "Schermbeveiliging nu starten" start de cockpit één keer, hier, op de Cockpit-pagina, of met "Cockpit-schermbeveiliging starten" in Ctrl+K. Het verandert geen instelling en werkt ook als de schermbeveiliging uit staat. Elke toets, klik of aanraking beëindigt hem.',
    de: 'Du musst nicht mehr auf die Wartezeit warten: "Bildschirmschoner jetzt starten" startet das Cockpit einmal, hier, auf der Cockpit-Seite oder mit "Cockpit-Bildschirmschoner starten" in Strg+K. Es ändert keine Einstellung und funktioniert auch, wenn der Bildschirmschoner aus ist. Jede Taste, jeder Klick und jede Berührung beendet ihn.',
  },
} satisfies WhatsNewEntry;
