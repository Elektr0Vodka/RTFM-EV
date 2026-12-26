// The cockpit file: reading and checking it. A shared cockpit comes from a
// stranger, so everything is rebuilt from typed values: a colour is six hex
// digits, a choice is a name from a list, a number is a whole one inside a
// range, a text is short and reads as what it shows. Nothing in a file is ever
// used as HTML, CSS or an address, and nothing in it can make the browser ask
// another host for anything. A cockpit holds a layout and a look; it never
// holds a message, a node name or a position.
//
// What is not known is left out and listed, a key as well as the name of a
// hull, a warp style, an instrument or a trinket, and a number outside its
// range: a newer app may write more, and the place it had stays as the app
// starts with it (or empty). What is of the wrong kind refuses the whole file.
// The rules are written out in the schema's `_comment`. app/cockpit_documents.py
// keeps the same rules; tests/fixtures/cockpit_documents.json holds the
// examples both must agree on.

import { shownName } from '../../utils/meshNames';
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
  'too-large' | 'too-deep' | 'not-json' | 'not-a-cockpit' | 'newer-version' | 'bad-value';

export type CockpitResult =
  | { ok: true; cockpit: CockpitDocument; ignored: string[] }
  | { ok: false; code: CockpitErrorCode; path: string };

const HEX = /^#[0-9a-f]{6}$/i;
const ID = new RegExp(schema.id);
// Lone surrogates and private use: nothing says how they look.
const NO_CHARACTER = /[\p{Cs}\p{Co}]/gu;
// More accents on one letter than any language has: they run over other text.
const STACKED = /(\p{M}{3})\p{M}+/gu;
// Something to see: more than spaces and loose accents. A character without a
// category does not count either: the server's Unicode table is older than the
// browser's, and what one knows as an accent the other does not know at all.
const VISIBLE = /[^\p{M}\p{Cn}\s]/u;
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

/** Text of a stranger as a person reads it: nothing hidden, nothing piled up. */
export function cleanCockpitText(text: string): string {
  // A tab or a line break is a space to whoever typed it.
  const spaced = text.replace(/[\t\n\v\f\r]/g, ' ');
  return shownName(spaced.replace(NO_CHARACTER, '')).replace(STACKED, '$1');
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
  // A text that shows nothing is no text.
  return VISIBLE.test(clean) ? clean : undefined;
}

/** A name of the list; undefined when it is not there, or is a name this version does not have. */
function choice(
  fields: Fields,
  path: string,
  key: string,
  names: readonly string[],
  ignored: Ignored
): string | undefined {
  if (!has(fields, key)) return undefined;
  const value = fields[key];
  if (typeof value !== 'string' || !ID.test(value)) throw bad(`${path}${key}`);
  if (names.includes(value)) return value;
  ignored.add(`${path}${key}: ${value}`);
  return undefined;
}

/** A whole number in its range; undefined when it is not there, or is outside the range. */
function integer(
  fields: Fields,
  path: string,
  key: string,
  [min, max]: readonly number[],
  ignored: Ignored
): number | undefined {
  if (!has(fields, key)) return undefined;
  const value = fields[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw bad(`${path}${key}`);
  if (value >= min && value <= max) return value;
  ignored.add(`${path}${key}: ${value}`);
  return undefined;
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
  // More than a place takes: the rest is left out, and said so (a later
  // version may take more, and an older app must not lose them silently).
  for (const name of known.slice(schema.limits.perSlot)) {
    ignored.add(`${path}instruments: ${name}`);
  }
  const slot: CockpitSlot = { instruments: known.slice(0, schema.limits.perSlot) };
  const turn = integer(fields, path, 'turnSeconds', schema.turnSeconds, ignored);
  if (turn !== undefined) slot.turnSeconds = turn;
  const line = text(fields, path, 'text', schema.limits.text);
  if (line) slot.text = line;
  return slot;
}

/** One trinket, or undefined for a kind or a zone this version does not have. */
function readTrinket(fields: unknown, path: string, ignored: Ignored): CockpitTrinket | undefined {
  if (!isObject(fields)) throw bad(path.replace(/\.$/, ''));
  for (const key of ['kind', 'zone']) {
    const value = fields[key];
    if (typeof value !== 'string' || !ID.test(value)) throw bad(`${path}${key}`);
  }
  const kind = fields.kind as string;
  const zone = fields.zone as string;
  // A kind of a newer app may come with fields this version cannot judge: nothing of it is read.
  if (!schema.trinkets.includes(kind) || !schema.zones.includes(zone)) {
    ignored.add(`${path}kind: ${kind}, ${zone}`);
    return undefined;
  }
  ignored.unknownKeys(fields, path, ['kind', 'zone', 'x', 'text']);
  const place = integer(fields, path, 'x', schema.place, ignored);
  const note = text(fields, path, 'text', schema.limits.note);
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
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
    throw bad('version');
  }
  if (version > schema.version) throw new Refused('newer-version');

  const name = text(value, '', 'name', schema.limits.name);
  if (!name) throw bad('name');
  const cockpit: CockpitDocument = { format: schema.format, version: 1, name };
  const author = text(value, '', 'author', schema.limits.author);
  if (author) cockpit.author = author;
  const description = text(value, '', 'description', schema.limits.description);
  if (description) cockpit.description = description;

  const hull = choice(value, '', 'hull', schema.hulls, ignored);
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
    const style = choice(warp, 'warp.', 'style', schema.warp.styles, ignored);
    if (style) part.style = style;
    const intensity = integer(warp, 'warp.', 'intensity', schema.warp.intensity, ignored);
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
    for (const trinket of kept.slice(schema.limits.trinkets)) {
      ignored.add(`trinkets: ${trinket.kind}, ${trinket.zone}`);
    }
    cockpit.trinkets = kept.slice(0, schema.limits.trinkets);
  }
  cockpit.version = lowestVersion(cockpit);
  return cockpit;
}

/** The lowest version of the format that has everything in this cockpit. */
export function lowestVersion(cockpit: CockpitDocument): number {
  const newIn = schema.newIn as Record<string, number>;
  const names: string[] = [];
  if (cockpit.hull) names.push(`hull.${cockpit.hull}`);
  for (const slot of Object.values(cockpit.slots ?? {})) {
    for (const name of slot?.instruments ?? []) names.push(`instruments.${name}`);
  }
  for (const token of Object.keys(cockpit.colors ?? {})) names.push(`colors.${token}`);
  if (cockpit.warp?.style) names.push(`warp.${cockpit.warp.style}`);
  for (const trinket of cockpit.trinkets ?? []) {
    names.push(`trinkets.${trinket.kind}`, `zones.${trinket.zone}`);
  }
  return Math.max(1, ...names.map((name) => newIn[name] ?? 1));
}

/** How deep the lists and objects of a JSON text go, without reading it as JSON. */
export function nesting(source: string): number {
  let depth = 0;
  let deepest = 0;
  let inText = false;
  let escaped = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inText) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inText = false;
    } else if (ch === '"') inText = true;
    else if (ch === '[' || ch === '{') deepest = Math.max(deepest, ++depth);
    else if (ch === ']' || ch === '}') depth -= 1;
  }
  return deepest;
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

/** Read the text of a cockpit file. Size and nesting are checked before anything is parsed. */
export function parseCockpit(source: string): CockpitResult {
  if (new TextEncoder().encode(source).length > COCKPIT_BYTES_MAX) {
    return { ok: false, code: 'too-large', path: '' };
  }
  if (nesting(source) > schema.limits.depth) return { ok: false, code: 'too-deep', path: '' };
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return { ok: false, code: 'not-json', path: '' };
  }
  return checkCockpit(value);
}
