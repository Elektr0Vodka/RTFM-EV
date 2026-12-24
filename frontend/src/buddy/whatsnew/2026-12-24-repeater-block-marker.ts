import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:protection',
  anchors: [settingsBlockAnchor('spam-guard')],
  title: {
    en: 'Repeater blocks and your chat',
    nl: 'Repeaterblokkades en je chat',
    de: 'Repeatersperren und dein Chat',
  },
  text: {
    en: 'If you use Spam Guard: a repeater block stops your repeater from passing messages on, but they still appear in your chat. A new switch on the Blocking by source repeater tab marks them as spam, so Hide spam hides them. It is off by default, and genuine messages can be marked too.',
    nl: 'Als je Spam Guard gebruikt: een repeaterblokkade zorgt dat je repeater berichten niet doorstuurt, maar in je chat verschijnen ze nog. Een nieuwe schakelaar op het tabblad Blokkeren op bronrepeater markeert ze als spam, zodat Spam verbergen ze verbergt. Hij staat standaard uit, en ook echte berichten kunnen gemarkeerd worden.',
    de: 'Wenn du Spam Guard nutzt: Eine Repeatersperre verhindert, dass dein Repeater Nachrichten weiterleitet, im Chat erscheinen sie aber weiterhin. Ein neuer Schalter im Tab Sperren nach Quellrepeater markiert sie als Spam, sodass Spam ausblenden sie ausblendet. Er ist standardmäßig aus, und auch echte Nachrichten können markiert werden.',
  },
} satisfies WhatsNewEntry;
