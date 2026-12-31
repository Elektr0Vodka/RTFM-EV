// Channel Finder scan methods: how each packet is searched, per kind of packet.
// "live" packets arrive while the finder is open; "stored" ones come from a
// historical scan of the database. A browser preference, like the wordlist
// selection (lib/wordlistSelection.ts).

import type { CrackOptions } from 'meshcore-hashtag-cracker';

export type FinderScope = 'live' | 'stored';

export interface ScanMethods {
  /** Try the merged wordlist (dictionary pass). */
  wordlist: boolean;
  /**
   * Also try the likely spellings of the known names ("Test", "Den Haag",
   * lib/finderNames.ts). Only with the wordlist.
   */
  spellings: boolean;
  /** Also try every pair of wordlist words joined ("hello" + "world"). Only with the wordlist. */
  wordPairs: boolean;
  /** Name guess: try every name of minLength to maxLength characters (brute force). */
  nameGuess: boolean;
  minLength: number;
  maxLength: number;
}

export interface FinderMethods {
  live: ScanMethods;
  stored: ScanMethods;
  /** How many days before the packet a cracked message's own time may lie. */
  ageWindowDays: number;
}

export const MIN_NAME_LENGTH = 1;
export const MAX_NAME_LENGTH = 10;
export const MAX_AGE_WINDOW_DAYS = 3650;

const DEFAULT_SCOPE: ScanMethods = {
  wordlist: true,
  spellings: true,
  wordPairs: false,
  nameGuess: true,
  minLength: 1,
  maxLength: 6,
};

export const DEFAULT_METHODS: FinderMethods = {
  live: { ...DEFAULT_SCOPE },
  stored: { ...DEFAULT_SCOPE },
  ageWindowDays: 30,
};

const STORAGE_KEY = 'meshcore-finder-methods';

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? Math.round(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function parseScope(raw: unknown, fallback: ScanMethods): ScanMethods {
  if (typeof raw !== 'object' || raw === null) return { ...fallback };
  const r = raw as Record<string, unknown>;
  const bool = (key: keyof ScanMethods) =>
    typeof r[key] === 'boolean' ? (r[key] as boolean) : (fallback[key] as boolean);
  const maxLength = clampInt(r.maxLength, MIN_NAME_LENGTH, MAX_NAME_LENGTH, fallback.maxLength);
  const minLength = clampInt(r.minLength, MIN_NAME_LENGTH, maxLength, fallback.minLength);
  return {
    wordlist: bool('wordlist'),
    spellings: bool('spellings'),
    wordPairs: bool('wordPairs'),
    nameGuess: bool('nameGuess'),
    minLength: Math.min(minLength, maxLength),
    maxLength,
  };
}

/** Keep values in range and min <= max; fill what is missing from the default. */
export function normalizeMethods(raw: unknown): FinderMethods {
  if (typeof raw !== 'object' || raw === null) {
    return {
      live: { ...DEFAULT_METHODS.live },
      stored: { ...DEFAULT_METHODS.stored },
      ageWindowDays: DEFAULT_METHODS.ageWindowDays,
    };
  }
  const r = raw as Record<string, unknown>;
  return {
    live: parseScope(r.live, DEFAULT_METHODS.live),
    stored: parseScope(r.stored, DEFAULT_METHODS.stored),
    ageWindowDays: clampInt(r.ageWindowDays, 1, MAX_AGE_WINDOW_DAYS, DEFAULT_METHODS.ageWindowDays),
  };
}

export function loadMethods(): FinderMethods {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return normalizeMethods(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeMethods(null);
  }
}

export function saveMethods(methods: FinderMethods): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(methods));
  } catch {
    // Storage unavailable: the choice just does not persist.
  }
}

/** True when the methods search nothing at all. */
export function searchesNothing(methods: ScanMethods): boolean {
  return !methods.wordlist && !methods.nameGuess;
}

/**
 * The timestamp filter rejects a message whose own time lies more than
 * ``validSeconds`` before now. A stored packet can be old, so the window is
 * the packet's age plus the chosen number of days.
 */
export function timestampWindowSeconds(
  receivedAt: number,
  ageWindowDays: number = DEFAULT_METHODS.ageWindowDays,
  nowMs: number = Date.now()
): number {
  const age = Math.max(0, Math.floor(nowMs / 1000) - receivedAt);
  return age + ageWindowDays * 86400;
}

/**
 * Options for one crack of a packet received at ``receivedAt``. ``retryLength``
 * set: a "retry failed at n+1" pass, name guess of that one length only.
 * A name guess that is off gets maxLength 0, which the library's length loop skips.
 * ``gpuDispatchMs`` undefined (the Normal intensity) leaves the option out.
 */
export function crackOptionsFor(
  methods: ScanMethods,
  receivedAt: number,
  ageWindowDays: number,
  extra: { retryLength?: number; gpuDispatchMs?: number; nowMs?: number } = {}
): CrackOptions {
  const base: CrackOptions = {
    useSenderFilter: true,
    useTimestampFilter: true,
    validSeconds: timestampWindowSeconds(receivedAt, ageWindowDays, extra.nowMs),
    useUtf8Filter: true,
    ...(extra.gpuDispatchMs !== undefined && { gpuDispatchMs: extra.gpuDispatchMs }),
  };
  if (extra.retryLength !== undefined) {
    return {
      ...base,
      useDictionary: false,
      useTwoWordCombinations: false,
      startingLength: extra.retryLength,
      maxLength: extra.retryLength,
    };
  }
  return {
    ...base,
    useDictionary: methods.wordlist,
    useTwoWordCombinations: methods.wordlist && methods.wordPairs,
    startingLength: methods.nameGuess ? methods.minLength : 1,
    maxLength: methods.nameGuess ? methods.maxLength : 0,
  };
}
