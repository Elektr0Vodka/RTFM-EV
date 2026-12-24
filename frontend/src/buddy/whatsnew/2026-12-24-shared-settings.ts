import { settingsBlockAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: 'settings:appearance',
  anchors: [settingsBlockAnchor('shared-settings')],
  title: {
    en: 'The same look on all your devices',
    nl: 'Hetzelfde uiterlijk op al je apparaten',
    de: 'Dasselbe Aussehen auf allen Geräten',
  },
  text: {
    en: 'Theme, CRT effects, map tint, Winter, sounds and the buddy can now be the same in every browser. This browser keeps what it had until you choose. Here you send its settings to all your devices, or follow the shared ones.',
    nl: 'Thema, CRT-effecten, kaartkleur, winter, geluiden en het maatje kunnen nu in elke browser hetzelfde zijn. Deze browser houdt wat hij had tot je kiest. Hier stuur je zijn instellingen naar al je apparaten, of volg je de gedeelde.',
    de: 'Theme, CRT-Effekte, Kartenfarbe, Winter, Töne und der Assistent können jetzt in jedem Browser gleich sein. Dieser Browser behält, was er hatte, bis du wählst. Hier schickst du seine Einstellungen an alle deine Geräte oder folgst den gemeinsamen.',
  },
} satisfies WhatsNewEntry;
