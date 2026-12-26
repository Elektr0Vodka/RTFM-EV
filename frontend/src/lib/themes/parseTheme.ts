// The theme file: reading and checking it. A shared theme comes from a stranger,
// so everything is rebuilt from typed values: a colour is six hex digits, a
// choice is a name from a list, a number is inside a range. Nothing in a file is
// ever used as CSS, HTML or an address.
//
// What is not known is left out and listed, a key as well as the name of a font or
// a number outside its range: a newer app may write more. What is of the wrong
// kind refuses the whole file. tests/fixtures/theme_documents.json holds the
// examples; the notes in themeSchema.json are the rules for changing the format.

import { nameKey, shownName } from '../../utils/meshNames';
import schema from './themeSchema.json';

export const THEME_SCHEMA = schema;

export type ThemeTone = 'light' | 'dark';
export const THEME_TONES: readonly ThemeTone[] = ['light', 'dark'];

/** `#rrggbb`, lower case, by token name (without the dashes). */
export type ThemeColors = Record<string, string>;

export interface ThemeVersion {
  /** The built-in theme this one builds on: its value counts for what is not set. */
  base: string;
  colors: ThemeColors;
}

export type FontRole = 'sans' | 'heading' | 'mono';
export const FONT_ROLES: readonly FontRole[] = ['sans', 'heading', 'mono'];

export interface ThemeShape {
  /** Corner radius in px at the normal font size. */
  radius?: number;
  borderWidth?: number;
  borderStyle?: string;
  shadow?: string;
}

/**
 * Screen effects the theme starts with; the user's own switches win. The built-in
 * theme decides about an effect that is not here.
 */
export type ThemeEffects = Partial<Record<string, boolean>>;

export interface MadeTheme {
  format: string;
  version: number;
  name: string;
  author?: string;
  description?: string;
  /** A light version, a dark one, or both (then the system setting decides). */
  variants: Partial<Record<ThemeTone, ThemeVersion>>;
  fonts?: Partial<Record<FontRole, string>>;
  shape?: ThemeShape;
  effects?: ThemeEffects;
}

export type ThemeErrorCode =
  | 'too-large'
  | 'too-deep'
  | 'not-json'
  | 'not-a-theme'
  | 'newer-version'
  | 'no-version'
  | 'reserved-name'
  | 'bad-value';

export type ThemeResult =
  | { ok: true; theme: MadeTheme; ignored: string[] }
  | { ok: false; code: ThemeErrorCode; path: string };

export const COLOR_TOKENS: readonly string[] = Object.values(schema.colors).flat();

const HEX = /^#[0-9a-f]{6}$/i;
/** How a name in the format looks; one that is not known is from a newer app. */
const NAME = /^[a-z0-9-]{1,40}$/;
// Lone surrogates and private use: nothing says how they look.
const NO_CHARACTER = /[\p{Cs}\p{Co}]/gu;
// More accents on one letter than any language has: they run over other text.
const STACKED = /(\p{M}{3})\p{M}+/gu;
/**
 * Something to see: more than spaces, loose accents and characters that are too new
 * for this browser (Cn; the server may know that one is an accent).
 */
const VISIBLE = /[^\p{M}\p{Cn}\s]/u;
const reserved = new Set(schema.reservedNames.map((name) => name.toLowerCase()));
/** How many left-out names are listed, and how much of each. */
const IGNORED_MAX = 20;
const IGNORED_LENGTH = 60;

class Refused extends Error {
  constructor(
    readonly code: ThemeErrorCode,
    readonly path = ''
  ) {
    super(code);
  }
}

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** One object of the file. `known` are the only keys that are ever read. */
class Reader {
  constructor(
    private readonly fields: Fields,
    private readonly path: string,
    private readonly ignored: string[],
    known: readonly string[]
  ) {
    for (const key of Object.keys(fields)) {
      if (!known.includes(key)) this.leaveOut(key);
    }
  }

  private leaveOut(key: string): void {
    // The base always: the whole look depends on it.
    if (this.ignored.length < IGNORED_MAX || key === 'base') {
      this.ignored.push(cleanText(this.at(key)).slice(0, IGNORED_LENGTH));
    }
  }

  has(key: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.fields, key);
  }

  private at(key: string): string {
    return this.path ? `${this.path}.${key}` : key;
  }

  private get<T>(key: string, read: (value: unknown) => T | undefined): T | undefined {
    if (!this.has(key)) return undefined;
    const value = read(this.fields[key]);
    if (value === undefined) throw new Refused('bad-value', this.at(key));
    return value;
  }

  object(key: string, known: readonly string[]): Reader | undefined {
    const fields = this.get(key, (v) => (isObject(v) ? v : undefined));
    return fields && new Reader(fields, this.at(key), this.ignored, known);
  }

  text(key: string, max: number): string | undefined {
    return this.get(key, (v) => {
      if (typeof v !== 'string') return undefined;
      const text = cleanText(v);
      return [...text].length <= max ? text : undefined;
    });
  }

  color(key: string): string | undefined {
    return this.get(key, (v) =>
      typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : undefined
    );
  }

  choice(key: string, from: readonly string[]): string | undefined {
    const name = this.get(key, (v) => (typeof v === 'string' && NAME.test(v) ? v : undefined));
    if (name === undefined || from.includes(name)) return name;
    this.leaveOut(key);
    return undefined;
  }

  integer(key: string, [min, max]: readonly number[]): number | undefined {
    const value = this.get(key, (v) =>
      typeof v === 'number' && Number.isSafeInteger(v) ? v : undefined
    );
    if (value === undefined || (value >= min && value <= max)) return value;
    this.leaveOut(key);
    return undefined;
  }

  flag(key: string): boolean | undefined {
    return this.get(key, (v) => (typeof v === 'boolean' ? v : undefined));
  }
}

/** Text of a stranger as a person reads it: nothing hidden, nothing piled up. */
export function cleanText(text: string): string {
  // A line break or a tab is no character to see, but it keeps words apart.
  const oneLine = text.replace(/[\t-\r\x85]/g, ' ');
  return shownName(oneLine.replace(NO_CHARACTER, '')).replace(STACKED, '$1');
}

/**
 * Why a theme cannot be stored under this name, or null: there is nothing to see
 * in it, or a built-in theme has it.
 */
export function nameProblem(name: string): 'bad-value' | 'reserved-name' | null {
  if (!VISIBLE.test(cleanText(name))) return 'bad-value';
  return reserved.has(nameKey(cleanText(name)).toLowerCase()) ? 'reserved-name' : null;
}

/** `read(name)` for every name, without the ones that are not there. */
function collect<K extends string, T>(
  names: readonly K[],
  read: (name: K) => T | undefined
): Partial<Record<K, T>> | undefined {
  const found = names.flatMap((name) => {
    const value = read(name);
    return value === undefined ? [] : [[name, value] as const];
  });
  return found.length > 0 ? (Object.fromEntries(found) as Partial<Record<K, T>>) : undefined;
}

/**
 * The base for a version whose own is not known here: a light or a dark one, by the
 * page colour in the file. Colours it does not set would be the wrong kind else.
 */
function fallbackBase(background: string | undefined, tone: ThemeTone): string {
  if (!background) return schema.fallbackBases[tone];
  const parts = [1, 3, 5].map((at) => parseInt(background.slice(at, at + 2), 16));
  const light = Math.max(...parts) + Math.min(...parts) >= 255;
  return schema.fallbackBases[light ? 'light' : 'dark'];
}

function readVersion(reader: Reader | undefined, tone: ThemeTone): ThemeVersion | undefined {
  if (!reader) return undefined;
  if (!reader.has('base')) throw new Refused('bad-value', `variants.${tone}.base`);
  const base = reader.choice('base', schema.bases);
  const fields = reader.object('colors', COLOR_TOKENS);
  const colors = (collect(COLOR_TOKENS, (token) => fields?.color(token)) ?? {}) as ThemeColors;
  return { base: base ?? fallbackBase(colors.background, tone), colors };
}

/** The lowest version of the format that has everything in this theme. */
function lowestVersion({ variants, fonts, shape, effects }: Partial<MadeTheme>): number {
  const newIn = schema.newIn as Record<string, number>;
  const parts = {
    colors: { ...variants?.light?.colors, ...variants?.dark?.colors },
    fonts,
    shape,
    effects,
  };
  const names = Object.entries(parts).flatMap(([part, set]) =>
    Object.keys(set ?? {}).map((key) => `${part}.${key}`)
  );
  return Math.max(1, ...names.map((name) => newIn[name] ?? 1));
}

const TOP_LEVEL = [
  'format',
  'version',
  'name',
  'author',
  'description',
  'variants',
  'fonts',
  'shape',
  'effects',
];

function readTheme(value: unknown): { theme: MadeTheme; ignored: string[] } {
  if (!isObject(value) || value.format !== schema.format) throw new Refused('not-a-theme');
  const version = value.version;
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
    throw new Refused('bad-value', 'version');
  }
  if (version > schema.version) throw new Refused('newer-version');

  const ignored: string[] = [];
  const top = new Reader(value, '', ignored, TOP_LEVEL);
  const name = top.text('name', schema.limits.name);
  if (!name || nameProblem(name) === 'bad-value') throw new Refused('bad-value', 'name');
  const author = top.text('author', schema.limits.author);
  const description = top.text('description', schema.limits.description);

  const versions = top.object('variants', THEME_TONES);
  const variants = collect(THEME_TONES, (tone) =>
    readVersion(versions?.object(tone, ['base', 'colors']), tone)
  );
  if (!variants) throw new Refused('no-version', 'variants');

  const fontFields = top.object('fonts', FONT_ROLES);
  const fonts = collect(FONT_ROLES, (role) => fontFields?.choice(role, schema.fonts));

  const shapeFields = top.object('shape', Object.keys(schema.shape));
  const shape: ThemeShape = {
    radius: shapeFields?.integer('radius', schema.shape.radius),
    borderWidth: shapeFields?.integer('borderWidth', schema.shape.borderWidth),
    borderStyle: shapeFields?.choice('borderStyle', schema.shape.borderStyle),
    shadow: shapeFields?.choice('shadow', schema.shape.shadow),
  };
  const setShape = collect(Object.keys(shape) as (keyof ThemeShape)[], (key) => shape[key]);

  const effectFields = top.object('effects', schema.effects);
  const effects = collect(schema.effects, (effect) => effectFields?.flag(effect));

  const parts = {
    variants,
    ...(fonts && { fonts }),
    ...(setShape && { shape: setShape as ThemeShape }),
    ...(effects && { effects }),
  };
  return {
    theme: {
      format: schema.format,
      version: lowestVersion(parts),
      name,
      ...(author && { author }),
      ...(description && { description }),
      ...parts,
    },
    ignored,
  };
}

/** Check a theme that is already an object (from the server, or this browser's copy). */
export function checkTheme(value: unknown): ThemeResult {
  try {
    return { ok: true, ...readTheme(value) };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, code: error.code, path: error.path };
    throw error;
  }
}

/** How deep the lists and objects of a JSON text go, without reading it as JSON. */
function nesting(text: string): number {
  let depth = 0;
  let deepest = 0;
  for (const [part] of text.matchAll(/"(?:[^"\\]|\\[^])*"?|[[\]{}]/g)) {
    if (part === '[' || part === '{') deepest = Math.max(deepest, ++depth);
    else if (part === ']' || part === '}') depth--;
  }
  return deepest;
}

/** Read the text of a theme file. Size and nesting are checked before it is parsed. */
export function parseTheme(text: string): ThemeResult {
  const { bytes } = schema.limits;
  if (text.length > bytes || new TextEncoder().encode(text).length > bytes) {
    return { ok: false, code: 'too-large', path: '' };
  }
  if (nesting(text) > schema.limits.depth) return { ok: false, code: 'too-deep', path: '' };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, code: 'not-json', path: '' };
  }
  const result = checkTheme(value);
  // Only at the door: a theme that is stored stays when a later version of the app
  // has a built-in theme with its name.
  if (result.ok && nameProblem(result.theme.name)) {
    return { ok: false, code: 'reserved-name', path: 'name' };
  }
  return result;
}

/** The theme as a file. */
export function writeTheme(theme: MadeTheme): string {
  return `${JSON.stringify(theme, null, 2)}\n`;
}
