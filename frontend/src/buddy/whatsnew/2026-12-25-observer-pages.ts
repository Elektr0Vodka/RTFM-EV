import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-lan-observers'), railGroupAnchor('network'), BUDDY_ANCHORS.menu],
  needs: ['lanObservers'],
  title: {
    en: 'A page for every observer',
    nl: 'Een pagina per observer',
    de: 'Eine Seite für jeden Observer',
  },
  text: {
    en: 'LAN Observers is now a list, with a day of packets behind each name. Press a name for its own page: what it heard, how well it hears, its noise floor through the day and its settings. Changing or removing an observer is on that page too.',
    nl: 'LAN-observers is nu een lijst, met een dag aan pakketten bij elke naam. Druk op een naam voor een eigen pagina: wat hij hoorde, hoe goed hij hoort, zijn ruisvloer door de dag en zijn instellingen. Een observer wijzigen of verwijderen doe je daar ook.',
    de: 'LAN-Observer ist jetzt eine Liste, mit einem Tag an Paketen bei jedem Namen. Tippe auf einen Namen für seine eigene Seite: was er gehört hat, wie gut er hört, sein Grundrauschen über den Tag und seine Einstellungen. Ändern oder entfernen kannst du ihn dort auch.',
  },
} satisfies WhatsNewEntry;
