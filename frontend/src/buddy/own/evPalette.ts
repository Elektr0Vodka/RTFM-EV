/**
 * ElektroVodka's own colours. They are numbers (0xRRGGBB) because both
 * consumers want numbers: three.js materials take them as they are, and the
 * screen canvas turns them into CSS through `cssColour`. The character keeps
 * his colours on every theme (a beige terminal stays beige), so none of these
 * are theme tokens.
 */

export type EvColour = number;

/** `0xRRGGBB` as a CSS colour, optionally scaled toward black (0..1). */
export function cssColour(colour: EvColour, scale = 1): string {
  const part = (shift: number) =>
    Math.max(0, Math.min(255, Math.round(((colour >> shift) & 0xff) * scale)));
  return `rgb(${part(16)} ${part(8)} ${part(0)})`;
}

/** Perceived brightness of a colour, 0..1 (Rec. 709 weights on sRGB values). */
export function colourLuma(colour: EvColour): number {
  const r = ((colour >> 16) & 0xff) / 255;
  const g = ((colour >> 8) & 0xff) / 255;
  const b = (colour & 0xff) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export const EV_SCREEN_COLOURS = {
  green: 0x58f07c,
  amber: 0xffb84a,
  white: 0xe6f0ec,
  cyan: 0x4fe3f0,
  red: 0xff5f52,
  violet: 0xb693ff,
} as const;

export const EV_CASE_COLOURS = {
  cream: 0xe6dcc3,
  grey: 0xcdd0cc,
  graphite: 0x5a5d61,
  sage: 0xb9c4a4,
} as const;

export const EV_HAIR_COLOURS = {
  brown: 0x5e3d24,
  black: 0x2a2420,
  grey: 0x9d978c,
  blond: 0xc9a45c,
  ginger: 0xb5562a,
} as const;

/** Colours of the top he wears: vest, hoodie or T-shirt. */
export const EV_TOP_COLOURS = {
  petrol: 0x2f6f77,
  burgundy: 0x7a2f3a,
  forest: 0x3f6b47,
  mustard: 0xc2922f,
  charcoal: 0x4a4f57,
  navy: 0x2f3f6e,
  black: 0x26272c,
} as const;

export const EV_TROUSER_COLOURS = {
  brown: 0x4a3426,
  dark: 0x2c2e35,
  navy: 0x27304d,
  grey: 0x5a5d63,
} as const;

/** Colours for the things he wears besides his top: neckwear and headwear. */
export const EV_ITEM_COLOURS = {
  red: 0xc23a2e,
  petrol: 0x2f6f77,
  yellow: 0xe0b23a,
  black: 0x1e1e22,
  purple: 0x6d3f8f,
  white: 0xf1efe8,
  grey: 0x8a8d92,
  green: 0x3f8f4f,
  blue: 0x2f5fae,
  orange: 0xd9742b,
} as const;

/** Fixed parts: not customisable, shared by the model and the tests. */
export const EV_FIXED = {
  screenGlass: 0x08120c,
  bezelShade: 0.82,
  ventSlot: 0x5d5544,
  led: 0x3ddc6a,
  ledOff: 0x1f5a30,
  antenna: 0x1d1d20,
  antennaBase: 0x47474b,
  antennaRod: 0x8e9196,
  neck: 0xbfb294,
  shirt: 0xf1e9d6,
  shoes: 0x241a14,
  sneakers: 0x1c1c20,
  soleWhite: 0xf1f0ea,
  soleDark: 0x5b5e64,
  wire: 0xdcd6c4,
  frame: 0xb98a4a,
  lens: 0x15171b,
  manualCover: 0x8c2f2a,
  manualPages: 0xf1e9d6,
  radioBody: 0x33363c,
  cap: 0x1e1e22,
  capStrap: 0x55565c,
  drawstring: 0xd9d9d4,
  chestMark: 0xe9edf0,
  mugShell: 0x2d2f35,
  mugText: 0xe9edf0,
  steam: 0xe6e6de,
  laptop: 0x4d5563,
  laptopDeck: 0x6b7482,
  laptopScreen: 0x2f8f8a,
  sticker: 0xf4f4f0,
  penguin: 0x1c1c20,
  penguinBeak: 0xf0a030,
  mitten: 0xeadfc8,
  mug: 0xd8a13c,
  coffee: 0x3b2314,
  badgePlate: 0x5f5138,
  badgeText: 0xf1e9d6,
  outlineDark: 0x1c1712,
  outlineLight: 0xf4efe2,
  tapRing: 0xf4efe2,
  shadow: 0x000000,
} as const;

/** A colour scaled toward black; used for the darker trims (bezel, vest hem). */
export function shade(colour: EvColour, factor: number): EvColour {
  const part = (shift: number) =>
    Math.max(0, Math.min(255, Math.round(((colour >> shift) & 0xff) * factor)));
  return (part(16) << 16) | (part(8) << 8) | part(0);
}
