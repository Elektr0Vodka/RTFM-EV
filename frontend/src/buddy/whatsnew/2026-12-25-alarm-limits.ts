import { BUDDY_ANCHORS } from '../buddyAnchors';
import type { WhatsNewEntry } from './index';

export default {
  page: null,
  anchors: [BUDDY_ANCHORS.menu],
  title: {
    en: 'Alarms that were kept silent',
    nl: 'Alarmen die stil zijn gehouden',
    de: 'Alarme, die still blieben',
  },
  text: {
    en: 'At most 20 distress alarms in an hour sound and push. The red banner now lists the ones it kept without siren, and one push tells you when that starts. Acknowledge lifts that hourly limit at once. A direct message from a favorite, or from somebody you wrote to, is never held by the hourly limit. Somebody you wrote to before this update counts when a message to them was confirmed, or once you write again.',
    nl: 'Hooguit 20 noodalarmen per uur klinken en geven een push. De rode balk toont nu de alarmen die zonder sirene zijn bewaard, en één push meldt wanneer dat begint. Bevestigen heft die uurlimiet meteen op. Een direct bericht van een favoriet, of van iemand aan wie je zelf schreef, wordt nooit door de uurlimiet tegengehouden. Iemand aan wie je voor deze update schreef telt als een bericht aan hen is bevestigd, of zodra je opnieuw schrijft.',
    de: 'Höchstens 20 Notalarme pro Stunde ertönen und senden einen Push. Der rote Balken listet jetzt die Alarme, die er ohne Sirene behalten hat, und ein Push sagt dir, wann das beginnt. Bestätigen hebt dieses Stundenlimit sofort auf. Eine Direktnachricht von einem Favoriten oder von jemandem, dem du geschrieben hast, hält das Stundenlimit nie zurück. Jemand, dem du vor diesem Update geschrieben hast, zählt, wenn eine Nachricht an ihn bestätigt wurde, oder sobald du wieder schreibst.',
  },
} satisfies WhatsNewEntry;
