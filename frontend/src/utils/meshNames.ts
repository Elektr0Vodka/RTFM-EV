// A name as a person reads it: the form that is shown and that the user's
// lists are compared with. Names are stored as they were sent; both sides of a
// comparison go through `nameKey`, so a blocked name matches every way of
// writing the same visible name.
//
// The same rule as `app/mesh_names.py`; the two are held together by the
// shared cases in `tests/data/mesh_name_cases.json`.

const ZWJ = 0x200d;
const KEYCAP = 0x20e3;
const BLACK_FLAG = 0x1f3f4;
const BLANK_BRAILLE = 0x2800;

// Default_Ignorable_Code_Point of the Unicode Character Database, as fixed ranges.
const IGNORABLE: ReadonlyArray<readonly [number, number]> = [
  [0x00ad, 0x00ad],
  [0x034f, 0x034f],
  [0x061c, 0x061c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0x3164, 0x3164],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff0, 0xfff8],
  [0x1bca0, 0x1bca3],
  [0x1d173, 0x1d17a],
  [0xe0000, 0xe0fff],
];
const VARIATION: ReadonlyArray<readonly [number, number]> = [
  [0xfe00, 0xfe0f],
  [0xe0100, 0xe01ef],
];
const TAGS: readonly [number, number] = [0xe0020, 0xe007f];
const SPACES = new Set([
  0x20, 0xa0, 0x1680, 0x202f, 0x205f, 0x3000, 0x2028, 0x2029, 0x2000, 0x2001, 0x2002, 0x2003,
  0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
]);
// Unicode categories So, Sk and Sm: what a variation selector or a joiner may follow.
const SYMBOL = /^[\p{So}\p{Sk}\p{Sm}]$/u;

function within(code: number, ranges: ReadonlyArray<readonly [number, number]>): boolean {
  return ranges.some(([low, high]) => code >= low && code <= high);
}

function afterSymbol(kept: string[]): boolean {
  for (let i = kept.length - 1; i >= 0; i -= 1) {
    if (!within(kept[i].codePointAt(0) ?? 0, VARIATION)) return SYMBOL.test(kept[i]);
  }
  return false;
}

// Lists are checked for every contact and message on screen: keep the last results.
const KEY_CACHE = new Map<string, string>();
const KEY_CACHE_LIMIT = 4000;

/** `name` without what cannot be seen, composed, with plain single spaces. */
export function nameKey(name: string | null | undefined): string {
  if (!name) return '';
  const cached = KEY_CACHE.get(name);
  if (cached !== undefined) return cached;
  const key = computeNameKey(name);
  if (KEY_CACHE.size >= KEY_CACHE_LIMIT) KEY_CACHE.clear();
  KEY_CACHE.set(name, key);
  return key;
}

function computeNameKey(name: string): string {
  const chars = Array.from(name.normalize('NFC'));
  const kept: string[] = [];
  let inFlag = false;
  chars.forEach((ch, index) => {
    const code = ch.codePointAt(0) ?? 0;
    const following = index + 1 < chars.length ? (chars[index + 1].codePointAt(0) ?? 0) : 0;
    if (code >= TAGS[0] && code <= TAGS[1]) {
      if (inFlag) kept.push(ch);
      return;
    }
    inFlag = code === BLACK_FLAG;
    if (SPACES.has(code)) {
      if (kept.length > 0 && kept[kept.length - 1] !== ' ') kept.push(' ');
      return;
    }
    if (code === ZWJ) {
      if (afterSymbol(kept) && following && SYMBOL.test(String.fromCodePoint(following))) {
        kept.push(ch);
      }
      return;
    }
    if (within(code, VARIATION)) {
      const last = kept[kept.length - 1];
      if (last !== undefined && (SYMBOL.test(last) || following === KEYCAP)) kept.push(ch);
      return;
    }
    if (
      code === BLANK_BRAILLE ||
      within(code, IGNORABLE) ||
      code < 0x20 ||
      (code >= 0x7f && code <= 0x9f)
    ) {
      return;
    }
    kept.push(ch);
  });
  return kept.join('').replace(/^ +| +$/g, '');
}

/** Whether `name` reads like one of `names`. */
export function nameListed(
  names: readonly string[] | null | undefined,
  name: string | null | undefined
): boolean {
  if (!names || names.length === 0 || !name) return false;
  if (names.includes(name)) return true;
  const key = nameKey(name);
  return key !== '' && names.some((entry) => nameKey(entry) === key);
}
