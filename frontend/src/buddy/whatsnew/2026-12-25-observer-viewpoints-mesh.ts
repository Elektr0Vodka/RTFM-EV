import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [toolAnchor('tool-lan-observers'), railGroupAnchor('network'), BUDDY_ANCHORS.menu],
  title: {
    en: 'The mesh as your observers see it',
    nl: 'De mesh zoals je observers die zien',
    de: 'Das Mesh, wie deine Observer es sehen',
  },
  text: {
    en: 'With Viewpoints on, the Node Map, the Contact manager and Link walk can show the nodes and links your LAN observers heard, alone or together with your own radio. It is only for looking: you cannot message, add or export what an observer heard.',
    nl: 'Met Kijkpunten aan kunnen de Nodekaart, het Contactenoverzicht en Link walk de nodes en links tonen die je LAN-observers hoorden, apart of samen met je eigen radio. Het is alleen om te kijken: wat een observer hoorde kun je geen bericht sturen, toevoegen of exporteren.',
    de: 'Mit Blickpunkten können die Knotenkarte, die Kontaktübersicht und Link walk die Nodes und Links zeigen, die deine LAN-Observer gehört haben, allein oder zusammen mit deinem eigenen Funkgerät. Es ist nur zum Ansehen: Was ein Observer gehört hat, kannst du weder anschreiben noch hinzufügen oder exportieren.',
  },
} satisfies WhatsNewEntry;
