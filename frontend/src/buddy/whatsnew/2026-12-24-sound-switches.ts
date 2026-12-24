import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:notifications',
  anchors: [settingsBlockAnchor('mention-sound')],
  title: {
    en: 'A sound per event',
    nl: 'Een geluid per gebeurtenis',
    de: 'Ein Ton pro Ereignis',
  },
  text: {
    en: 'Sounds per event replaces the single mention and DM sound: each event has its own switch, sound and Test button. Your old choice is kept, and channel messages, battery low and packet tick start off.',
    nl: 'Geluid per gebeurtenis vervangt het ene geluid bij vermeldingen en DM’s: elke gebeurtenis heeft een eigen schakelaar, geluid en de knop Testen. Je oude keuze blijft, en kanaalberichten, batterij bijna leeg en pakkettik staan uit.',
    de: 'Ton pro Ereignis ersetzt den einen Ton für Erwähnungen und DMs: Jedes Ereignis hat einen eigenen Schalter, Ton und den Knopf Testen. Deine bisherige Wahl bleibt, Kanalnachrichten, Batterie schwach und Paket-Tick sind zunächst aus.',
  },
} satisfies WhatsNewEntry;
