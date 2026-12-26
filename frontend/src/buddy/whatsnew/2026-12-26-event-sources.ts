import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-event-log'), railGroupAnchor('monitor'), BUDDY_ANCHORS.menu],
  title: {
    en: 'Event log: automatic events',
    nl: 'Gebeurtenissen: automatisch',
    de: 'Ereignisse: automatisch',
  },
  text: {
    en: 'The Event log can now add events itself, such as a firmware change or a spam wave. Every source is off until you turn it on, on the Automatic tab.',
    nl: 'Het gebeurtenissenlog kan nu zelf gebeurtenissen toevoegen, zoals een firmwarewijziging of een spamgolf. Elke bron staat uit tot je hem aanzet, op het tabblad Automatisch.',
    de: 'Das Ereignisprotokoll kann jetzt selbst Ereignisse ergänzen, etwa eine Firmware-Änderung oder eine Spamwelle. Jede Quelle ist aus, bis du sie auf dem Reiter Automatisch einschaltest.',
  },
} satisfies WhatsNewEntry;
