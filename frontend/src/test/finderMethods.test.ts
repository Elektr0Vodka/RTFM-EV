import { afterEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_METHODS,
  crackOptionsFor,
  loadMethods,
  normalizeMethods,
  saveMethods,
  searchesNothing,
} from '../lib/finderMethods';

const NOW = 1_000_000_000_000;
const RECEIVED = NOW / 1000 - 3600;

afterEach(() => localStorage.clear());

describe('finderMethods', () => {
  it('builds wordlist and name guess options', () => {
    const options = crackOptionsFor(DEFAULT_METHODS.live, RECEIVED, 30, { nowMs: NOW });
    expect(options).toMatchObject({
      useDictionary: true,
      useTwoWordCombinations: false,
      startingLength: 1,
      maxLength: 6,
      useTimestampFilter: true,
      validSeconds: 3600 + 30 * 86400,
    });
    expect(options.gpuDispatchMs).toBeUndefined();
  });

  it('turns the name guess off with maxLength 0 and keeps word pairs tied to the wordlist', () => {
    const wordlistOnly = crackOptionsFor(
      { ...DEFAULT_METHODS.live, nameGuess: false, wordPairs: true },
      RECEIVED,
      30,
      { nowMs: NOW }
    );
    expect(wordlistOnly).toMatchObject({
      useDictionary: true,
      useTwoWordCombinations: true,
      maxLength: 0,
    });

    const guessOnly = crackOptionsFor(
      { ...DEFAULT_METHODS.live, wordlist: false, wordPairs: true, minLength: 4, maxLength: 7 },
      RECEIVED,
      30,
      { nowMs: NOW, gpuDispatchMs: 10000 }
    );
    expect(guessOnly).toMatchObject({
      useDictionary: false,
      useTwoWordCombinations: false,
      startingLength: 4,
      maxLength: 7,
      gpuDispatchMs: 10000,
    });
  });

  it('retries one length with the name guess only', () => {
    expect(crackOptionsFor(DEFAULT_METHODS.stored, RECEIVED, 30, { retryLength: 8 })).toMatchObject(
      {
        useDictionary: false,
        useTwoWordCombinations: false,
        startingLength: 8,
        maxLength: 8,
      }
    );
  });

  it('knows when nothing is searched', () => {
    expect(searchesNothing({ ...DEFAULT_METHODS.live, wordlist: false, nameGuess: false })).toBe(
      true
    );
    expect(searchesNothing(DEFAULT_METHODS.live)).toBe(false);
  });

  it('clamps values, keeps min <= max and fills missing fields', () => {
    const methods = normalizeMethods({
      live: { maxLength: 40, minLength: 0, wordlist: false },
      stored: { minLength: 9, maxLength: 3 },
      ageWindowDays: -5,
    });
    expect(methods.live).toEqual({
      ...DEFAULT_METHODS.live,
      wordlist: false,
      minLength: 1,
      maxLength: 10,
    });
    expect(methods.stored.minLength).toBe(3);
    expect(methods.stored.maxLength).toBe(3);
    expect(methods.ageWindowDays).toBe(1);
    expect(normalizeMethods('junk')).toEqual(DEFAULT_METHODS);
  });

  it('tries other spellings by default, also for choices saved before the setting existed', () => {
    expect(DEFAULT_METHODS.live.spellings).toBe(true);
    expect(DEFAULT_METHODS.stored.spellings).toBe(true);
    const older = {
      wordlist: true,
      wordPairs: false,
      nameGuess: false,
      minLength: 1,
      maxLength: 5,
    };
    localStorage.setItem(
      'meshcore-finder-methods',
      JSON.stringify({ live: older, stored: { ...older, spellings: false }, ageWindowDays: 7 })
    );
    expect(loadMethods().live).toEqual({ ...older, spellings: true });
    expect(loadMethods().stored.spellings).toBe(false);
  });

  it('saves and loads', () => {
    const custom = normalizeMethods({ live: { nameGuess: false }, ageWindowDays: 90 });
    saveMethods(custom);
    expect(loadMethods()).toEqual(custom);
    localStorage.setItem('meshcore-finder-methods', '{bad');
    expect(loadMethods()).toEqual(DEFAULT_METHODS);
  });
});
