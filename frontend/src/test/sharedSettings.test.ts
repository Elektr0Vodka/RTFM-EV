import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AppSettingsUpdate, InterfaceSettings } from '../types';
import {
  OWN_KEYS,
  OWN_LIST_KEY,
  SHARED_COPY_KEY,
  answerFollowQuestion,
  followAllSharedSettings,
  isOwnSetting,
  isQuestionOpen,
  onFollowQuestion,
  onSharedChange,
  onSharedSaveError,
  ownSettings,
  readSetting,
  receiveSharedSettings,
  resetSharedSettingsForTests,
  setSharedSaver,
  setThisDeviceOnly,
  shareSettingsFromHere,
  writeOwnSounds,
  writeSetting,
  writeUnasked,
} from '../utils/sharedSettings';
import { DEFAULT_THEME_ID, applyTheme, followSharedLook, getSavedTheme } from '../utils/theme';
import { getCrtEffect, getCrtMapTint, setCrtEffect } from '../utils/crt';
import { getBuddyAgent, isBuddyAvailable, setBuddyAgent } from '../buddy/buddyPrefs';
import { WINTER_KEYS } from '../winter/prefs';

const theme = () => document.documentElement.dataset.theme;
/** Wait for the queued saves. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A server that keeps what it is sent, like the PATCH endpoint does. */
function fakeServer(look: InterfaceSettings = {}) {
  const server = { look, sent: [] as AppSettingsUpdate[] };
  setSharedSaver(async (update) => {
    server.sent.push(update);
    const patch = update.interface_settings ?? {};
    server.look = {
      ...server.look,
      ...patch,
      ...(patch.crt && { crt: { ...server.look.crt, ...patch.crt } }),
      ...(patch.winter && { winter: { ...server.look.winter, ...patch.winter } }),
    };
    return { interface_settings: server.look };
  });
  return server;
}

/** The page as the server serves it. */
function pageWith(look: InterfaceSettings) {
  const meta = document.createElement('meta');
  meta.name = 'rtfm-shared-settings';
  meta.content = JSON.stringify(look);
  document.head.append(meta);
}

/** A browser that was used with the version before sharing. */
function usedBrowser(values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
}

beforeEach(() => {
  localStorage.clear();
  resetSharedSettingsForTests();
  document.head.querySelectorAll('meta').forEach((el) => el.remove());
  delete document.documentElement.dataset.theme;
});

afterEach(() => resetSharedSettingsForTests());

describe('which value counts', () => {
  it('uses the default when neither the browser nor the server has one', () => {
    expect(getSavedTheme()).toBe(DEFAULT_THEME_ID);
    applyTheme(getSavedTheme());
    // Painting stores nothing: a later default must reach this browser.
    expect(localStorage.length).toBe(0);
  });

  it('uses the shared value in a browser without its own', () => {
    receiveSharedSettings({
      theme: 'ios',
      crt: { glow: true, scanlines: false },
      map_tint: true,
      winter: { frost: 'fast' },
      buddy: 'clippy',
    });
    expect(getSavedTheme()).toBe('ios');
    expect(getCrtEffect('glow')).toBe(true);
    expect(getCrtEffect('scanlines')).toBe(false);
    expect(getCrtEffect('flicker')).toBe(false); // not chosen: the theme decides
    expect(getCrtMapTint()).toBe(true);
    expect(readSetting('winter', 'frost')).toBe('fast');
    expect(isBuddyAvailable('ios')).toBe(true);
    expect(getBuddyAgent('ios')).toBe('clippy');
  });

  it('prefers the own value, and keeps an unknown theme id', () => {
    receiveSharedSettings({ theme: 'ios' });
    setThisDeviceOnly('theme', true);
    writeSetting('theme', { theme: 'made:7f3a' });
    receiveSharedSettings({ theme: 'light' });
    expect(getSavedTheme()).toBe('made:7f3a');
    expect(readSetting('theme', 'theme')).toBe('made:7f3a');
  });

  it('reads the shared value from the page before anything else', () => {
    localStorage.setItem(SHARED_COPY_KEY, JSON.stringify({ theme: 'light', buddy: 'off' }));
    pageWith({ theme: 'mceu-dark' });
    expect(getSavedTheme()).toBe('mceu-dark');
    // A page that only carries a part (the wardrive page) leaves the rest alone.
    expect(readSetting('buddy', 'buddy')).toBe('off');
  });

  it('falls back to the copy it kept when the page carries none', () => {
    localStorage.setItem(SHARED_COPY_KEY, JSON.stringify({ theme: 'light' }));
    const meta = document.createElement('meta');
    meta.name = 'rtfm-shared-settings';
    document.head.append(meta);
    expect(getSavedTheme()).toBe('light');
  });

  it('knows every choice of the winter layer by its own key', () => {
    for (const [field, key] of Object.entries(OWN_KEYS.winter)) {
      expect(WINTER_KEYS[field as keyof typeof WINTER_KEYS]).toBe(key);
    }
  });
});

describe('the upgrade', () => {
  it('changes nothing in a browser that was used before, whatever is shared', () => {
    usedBrowser({ 'remoteterm-theme': 'light', 'rtfm-winter': '0' });
    pageWith({ theme: 'cyberpunk', winter: { winter: true, fall: true }, crt: { glow: true } });
    expect(getSavedTheme()).toBe('light');
    expect(readSetting('winter', 'winter')).toBe('0');
    // Also what was never chosen here: no snow from another browser.
    expect(readSetting('winter', 'fall')).toBeNull();
    expect(getCrtEffect('glow')).toBe(false);
    expect(ownSettings()).toEqual(['theme', 'crt', 'map_tint', 'winter', 'buddy']);
    // Sounds were on the server already: they go on following it.
    expect(isOwnSetting('sounds')).toBe(false);
  });

  it('counts the default theme as used: every start of the old version stored it', () => {
    usedBrowser({ 'remoteterm-theme': 'original' });
    receiveSharedSettings({ theme: 'light' });
    expect(getSavedTheme()).toBe('original');
  });

  it('lets a fresh browser follow, without asking', () => {
    usedBrowser({ 'rtfm-buddy-tour': '{"status":"offer"}', 'rtfm-winter-shovel': '1' });
    receiveSharedSettings({ theme: 'light' });
    expect(getSavedTheme()).toBe('light');
    expect(isQuestionOpen()).toBe(false);
  });

  it('asks at the first change only, and only an upgraded browser', () => {
    usedBrowser({ 'remoteterm-theme': 'light' });
    fakeServer();
    const ask = vi.fn();
    onFollowQuestion(ask);
    applyTheme(getSavedTheme());
    expect(ask).not.toHaveBeenCalled(); // a page start is not a change
    applyTheme('ios');
    expect(ask).toHaveBeenCalledTimes(1);
    answerFollowQuestion(false);
    applyTheme('light');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(isOwnSetting('theme')).toBe(true);
    expect(getSavedTheme()).toBe('light');
  });

  it('answered yes: the change is shared, gaps are filled, the rest is taken over', async () => {
    usedBrowser({ 'remoteterm-theme': 'light', 'rtfm-winter': '0', 'remoteterm-crt-glow': '1' });
    const server = fakeServer({ theme: 'cyberpunk', winter: { winter: true } });
    receiveSharedSettings(server.look);
    applyTheme('ios');
    expect(server.sent).toEqual([]); // nothing leaves before the answer
    answerFollowQuestion(true);
    await settled();
    expect(ownSettings()).toEqual([]);
    expect(server.look.theme).toBe('ios');
    expect(server.look.crt?.glow).toBe(true); // nobody shared CRT effects yet
    expect(server.look.winter).toEqual({ winter: true }); // shared before: taken over
    expect(readSetting('winter', 'winter')).toBe('1');
    expect(isQuestionOpen()).toBe(false);
  });

  it('does not raise the question for what the app stores by itself', () => {
    usedBrowser({ 'remoteterm-theme': 'light' });
    const ask = vi.fn();
    onFollowQuestion(ask);
    writeUnasked('winter', { snowman: '1' });
    expect(ask).not.toHaveBeenCalled();
    expect(localStorage.getItem('rtfm-winter-snowman')).toBe('1');
  });
});

describe('changing a setting', () => {
  it('goes to the server while following, only the field that changed', async () => {
    const server = fakeServer({ crt: { glow: false } });
    receiveSharedSettings(server.look);
    setCrtEffect('scanlines', true);
    expect(getCrtEffect('scanlines')).toBe(true); // at once, not after the answer
    await settled();
    expect(server.sent).toEqual([{ interface_settings: { crt: { scanlines: true } } }]);
    expect(localStorage.getItem('remoteterm-crt-scanlines')).toBeNull();
  });

  it('stays here with "this device only"', async () => {
    const server = fakeServer({ theme: 'ios' });
    receiveSharedSettings(server.look);
    setThisDeviceOnly('theme', true);
    expect(getSavedTheme()).toBe('ios'); // starts from what was in force
    applyTheme('light');
    await settled();
    expect(server.sent).toEqual([]);
    expect(localStorage.getItem('remoteterm-theme')).toBe('light');
    expect(isOwnSetting('buddy')).toBe(false);
  });

  it('does not store what a paint of the present theme passes', () => {
    receiveSharedSettings({ theme: 'ios' });
    const server = fakeServer();
    applyTheme(getSavedTheme());
    expect(server.sent).toEqual([]);
    expect(localStorage.getItem('remoteterm-theme')).toBeNull();
  });

  it('ignores an older server copy while a save is on its way', async () => {
    let answer: (v: { interface_settings: InterfaceSettings }) => void = () => {};
    setSharedSaver(() => new Promise((resolve) => (answer = resolve)));
    applyTheme('ios');
    await settled();
    receiveSharedSettings({ theme: 'light', buddy: 'off' });
    expect(getSavedTheme()).toBe('ios');
    expect(readSetting('buddy', 'buddy')).toBe('off');
    answer({ interface_settings: { theme: 'ios' } });
    await settled();
    receiveSharedSettings({ theme: 'light' });
    expect(getSavedTheme()).toBe('light');
  });

  it('goes back when the save fails, and says so', async () => {
    receiveSharedSettings({ theme: 'light' });
    followSharedLook();
    setSharedSaver(() => Promise.reject(new Error('offline')));
    const failed = vi.fn();
    onSharedSaveError(failed);
    applyTheme('ios');
    expect(theme()).toBe('ios');
    await settled();
    expect(failed).toHaveBeenCalledTimes(1);
    expect(theme()).toBe('light');
  });

  it('shares the buddy, off included', async () => {
    const server = fakeServer();
    setBuddyAgent('clippy');
    setBuddyAgent(null);
    await settled();
    expect(server.look.buddy).toBe('off');
    expect(getBuddyAgent('windows-95')).toBeNull();
  });
});

describe('following live', () => {
  it('does not bring back the look of a page that was opened long ago', () => {
    usedBrowser({ 'remoteterm-theme': 'light' });
    pageWith({ theme: 'ios' });
    followSharedLook();
    // Another tab knows better by now, and stops keeping its own theme.
    localStorage.setItem(SHARED_COPY_KEY, JSON.stringify({ theme: 'cyberpunk' }));
    localStorage.setItem(OWN_LIST_KEY, JSON.stringify({ own: [], ask: false }));
    expect(getSavedTheme()).toBe('cyberpunk');
  });

  it('repaints when the shared look changes, not when this browser has its own', () => {
    followSharedLook();
    receiveSharedSettings({ theme: 'ios' });
    expect(theme()).toBe('ios');
    setThisDeviceOnly('theme', true);
    receiveSharedSettings({ theme: 'light' });
    expect(theme()).toBe('ios');
    setThisDeviceOnly('theme', false);
    expect(theme()).toBe('light');
  });

  it('names only the settings that changed', () => {
    receiveSharedSettings({ theme: 'ios', winter: { fall: true } });
    const changed = vi.fn();
    onSharedChange(changed);
    receiveSharedSettings({ theme: 'ios', winter: { fall: false }, crt: { glow: null } });
    expect(changed.mock.calls).toEqual([[['winter']]]);
  });

  it('follows another tab of the same browser', () => {
    followSharedLook();
    const before = JSON.stringify({ theme: 'light' });
    const after = JSON.stringify({ theme: 'ios' });
    localStorage.setItem(SHARED_COPY_KEY, after);
    window.dispatchEvent(
      new StorageEvent('storage', { key: SHARED_COPY_KEY, oldValue: before, newValue: after })
    );
    expect(theme()).toBe('ios');

    localStorage.setItem('remoteterm-theme', 'cyberpunk');
    localStorage.setItem(OWN_LIST_KEY, JSON.stringify({ own: ['theme'], ask: false }));
    window.dispatchEvent(new StorageEvent('storage', { key: OWN_LIST_KEY }));
    expect(theme()).toBe('cyberpunk');
  });
});

describe('the two actions for all settings', () => {
  it('"use these settings on all my devices" makes this browser the example', async () => {
    usedBrowser({
      'remoteterm-theme': 'light',
      'rtfm-winter': '0',
      'rtfm-buddy-agent': 'off',
    });
    const server = fakeServer({ theme: 'ios', winter: { winter: true, frost: 'fast' } });
    receiveSharedSettings(server.look);
    shareSettingsFromHere();
    await settled();
    expect(server.look.theme).toBe('light');
    expect(server.look.buddy).toBe('off');
    // The whole group: what is not chosen here is cleared there.
    expect(server.look.winter?.winter).toBe(false);
    expect(server.look.winter?.frost).toBeNull();
    expect(ownSettings()).toEqual([]);
    expect(getSavedTheme()).toBe('light');
  });

  it('takes own sounds along', async () => {
    const server = fakeServer();
    setThisDeviceOnly('sounds', true, { events: '{"dm":{"enabled":true}}', volume: '40' });
    writeOwnSounds({ volume: '55' });
    shareSettingsFromHere();
    await settled();
    expect(server.sent).toEqual([
      { sound_events: { dm: { enabled: true } }, mention_sound_volume: 55 },
    ]);
    expect(isOwnSetting('sounds')).toBe(false);
  });

  it('"follow the shared settings here" drops the own values', async () => {
    usedBrowser({ 'remoteterm-theme': 'light', 'rtfm-winter': '1' });
    const server = fakeServer({ theme: 'ios', winter: { winter: false } });
    receiveSharedSettings(server.look);
    followAllSharedSettings();
    await settled();
    expect(getSavedTheme()).toBe('ios');
    expect(readSetting('winter', 'winter')).toBe('0');
    expect(server.sent).toEqual([]);
    expect(isQuestionOpen()).toBe(false);
  });

  it('keeps the look when there is nothing to follow yet, by sharing it', async () => {
    usedBrowser({ 'remoteterm-theme': 'light' });
    const server = fakeServer();
    followAllSharedSettings();
    await settled();
    expect(getSavedTheme()).toBe('light');
    expect(server.sent).toEqual([{ interface_settings: { theme: 'light' } }]);
  });

  it('keeps its own values when that cannot be saved', async () => {
    usedBrowser({ 'remoteterm-theme': 'light' });
    setSharedSaver(() => Promise.reject(new Error('offline')));
    shareSettingsFromHere();
    await settled();
    expect(isOwnSetting('theme')).toBe(true);
    expect(getSavedTheme()).toBe('light');
  });
});
