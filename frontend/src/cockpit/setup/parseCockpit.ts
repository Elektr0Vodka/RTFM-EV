// The cockpit file: reading and checking it. A shared cockpit comes from a
// stranger, so everything is rebuilt from typed values: a colour is six hex
// digits, a choice is a name from a list, a number is inside a range, a text is
// short and has no invisible characters. Nothing in a file is ever used as
// HTML, CSS or an address, and nothing in it can make the browser ask another
// host for anything. A cockpit holds a layout and a look; it never holds a
// message, a node name or a position.
//
// What is not known is left out and listed: a field of a newer app, and an
// instrument or a trinket this version does not have (its place stays empty).
// What is known but wrong refuses the whole file. app/cockpit_documents.py
// keeps the same rules; tests/fixtures/cockpit_documents.json holds the
// examples both must agree on.

import schema from './cockpitSchema.json';

export const COCKPIT_SCHEMA = schema;
export const COCKPIT_BYTES_MAX = schema.limits.bytes;

export interface CockpitSlot {
  /** Instruments of this version, each once; more than one takes turns. Empty: the place is empty. */
  instruments: string[];
  turnSeconds?: number;
  /** The line of the text instrument. */
  text?: string;
}

export interface CockpitTrinket {
  kind: string;
  zone: string;
  /** Where in its zone, 0 to 100 from left to right. */
  x?: number;
  /** The text of a note. */
  text?: string;
}

export interface CockpitDocument {
  format: string;
  version: number;
  name: string;
  author?: string;
  description?: string;
  hull?: string;
  /** By slot. A slot that is not named keeps what the cockpit starts with. */
  slots?: Partial<Record<string, CockpitSlot>>;
  /** Own colours, `#rrggbb` by name. Without it the cockpit follows the theme. */
  colors?: Record<string, string>;
  warp?: { style?: string; intensity?: number };
  trinkets?: CockpitTrinket[];
}

export type CockpitErrorCode =
  'too-large' | 'not-json' | 'not-a-cockpit' | 'newer-version' | 'bad-value';

export type CockpitResult =
  | { ok: true; cockpit: CockpitDocument; ignored: string[] }
  | { ok: false; code: CockpitErrorCode; path: string };

const HEX = /^#[0-9a-f]{6}$/i;
const ID = new RegExp(schema.id);
// Control, format (text direction, zero width), lone surrogates, private use and
// line separators: what a name could use to look like another one.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/gu;
/** How many left-out names are listed, and how much of each. */
const IGNORED_MAX = 20;
const IGNORED_LENGTH = 60;

class Refused extends Error {
  constructor(
    readonly code: CockpitErrorCode,
    readonly path = ''
  ) {
    super(code);
  }
}

const bad = (path: string) => new Refused('bad-value', path);

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const has = (fields: Fields, key: string) => Object.prototype.hasOwnProperty.call(fields, key);

export function cleanCockpitText(text: string): string {
  return text.replace(INVISIBLE, '').trim();
}

/** What was left out, for the person who imports the file. */
class Ignored {
  readonly names: string[] = [];

  add(name: string): void {
    if (this.names.length < IGNORED_MAX) {
      this.names.push(cleanCockpitText(name).slice(0, IGNORED_LENGTH));
    }
  }

  /** Keys of an object that this version does not read. */
  unknownKeys(fields: Fields, path: string, known: readonly string[]): void {
    for (const key of Object.keys(fields)) if (!known.includes(key)) this.add(`${path}${key}`);
  }
}

function text(fields: Fields, path: string, key: string, max: number): string | undefined {
  if (!has(fields, key)) return undefined;
  const value = fields[key];
  if (typeof value !== 'string') throw bad(`${path}${key}`);
  const clean = cleanCockpitText(value);
  if ([...clean].length > max) throw bad(`${path}${key}`);
  return clean;
}

function choice(
  fields: Fields,
  path: string,
  key: string,
  names: readonly string[]
): string | undefined {
  if (!has(fields, key)) return undefined;
  const value = fields[key];
  if (typeof value !== 'string' || !names.includes(value)) throw bad(`${path}${key}`);
  return value;
}

function integer(
  fields: Fields,
  path: string,
  key: string,
  [min, max]: readonly number[]
): number | undefined {
  if (!has(fields, key)) return undefined;
  const value = fields[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw bad(`${path}${key}`);
  }
  return value;
}

function object(fields: Fields, path: string, key: string): Fields | undefined {
  if (!has(fields, key)) return undefined;
  const value = fields[key];
  if (!isObject(value)) throw bad(`${path}${key}`);
  return value;
}

/** A list of names as a file may hold them: each one shaped like a name. */
function ids(value: unknown, path: string, listed: number): string[] {
  if (!Array.isArray(value) || value.length > listed) throw bad(path);
  value.forEach((entry, index) => {
    if (typeof entry !== 'string' || !ID.test(entry)) throw bad(`${path}.${index}`);
  });
  return value as string[];
}

function readSlot(fields: Fields, path: string, ignored: Ignored): CockpitSlot {
  ignored.unknownKeys(fields, path, ['instruments', 'turnSeconds', 'text']);
  if (!has(fields, 'instruments')) throw bad(`${path}instruments`);
  const listed = ids(fields.instruments, `${path}instruments`, schema.limits.listed);
  // The ones this version has, each once, in the file's order. An unknown one leaves its place empty.
  const known: string[] = [];
  for (const name of listed) {
    if (!schema.instruments.includes(name)) ignored.add(`${path}instruments: ${name}`);
    else if (!known.includes(name)) known.push(name);
  }
  const slot: CockpitSlot = { instruments: known.slice(0, schema.limits.perSlot) };
  const turn = integer(fields, path, 'turnSeconds', schema.turnSeconds);
  if (turn !== undefined) slot.turnSeconds = turn;
  const line = text(fields, path, 'text', schema.limits.text);
  if (line) slot.text = line;
  return slot;
}

/** One trinket, or undefined for a kind or a zone this version does not have. */
function readTrinket(fields: unknown, path: string, ignored: Ignored): CockpitTrinket | undefined {
  if (!isObject(fields)) throw bad(path.replace(/\.$/, ''));
  ignored.unknownKeys(fields, path, ['kind', 'zone', 'x', 'text']);
  for (const key of ['kind', 'zone']) {
    const value = fields[key];
    if (typeof value !== 'string' || !ID.test(value)) throw bad(`${path}${key}`);
  }
  const place = integer(fields, path, 'x', schema.place);
  const note = text(fields, path, 'text', schema.limits.note);
  const kind = fields.kind as string;
  const zone = fields.zone as string;
  if (!schema.trinkets.includes(kind) || !schema.zones.includes(zone)) {
    ignored.add(`${path}kind: ${kind}, ${zone}`);
    return undefined;
  }
  const trinket: CockpitTrinket = { kind, zone };
  if (place !== undefined) trinket.x = place;
  if (note) trinket.text = note;
  return trinket;
}

function read(value: unknown, ignored: Ignored): CockpitDocument {
  if (!isObject(value) || value.format !== schema.format) throw new Refused('not-a-cockpit');
  ignored.unknownKeys(value, '', [
    'format',
    'version',
    'name',
    'author',
    'description',
    'hull',
    'slots',
    'colors',
    'warp',
    'trinkets',
  ]);
  const version = value.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version >= 1e9) {
    throw bad('version');
  }
  if (version > schema.version) throw new Refused('newer-version');

  const name = text(value, '', 'name', schema.limits.name);
  if (!name) throw bad('name');
  const cockpit: CockpitDocument = { format: schema.format, version: schema.version, name };
  const author = text(value, '', 'author', schema.limits.author);
  if (author) cockpit.author = author;
  const description = text(value, '', 'description', schema.limits.description);
  if (description) cockpit.description = description;

  const hull = choice(value, '', 'hull', schema.hulls);
  if (hull) cockpit.hull = hull;

  const slots = object(value, '', 'slots');
  if (slots) {
    ignored.unknownKeys(slots, 'slots.', schema.slots);
    cockpit.slots = {};
    for (const slot of schema.slots) {
      const fields = object(slots, 'slots.', slot);
      if (fields) cockpit.slots[slot] = readSlot(fields, `slots.${slot}.`, ignored);
    }
  }

  const colors = object(value, '', 'colors');
  if (colors) {
    ignored.unknownKeys(colors, 'colors.', schema.colors);
    cockpit.colors = {};
    for (const token of schema.colors) {
      if (!has(colors, token)) continue;
      const color = colors[token];
      if (typeof color !== 'string' || !HEX.test(color)) throw bad(`colors.${token}`);
      cockpit.colors[token] = color.toLowerCase();
    }
  }

  const warp = object(value, '', 'warp');
  if (warp) {
    ignored.unknownKeys(warp, 'warp.', ['style', 'intensity']);
    const part: NonNullable<CockpitDocument['warp']> = {};
    const style = choice(warp, 'warp.', 'style', schema.warp.styles);
    if (style) part.style = style;
    const intensity = integer(warp, 'warp.', 'intensity', schema.warp.intensity);
    if (intensity !== undefined) part.intensity = intensity;
    if (Object.keys(part).length > 0) cockpit.warp = part;
  }

  if (has(value, 'trinkets')) {
    const listed = value.trinkets;
    if (!Array.isArray(listed) || listed.length > schema.limits.trinketsListed) {
      throw bad('trinkets');
    }
    const kept = listed.flatMap((entry, index) => {
      const trinket = readTrinket(entry, `trinkets.${index}.`, ignored);
      return trinket ? [trinket] : [];
    });
    cockpit.trinkets = kept.slice(0, schema.limits.trinkets);
  }
  return cockpit;
}

/** Check a value that is already parsed (what the server sent, what the editor made). */
export function checkCockpit(value: unknown): CockpitResult {
  const ignored = new Ignored();
  try {
    return { ok: true, cockpit: read(value, ignored), ignored: ignored.names };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, code: error.code, path: error.path };
    throw error;
  }
}

/** Read the text of a cockpit file or a share code. The size is checked before anything is parsed. */
export function parseCockpit(source: string): CockpitResult {
  if (new TextEncoder().encode(source).length > COCKPIT_BYTES_MAX) {
    return { ok: false, code: 'too-large', path: '' };
  }
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return { ok: false, code: 'not-json', path: '' };
  }
  return checkCockpit(value);
}
