import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:appearance',
  anchors: [settingsBlockAnchor('theme')],
  title: {
    en: 'Drag your buddy with a finger',
    nl: 'Sleep je maatje met je vinger',
    de: 'Zieh deinen Assistenten mit dem Finger',
  },
  text: {
    en: 'On a phone or tablet you can now drag the buddy to another spot with a finger or a pen. A tap still opens its menu.',
    nl: 'Op een telefoon of tablet kun je het maatje nu met een vinger of pen naar een andere plek slepen. Een tik opent nog steeds zijn menu.',
    de: 'Auf dem Telefon oder Tablet kannst du den Assistenten jetzt mit dem Finger oder einem Stift verschieben. Ein Antippen öffnet weiterhin sein Menü.',
  },
} satisfies WhatsNewEntry;
