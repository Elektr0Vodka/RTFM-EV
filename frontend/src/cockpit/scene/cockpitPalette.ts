import { PACKET_KINDS, type PacketKind } from '../data/packetKinds';

/**
 * The cockpit's colours. They follow the active theme through its tokens, so a
 * CRT theme gives a phosphor cockpit and an MCEU theme its own accent without
 * any setting. Colours are numbers (0xRRGGBB): three.js takes them as they
 * are, and the instrument canvases turn them into CSS through `css()`.
 */

export type Rgb = number;

/** The theme tokens the cockpit reads, resolved to colours. */
export interface ThemeTokens {
  background: Rgb;
  foreground: Rgb;
  card: Rgb;
  muted: Rgb;
  mutedForeground: Rgb;
  border: Rgb;
  primary: Rgb;
  destructive: Rgb;
  warning: Rgb;
  success: Rgb;
  info: Rgb;
  favorite: Rgb;
  regionOverride: Rgb;
}

export const THEME_TOKEN_NAMES: Record<keyof ThemeTokens, string> = {
  background: '--background',
  foreground: '--foreground',
  card: '--card',
  muted: '--muted',
  mutedForeground: '--muted-foreground',
  border: '--border',
  primary: '--primary',
  destructive: '--destructive',
  warning: '--warning',
  success: '--success',
  info: '--info',
  favorite: '--favorite',
  regionOverride: '--region-override',
};

export interface CockpitPalette {
  /** The theme the cockpit sits in is a dark one. */
  dark: boolean;
  hull: Rgb;
  hullShade: Rgb;
  trim: Rgb;
  seat: Rgb;
  /** Strips and lamps of the cabin. */
  cabinLight: Rgb;
  /** What an instrument draws with, and its dimmer second colour. */
  glow: Rgb;
  glowDim: Rgb;
  /** The glass of an instrument when nothing is drawn on it. */
  screen: Rgb;
  screenLine: Rgb;
  caution: Rgb;
  danger: Rgb;
  good: Rgb;
  /** Space: the tint of the dark, and two clouds in it. */
  space: Rgb;
  cloudA: Rgb;
  cloudB: Rgb;
  star: Rgb;
  streaks: Record<PacketKind, Rgb>;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export interface Hsl {
  h: number;
  s: number;
  l: number;
}

export function toHsl(colour: Rgb): Hsl {
  const r = ((colour >> 16) & 0xff) / 255;
  const g = ((colour >> 8) & 0xff) / 255;
  const b = (colour & 0xff) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

export function fromHsl({ h, s, l }: Hsl): Rgb {
  const hue = (((h % 360) + 360) % 360) / 360;
  const sat = clamp01(s);
  const lum = clamp01(l);
  const q = lum < 0.5 ? lum * (1 + sat) : lum + sat - lum * sat;
  const p = 2 * lum - q;
  const part = (t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  const to255 = (v: number) => Math.round(clamp01(v) * 255);
  return (to255(part(hue + 1 / 3)) << 16) | (to255(part(hue)) << 8) | to255(part(hue - 1 / 3));
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clamp01(t);
  const part = (shift: number) =>
    Math.round(((a >> shift) & 0xff) * (1 - k) + ((b >> shift) & 0xff) * k);
  return (part(16) << 16) | (part(8) << 8) | part(0);
}

/** Perceived brightness, 0..1. */
export function luma(colour: Rgb): number {
  const r = ((colour >> 16) & 0xff) / 255;
  const g = ((colour >> 8) & 0xff) / 255;
  const b = (colour & 0xff) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** `0xRRGGBB` as a CSS colour, with an optional alpha. */
export function css(colour: Rgb, alpha = 1): string {
  const r = (colour >> 16) & 0xff;
  const g = (colour >> 8) & 0xff;
  const b = colour & 0xff;
  return alpha >= 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${clamp01(alpha)})`;
}

/** The hue of a colour at another lightness, with at least and at most this much colour. */
function tone(colour: Rgb, l: number, minS = 0, maxS = 1): Rgb {
  const hsl = toHsl(colour);
  return fromHsl({ h: hsl.h, s: Math.max(minS, Math.min(maxS, hsl.s)), l });
}

/** A colour made bright enough to glow on black, keeping its hue. */
function lit(colour: Rgb, minL = 0.62): Rgb {
  const hsl = toHsl(colour);
  // A grey stays grey; a colour gets enough of it to read as that colour.
  const s = hsl.s < 0.08 ? hsl.s : Math.max(0.55, hsl.s);
  return fromHsl({ h: hsl.h, s, l: Math.max(minL, Math.min(0.78, hsl.l)) });
}

/**
 * The palette for a theme. `streaks`, when given, replaces the four coloured
 * kinds (advert, channel, direct, request) with a colourblind-safe set.
 */
export function buildCockpitPalette(tokens: ThemeTokens, streaks?: readonly Rgb[]): CockpitPalette {
  const dark = luma(tokens.background) < 0.4;
  const accent = toHsl(tokens.primary);
  // A theme of one colour (a phosphor screen) keeps every surface in it.
  const mono = accent.s > 0.25 && Math.abs(toHsl(tokens.foreground).h - accent.h) < 12;
  const accentColour = accent.s < 0.08 ? tokens.foreground : tokens.primary;

  const hullBase = mix(tokens.card, tokens.muted, 0.5);
  const hull = mono
    ? tone(accentColour, 0.17, 0.25, 0.5)
    : tone(hullBase, dark ? 0.26 : 0.6, 0, dark ? 0.22 : 0.3);
  const hullShade = tone(hull, toHsl(hull).l * 0.5, 0, 0.4);
  const trim = mono
    ? tone(accentColour, 0.3, 0.3, 0.6)
    : tone(mix(tokens.border, tokens.mutedForeground, 0.5), dark ? 0.42 : 0.36, 0, 0.25);
  const glow = lit(accentColour, 0.64);
  const kind = (colour: Rgb, i: number): Rgb => lit(streaks?.[i] ?? colour, 0.64);

  return {
    dark,
    hull,
    hullShade,
    trim,
    seat: tone(mix(accentColour, tokens.foreground, 0.55), 0.13, 0.1, 0.4),
    cabinLight: tone(accentColour, 0.62, 0.35, 0.75),
    glow,
    glowDim: mix(glow, 0x000000, 0.38),
    screen: tone(accentColour, 0.035, 0.3, 0.6),
    screenLine: tone(accentColour, 0.16, 0.3, 0.6),
    caution: lit(tokens.warning, 0.6),
    danger: lit(tokens.destructive, 0.58),
    good: lit(tokens.success, 0.6),
    space: tone(accentColour, 0.022, 0.3, 0.6),
    cloudA: fromHsl({ h: accent.h + (mono ? 0 : 38), s: mono ? 0.5 : 0.55, l: 0.2 }),
    cloudB: fromHsl({ h: accent.h - (mono ? 0 : 62), s: mono ? 0.4 : 0.5, l: 0.16 }),
    star: mono ? lit(accentColour, 0.8) : 0xeef2ff,
    streaks: {
      advert: kind(mono ? accentColour : tokens.info, 0),
      channel: kind(mono ? mix(accentColour, 0xffffff, 0.35) : tokens.success, 1),
      direct: kind(mono ? mix(accentColour, 0xffffff, 0.7) : tokens.warning, 2),
      request: kind(mono ? mix(accentColour, 0x000000, 0.2) : tokens.regionOverride, 3),
      other: mono ? tone(accentColour, 0.55, 0.2, 0.4) : 0xb8c2d6,
    },
  };
}

/** Any CSS colour as a number, by painting one pixel with it. */
function resolveColour(ctx: CanvasRenderingContext2D, value: string): Rgb | null {
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = css(0);
  ctx.fillStyle = value;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return a === 0 ? null : (r << 16) | (g << 8) | b;
}

/** The fallback when a token cannot be read (a test without styles): the app's dark look. */
export const FALLBACK_TOKENS: Readonly<ThemeTokens> = Object.freeze({
  background: 0x101418,
  foreground: 0xe6e9ee,
  card: 0x181d23,
  muted: 0x20262d,
  mutedForeground: 0x8d96a3,
  border: 0x2b323b,
  primary: 0x2fb37a,
  destructive: 0xd9423c,
  warning: 0xe0a021,
  success: 0x2fa35c,
  info: 0x3b82f6,
  favorite: 0xf5c518,
  regionOverride: 0x7c3aed,
});

/** Read the active theme's tokens from the page. */
export function readThemeTokens(root: HTMLElement = document.documentElement): ThemeTokens {
  const tokens: ThemeTokens = { ...FALLBACK_TOKENS };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return tokens;
  const style = getComputedStyle(root);
  for (const name of Object.keys(THEME_TOKEN_NAMES) as (keyof ThemeTokens)[]) {
    const raw = style.getPropertyValue(THEME_TOKEN_NAMES[name]).trim();
    if (!raw) continue;
    // Tokens are `H S% L%`; a theme may also give a whole colour.
    const colour = resolveColour(ctx, `hsl(${raw})`) ?? resolveColour(ctx, raw);
    if (colour !== null) tokens[name] = colour;
  }
  return tokens;
}

/** CSS colours parsed to numbers (a colourblind palette's series). */
export function parseColours(values: readonly string[]): Rgb[] {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  const out: Rgb[] = [];
  for (const value of values) {
    const colour = resolveColour(ctx, value);
    if (colour !== null) out.push(colour);
  }
  return out;
}

export const STREAK_KINDS = PACKET_KINDS;
