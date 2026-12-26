// Puts a made theme on the page. The built-in theme it builds on stays in
// `data-theme`, so its own rules, the CRT effects and the buddy keep working;
// the values of the made theme go over it.
//
// Two rules in one <style>, filled one property at a time through the browser's
// style object: property names come from the schema, values are written from
// numbers or picked from the tables below. No text of a theme gets into CSS.
//
// The order of what wins, which the selectors below are chosen for:
//   built-in theme  <  made theme  <  reading font, colourblind mode
// Reading font: `html:root[data-reading-font]` (accessibility.css) outranks
// FONT_RULE. Colourblind mode writes inline properties. The light-surface tokens
// in index.css, `:root[data-tone='light']`, are outranked by COLOR_RULE.

import { hexToHsl } from '../../utils/cvd/colorMath';
import {
  THEME_SCHEMA,
  type FontRole,
  type MadeTheme,
  type ThemeColors,
  type ThemeVersion,
} from './parseTheme';

const FONT_RULE = ':root[data-made-theme]';
const COLOR_RULE = ':root[data-made-theme][data-made-theme]';
const STYLE_ID = 'rtfm-made-theme';

// The flag font only holds flag emoji (see --font-sans in index.css).
const FLAGS = "'Twemoji Country Flags'";
/** Every font a theme can name. All ship with the app or are on the device. */
export const FONT_STACKS: Readonly<Record<string, string>> = {
  system: `${FLAGS}, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`,
  figtree: `${FLAGS}, 'Figtree', system-ui, sans-serif`,
  bricolage: `${FLAGS}, 'Bricolage Grotesque', system-ui, sans-serif`,
  'plex-sans': `${FLAGS}, 'IBM Plex Sans', system-ui, sans-serif`,
  atkinson: `${FLAGS}, 'Atkinson Hyperlegible', system-ui, sans-serif`,
  lexend: `${FLAGS}, 'Lexend', system-ui, sans-serif`,
  aldrich: `${FLAGS}, 'Aldrich', system-ui, sans-serif`,
  tahoma: `${FLAGS}, Tahoma, 'Segoe UI', sans-serif`,
  'system-mono': `${FLAGS}, ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace`,
  'jetbrains-mono': `${FLAGS}, 'JetBrains Mono', ui-monospace, Consolas, monospace`,
  'plex-mono': `${FLAGS}, 'IBM Plex Mono', ui-monospace, Consolas, monospace`,
  courier: `${FLAGS}, 'Courier New', 'Lucida Console', monospace`,
};

const FONT_PROPERTIES: Record<FontRole, string> = {
  sans: '--font-sans',
  heading: '--made-font-heading',
  mono: '--font-mono',
};

type Hsl = [number, number, number];

const triplet = ([h, s, l]: Hsl): string => {
  const n = (value: number) => String(Math.round(value * 100) / 100);
  return `${n(h)} ${n(s)}% ${n(l)}%`;
};

const WHOLE = new Set(
  Object.entries(THEME_SCHEMA.colors).flatMap(([group, tokens]) =>
    THEME_SCHEMA.wholeColors.includes(group) ? tokens : []
  )
);

/** `#rrggbb` in the form the token is used in: `H S% L%`, or a whole colour. */
export function tokenValue(token: string, hex: string): string {
  const value = triplet(hexToHsl(hex));
  return WHOLE.has(token) ? `hsl(${value})` : value;
}

/**
 * The MCEU themes have colours of their own beside the common tokens. They
 * follow the colour they were taken from when a made theme changes that one;
 * otherwise an old accent would stay on tinted text and the sidebar.
 */
function mceuFollowers(base: string, colors: ThemeColors): [string, string][] {
  if (!base.startsWith('mceu-')) return [];
  const out: [string, string][] = [];
  const dark = colors.card ? hexToHsl(colors.card)[2] < 50 : base === 'mceu-dark';
  const shift = (name: string, source: string, change: (l: number) => number) => {
    if (!colors[source]) return;
    const [h, s, l] = hexToHsl(colors[source]);
    out.push([name, triplet([h, s, Math.min(100, Math.max(0, change(l)))])]);
  };
  const same = (l: number) => l;
  const ink = (l: number) => (dark ? l + (100 - l) * 0.5 : l * 0.72);
  shift('--mceu-accent-ink', 'primary', ink);
  shift('--mceu-accent-hover', 'primary', (l) => l * (dark ? 0.9 : 0.83));
  shift('--mceu-surface-2', 'card', (l) => (dark ? l + 3 : l - 3));
  shift('--mceu-line-2', 'border', (l) => (dark ? l - 2 : l + 4));
  shift('--mceu-ok-ink', 'success', same);
  shift('--mceu-bad-ink', 'toast-error-foreground', same);
  shift('--mceu-selected', dark ? 'msg-outgoing' : 'card', same);
  if (dark) shift('--mceu-selected-foreground', 'primary', ink);
  else shift('--mceu-selected-foreground', 'foreground', same);
  for (const [token, source] of [
    ['sidebar-icon-color', 'secondary-foreground'],
    ['sidebar-icon-hover-color', 'foreground'],
    ['sidebar-icon-active-color', 'primary'],
    ['sidebar-label-color', 'secondary-foreground'],
  ]) {
    if (!colors[token] && colors[source])
      out.push([`--${token}`, tokenValue(token, colors[source])]);
  }
  return out;
}

/** Every colour property of one version of a theme. */
export function colorProperties({ base, colors }: ThemeVersion): [string, string][] {
  return [
    ...mceuFollowers(base, colors),
    ...Object.entries(colors).map(([token, hex]): [string, string] => [
      `--${token}`,
      tokenValue(token, hex),
    ]),
  ];
}

function fontProperties(theme: MadeTheme): [string, string][] {
  const out = Object.entries(theme.fonts ?? {}).map(([role, font]): [string, string] => [
    FONT_PROPERTIES[role as FontRole],
    FONT_STACKS[font],
  ]);
  const radius = theme.shape?.radius;
  // rem, so corners grow with the user's font size as the built-in ones do.
  if (radius !== undefined) out.push(['--radius', `${radius / 16}rem`]);
  return out;
}

/** The switches the rules in themes-made.css wait for; null takes one away. */
function attributes(theme: MadeTheme | null): Record<string, string | null> {
  const { shape, fonts, effects } = theme ?? {};
  return {
    'data-made-theme': theme && '',
    'data-made-heading': fonts?.heading ? '' : null,
    'data-made-radius': shape?.radius === undefined ? null : '',
    'data-made-border-width': shape?.borderWidth ? String(shape.borderWidth) : null,
    'data-made-border-style': shape?.borderStyle ?? null,
    'data-made-shadow': shape?.shadow ?? null,
    // What the CRT switches show until the user sets one (utils/crt.ts).
    'data-made-effects': effects
      ? THEME_SCHEMA.effects.filter((effect) => effects[effect]).join(' ')
      : null,
  };
}

function styleSheet(): CSSStyleSheet | null {
  let element = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!element) {
    element = document.createElement('style');
    element.id = STYLE_ID;
    document.head.append(element);
  }
  return element.sheet;
}

function fill(sheet: CSSStyleSheet, selector: string, properties: [string, string][]): void {
  const index = sheet.insertRule(`${selector} {}`, sheet.cssRules.length);
  const rule = sheet.cssRules[index] as CSSStyleRule;
  for (const [name, value] of properties) rule.style.setProperty(name, value);
}

/**
 * Paint `version` of `theme` over the built-in theme in `data-theme`, or take a
 * made theme off the page (null). Only the painting: `applyTheme` in
 * utils/theme.ts does everything around it.
 */
export function paintMadeTheme(made: { theme: MadeTheme; version: ThemeVersion } | null): void {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(attributes(made?.theme ?? null))) {
    if (value === null) root.removeAttribute(name);
    else root.setAttribute(name, value);
  }
  if (!made) {
    document.getElementById(STYLE_ID)?.remove();
    return;
  }
  const sheet = styleSheet();
  if (!sheet) return;
  while (sheet.cssRules.length > 0) sheet.deleteRule(0);
  fill(sheet, FONT_RULE, fontProperties(made.theme));
  fill(sheet, COLOR_RULE, colorProperties(made.version));
}
