import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { paintMadeTheme } from '../lib/themes/paintTheme';
import { applyPopoutSkin, getSavedPopoutSkin } from '../popout/popoutSkin';
import { resetMadeThemesForTests } from '../lib/themes/madeThemes';
import { resetSharedSettingsForTests } from '../utils/sharedSettings';
import { applyTheme, getSavedTheme } from '../utils/theme';

/** The inline script that sets the theme before the first paint. */
function headScript(page: string): string {
  const html = new DOMParser().parseFromString(readFileSync(page, 'utf-8'), 'text/html');
  const script = [...html.querySelectorAll('script')]
    .map((element) => element.textContent)
    .find((text) => text.includes('first paint'));
  if (!script) throw new Error(`${page} has no first-paint script`);
  return script;
}

const painted = () => document.documentElement.dataset.theme;
/** The background a made theme puts on the page. */
const made = () =>
  [...(document.querySelector<HTMLStyleElement>('#rtfm-made-theme')?.sheet?.cssRules ?? [])]
    .map((rule) => (rule as CSSStyleRule).style.getPropertyValue('--background'))
    .join('');
const own = (list: string[]) => JSON.stringify({ own: list, ask: false });

const KEPT = {
  'rtfm-made-theme': JSON.stringify({
    id: 'made:7f3a',
    theme: {
      format: 'rtfm-ev-theme',
      version: 1,
      name: 'Kept',
      variants: { dark: { base: 'ios', colors: { background: '#102030' } } },
    },
    base: 'ios',
    background: '210 50% 12.55%',
  }),
};

const CASES: [string, { stored?: Record<string, string>; page?: string; popout?: boolean }][] = [
  ['nothing anywhere', {}],
  ['fresh browser, shared theme', { page: '{"theme":"ios","crt":null}' }],
  ['fresh browser, no shared theme', { page: '{"theme":null}' }],
  ['used before sharing', { stored: { 'remoteterm-theme': 'light' }, page: '{"theme":"ios"}' }],
  [
    'this device only',
    {
      stored: { 'remoteterm-theme': 'cyberpunk', 'rtfm-own-settings': own(['theme']) },
      page: '{"theme":"ios"}',
    },
  ],
  [
    'follows, with an old own value left',
    {
      stored: { 'remoteterm-theme': 'cyberpunk', 'rtfm-own-settings': own(['winter']) },
      page: '{"theme":"ios"}',
    },
  ],
  [
    'an outdated copy',
    { stored: { 'rtfm-shared-settings': '{"theme":"light"}' }, page: '{"theme":"ios"}' },
  ],
  ['only the copy', { stored: { 'rtfm-shared-settings': '{"theme":"light"}' } }],
  ['follow the OS', { page: '{"theme":"follow-os"}' }],
  ['a theme this build does not know', { page: '{"theme":"made:7f3a"}' }],
  ['a made theme this browser kept', { page: '{"theme":"made:7f3a"}', stored: KEPT }],
  ['another made theme than the kept one', { page: '{"theme":"made:9999"}', stored: KEPT }],
  ['the default theme', { page: '{"theme":"original"}' }],
  ['a new install', { page: '{"theme":"mceu-follow-os"}' }],
  [
    'a deleted made theme of this browser on a new install',
    {
      stored: { 'remoteterm-theme': 'made:7f3a', 'rtfm-own-settings': own(['theme']) },
      page: '{"theme":"mceu-follow-os"}',
    },
  ],
  ['chat window, its own skin', { page: '{"theme":"ios"}', popout: true }],
  [
    'chat window with the app theme',
    { stored: { 'rtfm-popout-skin': 'theme' }, page: '{"theme":"ios"}', popout: true },
  ],
];

describe('the theme of the first paint', () => {
  it('takes nothing but numbers for the background', () => {
    const kept = { id: 'made:7f3a', base: 'ios', background: 'url(https://evil.example/x)' };
    localStorage.setItem('rtfm-made-theme', JSON.stringify(kept));
    localStorage.setItem('rtfm-shared-settings', '{"theme":"made:7f3a"}');
    const meta = document.createElement('meta');
    meta.name = 'rtfm-shared-settings';
    document.head.append(meta);
    new Function(headScript('index.html'))();
    expect(painted()).toBe('ios');
    expect(made()).toBe('');
  });

  beforeEach(() => {
    localStorage.clear();
    resetSharedSettingsForTests();
    resetMadeThemesForTests();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('light') }));
  });
  afterEach(() => {
    document.head.querySelector('meta[name="rtfm-shared-settings"]')?.remove();
    delete document.documentElement.dataset.theme;
    paintMadeTheme(null);
    window.history.replaceState(null, '', '/');
    vi.unstubAllGlobals();
    resetSharedSettingsForTests();
  });

  it('comes from the same script on both pages', () => {
    expect(headScript('wardrive.html')).toBe(headScript('index.html'));
  });

  it.each(CASES)('is the one the app sets: %s', (_name, { stored = {}, page = '', popout }) => {
    for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, value);
    const meta = document.createElement('meta');
    meta.name = 'rtfm-shared-settings';
    meta.content = page;
    document.head.append(meta);
    if (popout) window.history.replaceState(null, '', '/?popout=chat');
    const before = JSON.stringify(localStorage);

    new Function(headScript('index.html'))();
    const first = painted();
    const background = made();
    expect(JSON.stringify(localStorage)).toBe(before);

    delete document.documentElement.dataset.theme;
    applyTheme(getSavedTheme());
    if (popout) applyPopoutSkin(getSavedPopoutSkin());
    expect(first).toBe(painted());
    expect(background).toBe(made());
  });
});
