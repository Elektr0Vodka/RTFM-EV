import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:map',
  anchors: [settingsBlockAnchor('keyless-trackers')],
  title: {
    en: 'Trackers sent without a key',
    nl: 'Trackers zonder sleutel',
    de: 'Tracker ohne Schlüssel',
  },
  text: {
    en: 'The older MeshCoreNG Location packets carry no key, so nothing says who sent one. They are now left off the map until you switch them on here, and they no longer go to the TAK Stream. Trackers on the MeshCoreNG tracker channel and ATAK users work as before.',
    nl: 'De oudere Location-pakketten van MeshCoreNG hebben geen sleutel, dus niets zegt wie er een heeft verzonden. Ze komen nu niet meer op de kaart tot je ze hier aanzet, en ze gaan niet meer naar de TAK Stream. Trackers op het MeshCoreNG-trackerkanaal en ATAK-gebruikers werken als voorheen.',
    de: 'Die älteren Location-Pakete von MeshCoreNG tragen keinen Schlüssel, also sagt nichts, wer eines gesendet hat. Sie erscheinen jetzt nicht mehr auf der Karte, bis du sie hier einschaltest, und sie gehen nicht mehr an den TAK Stream. Tracker auf dem MeshCoreNG-Trackerkanal und ATAK-Nutzer funktionieren wie bisher.',
  },
} satisfies WhatsNewEntry;
