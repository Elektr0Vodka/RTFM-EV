import type { SettingsSection } from '../components/settings/settingsConstants';
import type { Locale } from '../i18n';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_SENSOR,
  type Contact,
} from '../types';
import { isMeshcomodCommandContact } from '../utils/meshcomodContact';
import { BUDDY_ANCHORS, railGroupAnchor, toolAnchor } from './buddyAnchors';
import { whatsNewStops } from './whatsnew';

/**
 * The tours the buddy can give: the walkthrough of the app, two add-on tours
 * for what a MeshCore 1.18 companion and the meshcomod firmware add, and the
 * visible changes after an update.
 */
export type BuddyTourId = 'main' | 'mc118' | 'meshcomod' | 'whatsnew';

/** In the order their first-run cards are offered. */
export const BUDDY_TOUR_IDS: readonly BuddyTourId[] = ['main', 'mc118', 'meshcomod', 'whatsnew'];

/**
 * What a stop opens before it points. Nothing here types, clicks or sends.
 * `contact`, `contact-info`, `sensor`, `repeater` and `meshcomod-contact` open
 * the contacts picked by `pickBuddyTourContacts`; `settings:<section>` opens
 * that section of Settings.
 */
export type BuddyTourPage =
  | 'channel'
  | 'map'
  | 'node'
  | 'settings'
  | 'radio-settings'
  | 'manual'
  | 'contact'
  | 'contact-info'
  | 'sensor'
  | 'repeater'
  | 'meshcomod-contact'
  | `settings:${SettingsSection}`;

/** What a stop needs to be part of a run; see `BuddyTourContext`. */
export type BuddyTourNeed =
  | 'channel'
  | 'cli'
  | 'cad'
  | 'filter'
  | 'contact'
  | 'sensor'
  | 'repeater'
  | 'meshcomodContact'
  | 'apprise'
  | 'lanObservers';

export interface BuddyTourStep {
  /** Also the middle part of its i18n keys: `buddy_tour_<id>_title` / `_text`. Unique over all tours. */
  id: string;
  /** Page opened when the stop is reached; null leaves the page as it is. */
  page: BuddyTourPage | null;
  /**
   * Elements to point at (see buddyAnchors), most wanted first: the first one
   * on screen wins, which is how one stop serves every layout. None on screen
   * (or an empty list): the buddy stays home and only the text shows.
   */
  anchors: string[];
  /**
   * Another text while the stop points at one of these anchors: the value is
   * the middle part of its key, `buddy_tour_<id>_<value>_text`.
   */
  textVariants?: Readonly<Record<string, string>>;
  /** Left out of the run when one of these is missing. */
  needs?: BuddyTourNeed[];
  /** A what's-new stop brings its own words instead of i18n keys. */
  title?: Readonly<Record<Locale, string>>;
  text?: Readonly<Record<Locale, string>>;
}

/** What this browser knows about the radio and the contacts, for leaving stops out. */
export interface BuddyTourContext {
  hasChannel: boolean;
  /** Companion command line (firmware 1.18+, meshcomod from v1.18.0.1). */
  cli: boolean;
  /** meshcomod CAD toggle reported as supported. */
  cad: boolean;
  /** meshcomod companion receive filter answered. */
  filter: boolean;
  /** A companion contact to open for the remote command line stops. */
  contactKey: string | null;
  sensorKey: string | null;
  /** A repeater to open (its login form; nothing is sent). */
  repeaterKey: string | null;
  /** meshcomod's built-in command contact. */
  meshcomodContactKey: string | null;
  /** An Apprise integration is running. */
  apprise: boolean;
  /** "Read observers" is on. */
  lanObservers: boolean;
}

export const NO_BUDDY_TOUR_CONTEXT: BuddyTourContext = {
  hasChannel: false,
  cli: false,
  cad: false,
  filter: false,
  contactKey: null,
  sensorKey: null,
  repeaterKey: null,
  meshcomodContactKey: null,
  apprise: false,
  lanObservers: false,
};

/**
 * The guided walkthrough, in order. A new stop needs a row here and its two
 * strings in every locale (`buddyTour.test.ts` checks both).
 */
export const BUDDY_TOUR_STEPS: readonly BuddyTourStep[] = [
  { id: 'welcome', page: null, anchors: [] },
  { id: 'radio', page: null, anchors: [BUDDY_ANCHORS.radio] },
  {
    id: 'sidebar',
    page: null,
    anchors: [BUDDY_ANCHORS.sidebarHead, BUDDY_ANCHORS.sidebarExpand, BUDDY_ANCHORS.menu],
    textVariants: { [BUDDY_ANCHORS.sidebarExpand]: 'rail' },
  },
  {
    id: 'conversations',
    page: null,
    anchors: [
      BUDDY_ANCHORS.chatList,
      // The column is parked on a tool page ("only with chats").
      BUDDY_ANCHORS.chatsEntry,
      BUDDY_ANCHORS.sidebarList,
      BUDDY_ANCHORS.sidebarExpand,
      BUDDY_ANCHORS.chats,
      BUDDY_ANCHORS.menu,
    ],
    textVariants: {
      [BUDDY_ANCHORS.sidebarExpand]: 'rail',
      [BUDDY_ANCHORS.chats]: 'phone',
      [BUDDY_ANCHORS.chatList]: 'column',
      [BUDDY_ANCHORS.chatsEntry]: 'chats',
    },
  },
  { id: 'chat', page: 'channel', anchors: [BUDDY_ANCHORS.composer], needs: ['channel'] },
  { id: 'chat_header', page: 'channel', anchors: [BUDDY_ANCHORS.chatHeader], needs: ['channel'] },
  { id: 'map', page: 'map', anchors: [BUDDY_ANCHORS.mapControls, BUDDY_ANCHORS.menu] },
  {
    id: 'tools',
    page: null,
    anchors: [BUDDY_ANCHORS.railGroups, BUDDY_ANCHORS.sidebarTools, BUDDY_ANCHORS.menu],
    textVariants: { [BUDDY_ANCHORS.railGroups]: 'groups' },
  },
  {
    id: 'my_node',
    page: 'node',
    // The row is gone while Tools or its group is folded (Tools starts folded)
    // or when the user hid it: the Tools section stands in. In the collapsed
    // sidebar it is behind its group's icon.
    anchors: [
      toolAnchor('tool-my-node'),
      railGroupAnchor('my-node'),
      BUDDY_ANCHORS.sidebarTools,
      BUDDY_ANCHORS.menu,
    ],
    textVariants: { [railGroupAnchor('my-node')]: 'group' },
  },
  {
    id: 'settings',
    page: 'settings',
    anchors: [BUDDY_ANCHORS.settingsNav, BUDDY_ANCHORS.update, BUDDY_ANCHORS.menu],
  },
  { id: 'appearance', page: null, anchors: [BUDDY_ANCHORS.theme, BUDDY_ANCHORS.menu] },
  {
    id: 'guide',
    page: 'manual',
    anchors: [
      toolAnchor('tool-manual'),
      railGroupAnchor('manual'),
      BUDDY_ANCHORS.sidebarTools,
      BUDDY_ANCHORS.menu,
    ],
    textVariants: { [railGroupAnchor('manual')]: 'group' },
  },
];

/** What a MeshCore 1.18 companion adds. Offered only with a command line on the radio. */
export const MC118_TOUR_STEPS: readonly BuddyTourStep[] = [
  { id: 'mc118_welcome', page: null, anchors: [] },
  { id: 'mc118_cli', page: 'radio-settings', anchors: [BUDDY_ANCHORS.cliRadio], needs: ['cli'] },
  { id: 'mc118_node_cli', page: 'node', anchors: [BUDDY_ANCHORS.cliRadio], needs: ['cli'] },
  {
    id: 'mc118_dm_cli',
    page: 'contact',
    anchors: [BUDDY_ANCHORS.chatCli, BUDDY_ANCHORS.chatHeader],
    needs: ['cli', 'contact'],
  },
  {
    id: 'mc118_remote_cli',
    page: 'contact-info',
    anchors: [BUDDY_ANCHORS.remoteCli],
    needs: ['cli', 'contact'],
  },
  {
    id: 'mc118_sensor',
    page: 'sensor',
    anchors: [BUDDY_ANCHORS.sensorPanel, BUDDY_ANCHORS.chatHeader],
    needs: ['sensor'],
  },
  { id: 'mc118_done', page: null, anchors: [] },
];

/** What the meshcomod (DMC-EV) companion firmware adds. Offered only on a meshcomod radio. */
export const MESHCOMOD_TOUR_STEPS: readonly BuddyTourStep[] = [
  { id: 'mcm_welcome', page: null, anchors: [] },
  { id: 'mcm_panel', page: 'radio-settings', anchors: [BUDDY_ANCHORS.meshcomod] },
  {
    id: 'mcm_cad',
    page: 'channel',
    // On a phone the CAD button is in the header's overflow menu.
    anchors: [BUDDY_ANCHORS.chatCad, BUDDY_ANCHORS.chatHeader],
    needs: ['channel', 'cad'],
  },
  {
    id: 'mcm_contact',
    page: 'meshcomod-contact',
    anchors: [BUDDY_ANCHORS.chatHeader],
    needs: ['meshcomodContact'],
  },
  { id: 'mcm_cli', page: 'radio-settings', anchors: [BUDDY_ANCHORS.cliRadio], needs: ['cli'] },
  { id: 'mcm_filter', page: 'radio-settings', anchors: [BUDDY_ANCHORS.cfilter], needs: ['filter'] },
  {
    id: 'mcm_filter_counters',
    page: 'radio-settings',
    anchors: [BUDDY_ANCHORS.cfilterCounters, BUDDY_ANCHORS.cfilter],
    needs: ['filter'],
  },
  {
    id: 'mcm_filter_backup',
    page: 'radio-settings',
    anchors: [BUDDY_ANCHORS.cfilterBackup, BUDDY_ANCHORS.cfilter],
    needs: ['filter'],
  },
  { id: 'mcm_done', page: null, anchors: [] },
];

/** The tours with a fixed table; the what's-new stops are one file each (`whatsnew/`). */
export const BUDDY_TOURS: Readonly<
  Record<Exclude<BuddyTourId, 'whatsnew'>, readonly BuddyTourStep[]>
> = {
  main: BUDDY_TOUR_STEPS,
  mc118: MC118_TOUR_STEPS,
  meshcomod: MESHCOMOD_TOUR_STEPS,
};

/** Every stop `tour` can have, in order. */
export function buddyTourTable(tour: BuddyTourId): readonly BuddyTourStep[] {
  return tour === 'whatsnew' ? whatsNewStops() : BUDDY_TOURS[tour];
}

/** The tour a stop belongs to (stop ids are unique over all tours). */
export function buddyTourOfStep(stepId: string | null): BuddyTourId {
  for (const tour of BUDDY_TOUR_IDS) {
    if (buddyTourTable(tour).some((step) => step.id === stepId)) return tour;
  }
  return 'main';
}

function hasNeed(need: BuddyTourNeed, context: BuddyTourContext): boolean {
  switch (need) {
    case 'channel':
      return context.hasChannel;
    case 'cli':
      return context.cli;
    case 'cad':
      return context.cad;
    case 'filter':
      return context.filter;
    case 'contact':
      return context.contactKey !== null;
    case 'sensor':
      return context.sensorKey !== null;
    case 'repeater':
      return context.repeaterKey !== null;
    case 'meshcomodContact':
      return context.meshcomodContactKey !== null;
    case 'apprise':
      return context.apprise;
    case 'lanObservers':
      return context.lanObservers;
  }
}

/** Whether nothing this stop needs is missing. */
export function canShowBuddyTourStep(step: BuddyTourStep, context: BuddyTourContext): boolean {
  return (step.needs ?? []).every((need) => hasNeed(need, context));
}

/** The stops of a run of `tour`: a stop is left out when something it needs is missing. */
export function buddyTourStepsFor(tour: BuddyTourId, context: BuddyTourContext): BuddyTourStep[] {
  return buddyTourTable(tour).filter((step) => canShowBuddyTourStep(step, context));
}

/** The stops of a run of the walkthrough: the chat stops need a channel to open. */
export function buddyTourSteps(hasChannel: boolean): BuddyTourStep[] {
  return BUDDY_TOUR_STEPS.filter((step) => hasChannel || !(step.needs ?? []).includes('channel'));
}

export function buddyTourTitleKey(step: BuddyTourStep): string {
  return `buddy_tour_${step.id}_title`;
}

/** The stop's text key; `anchor` is what it points at, when it has a text of its own. */
export function buddyTourTextKey(step: BuddyTourStep, anchor: string | null = null): string {
  const variant = anchor ? step.textVariants?.[anchor] : undefined;
  return variant ? `buddy_tour_${step.id}_${variant}_text` : `buddy_tour_${step.id}_text`;
}

function heardAt(contact: Contact): number {
  return contact.last_seen ?? contact.last_advert ?? 0;
}

function mostRecent(contacts: Contact[]): string | null {
  let best: Contact | null = null;
  for (const contact of contacts) {
    if (!best || heardAt(contact) > heardAt(best)) best = contact;
  }
  return best?.public_key ?? null;
}

/**
 * The contacts the tours open: the most recently heard companion with a full
 * key (never meshcomod's command contact, which runs on the radio itself), the
 * most recently heard sensor and repeater, and meshcomod's command contact.
 */
export function pickBuddyTourContacts(
  contacts: Contact[]
): Pick<BuddyTourContext, 'contactKey' | 'sensorKey' | 'repeaterKey' | 'meshcomodContactKey'> {
  // Prefix-only contacts (shorter key) hide the Remote CLI switch and the console.
  const full = contacts.filter((contact) => contact.public_key.length === 64);
  const meshcomod = full.find((contact) => isMeshcomodCommandContact(contact.public_key));
  return {
    contactKey: mostRecent(
      full.filter(
        (contact) =>
          contact.type === CONTACT_TYPE_CLIENT && !isMeshcomodCommandContact(contact.public_key)
      )
    ),
    sensorKey: mostRecent(full.filter((contact) => contact.type === CONTACT_TYPE_SENSOR)),
    repeaterKey: mostRecent(full.filter((contact) => contact.type === CONTACT_TYPE_REPEATER)),
    meshcomodContactKey: meshcomod?.public_key ?? null,
  };
}
