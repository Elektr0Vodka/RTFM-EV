import { EV_EYE_SHAPES, type EvEyeShape } from './evFace';
import { toEvText } from './evFont';
import {
  EV_CASE_COLOURS,
  EV_HAIR_COLOURS,
  EV_ITEM_COLOURS,
  EV_SCREEN_COLOURS,
  EV_TOP_COLOURS,
  EV_TROUSER_COLOURS,
  type EvColour,
} from './evPalette';

export const EV_ANTENNAS = ['stub', 'whip', 'twin', 'none'] as const;
export const EV_MOUSTACHE_STYLES = ['walrus', 'handlebar', 'trimmed', 'beard', 'none'] as const;
export const EV_HAIR_STYLES = ['tuft', 'sprig', 'brush', 'mohawk', 'curls', 'none'] as const;
export const EV_HEADWEAR = [
  'none',
  'cap',
  'cap-forward',
  'beanie',
  'top-hat',
  'party-hat',
  'headphones',
] as const;
export const EV_GLASSES = ['none', 'round', 'square', 'shades'] as const;
export const EV_TOPS = ['vest', 'hoodie', 'tshirt', 'sweater', 'cardigan'] as const;
export const EV_NECKWEAR = ['none', 'bowtie', 'tie', 'scarf'] as const;
export const EV_SHOES = ['plain', 'sneakers', 'sneakers-dark'] as const;
export const EV_MUGS = ['none', 'plain', 'lettered'] as const;
export const EV_HAND_ITEMS = ['none', 'laptop', 'manual', 'radio'] as const;
/** How his speech balloon looks. */
export const EV_BALLOONS = ['bubble', 'terminal', 'comic', 'note'] as const;
export const EV_OUTLINES = ['dark', 'light', 'sticker', 'none'] as const;

export type EvAntenna = (typeof EV_ANTENNAS)[number];
export type EvMoustacheStyle = (typeof EV_MOUSTACHE_STYLES)[number];
export type EvHairStyle = (typeof EV_HAIR_STYLES)[number];
export type EvHeadwear = (typeof EV_HEADWEAR)[number];
export type EvGlasses = (typeof EV_GLASSES)[number];
export type EvTop = (typeof EV_TOPS)[number];
export type EvNeckwear = (typeof EV_NECKWEAR)[number];
export type EvShoes = (typeof EV_SHOES)[number];
export type EvMug = (typeof EV_MUGS)[number];
export type EvHandItem = (typeof EV_HAND_ITEMS)[number];
export type EvBalloon = (typeof EV_BALLOONS)[number];
export type EvOutline = (typeof EV_OUTLINES)[number];

/** Longest lettering that still fits its place, in characters of the screen font. */
export const EV_TEXT_LIMITS = { badge: 5, chestText: 10, mugText: 9 } as const;

/**
 * Everything about a character's look that can change while he runs. All
 * characters share this one set; a character is a set of defaults for it (see
 * `evCharacters.ts`), and the character editor edits exactly these fields. A
 * colour is a preset name or a number (0xRRGGBB), so a colour picker needs no
 * new field.
 */
export interface EvOptions {
  screen: keyof typeof EV_SCREEN_COLOURS | EvColour;
  eyes: EvEyeShape;
  caseColour: keyof typeof EV_CASE_COLOURS | EvColour;
  antenna: EvAntenna;
  /** The small plate at the lower left of the case. */
  badge: string;
  moustache: EvMoustacheStyle;
  moustacheColour: keyof typeof EV_HAIR_COLOURS | EvColour;
  hair: EvHairStyle;
  hairColour: keyof typeof EV_HAIR_COLOURS | EvColour;
  headwear: EvHeadwear;
  headwearColour: keyof typeof EV_ITEM_COLOURS | EvColour;
  glasses: EvGlasses;
  top: EvTop;
  topColour: keyof typeof EV_TOP_COLOURS | EvColour;
  /** Plain lettering on the chest; empty for none. */
  chestText: string;
  neckwear: EvNeckwear;
  neckwearColour: keyof typeof EV_ITEM_COLOURS | EvColour;
  trousers: keyof typeof EV_TROUSER_COLOURS | EvColour;
  shoes: EvShoes;
  /** `lettered`: a dark mug with `mugText` on it and a wisp of steam. */
  mug: EvMug;
  mugText: string;
  /** What he carries on his free hand. */
  handItem: EvHandItem;
  /**
   * His speech balloon: a rounded bubble, a terminal window in his screen
   * colour, a comic balloon with a heavy line, or a paper note.
   */
  balloon: EvBalloon;
  /** The contour around the figure: dark for light pages, light for dark ones. */
  outline: EvOutline;
}

/** ElektroVodka: the approved design, and the base every character starts from. */
export const EV_DEFAULT_OPTIONS: Readonly<EvOptions> = Object.freeze({
  screen: 'green',
  eyes: 'block',
  caseColour: 'cream',
  antenna: 'stub',
  badge: 'EV-1',
  moustache: 'walrus',
  moustacheColour: 'brown',
  hair: 'tuft',
  hairColour: 'brown',
  headwear: 'none',
  headwearColour: 'black',
  glasses: 'none',
  top: 'vest',
  topColour: 'petrol',
  chestText: '',
  neckwear: 'bowtie',
  neckwearColour: 'red',
  trousers: 'brown',
  shoes: 'plain',
  mug: 'plain',
  mugText: '',
  handItem: 'none',
  balloon: 'bubble',
  outline: 'dark',
});

function colourField<T extends Record<string, EvColour>>(
  value: unknown,
  presets: T,
  fallback: (keyof T & string) | EvColour
): (keyof T & string) | EvColour {
  if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(presets, value)) {
    return value as keyof T & string;
  }
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff) {
    return value;
  }
  return fallback;
}

function listField<T extends string>(value: unknown, list: readonly T[], fallback: T): T {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/** Lettering made safe: only what the screen font can draw, trimmed, cut to length. */
function textField(value: unknown, limit: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  return toEvText(value).trim().slice(0, limit).trimEnd();
}

/**
 * Options from anywhere (a saved buddy, a share code, an editor control) made
 * safe: every field present, unknown names and out-of-range numbers replaced
 * by the value in `base` (a character's defaults), lettering reduced to what
 * can be drawn. Never throws.
 */
export function normaliseEvOptions(
  input?: unknown,
  base: Readonly<EvOptions> = EV_DEFAULT_OPTIONS
): EvOptions {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return {
    screen: colourField(raw.screen, EV_SCREEN_COLOURS, base.screen),
    eyes: listField(raw.eyes, EV_EYE_SHAPES, base.eyes),
    caseColour: colourField(raw.caseColour, EV_CASE_COLOURS, base.caseColour),
    antenna: listField(raw.antenna, EV_ANTENNAS, base.antenna),
    badge: textField(raw.badge, EV_TEXT_LIMITS.badge, base.badge),
    moustache: listField(raw.moustache, EV_MOUSTACHE_STYLES, base.moustache),
    moustacheColour: colourField(raw.moustacheColour, EV_HAIR_COLOURS, base.moustacheColour),
    hair: listField(raw.hair, EV_HAIR_STYLES, base.hair),
    hairColour: colourField(raw.hairColour, EV_HAIR_COLOURS, base.hairColour),
    headwear: listField(raw.headwear, EV_HEADWEAR, base.headwear),
    headwearColour: colourField(raw.headwearColour, EV_ITEM_COLOURS, base.headwearColour),
    glasses: listField(raw.glasses, EV_GLASSES, base.glasses),
    top: listField(raw.top, EV_TOPS, base.top),
    topColour: colourField(raw.topColour, EV_TOP_COLOURS, base.topColour),
    chestText: textField(raw.chestText, EV_TEXT_LIMITS.chestText, base.chestText),
    neckwear: listField(raw.neckwear, EV_NECKWEAR, base.neckwear),
    neckwearColour: colourField(raw.neckwearColour, EV_ITEM_COLOURS, base.neckwearColour),
    trousers: colourField(raw.trousers, EV_TROUSER_COLOURS, base.trousers),
    shoes: listField(raw.shoes, EV_SHOES, base.shoes),
    mug: listField(raw.mug, EV_MUGS, base.mug),
    mugText: textField(raw.mugText, EV_TEXT_LIMITS.mugText, base.mugText),
    handItem: listField(raw.handItem, EV_HAND_ITEMS, base.handItem),
    balloon: listField(raw.balloon, EV_BALLOONS, base.balloon),
    outline: listField(raw.outline, EV_OUTLINES, base.outline),
  };
}

/** The options as plain colour numbers, ready for the model and the screen. */
export interface EvResolvedColours {
  screen: EvColour;
  caseColour: EvColour;
  moustache: EvColour;
  hair: EvColour;
  headwear: EvColour;
  top: EvColour;
  neckwear: EvColour;
  trousers: EvColour;
}

function resolve<T extends Record<string, EvColour>>(value: string | EvColour, presets: T) {
  return typeof value === 'number' ? value : presets[value as keyof T];
}

export function resolveEvColours(options: EvOptions): EvResolvedColours {
  return {
    screen: resolve(options.screen, EV_SCREEN_COLOURS),
    caseColour: resolve(options.caseColour, EV_CASE_COLOURS),
    moustache: resolve(options.moustacheColour, EV_HAIR_COLOURS),
    hair: resolve(options.hairColour, EV_HAIR_COLOURS),
    headwear: resolve(options.headwearColour, EV_ITEM_COLOURS),
    top: resolve(options.topColour, EV_TOP_COLOURS),
    neckwear: resolve(options.neckwearColour, EV_ITEM_COLOURS),
    trousers: resolve(options.trousers, EV_TROUSER_COLOURS),
  };
}

/** What he has with him: decides his standing pose and which movements are possible. */
export interface EvProps {
  mug: boolean;
  /** Something on his free hand, whatever it is. */
  item: boolean;
  laptop: boolean;
  manual: boolean;
  radio: boolean;
  bowTie: boolean;
}

export function evPropsOf(options: EvOptions): EvProps {
  return {
    mug: options.mug !== 'none',
    item: options.handItem !== 'none',
    laptop: options.handItem === 'laptop',
    manual: options.handItem === 'manual',
    radio: options.handItem === 'radio',
    bowTie: options.neckwear === 'bowtie',
  };
}
