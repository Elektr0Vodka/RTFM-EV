// Names as a person reads them. Names are stored as they were sent; two forms
// are made from a stored name:
//
// - `nameKey`: what the user's lists are compared with. Both sides of a
//   comparison go through it, so a blocked name matches every way of writing
//   the same visible name. Nothing that cannot be seen is left in it, also
//   not the parts that only shape an emoji.
// - `shownName`: what chat shows. The same, but the parts of an emoji stay.
//
// The same rule as `app/mesh_names.py`; the two are held together by the
// shared cases in `tests/data/mesh_name_cases.json`.

const ZWJ = 0x200d;
const KEYCAP = 0x20e3;
const BLACK_FLAG = 0x1f3f4;
const EMOJI_SELECTORS = new Set([0xfe0e, 0xfe0f]);

// Default_Ignorable_Code_Point of the Unicode Character Database, as fixed
// ranges, and a few more that draw nothing.
const INVISIBLE: ReadonlyArray<readonly [number, number]> = [
  [0x00ad, 0x00ad],
  [0x034f, 0x034f],
  [0x061c, 0x061c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0x2800, 0x2800],
  [0x3164, 0x3164],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff0, 0xfffb],
  [0x16fe4, 0x16fe4],
  [0x1bca0, 0x1bca3],
  [0x1d159, 0x1d159],
  [0x1d173, 0x1d17a],
  [0xe0000, 0xe0fff],
];
const TAGS: readonly [number, number] = [0xe0020, 0xe007f];
const SPACES = new Set([
  0x20, 0xa0, 0x1680, 0x202f, 0x205f, 0x3000, 0x2028, 0x2029, 0x2000, 0x2001, 0x2002, 0x2003,
  0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
]);
// Unicode categories So and Sk outside ASCII: what a joiner may stand between.
const PICTOGRAPH = /^[\p{So}\p{Sk}]$/u;
// Printable ASCII with single spaces and none at an end: already its own key.
const PLAIN = /^[!-~]+(?: [!-~]+)*$/;

function invisible(code: number): boolean {
  return INVISIBLE.some(([low, high]) => code >= low && code <= high);
}

function isPictograph(ch: string): boolean {
  return (ch.codePointAt(0) ?? 0) > 0x7f && PICTOGRAPH.test(ch);
}

// Characters that are no symbol by category and still have an emoji form.
const EMOJI_CAPABLE = new Set([0x2139, 0x203c, 0x2049, 0x3030, 0x303d]);
const SELECTOR_BASE = /^[\p{So}\p{Sk}\p{Sm}]$/u;

/** Whether an emoji selector after `ch` changes how it is drawn. */
function takesSelector(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return EMOJI_CAPABLE.has(code) || (code > 0x7f && SELECTOR_BASE.test(ch));
}

function lastVisible(kept: string[]): string {
  for (let i = kept.length - 1; i >= 0; i -= 1) {
    if (!EMOJI_SELECTORS.has(kept[i].codePointAt(0) ?? 0)) return kept[i];
  }
  return '';
}

/**
 * One pass over `name`. `left` (optional) collects the code points that are
 * taken out or replaced: what is in the name and not in the result.
 */
function clean(name: string, keepEmojiParts: boolean, left?: number[]): string {
  const chars = Array.from(name.normalize('NFC'));
  const kept: string[] = [];
  let inFlag = false;
  // The last thing kept is a plain space that is not in `left` yet: it is, if
  // the name ends there.
  let plainSpaceLast = false;
  chars.forEach((ch, index) => {
    const code = ch.codePointAt(0) ?? 0;
    const following = index + 1 < chars.length ? (chars[index + 1].codePointAt(0) ?? 0) : 0;
    if (SPACES.has(code)) {
      inFlag = false;
      const first = kept.length > 0 && kept[kept.length - 1] !== ' ';
      if (first) kept.push(' ');
      // A plain single space inside the name is the only space left as it is.
      plainSpaceLast = first && code === 0x20;
      if (!plainSpaceLast) left?.push(code);
      return;
    }
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      left?.push(code);
      return;
    }
    if (!invisible(code)) {
      inFlag = code === BLACK_FLAG;
      plainSpaceLast = false;
      kept.push(ch);
      return;
    }
    if (keepEmojiParts) {
      if (code >= TAGS[0] && code <= TAGS[1] && inFlag) {
        kept.push(ch);
        return;
      }
      if (code === ZWJ) {
        const last = lastVisible(kept);
        const next = following ? String.fromCodePoint(following) : '';
        if (last && isPictograph(last) && next && isPictograph(next)) {
          kept.push(ch);
          return;
        }
      }
      if (EMOJI_SELECTORS.has(code)) {
        // After a symbol it changes, and on the digit or sign of a keycap.
        // After a letter it does nothing and is left out.
        const last = kept[kept.length - 1] ?? '';
        if (last && (takesSelector(last) || (following === KEYCAP && last !== ' '))) {
          kept.push(ch);
          return;
        }
      }
    }
    left?.push(code);
  });
  if (plainSpaceLast && kept[kept.length - 1] === ' ') left?.push(0x20);
  // Taking something out can leave a letter next to its accent: compose again.
  return kept
    .join('')
    .replace(/^ +| +$/g, '')
    .normalize('NFC');
}

function settled(name: string, keepEmojiParts: boolean): string {
  // Until nothing changes: composing can bring a new character into reach.
  let current = clean(name, keepEmojiParts);
  for (let i = 0; i < 8; i += 1) {
    const next = clean(current, keepEmojiParts);
    if (next === current) break;
    current = next;
  }
  return current;
}

// Lists are checked for every contact and message on screen: keep the last results.
const CACHE_LIMIT = 8000;
const KEY_CACHE = new Map<string, string>();
const SHOWN_CACHE = new Map<string, string>();

function cached(cache: Map<string, string>, name: string, keepEmojiParts: boolean): string {
  if (PLAIN.test(name)) return name;
  const hit = cache.get(name);
  if (hit !== undefined) return hit;
  const value = settled(name, keepEmojiParts);
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(name, value);
  return value;
}

/** `name` as it is compared: nothing in it that cannot be seen. */
export function nameKey(name: string | null | undefined): string {
  return name ? cached(KEY_CACHE, name, false) : '';
}

/** `name` as chat shows it: like `nameKey`, with emoji left whole. */
export function shownName(name: string | null | undefined): string {
  return name ? cached(SHOWN_CACHE, name, true) : '';
}

/** The keys of a list of names, without the ones that read as nothing. */
export function nameKeySet(names: readonly string[] | null | undefined): Set<string> {
  const keys = new Set<string>();
  for (const name of names ?? []) {
    const key = nameKey(name);
    if (key) keys.add(key);
  }
  return keys;
}

// The keys of the lists in use, per list: a list is checked against every
// contact and message on screen, and it is a new array only when it changes.
const LIST_KEYS = new WeakMap<readonly string[], Set<string>>();

function keysOf(names: readonly string[]): Set<string> {
  let keys = LIST_KEYS.get(names);
  if (!keys) {
    keys = nameKeySet(names);
    LIST_KEYS.set(names, keys);
  }
  return keys;
}

/** Whether `name` reads like one of `names`. */
export function nameListed(
  names: readonly string[] | null | undefined,
  name: string | null | undefined
): boolean {
  if (!names || names.length === 0 || !name) return false;
  // Exactly as saved first: that also holds for a name nothing of which is seen.
  if (names.includes(name)) return true;
  const key = nameKey(name);
  return key !== '' && keysOf(names).has(key);
}

/** `names` without every entry that reads like `name` (or is `name`). */
export function withoutName(names: readonly string[], name: string): string[] {
  const key = nameKey(name);
  return names.filter((entry) => entry !== name && !(key !== '' && nameKey(entry) === key));
}

/**
 * What a stored name holds that chat does not show, written out ("U+200B"),
 * in the order it stands: characters that are left out, and spaces that are
 * replaced or dropped. Empty when the name is shown as it was sent.
 */
export function hiddenInName(name: string | null | undefined): string[] {
  if (!name) return [];
  const left: number[] = [];
  clean(name, true, left);
  return left.map((code) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`);
}
