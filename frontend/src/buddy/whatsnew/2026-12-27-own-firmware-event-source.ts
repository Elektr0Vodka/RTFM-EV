import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-event-log'), railGroupAnchor('monitor'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Firmware updates of your own radio',
    nl: 'Firmware-updates van je eigen radio',
    de: 'Firmware-Updates deines eigenen Funkgeräts',
  },
  text: {
    en: 'The Event log can note a firmware update of the connected radio by itself, without those of repeaters. Tick Firmware of the connected radio on the Automatic tab, before you flash.',
    nl: 'Het gebeurtenissenlog kan een firmware-update van de verbonden radio zelf noteren, zonder die van repeaters. Vink Firmware van de verbonden radio aan op het tabblad Automatisch, voordat je flasht.',
    de: 'Das Ereignisprotokoll kann ein Firmware-Update des verbundenen Funkgeräts selbst eintragen, ohne die der Repeater. Hake Firmware des verbundenen Funkgeräts auf dem Reiter Automatisch an, bevor du flashst.',
  },
} satisfies WhatsNewEntry;
