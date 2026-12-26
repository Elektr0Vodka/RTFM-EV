import { useSyncExternalStore } from 'react';

import { getMapPref, setMapPref } from '../map/mapPrefs';
import {
  SCREENSAVER_DEFAULT_MINUTES,
  SCREENSAVER_MAX_MINUTES,
  SCREENSAVER_MIN_MINUTES,
} from '../map/screensaver';

/**
 * The Cockpit's settings. All of them belong to this browser: a wall screen
 * and a phone want different answers, and a shared switch would start the
 * cockpit on every device at once.
 *
 * The app has one screensaver choice: off, the map camera (Node Map only) or
 * the cockpit (any page). The map camera keeps its own stored switch
 * (`screensaver` in the map preferences), so the choice is read from that
 * switch and the cockpit's own flag, and written to both.
 */

export const COCKPIT_PREFS_KEY = 'rtfm-cockpit-prefs';
export const COCKPIT_PREFS_EVENT = 'rtfm-cockpit-prefs-change';

export const SCREENSAVER_CHOICES = ['off', 'map', 'cockpit'] as const;
export type ScreensaverChoice = (typeof SCREENSAVER_CHOICES)[number];

export const COCKPIT_QUALITIES = ['low', 'normal'] as const;
export type CockpitQuality = (typeof COCKPIT_QUALITIES)[number];

export const COCKPIT_MOTIONS = ['full', 'calm'] as const;
export type CockpitMotion = (typeof COCKPIT_MOTIONS)[number];

/** What the chat instrument may show: nothing, numbers, or names and text. */
export const COCKPIT_CHAT_LEVELS = ['off', 'counts', 'text'] as const;
export type CockpitChatLevel = (typeof COCKPIT_CHAT_LEVELS)[number];

export const COCKPIT_LAYOUTS = ['auto', 'full', 'compact'] as const;
export type CockpitLayout = (typeof COCKPIT_LAYOUTS)[number];

/**
 * The instruments of the cockpit, by id. Each can be switched off. The list is
 * here, in the small part of the cockpit that loads with the app, so the
 * settings can name them without loading the scene; a test keeps it equal to
 * the catalogue.
 */
export const COCKPIT_INSTRUMENT_IDS = [
  'scope',
  'radio',
  'chat',
  'speed',
  'node-facts',
  'protection',
  'watches',
  'clock',
  'packet-kinds',
  'text',
] as const;
export type CockpitInstrumentId = (typeof COCKPIT_INSTRUMENT_IDS)[number];

export const WARP_MIN = 0;
export const WARP_MAX = 100;

export interface CockpitPrefs {
  /** The cockpit is this browser's screensaver. */
  screensaver: boolean;
  quality: CockpitQuality;
  /** null: never chosen by hand, so it follows the system's motion setting. */
  motion: CockpitMotion | null;
  chat: CockpitChatLevel;
  /** With `chat: 'text'`: also the text of direct messages. */
  dmText: boolean;
  /** How much a packet moves the scene, 0..100. */
  warp: number;
  layout: CockpitLayout;
  /** Instruments the user switched off, in the order of `COCKPIT_INSTRUMENT_IDS`. */
  hidden: readonly CockpitInstrumentId[];
}

export const DEFAULT_COCKPIT_PREFS: Readonly<CockpitPrefs> = Object.freeze({
  screensaver: false,
  quality: 'normal',
  motion: null,
  chat: 'counts',
  dmText: false,
  warp: 60,
  layout: 'auto',
  hidden: Object.freeze([]) as readonly CockpitInstrumentId[],
});

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  typeof value === 'string' && (list as readonly string[]).includes(value)
    ? (value as T)
    : fallback;

/** Stored prefs made safe: every field is one this version knows, or its default. */
export function parseCockpitPrefs(raw: unknown): CockpitPrefs {
  const d = DEFAULT_COCKPIT_PREFS;
  if (typeof raw !== 'object' || raw === null) return { ...d, hidden: [] };
  const r = raw as Record<string, unknown>;
  const warp =
    typeof r.warp === 'number' && Number.isFinite(r.warp)
      ? Math.round(Math.min(WARP_MAX, Math.max(WARP_MIN, r.warp)))
      : d.warp;
  return {
    screensaver: r.screensaver === true,
    quality: oneOf(COCKPIT_QUALITIES, r.quality, d.quality),
    motion:
      typeof r.motion === 'string' && (COCKPIT_MOTIONS as readonly string[]).includes(r.motion)
        ? (r.motion as CockpitMotion)
        : null,
    chat: oneOf(COCKPIT_CHAT_LEVELS, r.chat, d.chat),
    dmText: r.dmText === true,
    warp: r.warp === undefined ? d.warp : warp,
    layout: oneOf(COCKPIT_LAYOUTS, r.layout, d.layout),
    // Only ids this version knows, each once, in a fixed order.
    hidden: Array.isArray(r.hidden)
      ? COCKPIT_INSTRUMENT_IDS.filter((id) => (r.hidden as unknown[]).includes(id))
      : [],
  };
}

let cached: { raw: string | null; prefs: CockpitPrefs } | null = null;

function readStored(): string | null {
  try {
    return localStorage.getItem(COCKPIT_PREFS_KEY);
  } catch {
    return null;
  }
}

/** The same object until the stored text changes, as `useSyncExternalStore` needs. */
export function getCockpitPrefs(): CockpitPrefs {
  const raw = readStored();
  if (cached && cached.raw === raw) return cached.prefs;
  let parsed: unknown = null;
  if (raw !== null) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  cached = { raw, prefs: parseCockpitPrefs(parsed) };
  return cached.prefs;
}

function notify(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(COCKPIT_PREFS_EVENT));
}

export function setCockpitPrefs(patch: Partial<CockpitPrefs>): void {
  const next = parseCockpitPrefs({ ...getCockpitPrefs(), ...patch });
  try {
    localStorage.setItem(COCKPIT_PREFS_KEY, JSON.stringify(next));
  } catch {
    /* blocked or full storage: the choice lasts until the page is closed */
  }
  cached = null;
  notify();
}

const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The one screensaver choice of this browser. */
export function getScreensaverChoice(): ScreensaverChoice {
  if (getCockpitPrefs().screensaver) return 'cockpit';
  return getMapPref('screensaver', false, isBool) ? 'map' : 'off';
}

export function setScreensaverChoice(choice: ScreensaverChoice): void {
  setMapPref('screensaver', choice === 'map');
  setCockpitPrefs({ screensaver: choice === 'cockpit' });
}

/** The Node Map's own switch went on: the map camera is the screensaver now. */
export function claimMapScreensaver(): void {
  if (getCockpitPrefs().screensaver) setCockpitPrefs({ screensaver: false });
  else notify();
}

/** Minutes without input before a screensaver starts; one number for both. */
export function getIdleMinutes(): number {
  const stored = getMapPref('screensaver-minutes', SCREENSAVER_DEFAULT_MINUTES, isNumber);
  return Math.min(SCREENSAVER_MAX_MINUTES, Math.max(SCREENSAVER_MIN_MINUTES, Math.round(stored)));
}

export function setIdleMinutes(minutes: number): void {
  const value = Number.isFinite(minutes) ? Math.round(minutes) : SCREENSAVER_DEFAULT_MINUTES;
  setMapPref(
    'screensaver-minutes',
    Math.min(SCREENSAVER_MAX_MINUTES, Math.max(SCREENSAVER_MIN_MINUTES, value))
  );
  notify();
}

/** Switch one instrument on or off. */
export function setCockpitInstrumentShown(id: CockpitInstrumentId, shown: boolean): void {
  const hidden = new Set(getCockpitPrefs().hidden);
  if (shown) hidden.delete(id);
  else hidden.add(id);
  setCockpitPrefs({ hidden: COCKPIT_INSTRUMENT_IDS.filter((each) => hidden.has(each)) });
}

/** Full or calm: the user's choice, or the system's wish while there is none. */
export function effectiveMotion(
  prefs: Pick<CockpitPrefs, 'motion'>,
  reducedMotion: boolean
): CockpitMotion {
  return prefs.motion ?? (reducedMotion ? 'calm' : 'full');
}

/**
 * Whether the cockpit may start by itself after the idle time. Under a system
 * that asks for less motion it only does once the user has set the cockpit's
 * motion by hand, and never without WebGL.
 */
export function canIdleStart(
  prefs: Pick<CockpitPrefs, 'screensaver' | 'motion'>,
  env: { reducedMotion: boolean; webgl: boolean }
): boolean {
  if (!prefs.screensaver || !env.webgl) return false;
  return !env.reducedMotion || prefs.motion !== null;
}

/** Which instrument set a window gets: `auto` gives a narrow upright one the compact set. */
export function effectiveLayout(
  layout: CockpitLayout,
  size: { width: number; height: number }
): 'full' | 'compact' {
  if (layout !== 'auto') return layout;
  return size.height > size.width * 1.15 && size.width < 700 ? 'compact' : 'full';
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(COCKPIT_PREFS_EVENT, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(COCKPIT_PREFS_EVENT, listener);
    window.removeEventListener('storage', listener);
  };
}

export function useCockpitPrefs(): CockpitPrefs {
  return useSyncExternalStore(subscribe, getCockpitPrefs);
}

export function useScreensaverChoice(): ScreensaverChoice {
  return useSyncExternalStore(subscribe, getScreensaverChoice);
}

export function useIdleMinutes(): number {
  return useSyncExternalStore(subscribe, getIdleMinutes);
}
