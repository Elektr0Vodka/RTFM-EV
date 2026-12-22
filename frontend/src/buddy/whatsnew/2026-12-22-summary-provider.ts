import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:chat',
  anchors: [settingsBlockAnchor('unread-summary')],
  title: {
    en: 'Choose who writes summaries',
    nl: 'Kies wie de samenvattingen schrijft',
    de: 'Wähle, wer Zusammenfassungen schreibt',
  },
  text: {
    en: 'Channel summaries and Translate can now use an OpenAI-compatible API or the Anthropic API besides Ollama. With a hosted provider your messages leave this computer and it may cost money. It stays off until you set it up and switch it on.',
    nl: 'Kanaalsamenvattingen en Vertalen kunnen naast Ollama nu ook een OpenAI-compatibele API of de Anthropic-API gebruiken. Bij een gehoste aanbieder verlaten je berichten deze computer en kan het geld kosten. Het blijft uit tot je het instelt en aanzet.',
    de: 'Kanalzusammenfassungen und Übersetzen können neben Ollama jetzt auch eine OpenAI-kompatible API oder die Anthropic-API nutzen. Bei einem gehosteten Anbieter verlassen deine Nachrichten diesen Computer, und es kann Geld kosten. Es bleibt aus, bis du es einrichtest und einschaltest.',
  },
} satisfies WhatsNewEntry;
