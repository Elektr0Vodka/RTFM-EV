import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setMadeTheme } from '../lib/themes/madeThemes';
import { FONT_STACKS, tokenValue } from '../lib/themes/paintTheme';
import { COLOR_TOKENS, THEME_SCHEMA, type MadeTheme } from '../lib/themes/parseTheme';
import { applyPopoutSkin } from '../popout/popoutSkin';
import { applyCvdMode } from '../utils/accessibility';
import { getCrtEffect, setCrtEffect } from '../utils/crt';
import { contrastRatio, hslTripletToHex } from '../utils/cvd/colorMath';
import { resetSharedSettingsForTests } from '../utils/sharedSettings';
import {
  applyTheme,
  getEffectiveTheme,
  getSavedTheme,
  getThemeLayout,
  initFollowOSListener,
  resolveTheme,
  THEMES,
} from '../utils/theme';

const ID = 'made:7f3a';
const root = document.documentElement;
const style = () => document.getElementById('rtfm-made-theme') as HTMLStyleElement | null;
const rules = () => [...(style()?.sheet?.cssRules ?? [])] as CSSStyleRule[];
const painted = (name: string) =>
  rules()
    .map((rule) => rule.style.getPropertyValue(name))
    .filter(Boolean)
    .pop();

function theme(over: Partial<MadeTheme> = {}): MadeTheme {
  return {
    format: THEME_SCHEMA.format,
    version: 1,
    name: 'Test',
    variants: { dark: { base: 'light', colors: { background: '#102030', primary: '#4080c0' } } },
    ...over,
  };
}

let osLight = false;
let osListener: () => void = () => {};
vi.stubGlobal('matchMedia', () => ({
  get matches() {
    return osLight;
  },
  addEventListener: (_: string, listener: () => void) => (osListener = listener),
}));
initFollowOSListener();

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('rtfm-own-settings', '{"own":["theme","crt"],"ask":false}');
  resetSharedSettingsForTests();
  osLight = false;
  document.head.innerHTML = '<meta name="theme-color" content="" />';
});
afterEach(() => {
  setMadeTheme(ID, null);
  applyCvdMode('off');
  applyTheme('original');
});

describe('painting a made theme', () => {
  it('keeps its base in data-theme and puts its values over it', () => {
    setMadeTheme(ID, theme());
    applyTheme(ID);
    expect(getSavedTheme()).toBe(ID);
    expect(root.dataset.theme).toBe('light');
    expect(getEffectiveTheme()).toBe('light');
    expect(painted('--background')).toBe('210 50% 12.55%');
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#102030'
    );
    // Not inline: the colourblind mode owns those.
    expect(root.style.getPropertyValue('--background')).toBe('');
  });

  it('leaves nothing behind when a built-in theme comes back', () => {
    const before = root.getAttributeNames().sort();
    setMadeTheme(
      ID,
      theme({
        fonts: { heading: 'courier' },
        shape: { radius: 0, borderWidth: 2, borderStyle: 'dashed', shadow: 'glow' },
        effects: { glow: true },
      })
    );
    applyTheme(ID);
    expect(root.dataset).toMatchObject({
      madeTheme: '',
      madeHeading: '',
      madeRadius: '',
      madeBorderWidth: '2',
      madeBorderStyle: 'dashed',
      madeShadow: 'glow',
      madeEffects: 'glow',
    });
    applyTheme('original');
    expect(root.getAttributeNames().sort()).toEqual(
      expect.arrayContaining(before.filter((name) => name !== 'data-theme'))
    );
    expect(root.getAttributeNames().filter((name) => name.startsWith('data-made'))).toEqual([]);
    expect(style()).toBeNull();
  });

  it('never makes a style element for a built-in theme', () => {
    for (const { id } of THEMES) {
      applyTheme(id);
      expect(style()).toBeNull();
    }
  });

  it('resolves the pairs that follow the system, and an unknown made theme to Original', () => {
    expect(resolveTheme('mceu-follow-os')).toEqual({ base: 'mceu-dark', made: null });
    expect(resolveTheme('follow-os')).toEqual({ base: 'original', made: null });
    osLight = true;
    expect(resolveTheme('mceu-follow-os')).toEqual({ base: 'mceu-light', made: null });
    expect(resolveTheme('follow-os')).toEqual({ base: 'light', made: null });
    expect(resolveTheme(ID)).toEqual({ base: 'original', made: null });
  });

  it('is the default theme while it is not known, and keeps the choice', () => {
    applyTheme(ID);
    expect(root.dataset.theme).toBeUndefined();
    expect(getSavedTheme()).toBe(ID);
    setMadeTheme(ID, theme());
    applyTheme(getSavedTheme());
    expect(root.dataset.theme).toBe('light');
  });

  it('writes only what the tables and numbers give', () => {
    setMadeTheme(
      ID,
      theme({
        variants: {
          dark: {
            base: 'mceu-dark',
            colors: Object.fromEntries(COLOR_TOKENS.map((token, i) => [token, `#0000${10 + i}`])),
          },
        },
        fonts: { sans: 'plex-mono', heading: 'plex-mono', mono: 'plex-mono' },
        shape: { radius: 20 },
      })
    );
    applyTheme(ID);
    const names = rules().flatMap((rule) => [...rule.style]);
    expect(names.length).toBeGreaterThan(COLOR_TOKENS.length);
    for (const name of names) {
      const value = painted(name) ?? '';
      if (name.includes('font')) expect(Object.values(FONT_STACKS)).toContain(value);
      else expect(value).toMatch(/^(hsl\()?[\d.]+ [\d.]+% [\d.]+%\)?$|^1\.25rem$/);
    }
  });

  it('has a stack for every font of the schema, with no address in it', () => {
    expect(Object.keys(FONT_STACKS).sort()).toEqual([...THEME_SCHEMA.fonts].sort());
    expect(Object.values(FONT_STACKS).join()).not.toMatch(/url|http|[;{}]/);
  });

  it('gives back exactly the colour that was picked', () => {
    for (let i = 0; i < 0xffffff; i += 40_009) {
      const hex = `#${i.toString(16).padStart(6, '0')}`;
      expect(hslTripletToHex(tokenValue('primary', hex))).toBe(hex);
    }
    expect(tokenValue('cat-sky', '#ff0000')).toBe('hsl(0 100% 50%)');
  });
});

describe('a made theme with a light and a dark version', () => {
  it('follows the system, also when that changes', () => {
    setMadeTheme(
      ID,
      theme({
        variants: {
          light: { base: 'mceu-light', colors: {} },
          dark: { base: 'crt-green', colors: {} },
        },
      })
    );
    applyTheme(ID);
    expect(root.dataset.theme).toBe('crt-green');
    expect(getThemeLayout()).toBe('classic');
    osLight = true;
    osListener();
    expect(root.dataset.theme).toBe('mceu-light');
    expect(getThemeLayout()).toBe('atlas');
  });

  it('shows the version it has when there is only one', () => {
    osLight = true;
    setMadeTheme(ID, theme());
    applyTheme(ID);
    expect(root.dataset.theme).toBe('light');
  });
});

describe('what goes over a made theme', () => {
  it('colourblind mode: inline status colours, and the tone of the made card', () => {
    setMadeTheme(
      ID,
      theme({ variants: { dark: { base: 'light', colors: { success: '#010203' } } } })
    );
    applyTheme(ID);
    applyCvdMode('deutan');
    expect(painted('--success')).toBeTruthy();
    expect(root.style.getPropertyValue('--success')).not.toBe('');
    applyCvdMode('off');
    expect(root.style.getPropertyValue('--success')).toBe('');
  });

  it('reading font: outranks the font rule', () => {
    setMadeTheme(ID, theme({ fonts: { sans: 'courier' } }));
    applyTheme(ID);
    const fontRule = rules().find((rule) => rule.style.getPropertyValue('--font-sans'));
    // One attribute; accessibility.css has one attribute and the element.
    expect(fontRule?.selectorText).toBe(':root[data-made-theme]');
    expect(readFileSync('src/accessibility.css', 'utf-8')).toContain(
      "html:root[data-reading-font='lexend'] {"
    );
  });

  it('CRT switches: the theme gives the start, the user decides', () => {
    setMadeTheme(ID, theme({ effects: { scanlines: true } }));
    applyTheme(ID);
    expect(getCrtEffect('scanlines')).toBe(true);
    expect(getCrtEffect('glow')).toBe(false);
    setCrtEffect('scanlines', false);
    expect(root.getAttribute('data-crt-scanlines')).toBe('0');
    // Without a word about effects the base decides, as for a built-in theme.
    setMadeTheme(ID, theme({ variants: { dark: { base: 'crt-green', colors: {} } } }));
    applyTheme(ID);
    expect(getCrtEffect('glow')).toBe(true);
  });

  it('chat popup skins: a skin of its own takes the made theme off', () => {
    setMadeTheme(ID, theme());
    applyTheme(ID);
    applyPopoutSkin('mirc');
    expect(root.dataset.theme).toBe('mirc');
    expect(style()).toBeNull();
    applyPopoutSkin('theme');
    expect(root.dataset.theme).toBe('light');
    expect(painted('--primary')).toBeTruthy();
  });
});

describe('a made theme on an MCEU base', () => {
  const on = (colors: Record<string, string>) => {
    setMadeTheme(ID, theme({ variants: { dark: { base: 'mceu-dark', colors } } }));
    applyTheme(ID);
  };

  it('takes the accent along to tinted text and the sidebar', () => {
    on({ primary: '#20c060', card: '#101418' });
    const ink = painted('--mceu-accent-ink');
    expect(contrastRatio(hslTripletToHex(ink ?? ''), '#101418')).toBeGreaterThan(4.5);
    expect(painted('--sidebar-icon-active-color')).toBe(tokenValue('cat-sky', '#20c060'));
  });

  it('keeps a sidebar colour that was set by hand', () => {
    on({ primary: '#20c060', 'sidebar-icon-active-color': '#ffffff' });
    expect(painted('--sidebar-icon-active-color')).toBe('hsl(0 0% 100%)');
  });

  it('changes nothing it has no source for', () => {
    on({ background: '#000000' });
    expect(rules().flatMap((rule) => [...rule.style])).toEqual(['--background']);
  });
});

describe('themes-made.css', () => {
  it('only holds rules that wait for a made theme', () => {
    const css = readFileSync('src/themes-made.css', 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...css.matchAll(/([^{};]+)\{/g)].map((m) => m[1].trim());
    const top = selectors.filter((s) => !s.startsWith('@media') && !s.startsWith('.border'));
    expect(top.length).toBeGreaterThan(10);
    for (const selector of top) expect(selector).toMatch(/^(:where\()?:root\[data-made-/);
  });

  it('has a rule for every shadow and line style of the schema', () => {
    const css = readFileSync('src/themes-made.css', 'utf-8');
    for (const shadow of THEME_SCHEMA.shape.shadow) {
      expect(css).toContain(`[data-made-shadow='${shadow}']`);
    }
    for (const line of THEME_SCHEMA.shape.borderStyle.filter((s) => s !== 'solid')) {
      expect(css).toContain(`[data-made-border-style='${line}']`);
    }
    const [min, max] = THEME_SCHEMA.shape.borderWidth;
    for (let w = min; w <= max; w++) expect(css).toContain(`[data-made-border-width='${w}']`);
  });
});
