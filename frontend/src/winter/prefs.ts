// What is remembered of the winter layer, and what holds without a choice. The
// choices are a shared setting (utils/sharedSettings.ts): this browser's own or
// the server's. Scores, won tools and the snowman's looks are only ever here.

import { OWN_KEYS, readSetting, writeSetting, writeUnasked } from '../utils/sharedSettings';
import type { SnowmanPart } from './engine';

export const WINTER_KEYS = {
  winter: 'rtfm-winter',
  fall: 'rtfm-winter-fall',
  pile: 'rtfm-winter-pile',
  intensity: 'rtfm-winter-intensity',
  buildup: 'rtfm-winter-buildup',
  frost: 'rtfm-winter-frost',
  snowman: 'rtfm-winter-snowman',
  pace: 'rtfm-winter-pace',
  talk: 'rtfm-winter-talk',
  passers: 'rtfm-winter-passers',
  swearing: 'rtfm-winter-swearing',
  gentle: 'rtfm-winter-gentle',
  sound: 'rtfm-winter-sound',
  tool: 'rtfm-winter-tool',
  toolbar: 'rtfm-winter-toolbar',
  shovel: 'rtfm-winter-shovel',
  ball: 'rtfm-winter-ball',
  blower: 'rtfm-winter-blower',
  intro: 'rtfm-winter-intro',
  design: 'rtfm-winter-design',
  parts: 'rtfm-winter-parts',
  present: 'rtfm-winter-present',
  santaDry: 'rtfm-winter-santa-dry',
  thrown: 'rtfm-winter-thrown',
  hits: 'rtfm-winter-hits',
  blowerHits: 'rtfm-winter-blower-hits',
  combo: 'rtfm-winter-combo',
  hunt: 'rtfm-winter-hunt',
  album: 'rtfm-winter-album',
  daily: 'rtfm-winter-daily',
  streak: 'rtfm-winter-streak',
  motion: 'rtfm-winter-motion',
} as const;
export type WinterKey = keyof typeof WINTER_KEYS;

const isChoice = (key: WinterKey) => key in OWN_KEYS.winter;

/** The steps of each slider, in order. */
export const WINTER_STEPS = {
  intensity: ['light', 'normal', 'heavy'],
  buildup: ['off', 'slow', 'normal', 'fast'],
  frost: ['off', 'slow', 'normal', 'fast'],
  pace: ['calm', 'normal', 'busy'],
} as const;
export type WinterStepKind = keyof typeof WINTER_STEPS;

/** Frost ends up over the whole window, messages included, so it is off until asked for. */
const DEFAULT_STEPS: Record<WinterStepKind, string> = {
  intensity: 'normal',
  buildup: 'normal',
  frost: 'off',
  pace: 'normal',
};

export function readWinter(key: WinterKey): string | null {
  if (isChoice(key)) return readSetting('winter', key);
  try {
    return localStorage.getItem(WINTER_KEYS[key]);
  } catch {
    return null;
  }
}

export function writeWinter(key: WinterKey, value: string): void {
  if (isChoice(key)) {
    writeSetting('winter', { [key]: value });
    return;
  }
  try {
    localStorage.setItem(WINTER_KEYS[key], value);
  } catch {
    // storage off: it lasts this visit
  }
}

/** A switch that comes on by itself. Not something to share with other browsers. */
export function keepWinter(key: WinterKey, value: string): void {
  writeUnasked('winter', { [key]: value });
}

/** A stored on/off choice, or `fallback` without one. */
export function readSwitch(key: WinterKey, fallback: boolean): boolean {
  const v = readWinter(key);
  return v === '1' ? true : v === '0' ? false : fallback;
}

export function readCount(key: WinterKey): number {
  const n = Number(readWinter(key));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function readStep(kind: WinterStepKind): string {
  const v = readWinter(kind);
  return v !== null && (WINTER_STEPS[kind] as readonly string[]).includes(v)
    ? v
    : DEFAULT_STEPS[kind];
}

export function readJson(key: WinterKey): unknown {
  try {
    return JSON.parse(readWinter(key) ?? 'null');
  } catch {
    return null;
  }
}

/** Parts found so far, as 'type:variant'. */
export function readParts(): string[] {
  const v = readJson('parts');
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/** The snowman as built in the editor; the engine checks what it is given. */
export function readDesign(): SnowmanPart[] | null {
  const v = readJson('design');
  return Array.isArray(v) ? (v as SnowmanPart[]) : null;
}

export interface WinterAlbum {
  who: string[];
  line: string[];
}

export function readAlbum(): WinterAlbum {
  const v = readJson('album') as Partial<WinterAlbum> | null;
  const list = (x: unknown) =>
    Array.isArray(x) ? x.filter((i): i is string => typeof i === 'string') : [];
  return { who: list(v?.who), line: list(v?.line) };
}

/** 1 December up to and including 6 January, by this browser's clock. */
export function inSnowSeason(now: Date = new Date()): boolean {
  const month = now.getMonth();
  return month === 11 || (month === 0 && now.getDate() <= 6);
}

/** What a visitor picks up by looking around: having it is not a choice. */
const NOT_A_CHOICE: readonly WinterKey[] = ['shovel', 'album', 'winter', 'motion'];

/** Nothing winter was ever chosen in this browser, and it is the season. */
export function isFirstWinterVisit(now: Date = new Date()): boolean {
  if (!inSnowSeason(now)) return false;
  try {
    // Storage that cannot be written to would make every visit the first one.
    localStorage.setItem('rtfm-winter-probe', '1');
    localStorage.removeItem('rtfm-winter-probe');
  } catch {
    return false;
  }
  return (Object.keys(WINTER_KEYS) as WinterKey[]).every(
    (k) => NOT_A_CHOICE.includes(k) || readWinter(k) === null
  );
}

/* ---- one challenge a day ---------------------------------------------------- */

export type ChallengeKind = 'passers' | 'combo' | 'hunt' | 'feed' | 'down';
const CHALLENGES: readonly (readonly [ChallengeKind, number])[] = [
  ['passers', 3],
  ['combo', 4],
  ['hunt', 12],
  ['feed', 5],
  ['down', 1],
];

export interface DailyChallenge {
  day: number;
  kind: ChallengeKind;
  need: number;
  got: number;
  /** Days done in a row, up to today or yesterday. */
  streak: number;
  done: boolean;
}

const dayNumber = (now: Date) =>
  Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000);

const record = (v: unknown): { day?: number; n?: number } =>
  v && typeof v === 'object' ? (v as { day?: number; n?: number }) : {};

export function readDaily(now: Date = new Date()): DailyChallenge {
  const day = dayNumber(now);
  const [kind, need] = CHALLENGES[day % CHALLENGES.length];
  const today = record(readJson('daily'));
  const run = record(readJson('streak'));
  return {
    day,
    kind,
    need,
    got: today.day === day ? (today.n ?? 0) : 0,
    streak: (run.day ?? 0) >= day - 1 ? (run.n ?? 0) : 0,
    done: run.day === day,
  };
}
