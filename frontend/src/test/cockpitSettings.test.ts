import { beforeEach, describe, expect, it } from 'vitest';

import {
  COCKPIT_PREFS_KEY,
  DEFAULT_COCKPIT_PREFS,
  COCKPIT_INSTRUMENT_IDS,
  canIdleStart,
  claimMapScreensaver,
  effectiveLayout,
  effectiveMotion,
  getCockpitPrefs,
  getIdleMinutes,
  getScreensaverChoice,
  parseCockpitPrefs,
  setCockpitInstrumentShown,
  setCockpitPrefs,
  setIdleMinutes,
  setScreensaverChoice,
} from '../cockpit/cockpitSettings';
import { getMapPref, setMapPref } from '../map/mapPrefs';

const isBool = (v: unknown): v is boolean => typeof v === 'boolean';

describe('cockpit settings', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('starts with the screensaver off and chat at counts only', () => {
    const prefs = getCockpitPrefs();
    expect(prefs).toEqual(DEFAULT_COCKPIT_PREFS);
    expect(prefs.screensaver).toBe(false);
    expect(prefs.chat).toBe('counts');
    expect(prefs.dmText).toBe(false);
    expect(prefs.motion).toBeNull();
    expect(getScreensaverChoice()).toBe('off');
  });

  it('drops anything it does not know from stored prefs', () => {
    const prefs = parseCockpitPrefs({
      screensaver: 'yes',
      quality: 'ultra',
      motion: 'wild',
      chat: 'everything',
      dmText: 1,
      warp: 'fast',
      layout: 'huge',
      hidden: ['<b>', 7, 'not-an-instrument'],
      extra: '<b>x</b>',
    });
    expect(prefs).toEqual(DEFAULT_COCKPIT_PREFS);
    expect(parseCockpitPrefs(null)).toEqual(DEFAULT_COCKPIT_PREFS);
    expect(parseCockpitPrefs('text')).toEqual(DEFAULT_COCKPIT_PREFS);
  });

  it('keeps valid stored values and clamps the warp intensity', () => {
    const prefs = parseCockpitPrefs({
      screensaver: true,
      quality: 'low',
      motion: 'calm',
      chat: 'text',
      dmText: true,
      warp: 37.6,
      layout: 'compact',
      hidden: ['speed', 'chat', 'chat', 'bogus'],
    });
    expect(prefs).toEqual({
      screensaver: true,
      quality: 'low',
      motion: 'calm',
      chat: 'text',
      dmText: true,
      warp: 38,
      layout: 'compact',
      // Known ids only, each once, in the catalogue's order.
      hidden: ['chat', 'speed'],
    });
    expect(parseCockpitPrefs({ warp: -5 }).warp).toBe(0);
  });

  it('saves a patch and reads it back', () => {
    setCockpitPrefs({ chat: 'off', quality: 'low' });
    expect(getCockpitPrefs().chat).toBe('off');
    expect(getCockpitPrefs().quality).toBe('low');
    expect(JSON.parse(localStorage.getItem(COCKPIT_PREFS_KEY) ?? '{}').chat).toBe('off');
  });

  it('survives broken storage', () => {
    localStorage.setItem(COCKPIT_PREFS_KEY, '{not json');
    expect(getCockpitPrefs()).toEqual(DEFAULT_COCKPIT_PREFS);
  });

  describe('instrument switches', () => {
    it('shows every instrument until one is switched off', () => {
      expect(getCockpitPrefs().hidden).toEqual([]);
      setCockpitInstrumentShown('chat', false);
      setCockpitInstrumentShown('scope', false);
      expect(getCockpitPrefs().hidden).toEqual(['scope', 'chat']);
      setCockpitInstrumentShown('chat', false);
      expect(getCockpitPrefs().hidden).toEqual(['scope', 'chat']);
      setCockpitInstrumentShown('scope', true);
      expect(getCockpitPrefs().hidden).toEqual(['chat']);
    });

    it('every instrument can be switched off, on any size of screen', () => {
      for (const id of COCKPIT_INSTRUMENT_IDS) setCockpitInstrumentShown(id, false);
      expect(getCockpitPrefs().hidden).toEqual([...COCKPIT_INSTRUMENT_IDS]);
    });
  });

  describe('one screensaver choice', () => {
    it('reads the map switch of an existing browser as "map"', () => {
      setMapPref('screensaver', true);
      expect(getScreensaverChoice()).toBe('map');
    });

    it('choosing the cockpit switches the map screensaver off', () => {
      setMapPref('screensaver', true);
      setScreensaverChoice('cockpit');
      expect(getScreensaverChoice()).toBe('cockpit');
      expect(getMapPref('screensaver', false, isBool)).toBe(false);
      expect(getCockpitPrefs().screensaver).toBe(true);
    });

    it('choosing the map camera switches the cockpit off', () => {
      setScreensaverChoice('cockpit');
      setScreensaverChoice('map');
      expect(getScreensaverChoice()).toBe('map');
      expect(getCockpitPrefs().screensaver).toBe(false);
      expect(getMapPref('screensaver', false, isBool)).toBe(true);
    });

    it('off switches both off', () => {
      setScreensaverChoice('cockpit');
      setScreensaverChoice('off');
      expect(getScreensaverChoice()).toBe('off');
      expect(getMapPref('screensaver', false, isBool)).toBe(false);
    });

    it('the map panel switch takes the choice over from the cockpit', () => {
      setScreensaverChoice('cockpit');
      // What the Node Map panel does when its own switch goes on.
      setMapPref('screensaver', true);
      claimMapScreensaver();
      expect(getScreensaverChoice()).toBe('map');
    });

    it('the cockpit wins when both flags are somehow set', () => {
      setCockpitPrefs({ screensaver: true });
      setMapPref('screensaver', true);
      expect(getScreensaverChoice()).toBe('cockpit');
    });
  });

  describe('idle minutes', () => {
    it('shares the stored value with the map screensaver', () => {
      expect(getIdleMinutes()).toBe(5);
      setMapPref('screensaver-minutes', 12);
      expect(getIdleMinutes()).toBe(12);
      setIdleMinutes(30);
      expect(getMapPref('screensaver-minutes', 5, (v): v is number => typeof v === 'number')).toBe(
        30
      );
    });

    it('keeps the value inside its limits', () => {
      setIdleMinutes(0);
      expect(getIdleMinutes()).toBe(1);
      setIdleMinutes(5000);
      expect(getIdleMinutes()).toBe(120);
      setMapPref('screensaver-minutes', 'soon');
      expect(getIdleMinutes()).toBe(5);
    });
  });

  describe('motion', () => {
    it('follows the system until the user chooses', () => {
      expect(effectiveMotion(DEFAULT_COCKPIT_PREFS, false)).toBe('full');
      expect(effectiveMotion(DEFAULT_COCKPIT_PREFS, true)).toBe('calm');
    });

    it('keeps the user choice whatever the system says', () => {
      expect(effectiveMotion({ ...DEFAULT_COCKPIT_PREFS, motion: 'full' }, true)).toBe('full');
      expect(effectiveMotion({ ...DEFAULT_COCKPIT_PREFS, motion: 'calm' }, false)).toBe('calm');
    });
  });

  describe('starting by itself', () => {
    const on = { ...DEFAULT_COCKPIT_PREFS, screensaver: true };

    it('never while the screensaver is off', () => {
      expect(canIdleStart(DEFAULT_COCKPIT_PREFS, { reducedMotion: false, webgl: true })).toBe(
        false
      );
    });

    it('starts when it is on and the system has no motion wish', () => {
      expect(canIdleStart(on, { reducedMotion: false, webgl: true })).toBe(true);
    });

    it('needs a motion choice made by hand under a reduce-motion system', () => {
      expect(canIdleStart(on, { reducedMotion: true, webgl: true })).toBe(false);
      expect(canIdleStart({ ...on, motion: 'calm' }, { reducedMotion: true, webgl: true })).toBe(
        true
      );
      expect(canIdleStart({ ...on, motion: 'full' }, { reducedMotion: true, webgl: true })).toBe(
        true
      );
    });

    it('never without WebGL', () => {
      expect(canIdleStart(on, { reducedMotion: false, webgl: false })).toBe(false);
    });
  });

  describe('layout', () => {
    it('auto gives a phone held upright the compact set', () => {
      expect(effectiveLayout('auto', { width: 390, height: 844 })).toBe('compact');
      expect(effectiveLayout('auto', { width: 844, height: 390 })).toBe('full');
      expect(effectiveLayout('auto', { width: 1440, height: 900 })).toBe('full');
    });

    it('a choice made by hand holds on every size', () => {
      expect(effectiveLayout('full', { width: 390, height: 844 })).toBe('full');
      expect(effectiveLayout('compact', { width: 2560, height: 1440 })).toBe('compact');
    });
  });
});
