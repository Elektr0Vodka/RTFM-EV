// The theme file: reading and checking it. A shared theme comes from a stranger,
// so everything is rebuilt from typed values: a colour is six hex digits, a
// choice is a name from a list, a number is inside a range. Nothing in a file is
// ever used as CSS, HTML or an address.
//
// What is not known is left out and listed (a newer app may write more); what is
// known but wrong refuses the whole file. app/theme_documents.py keeps the same
// rules; tests/fixtures/theme_documents.json holds the examples both must agree on.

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

/** Screen effects the theme starts with; the user's own switches win. */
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
  'too-large' | 'not-json' | 'not-a-theme' | 'newer-version' | 'no-version' | 'bad-value';

export type ThemeResult =
  | { ok: true; theme: MadeTheme; ignored: string[] }
  | { ok: false; code: ThemeErrorCode; path: string };

export const COLOR_TOKENS: readonly string[] = Object.values(schema.colors).flat();

const HEX = /^#[0-9a-f]{6}$/i;
// Control, format (text direction, zero width), lone surrogates, private use and
// line separators: what a name could use to look like another one.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/gu;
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
      if (!known.includes(key) && ignored.length < IGNORED_MAX) {
        ignored.push(cleanText(this.at(key)).slice(0, IGNORED_LENGTH));
      }
    }
  }

  private at(key: string): string {
    return this.path ? `${this.path}.${key}` : key;
  }

  private get<T>(key: string, read: (value: unknown) => T | undefined): T | undefined {
    if (!Object.prototype.hasOwnProperty.call(this.fields, key)) return undefined;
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
    return this.get(key, (v) => (typeof v === 'string' && from.includes(v) ? v : undefined));
  }

  integer(key: string, [min, max]: readonly number[]): number | undefined {
    return this.get(key, (v) =>
      typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined
    );
  }

  flag(key: string): boolean | undefined {
    return this.get(key, (v) => (typeof v === 'boolean' ? v : undefined));
  }
}

export function cleanText(text: string): string {
  return text.replace(INVISIBLE, '').trim();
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

function readVersion(reader: Reader | undefined, path: string): ThemeVersion | undefined {
  if (!reader) return undefined;
  const base = reader.choice('base', schema.bases);
  if (!base) throw new Refused('bad-value', `${path}.base`);
  const colors = reader.object('colors', COLOR_TOKENS);
  return {
    base,
    colors: (collect(COLOR_TOKENS, (token) => colors?.color(token)) ?? {}) as ThemeColors,
  };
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
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Refused('bad-value', 'version');
  }
  if (version > schema.version) throw new Refused('newer-version');

  const ignored: string[] = [];
  const top = new Reader(value, '', ignored, TOP_LEVEL);
  const name = top.text('name', schema.limits.name);
  if (!name) throw new Refused('bad-value', 'name');
  const author = top.text('author', schema.limits.author);
  const description = top.text('description', schema.limits.description);

  const versions = top.object('variants', THEME_TONES);
  const variants = collect(THEME_TONES, (tone) =>
    readVersion(versions?.object(tone, ['base', 'colors']), `variants.${tone}`)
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

  return {
    theme: {
      format: schema.format,
      version: schema.version,
      name,
      ...(author && { author }),
      ...(description && { description }),
      variants,
      ...(fonts && { fonts }),
      ...(setShape && { shape: setShape as ThemeShape }),
      ...(effects && { effects }),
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

/** Read the text of a theme file. The size is checked before anything is parsed. */
export function parseTheme(text: string): ThemeResult {
  const { bytes } = schema.limits;
  if (text.length > bytes || new TextEncoder().encode(text).length > bytes) {
    return { ok: false, code: 'too-large', path: '' };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // Also what JSON.parse throws on nesting it cannot handle.
    return { ok: false, code: 'not-json', path: '' };
  }
  return checkTheme(value);
}

/** The theme as a file. */
export function writeTheme(theme: MadeTheme): string {
  return `${JSON.stringify(theme, null, 2)}\n`;
}
