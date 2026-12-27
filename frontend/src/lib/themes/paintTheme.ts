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
// One thing goes before what a made theme says: alarms, errors, dialogs and
// messages stay readable (safeColors.ts), with the colourblind mode's colours too.

import { hexToHsl, hslTripletToHex } from '../../utils/cvd/colorMath';
import {
  THEME_SCHEMA,
  type FontRole,
  type MadeTheme,
  type ThemeColors,
  type ThemeTone,
  type ThemeVersion,
} from './parseTheme';
import { derivedFixes, readableAs, toneOf } from './derivedText';
import { readableOn, safeColors, SAFE_TOKENS } from './safeColors';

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
 * The colours of charts, packets and nodes (utils/dataPalette.ts). No stylesheet has
 * them: what a theme does not name keeps the colour that the chart has of its own.
 */
export const DATA_TOKENS: ReadonlySet<string> = new Set(
  THEME_SCHEMA.dataColors.flatMap(
    (group) => THEME_SCHEMA.colors[group as keyof typeof THEME_SCHEMA.colors]
  )
);

const LIT = 'mceu-selected';
const LIT_TEXT = 'mceu-selected-foreground';
const SURFACES = ['background', 'card', 'popover'];
/** Accent, good and error text on a tint of that colour. */
const INKS = ['mceu-accent-ink', 'mceu-ok-ink', 'mceu-bad-ink'];

/**
 * The MCEU themes have colours of their own beside the common tokens. They
 * follow the colour they were taken from when a made theme changes that one;
 * otherwise an old accent would stay on tinted text and the sidebar.
 */
function mceuFollowers(
  base: string,
  colors: ThemeColors,
  builtIn: ThemeColors
): [string, string][] {
  if (!base.startsWith('mceu-')) return [];
  const out: [string, string][] = [];
  const dark = colors.card ? hexToHsl(colors.card)[2] < 50 : base === 'mceu-dark';
  const shifted = (source: string, change: (l: number) => number): string | undefined => {
    if (!colors[source]) return undefined;
    const [h, s, l] = hexToHsl(colors[source]);
    return triplet([h, s, Math.min(100, Math.max(0, change(l)))]);
  };
  const shift = (name: string, source: string, change: (l: number) => number) => {
    const value = shifted(source, change);
    if (value) out.push([name, value]);
  };
  const same = (l: number) => l;
  const ink = (l: number) => (dark ? l + (100 - l) * 0.5 : l * 0.72);
  shift('--mceu-accent-ink', 'primary', ink);
  shift('--mceu-accent-hover', 'primary', (l) => l * (dark ? 0.9 : 0.83));
  shift('--mceu-surface-2', 'card', (l) => (dark ? l + 3 : l - 3));
  shift('--mceu-line-2', 'border', (l) => (dark ? l - 2 : l + 4));
  shift('--mceu-ok-ink', 'success', same);
  shift('--mceu-bad-ink', 'toast-error-foreground', same);

  // The lit tab: tinted on dark cards, white on light ones. A dark card on
  // MCEU Light must not leave it white, so it goes along with the card then.
  const lit = dark
    ? (shifted('msg-outgoing', same) ?? (base === 'mceu-light' && shifted('card', (l) => l + 8)))
    : shifted('card', same);
  if (lit) out.push([`--${LIT}`, lit]);
  const ground = lit ? hslTripletToHex(lit) : builtIn[LIT];
  const litText = dark ? shifted('primary', ink) : shifted('foreground', same);
  const wanted = litText ? hslTripletToHex(litText) : builtIn[LIT_TEXT];
  if (wanted && ground && (lit || litText)) {
    const text = readableOn([{ color: ground, min: 4.5 }], wanted) ?? wanted;
    if (litText || text !== wanted) out.push([`--${LIT_TEXT}`, triplet(hexToHsl(text))]);
  }

  // Tinted text is on a card: an ink of light cards cannot stay on a dark one.
  const all = { ...builtIn, ...colors };
  for (const name of INKS) {
    const found = out.find(([property]) => property === `--${name}`);
    const color = found ? hslTripletToHex(found[1]) : builtIn[name];
    const shown = color && readableAs(color, SURFACES, all, builtIn[name], builtIn);
    if (shown && shown !== color) out.push([`--${name}`, triplet(hexToHsl(shown))]);
  }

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

/** The status colours of the colourblind mode, for dark or for light cards. */
export type StatusColors = (tone: ThemeTone) => ThemeColors;

/**
 * Every colour property of one version of a theme. `builtIn`: the colours the
 * built-in theme under it has for these names, as far as they are known. `status`:
 * what the colourblind mode puts over any theme. Its colours were picked for the
 * cards of the built-in themes, so on these surfaces they get another shade where
 * they need one. Its palette for charts and maps goes before the colours a theme has
 * for them, so those are not on the page then.
 */
export function colorProperties(
  { base, colors }: ThemeVersion,
  builtIn: ThemeColors,
  status?: StatusColors
): [string, string][] {
  const own = safeColors(colors, builtIn);
  const usual = status ? { ...builtIn, ...status(toneOf(builtIn.card)) } : builtIn;
  const wrote = { ...usual, ...colors, ...status?.(toneOf(colors.card ?? builtIn.card)) };
  const safe = status
    ? safeColors({ ...own, ...status(toneOf(own.card ?? builtIn.card)) }, usual, wrote)
    : own;
  return [
    ...mceuFollowers(base, own, builtIn),
    ...Object.entries(safe)
      .filter(([token]) => !status || !DATA_TOKENS.has(token))
      .map(([token, hex]): [string, string] => [`--${token}`, tokenValue(token, hex)]),
    ...derivedFixes({ ...usual, ...safe }, usual, wrote).map(([name, hex]): [string, string] => [
      name,
      `hsl(${triplet(hexToHsl(hex))})`,
    ]),
  ];
}

// The last two are only in the mixes of derivedText.ts.
const NEEDED = [...SAFE_TOKENS, LIT, LIT_TEXT, ...INKS, 'success', 'info'];
const TRIPLET = /^[\d.]+ [\d.]+% [\d.]+%$/;
const read = new Map<string, ThemeColors>();

/**
 * The colours of the built-in theme in `data-theme` that safeColors, the mixes of
 * derivedText and the MCEU colours need. Only while no made theme is painted. Kept: they do not change.
 */
function builtInColors(): ThemeColors {
  const root = document.documentElement;
  const key = root.dataset.theme ?? '';
  const kept = read.get(key);
  if (kept) return kept;
  // The colourblind mode puts its own status colours over any theme, inline.
  // They must not count: the mode can be switched off without a new painting.
  const inline = NEEDED.map((token) => [`--${token}`, root.style.getPropertyValue(`--${token}`)]);
  for (const [name] of inline) root.style.removeProperty(name);
  const style = getComputedStyle(root);
  const found: ThemeColors = {};
  for (const token of NEEDED) {
    const value = style.getPropertyValue(`--${token}`).trim();
    if (TRIPLET.test(value)) found[token] = hslTripletToHex(value);
  }
  for (const [name, value] of inline) if (value) root.style.setProperty(name, value);
  if (SAFE_TOKENS.every((token) => found[token])) read.set(key, found);
  return found;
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
    // What the CRT switches show until the user sets one (utils/crt.ts): `glow`,
    // `no-glow`, or nothing when the built-in theme decides.
    'data-made-effects': effects
      ? THEME_SCHEMA.effects
          .filter((effect) => effects[effect] !== undefined)
          .map((effect) => (effects[effect] ? effect : `no-${effect}`))
          .join(' ')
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
  for (let i = sheet.cssRules.length - 1; i >= 0; i--) {
    if ((sheet.cssRules[i] as CSSStyleRule).selectorText === selector) sheet.deleteRule(i);
  }
  const index = sheet.insertRule(`${selector} {}`, sheet.cssRules.length);
  const rule = sheet.cssRules[index] as CSSStyleRule;
  for (const [name, value] of properties) rule.style.setProperty(name, value);
}

let painted: { version: ThemeVersion; builtIn: ThemeColors; status?: StatusColors } | null = null;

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
  painted = null;
  if (!made) {
    document.getElementById(STYLE_ID)?.remove();
    return;
  }
  const sheet = styleSheet();
  if (!sheet) return;
  while (sheet.cssRules.length > 0) sheet.deleteRule(0);
  painted = { version: made.version, builtIn: builtInColors() };
  fill(sheet, FONT_RULE, fontProperties(made.theme));
  fill(sheet, COLOR_RULE, colorProperties(painted.version, painted.builtIn));
}

/**
 * Paint the colours of the made theme on the page again, for the colourblind mode
 * (null: off). Returns that mode's colours as they can be read on this theme, by
 * property name; null when no made theme is on the page.
 */
export function paintStatusColors(status: StatusColors | null): Map<string, string> | null {
  const sheet = painted && styleSheet();
  if (!painted || !sheet) return null;
  painted.status = status ?? undefined;
  const properties = colorProperties(painted.version, painted.builtIn, painted.status);
  fill(sheet, COLOR_RULE, properties);
  return new Map(properties);
}

/**
 * `#rrggbb` that the made theme on the page has for a colour of charts, packets or
 * nodes; undefined where there is no such theme, where it does not name that colour,
 * and while the colourblind mode is on. For a canvas or a map, when it paints.
 */
export function themeDataColor(token: string): string | undefined {
  return painted && !painted.status && DATA_TOKENS.has(token)
    ? painted.version.colors[token]
    : undefined;
}
