import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resetSharedSettingsForTests } from '../utils/sharedSettings';
import {
  FOLLOW_OS_THEME_ID,
  MCEU_FOLLOW_OS_THEME_ID,
  THEMES,
  applyTheme,
  getEffectiveTheme,
  getSavedTheme,
  getThemeLayout,
  initFollowOSListener,
} from '../utils/theme';

const originalMatchMedia = globalThis.matchMedia;

function stubPrefersLight(isLight: boolean) {
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes('light') ? isLight : !isLight,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

describe('theme module', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSharedSettingsForTests();
    // A browser with its own choice: that is what is stored under these keys.
    localStorage.setItem('rtfm-own-settings', JSON.stringify({ own: ['theme'], ask: false }));
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    globalThis.matchMedia = originalMatchMedia;
  });

  it('exposes an OS-following theme in the selectable list', () => {
    const followOS = THEMES.find((t) => t.id === FOLLOW_OS_THEME_ID);
    expect(followOS).toBeDefined();
    expect(followOS?.name).toBeTruthy();
  });

  it('applyTheme("follow-os") resolves to light when OS prefers light', () => {
    stubPrefersLight(true);

    applyTheme(FOLLOW_OS_THEME_ID);

    // Saved value is the follow-os preference, but the DOM reflects the resolved theme.
    expect(localStorage.getItem('remoteterm-theme')).toBe(FOLLOW_OS_THEME_ID);
    expect(getSavedTheme()).toBe(FOLLOW_OS_THEME_ID);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(getEffectiveTheme()).toBe('light');
  });

  it('applyTheme("follow-os") resolves to original (dark) when OS prefers dark', () => {
    stubPrefersLight(false);

    applyTheme(FOLLOW_OS_THEME_ID);

    expect(localStorage.getItem('remoteterm-theme')).toBe(FOLLOW_OS_THEME_ID);
    // Original has no data-theme attribute, it's the default.
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(getEffectiveTheme()).toBe('original');
  });

  it.each([
    [true, 'mceu-light'],
    [false, 'mceu-dark'],
  ])('the MCEU pair resolves by the system preference (light: %s)', (light, effective) => {
    stubPrefersLight(light);

    applyTheme(MCEU_FOLLOW_OS_THEME_ID);

    expect(getSavedTheme()).toBe(MCEU_FOLLOW_OS_THEME_ID);
    expect(document.documentElement.dataset.theme).toBe(effective);
    expect(getEffectiveTheme()).toBe(effective);
    expect(getThemeLayout()).toBe('atlas');
    expect(THEMES.some((t) => t.id === MCEU_FOLLOW_OS_THEME_ID)).toBe(true);
  });

  it('the MCEU pair changes with the system while the app is open', () => {
    let light = false;
    let changed = () => {};
    Object.defineProperty(globalThis, 'matchMedia', {
      configurable: true,
      value: () => ({
        get matches() {
          return light;
        },
        addEventListener: (_type: string, listener: () => void) => {
          changed = listener;
        },
      }),
    });
    initFollowOSListener();
    applyTheme(MCEU_FOLLOW_OS_THEME_ID);
    expect(document.documentElement.dataset.theme).toBe('mceu-dark');

    light = true;
    changed();

    expect(document.documentElement.dataset.theme).toBe('mceu-light');
  });

  it('exposes the four CRT phosphor themes in the selectable list', () => {
    for (const id of ['crt-green', 'crt-amber', 'crt-white', 'crt-blue']) {
      expect(THEMES.find((t) => t.id === id)).toBeDefined();
    }
  });

  it('applyTheme("crt-amber") stamps the theme and turns effects on by default', () => {
    applyTheme('crt-amber');
    expect(document.documentElement.dataset.theme).toBe('crt-amber');
    expect(localStorage.getItem('remoteterm-theme')).toBe('crt-amber');
    // Effects default on under a CRT theme (see crt.ts).
    expect(document.documentElement.getAttribute('data-crt-scanlines')).toBe('1');
  });

  it('exposes the MCEU light and dark themes in the selectable list', () => {
    for (const id of ['mceu-light', 'mceu-dark']) {
      expect(THEMES.find((t) => t.id === id)).toBeDefined();
    }
  });

  it('applyTheme("mceu-dark") stamps the theme, keeps CRT effects off and sets the meta colour', () => {
    const meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head.appendChild(meta);

    applyTheme('mceu-dark');

    expect(document.documentElement.dataset.theme).toBe('mceu-dark');
    expect(localStorage.getItem('remoteterm-theme')).toBe('mceu-dark');
    expect(getEffectiveTheme()).toBe('mceu-dark');
    expect(document.documentElement.getAttribute('data-crt-scanlines')).not.toBe('1');
    expect(meta.getAttribute('content')).toBe('#121317');

    meta.remove();
  });

  it('migrates a saved "crt" theme to the matching phosphor theme and persists it', () => {
    localStorage.setItem('remoteterm-theme', 'crt');
    localStorage.setItem('remoteterm-crt-phosphor', 'blue');
    expect(getSavedTheme()).toBe('crt-blue');
    expect(localStorage.getItem('remoteterm-theme')).toBe('crt-blue');
  });

  it('applyTheme updates the PWA meta theme-color to match the effective theme', () => {
    // Seed the meta tag (jsdom base template has none).
    const meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute('content', '#000000');
    document.head.appendChild(meta);

    stubPrefersLight(true);
    applyTheme(FOLLOW_OS_THEME_ID);
    // Light theme's metaThemeColor
    expect(meta.getAttribute('content')).toBe('#F8F7F4');

    stubPrefersLight(false);
    applyTheme(FOLLOW_OS_THEME_ID);
    // Original theme's metaThemeColor
    expect(meta.getAttribute('content')).toBe('#111419');

    meta.remove();
  });
});
