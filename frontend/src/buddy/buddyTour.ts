import { useSyncExternalStore } from 'react';
import { BUDDY_TOUR_KEY, WHATS_NEW_FRESH, WHATS_NEW_SEEN_KEY } from './buddyTourBoot';
import {
  BUDDY_TOUR_IDS,
  buddyTourOfStep,
  buddyTourTable,
  canShowBuddyTourStep,
  NO_BUDDY_TOUR_CONTEXT,
  type BuddyTourContext,
  type BuddyTourId,
  type BuddyTourStep,
} from './buddyTourSteps';
import { capWhatsNew, unseenWhatsNew, whatsNewStops, type WhatsNewRun } from './whatsnew';

/**
 * State of the buddy's tours (per browser, like the other buddy prefs): the
 * guided walkthrough (`main`), the add-on tours (`mc118`, `meshcomod`) and
 * the changes after an update (`whatsnew`, see "What's new" below). Each tour has its own stored state; one runs at a time.
 *
 * - `offer`: its card has not been answered yet. The walkthrough is offered on
 *   a fresh install, an add-on tour the first time this browser sees a radio
 *   that has what it shows, what's new when there are stops it has not had.
 * - `running`: on screen. Kept in memory only, so a reload during a tour comes
 *   back `paused` at the same stop instead of moving the page around unasked.
 * - `paused`: stopped at `stepId`; the guide and the buddy menu resume it.
 * - `idle`: never started, ended, declined, or (walkthrough) an existing user.
 */
export type BuddyTourPhase = 'idle' | 'offer' | 'running' | 'paused';

export interface BuddyTourState {
  phase: BuddyTourPhase;
  /** The stop the tour is at (running or paused), else null. */
  stepId: string | null;
}

/** The radio features the add-on tours are about, as seen so far on this page load. */
export interface BuddyTourFeatures {
  /** Companion command line (firmware 1.18+): the MeshCore 1.18 tour. */
  cli: boolean;
  /** meshcomod firmware: the meshcomod tour. */
  meshcomod: boolean;
  /** meshcomod companion receive filter. */
  filter: boolean;
  /** meshcomod CAD toggle. */
  cad: boolean;
}

type StoredStatus = 'offer' | 'paused' | 'done' | 'declined' | 'existing';

interface Stored {
  status: StoredStatus;
  step?: string;
  /** What's new only: the stops of the paused run and the older ones left out of it. */
  run?: string[];
  more?: string[];
}

const STATUSES: readonly StoredStatus[] = ['offer', 'paused', 'done', 'declined', 'existing'];

const NO_FEATURES: BuddyTourFeatures = { cli: false, meshcomod: false, filter: false, cad: false };

/** The walkthrough keeps the key it always had; the add-on tours get their own. */
export function buddyTourStorageKey(tour: BuddyTourId): string {
  return tour === 'main' ? BUDDY_TOUR_KEY : `${BUDDY_TOUR_KEY}-${tour}`;
}

function firstStep(tour: BuddyTourId): string {
  return tour === 'whatsnew' ? (whatsNewRun?.steps[0]?.id ?? '') : buddyTourTable(tour)[0].id;
}

let running: BuddyTourId | null = null;
// A card was answered with "Not now" or "Don't ask again": no more cards on
// this page load, so one answer is not followed straight away by the next card.
let cardsDone = false;
// The card on screen. Another tour never takes its place on this page load.
let cardTour: BuddyTourId | null = null;
const offerSnoozed = new Set<BuddyTourId>();
// Only ever switched on during a page load: a radio that reconnects does not
// take a tour or its stops away halfway.
let features: BuddyTourFeatures = NO_FEATURES;
// Null until the app's data is in: a card shown before that would leave stops
// out that can be shown a moment later.
let context: BuddyTourContext | null = null;
let states: Partial<Record<BuddyTourId, BuddyTourState>> = {};
let offerCache: { value: BuddyTourId | null } | null = null;
const listeners = new Set<() => void>();

function load(tour: BuddyTourId): Stored | null {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(buddyTourStorageKey(tour)) ?? 'null'
    ) as Partial<Stored>;
    if (!parsed || !STATUSES.includes(parsed.status as StoredStatus)) return null;
    const table = buddyTourTable(tour);
    const known = (id: unknown) => table.some((step) => step.id === id);
    const stored: Stored = {
      status: parsed.status as StoredStatus,
      step: known(parsed.step) ? parsed.step : undefined,
    };
    if (tour !== 'whatsnew') return stored;
    const run = Array.isArray(parsed.run) ? parsed.run.filter(known) : [];
    // Nothing of the paused run is in this build any more: nothing to resume.
    if (stored.status === 'paused' && run.length === 0) return { status: 'done' };
    return { ...stored, run, more: Array.isArray(parsed.more) ? parsed.more.filter(known) : [] };
  } catch {
    return null;
  }
}

function save(tour: BuddyTourId, stored: Stored): void {
  try {
    localStorage.setItem(buddyTourStorageKey(tour), JSON.stringify(stored));
  } catch {
    // localStorage may be unavailable; the tour then lives for this page only.
  }
}

// The stop of a tour without working storage.
const memoryStep: Partial<Record<BuddyTourId, string>> = {};

function compute(tour: BuddyTourId): BuddyTourState {
  const stored = load(tour);
  if (running === tour) {
    return { phase: 'running', stepId: stored?.step ?? memoryStep[tour] ?? firstStep(tour) };
  }
  // An update after a paused run brings the card back, so this comes first.
  if (tour === 'whatsnew' && !offerSnoozed.has(tour) && isWhatsNewWaiting(stored))
    return { phase: 'offer', stepId: null };
  if (stored?.status === 'paused')
    return { phase: 'paused', stepId: stored.step ?? stored.run?.[0] ?? firstStep(tour) };
  if (stored?.status === 'offer' && !offerSnoozed.has(tour))
    return { phase: 'offer', stepId: null };
  return { phase: 'idle', stepId: null };
}

function changed(): void {
  states = {};
  offerCache = null;
  for (const listener of [...listeners]) listener();
}

/** The state of one tour (the walkthrough when none is named). */
export function getBuddyTourState(tour: BuddyTourId = 'main'): BuddyTourState {
  states[tour] ??= compute(tour);
  return states[tour];
}

export function subscribeBuddyTour(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBuddyTour(tour: BuddyTourId = 'main'): BuddyTourState {
  const get = () => getBuddyTourState(tour);
  return useSyncExternalStore(subscribeBuddyTour, get, get);
}

/** The tour on screen, or null. */
export function getRunningBuddyTour(): BuddyTourId | null {
  return running;
}

export function useRunningBuddyTour(): BuddyTourId | null {
  return useSyncExternalStore(subscribeBuddyTour, getRunningBuddyTour, getRunningBuddyTour);
}

export function isBuddyTourRunning(): boolean {
  return running !== null;
}

export function getBuddyTourFeatures(): BuddyTourFeatures {
  return features;
}

export function useBuddyTourFeatures(): BuddyTourFeatures {
  return useSyncExternalStore(subscribeBuddyTour, getBuddyTourFeatures, getBuddyTourFeatures);
}

/** Whether `tour` can be given with the radio seen on this page load. */
export function isBuddyTourAvailable(
  tour: BuddyTourId,
  seen: BuddyTourFeatures = features
): boolean {
  if (tour === 'mc118') return seen.cli;
  if (tour === 'meshcomod') return seen.meshcomod;
  if (tour === 'whatsnew') return showableWhatsNew().length > 0;
  return true;
}

/**
 * The tour whose card to show, or null: the first one in `BUDDY_TOUR_IDS`
 * that is waiting for an answer and can be given. Never while a tour runs, and
 * once a card has been on screen no other one follows on this page load.
 */
export function getBuddyTourOffer(): BuddyTourId | null {
  if (!offerCache) {
    let value: BuddyTourId | null = null;
    if (running === null && !cardsDone) {
      value =
        BUDDY_TOUR_IDS.find(
          (tour) =>
            (cardTour === null || cardTour === tour) &&
            isBuddyTourAvailable(tour) &&
            getBuddyTourState(tour).phase === 'offer'
        ) ?? null;
      cardTour ??= value;
    }
    offerCache = { value };
  }
  return offerCache.value;
}

export function useBuddyTourOffer(): BuddyTourId | null {
  return useSyncExternalStore(subscribeBuddyTour, getBuddyTourOffer, getBuddyTourOffer);
}

/**
 * Called with what the connected radio reports. A feature seen once stays
 * for this page load. The first time this browser sees a radio with what an
 * add-on tour shows, that tour is offered once (also to existing users).
 */
export function noteBuddyTourRadio(seen: BuddyTourFeatures): void {
  const next: BuddyTourFeatures = {
    cli: features.cli || seen.cli,
    meshcomod: features.meshcomod || seen.meshcomod,
    filter: features.filter || seen.filter,
    cad: features.cad || seen.cad,
  };
  let dirty =
    next.cli !== features.cli ||
    next.meshcomod !== features.meshcomod ||
    next.filter !== features.filter ||
    next.cad !== features.cad;
  if (dirty) features = next;
  for (const tour of ['mc118', 'meshcomod'] as const) {
    if (isBuddyTourAvailable(tour, next) && load(tour) === null) {
      save(tour, { status: 'offer' });
      dirty = true;
    }
  }
  if (dirty) changed();
}

function goTo(tour: BuddyTourId, stepId: string): void {
  memoryStep[tour] = stepId;
  const stored: Stored = { status: 'paused', step: stepId };
  if (tour === 'whatsnew' && whatsNewRun) {
    stored.run = whatsNewRun.steps.map((step) => step.id);
    stored.more = whatsNewRun.more;
  }
  save(tour, stored);
}

/**
 * Start `tour` at its first stop (also the way to start over). Another running
 * tour is paused. `fromCard`: the answer to its card, which is the only one of
 * this page load. What's new then has the stops this browser has not had, and
 * otherwise the newest ones; without any it does not start.
 */
export function startBuddyTour(tour: BuddyTourId = 'main', fromCard = false): void {
  if (fromCard) cardsDone = true;
  if (tour === 'whatsnew') {
    whatsNewRun = chooseWhatsNewRun(fromCard);
    if (!whatsNewRun) {
      changed();
      return;
    }
  }
  running = tour;
  goTo(tour, firstStep(tour));
  changed();
}

/** Carry on at the stop a paused tour was left at. */
export function resumeBuddyTour(tour: BuddyTourId = 'main'): void {
  if (tour === 'whatsnew') {
    resumeWhatsNew();
    return;
  }
  const stored = load(tour);
  running = tour;
  goTo(tour, stored?.status === 'paused' && stored.step ? stored.step : firstStep(tour));
  changed();
}

export function pauseBuddyTour(): void {
  if (running === null) return;
  running = null;
  changed();
}

export function endBuddyTour(): void {
  if (running === null) return;
  if (running === 'whatsnew' && whatsNewRun) {
    markWhatsNewSeen([...whatsNewRun.steps.map((step) => step.id), ...whatsNewRun.more]);
  }
  save(running, { status: 'done' });
  running = null;
  changed();
}

/**
 * Move `delta` stops along `steps` (the stops of this run of the running
 * tour). Stepping past the last stop ends the tour; stepping back from the
 * first does nothing. A stop that is not part of this run counts as the one
 * before it.
 */
export function moveBuddyTour(steps: readonly BuddyTourStep[], delta: 1 | -1): void {
  if (running === null || steps.length === 0) return;
  const tour = running;
  const index = buddyTourStepIndex(steps, getBuddyTourState(tour).stepId);
  const next = index + delta;
  // Passed stops are seen, also when the rest of the run never comes.
  if (tour === 'whatsnew' && delta === 1) markWhatsNewSeen([steps[index].id]);
  if (next >= steps.length) {
    endBuddyTour();
    return;
  }
  if (next < 0) return;
  goTo(tour, steps[next].id);
  changed();
}

/** Where `stepId` sits in `steps`; a stop left out of this run maps to the one before it. */
export function buddyTourStepIndex(steps: readonly BuddyTourStep[], stepId: string | null): number {
  const exact = steps.findIndex((step) => step.id === stepId);
  if (exact >= 0) return exact;
  const all = buddyTourTable(buddyTourOfStep(stepId));
  const position = all.findIndex((step) => step.id === stepId);
  for (let i = position - 1; i >= 0; i -= 1) {
    const index = steps.findIndex((step) => step.id === all[i].id);
    if (index >= 0) return index;
  }
  return 0;
}

/** A card's "Not now": gone for this page load, back on the next. */
export function snoozeBuddyTourOffer(tour: BuddyTourId = 'main'): void {
  offerSnoozed.add(tour);
  cardsDone = true;
  changed();
}

/** A card's "Don't ask again"; for what's new "Skip this update": only a later update asks again. */
export function declineBuddyTourOffer(tour: BuddyTourId = 'main'): void {
  if (tour === 'whatsnew') markWhatsNewSeen(waitingWhatsNew().map((step) => step.id));
  save(tour, { status: 'declined' });
  cardsDone = true;
  changed();
}

// ── What's new ──
//
// The stops are one file per visible change (`whatsnew/`). This browser keeps
// the ids it has had; every other stop is new to it. No version is compared.

const WHATS_NEW_OFF_KEY = 'rtfm-buddy-whatsnew-off';

/** The run on screen or paused on this page load. Fixed when it starts. */
let whatsNewRun: WhatsNewRun | null = null;
// Seen on this page load, for when writing to localStorage fails.
const seenHere = new Set<string>();

/**
 * The ids of the stops this browser has had, or null when it cannot remember
 * them (localStorage unavailable): it is then never asked, or it would be asked
 * on every load.
 */
function seenWhatsNew(): Set<string> | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(WHATS_NEW_SEEN_KEY);
  } catch {
    return null;
  }
  if (raw === WHATS_NEW_FRESH) return new Set(whatsNewStops().map((step) => step.id));
  const seen = new Set(seenHere);
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    if (Array.isArray(parsed)) {
      for (const id of parsed) if (typeof id === 'string') seen.add(id);
    }
  } catch {
    // Malformed: nothing seen yet; the next write repairs it.
  }
  return seen;
}

/** Adds to what is stored now, which another tab may have added to. */
function markWhatsNewSeen(ids: readonly string[]): void {
  for (const id of ids) seenHere.add(id);
  const seen = seenWhatsNew();
  if (!seen) return;
  const known = whatsNewStops()
    .map((step) => step.id)
    .filter((id) => seen.has(id));
  try {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, JSON.stringify(known));
  } catch {
    // Kept for this page load only.
  }
}

/** The stops that can be shown with the radio, chats and integrations of this setup. */
function showableWhatsNew(): BuddyTourStep[] {
  const shown = context ?? NO_BUDDY_TOUR_CONTEXT;
  return whatsNewStops().filter((step) => canShowBuddyTourStep(step, shown));
}

/** Of those, the ones this browser has not had. */
function waitingWhatsNew(): BuddyTourStep[] {
  const seen = seenWhatsNew();
  return seen ? unseenWhatsNew(showableWhatsNew(), seen) : [];
}

/** Whether there is anything the paused run (if any) does not already cover. */
function hasNewsFor(stored: Stored | null): boolean {
  const covered =
    stored?.status === 'paused' ? [...(stored.run ?? []), ...(stored.more ?? [])] : [];
  return waitingWhatsNew().some((step) => !covered.includes(step.id));
}

function isWhatsNewWaiting(stored: Stored | null): boolean {
  return context !== null && isWhatsNewOfferOn() && hasNewsFor(stored);
}

/** The stops of a new run: the unseen ones for the card, else the newest ones. */
function chooseWhatsNewRun(unseenOnly: boolean): WhatsNewRun | null {
  const waiting = waitingWhatsNew();
  if (unseenOnly && waiting.length > 0) return capWhatsNew(waiting);
  const showable = showableWhatsNew();
  if (showable.length === 0) return null;
  const { steps } = capWhatsNew(showable);
  const more = waiting.filter((step) => !steps.includes(step)).map((step) => step.id);
  return { steps, more };
}

/** Carry on with the paused run, or after an update with everything not passed yet. */
function resumeWhatsNew(): void {
  const stored = load('whatsnew');
  const ids = stored?.status === 'paused' ? (stored.run ?? []) : [];
  const steps = showableWhatsNew().filter((step) => ids.includes(step.id));
  if (steps.length === 0 || hasNewsFor(stored)) {
    startBuddyTour('whatsnew', steps.length > 0);
    return;
  }
  whatsNewRun = { steps, more: stored?.more ?? [] };
  // The stop it was at, or the first one after it that can still be shown.
  const rest = ids.slice(Math.max(0, ids.indexOf(stored?.step ?? '')));
  const at = steps.find((step) => rest.includes(step.id)) ?? steps[steps.length - 1];
  running = 'whatsnew';
  goTo('whatsnew', at.id);
  changed();
}

/** How many changes the card is about. */
export function getWhatsNewCount(): number {
  return waitingWhatsNew().length;
}

export function useWhatsNewCount(): number {
  return useSyncExternalStore(subscribeBuddyTour, getWhatsNewCount, getWhatsNewCount);
}

export function getWhatsNewRun(): WhatsNewRun | null {
  return whatsNewRun;
}

export function useWhatsNewRun(): WhatsNewRun | null {
  return useSyncExternalStore(subscribeBuddyTour, getWhatsNewRun, getWhatsNewRun);
}

/** The setting "Offer a tour after an update" (on unless switched off). */
export function isWhatsNewOfferOn(): boolean {
  try {
    return localStorage.getItem(WHATS_NEW_OFF_KEY) !== '1';
  } catch {
    return true;
  }
}

export function setWhatsNewOfferOn(on: boolean): void {
  try {
    if (on) localStorage.removeItem(WHATS_NEW_OFF_KEY);
    else localStorage.setItem(WHATS_NEW_OFF_KEY, '1');
  } catch {
    // localStorage may be unavailable
  }
  changed();
}

export function useWhatsNewOfferOn(): boolean {
  return useSyncExternalStore(subscribeBuddyTour, isWhatsNewOfferOn, isWhatsNewOfferOn);
}

/** Called once the app's data is in, with what there is to show; decides which what's-new stops can be offered. */
export function noteBuddyTourContext(next: BuddyTourContext): void {
  const first = context === null;
  const before = showableWhatsNew();
  context = next;
  const after = showableWhatsNew();
  if (first || after.length !== before.length || after.some((step, i) => step !== before[i])) {
    changed();
  }
}

// A fresh browser: everything in this build is seen, before a later build loads.
function settleFreshInstall(): void {
  try {
    if (localStorage.getItem(WHATS_NEW_SEEN_KEY) === WHATS_NEW_FRESH) markWhatsNewSeen([]);
  } catch {
    // Nothing was stored then.
  }
}
settleFreshInstall();

/** Test helper: forget the in-memory part (a reload cannot be simulated). */
export function __resetBuddyTourForTests(): void {
  running = null;
  cardsDone = false;
  offerSnoozed.clear();
  features = NO_FEATURES;
  context = null;
  cardTour = null;
  whatsNewRun = null;
  seenHere.clear();
  settleFreshInstall();
  for (const tour of BUDDY_TOUR_IDS) delete memoryStep[tour];
  states = {};
  offerCache = null;
}
