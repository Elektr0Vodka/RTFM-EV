import { beforeEach, describe, expect, it } from 'vitest';

import { lines as de } from '../winter/lines/de';
import { lines as en } from '../winter/lines/en';
import { lines as nl } from '../winter/lines/nl';
import { listWinterLines, type WinterLines } from '../winter/lines';
import {
  inSnowSeason,
  isFirstWinterVisit,
  readAlbum,
  readDaily,
  readStep,
  readSwitch,
  writeWinter,
} from '../winter/prefs';

const DECEMBER = new Date(2026, 11, 21, 12);

describe('winter preferences', () => {
  beforeEach(() => localStorage.clear());

  it('has a season from 1 December to 6 January', () => {
    expect(inSnowSeason(new Date(2026, 10, 30, 23, 59))).toBe(false);
    expect(inSnowSeason(new Date(2026, 11, 1))).toBe(true);
    expect(inSnowSeason(new Date(2027, 0, 6, 23, 59))).toBe(true);
    expect(inSnowSeason(new Date(2027, 0, 7))).toBe(false);
  });

  it('keeps frost off until it is chosen, and ignores unknown steps', () => {
    expect(readStep('frost')).toBe('off');
    expect(readStep('intensity')).toBe('normal');
    writeWinter('intensity', 'blizzard');
    expect(readStep('intensity')).toBe('normal');
    writeWinter('frost', 'fast');
    expect(readStep('frost')).toBe('fast');
  });

  it('reads switches with a fallback', () => {
    expect(readSwitch('fall', true)).toBe(true);
    writeWinter('fall', '0');
    expect(readSwitch('fall', true)).toBe(false);
  });

  it('calls a visit the first one only in season and without a choice', () => {
    expect(isFirstWinterVisit(DECEMBER)).toBe(true);
    expect(isFirstWinterVisit(new Date(2026, 6, 1))).toBe(false);
    writeWinter('winter', '1');
    expect(isFirstWinterVisit(DECEMBER)).toBe(true);
    writeWinter('fall', '1');
    expect(isFirstWinterVisit(DECEMBER)).toBe(false);
  });

  it('survives damaged stored values', () => {
    writeWinter('album', '{oops');
    writeWinter('streak', '7');
    expect(readAlbum()).toEqual({ who: [], line: [] });
    expect(readDaily(DECEMBER)).toMatchObject({ got: 0, streak: 0, done: false });
  });

  it('counts a streak that ran up to yesterday, not an older one', () => {
    const { day } = readDaily(DECEMBER);
    writeWinter('streak', JSON.stringify({ day: day - 1, n: 4 }));
    expect(readDaily(DECEMBER)).toMatchObject({ streak: 4, done: false });
    writeWinter('streak', JSON.stringify({ day: day - 2, n: 4 }));
    expect(readDaily(DECEMBER).streak).toBe(0);
  });
});

describe('winter lines', () => {
  const packs: [string, WinterLines][] = [
    ['en', en],
    ['nl', nl],
    ['de', de],
  ];
  const places = (pack: WinterLines) => listWinterLines(pack).map((l) => l.id);

  it.each(packs)('%s has the same lines in the same places as English', (_name, pack) => {
    expect(places(pack)).toEqual(places(en));
  });

  it.each(packs)('%s says nothing twice, so the album can tell lines apart', (_name, pack) => {
    const texts = listWinterLines(pack).map((l) => l.text);
    expect(texts.filter((x, i) => texts.indexOf(x) !== i)).toEqual([]);
  });

  it.each(packs)('%s has one passer-by line that brings the ghost', (_name, pack) => {
    const passers = [
      pack.crook,
      pack.clown,
      pack.acrobat,
      pack.baron,
      pack.cyclist,
      pack.tinkerer,
      pack.node,
    ].flat();
    expect(passers.filter((l) => l.includes(pack.haunt))).toHaveLength(1);
  });
});
