// The colours a built-in theme has, read from the page: what the editor shows for
// a colour that a made theme does not set, and what it measures contrast with.

import { contrastRatio, hexToHsl, hslTripletToHex } from '../../utils/cvd/colorMath';
import { builtInRoleColors, OWN_RADIO_COLOR, ROLE_TOKENS } from '../../map/layers/nodeRoleColors';
import { CHART_SLOT_HUES, PACKET_TYPE_COLORS } from '../../utils/dataPalette';
import { colorProperties, DATA_TOKENS, paintMadeTheme } from './paintTheme';
import { COLOR_TOKENS, THEME_SCHEMA, type ThemeColors, type ThemeVersion } from './parseTheme';
import { safeColors } from './safeColors';

const TRIPLET = /^(?:hsl\()?\s*(-?[\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%\s*\)?$/;

/** Any other way to write a colour (oklch, color-mix): let the browser draw it. */
function drawnColor(value: string): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext?.('2d', { willReadFrequently: true });
  if (!ctx || !CSS.supports('color', value)) return null;
  ctx.fillStyle = value;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** The value of a colour property as `#rrggbb`, or null when it cannot be read. */
export function toHex(value: string): string | null {
  const text = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(text)) return text;
  const triplet = TRIPLET.exec(text);
  if (triplet) return hslTripletToHex(`${triplet[1]} ${triplet[2]}% ${triplet[3]}%`);
  return text ? drawnColor(text) : null;
}

const toneOf = (card: string | null | undefined) =>
  card && hexToHsl(card)[2] >= 50 ? 'light' : 'dark';

export interface BuiltInLook {
  colors: ThemeColors;
  /** px */
  radius: number;
}

const cache = new Map<string, BuiltInLook>();

/**
 * The colours of charts, packets and nodes under the built-in theme `base`. They are
 * no properties of the page (utils/dataPalette.ts). Without the series of a chart:
 * those are category colours, which the made theme may have changed (`shownColors`).
 */
function builtInDataColors(base: string): ThemeColors {
  const roles = builtInRoleColors(base);
  return {
    ...Object.fromEntries(
      Object.entries(PACKET_TYPE_COLORS).map(([name, color]) => [`packet-${name}`, toHex(color)!])
    ),
    'node-self': OWN_RADIO_COLOR,
    ...Object.fromEntries(
      Object.entries(ROLE_TOKENS).map(([type, token]) => [token, roles[Number(type)]])
    ),
  };
}

/**
 * The colours (and the corner size, in px) of the built-in theme `base`. `card`
 * is the made theme's own card colour: the status and category colours have a
 * set for light and one for dark cards (`data-tone`).
 *
 * The page wears the theme for a moment, without anything that goes over it (a
 * made theme, the colourblind mode). Nothing of that is drawn: `repaint` puts the
 * theme on the screen back before the browser gets to it, and transitions are off
 * meanwhile.
 */
export function readBuiltInTheme(
  base: string,
  card: string | undefined,
  repaint: () => void
): BuiltInLook {
  const key = `${base} ${card ? toneOf(card) : ''}`;
  const kept = cache.get(key);
  if (kept) return kept;
  const root = document.documentElement;
  const before = { theme: root.dataset.theme, tone: root.dataset.tone };
  const inline = root.getAttribute('style');
  const still = document.createElement('style');
  still.textContent = '*,*::before,*::after{transition:none!important}';
  document.head.append(still);
  try {
    root.removeAttribute('style');
    paintMadeTheme(null);
    if (base === 'original') delete root.dataset.theme;
    else root.dataset.theme = base;
    const style = getComputedStyle(root);
    root.dataset.tone = toneOf(card ?? toHex(style.getPropertyValue('--card')));
    const found = COLOR_TOKENS.flatMap((token) => {
      const hex = toHex(style.getPropertyValue(`--${token}`));
      return hex ? [[token, hex] as const] : [];
    });
    const result = {
      colors: { ...Object.fromEntries(found), ...builtInDataColors(base) },
      radius: Math.round(parseFloat(style.getPropertyValue('--radius')) * 16) || 0,
    };
    cache.set(key, result);
    return result;
  } finally {
    if (inline !== null) root.setAttribute('style', inline);
    if (before.theme === undefined) delete root.dataset.theme;
    else root.dataset.theme = before.theme;
    if (before.tone === undefined) delete root.dataset.tone;
    else root.dataset.tone = before.tone;
    repaint();
    void getComputedStyle(document.body).color;
    still.remove();
  }
}

/**
 * What every colour is with this version of a made theme on the page. A colour the
 * theme sets is that colour, also where the page shows another one for it because
 * nobody could read it (`replacedText`): it is what the user is looking for.
 */
export function shownColors(version: ThemeVersion, builtIn: ThemeColors): ThemeColors {
  const shown = { ...builtIn };
  // Also the ones that follow another colour (the MCEU sidebar).
  for (const [name, value] of colorProperties(version, builtIn)) {
    const token = name.slice(2);
    const hex = token in builtIn || COLOR_TOKENS.includes(token) ? toHex(value) : null;
    if (hex) shown[token] = hex;
  }
  Object.assign(shown, version.colors);
  // What most charts have for a series that the theme does not name.
  CHART_SLOT_HUES.forEach((hue, i) => {
    const color = shown[`cat-${hue}`];
    if (color) shown[`chart-${i + 1}`] ??= color;
  });
  return shown;
}

/** The text colours of the theme that the page shows another colour for. */
export function replacedText(version: ThemeVersion, builtIn: ThemeColors): string[] {
  const safe = safeColors(version.colors, builtIn);
  return Object.keys(version.colors).filter((token) => safe[token] !== version.colors[token]);
}

export interface ContrastPair {
  text: string;
  ground: string;
  ratio: number;
  /** The smallest ratio that is easy to read. */
  min: number;
  /** Too weak, and weaker than in the built-in theme: the user's own colours did that. */
  worse: boolean;
}

/**
 * The colours that have to be told apart, the worst first. `before` are those of the
 * built-in theme, which has weak pairs of its own.
 */
export function contrastPairs(colors: ThemeColors, before: ThemeColors = {}): ContrastPair[] {
  return (
    (THEME_SCHEMA.contrast as [string, string, number][])
      .filter(([text, ground]) => colors[text] && colors[ground])
      .map(([text, ground, min]) => {
        const ratio = contrastRatio(colors[text], colors[ground]);
        const was =
          before[text] && before[ground] ? contrastRatio(before[text], before[ground]) : min;
        return { text, ground, min, ratio, worse: ratio < min && ratio < was };
      })
      // Of the 28 colours of charts, packets and nodes only what the theme changed.
      .filter(({ text, worse }) => !DATA_TOKENS.has(text) || worse || colors[text] !== before[text])
      .sort((a, b) => a.ratio / a.min - b.ratio / b.min)
  );
}

/** Two decimals, rounded down: 4.499 is not 4.5. */
export const ratioText = (ratio: number): string => (Math.floor(ratio * 100) / 100).toFixed(2);
export const isWeak = ({ ratio, min }: ContrastPair): boolean => ratio < min;
