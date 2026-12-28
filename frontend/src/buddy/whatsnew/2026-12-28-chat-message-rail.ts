import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'channel',
  anchors: [BUDDY_ANCHORS.chatHeader],
  title: {
    en: 'Jump to a day in a chat',
    nl: 'Spring naar een dag in een chat',
    de: 'Im Chat zu einem Tag springen',
  },
  text: {
    en: 'On a computer, a long chat now has ticks on its right edge, one per day. Older days are joined to months. Click one to go to the first message of that day.',
    nl: 'Op een computer heeft een lange chat nu streepjes op de rechterrand, een per dag. Oudere dagen zijn samengevoegd tot maanden. Klik er een aan om naar het eerste bericht van die dag te gaan.',
    de: 'Am Computer hat ein langer Chat jetzt Striche am rechten Rand, einen pro Tag. Ältere Tage sind zu Monaten zusammengefasst. Klicke auf einen, um zur ersten Nachricht dieses Tages zu gehen.',
  },
} satisfies WhatsNewEntry;
