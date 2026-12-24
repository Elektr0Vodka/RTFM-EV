import {
  EV_CHARACTER_IDS,
  EV_CHARACTERS,
  isEvCharacterId,
  type EvCharacter,
  type EvCharacterId,
} from './evCharacters';
import { EV_EYE_SHAPES } from './evFace';
import { toEvText } from './evFont';
import {
  EV_ANTENNAS,
  EV_BALLOONS,
  EV_GLASSES,
  EV_HAIR_STYLES,
  EV_HAND_ITEMS,
  EV_HEADWEAR,
  EV_MOUSTACHE_STYLES,
  EV_MUGS,
  EV_NECKWEAR,
  EV_SHOES,
  EV_TEXT_LIMITS,
  EV_TOPS,
  normaliseEvOptions,
  type EvOptions,
} from './evOptions';
import {
  EV_CASE_COLOURS,
  EV_HAIR_COLOURS,
  EV_ITEM_COLOURS,
  EV_SCREEN_COLOURS,
  EV_TOP_COLOURS,
  EV_TROUSER_COLOURS,
  type EvColour,
} from './evPalette';

/**
 * The character editor without a user interface: which fields there are, how
 * they are grouped, what each may hold, and what a buddy somebody made looks
 * like when it is saved or passed on. A settings screen renders the fields; it
 * does not need to know the options. Field and group ids are for translation
 * keys, the texts themselves belong to the app's catalogs.
 */

export const EV_EDITOR_GROUPS = ['head', 'face', 'hair', 'clothes', 'things'] as const;
export type EvEditorGroup = (typeof EV_EDITOR_GROUPS)[number];

/** The options an editor shows. `outline` is left out: it follows the page, not the buddy. */
export type EvEditorKey = Exclude<keyof EvOptions, 'outline'>;

export type EvEditorField = { key: EvEditorKey; group: EvEditorGroup } & (
  | { kind: 'choice'; choices: readonly string[] }
  | { kind: 'colour'; presets: Readonly<Record<string, EvColour>> }
  | { kind: 'text'; maxLength: number }
);

export const EV_EDITOR_FIELDS: readonly EvEditorField[] = [
  { key: 'caseColour', group: 'head', kind: 'colour', presets: EV_CASE_COLOURS },
  { key: 'antenna', group: 'head', kind: 'choice', choices: EV_ANTENNAS },
  { key: 'badge', group: 'head', kind: 'text', maxLength: EV_TEXT_LIMITS.badge },
  { key: 'headwear', group: 'head', kind: 'choice', choices: EV_HEADWEAR },
  { key: 'headwearColour', group: 'head', kind: 'colour', presets: EV_ITEM_COLOURS },
  { key: 'screen', group: 'face', kind: 'colour', presets: EV_SCREEN_COLOURS },
  { key: 'eyes', group: 'face', kind: 'choice', choices: EV_EYE_SHAPES },
  { key: 'glasses', group: 'face', kind: 'choice', choices: EV_GLASSES },
  { key: 'hair', group: 'hair', kind: 'choice', choices: EV_HAIR_STYLES },
  { key: 'hairColour', group: 'hair', kind: 'colour', presets: EV_HAIR_COLOURS },
  { key: 'moustache', group: 'hair', kind: 'choice', choices: EV_MOUSTACHE_STYLES },
  { key: 'moustacheColour', group: 'hair', kind: 'colour', presets: EV_HAIR_COLOURS },
  { key: 'top', group: 'clothes', kind: 'choice', choices: EV_TOPS },
  { key: 'topColour', group: 'clothes', kind: 'colour', presets: EV_TOP_COLOURS },
  { key: 'chestText', group: 'clothes', kind: 'text', maxLength: EV_TEXT_LIMITS.chestText },
  { key: 'neckwear', group: 'clothes', kind: 'choice', choices: EV_NECKWEAR },
  { key: 'neckwearColour', group: 'clothes', kind: 'colour', presets: EV_ITEM_COLOURS },
  { key: 'trousers', group: 'clothes', kind: 'colour', presets: EV_TROUSER_COLOURS },
  { key: 'shoes', group: 'clothes', kind: 'choice', choices: EV_SHOES },
  { key: 'mug', group: 'things', kind: 'choice', choices: EV_MUGS },
  { key: 'mugText', group: 'things', kind: 'text', maxLength: EV_TEXT_LIMITS.mugText },
  { key: 'handItem', group: 'things', kind: 'choice', choices: EV_HAND_ITEMS },
  { key: 'balloon', group: 'things', kind: 'choice', choices: EV_BALLOONS },
];

/** A look picked at random from the presets, for a "surprise me" button. */
export function randomEvOptions(random: () => number, base: Readonly<EvOptions>): EvOptions {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length) % list.length];
  const patch: Record<string, unknown> = {};
  for (const field of EV_EDITOR_FIELDS) {
    if (field.kind === 'choice') patch[field.key] = pick(field.choices);
    else if (field.kind === 'colour') patch[field.key] = pick(Object.keys(field.presets));
  }
  return normaliseEvOptions({ ...base, ...patch }, base);
}

// ---- a buddy somebody made -------------------------------------------------

export const EV_CUSTOM_LIMITS = { name: 24, prompt: 3, bigWord: 7, code: 2400 } as const;

/**
 * A buddy made in the editor: a name, one of the family as its base (that
 * decides its habits and the lines it speaks), a look, and the two bits of
 * screen voice that are not translated text: its prompt and its large word.
 */
export interface EvCustomBuddy {
  version: 1;
  name: string;
  base: EvCharacterId;
  options: EvOptions;
  prompt: string;
  bigWord: string;
}

/** Anything a person typed, made safe to keep and to show: no control characters, cut to length. */
function cleanName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const name = [...value]
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim()
    .slice(0, EV_CUSTOM_LIMITS.name);
  return name || fallback;
}

function cleanScreenText(value: unknown, limit: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const text = toEvText(value).trim().slice(0, limit).trimEnd();
  return text || fallback;
}

/** A new custom buddy that starts as a copy of one of the family. */
export function newEvCustomBuddy(base: EvCharacterId, name?: string): EvCustomBuddy {
  const character = EV_CHARACTERS[base];
  return {
    version: 1,
    name: cleanName(name, character.name),
    base,
    options: { ...character.options },
    prompt: character.voice.prompt,
    bigWord: character.voice.bigWord,
  };
}

/**
 * A custom buddy from storage or from somebody else, made safe: null when it
 * is not one at all, otherwise every field checked against what the editor
 * allows. Never throws.
 */
export function parseEvCustomBuddy(input: unknown): EvCustomBuddy | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  if (raw.version !== 1 || !isEvCharacterId(raw.base)) return null;
  const character = EV_CHARACTERS[raw.base];
  const options = normaliseEvOptions(
    {
      ...character.options,
      ...(raw.options && typeof raw.options === 'object' ? raw.options : {}),
    },
    character.options
  );
  return {
    version: 1,
    name: cleanName(raw.name, character.name),
    base: raw.base,
    // The outline follows the page, so a saved one is not kept.
    options: { ...options, outline: character.options.outline },
    prompt: cleanScreenText(raw.prompt, EV_CUSTOM_LIMITS.prompt, character.voice.prompt),
    bigWord: cleanScreenText(raw.bigWord, EV_CUSTOM_LIMITS.bigWord, character.voice.bigWord),
  };
}

const CODE_PREFIX = 'ev1.';

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code: string): string {
  const padded = code.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * A short code to pass a buddy on: only what differs from its base is in it.
 * It holds a look and a name, nothing else: no text that is run, no address.
 */
export function encodeEvCustomBuddy(buddy: EvCustomBuddy): string {
  const safe = parseEvCustomBuddy(buddy) ?? newEvCustomBuddy('elektrovodka');
  const base = EV_CHARACTERS[safe.base];
  const changed: Record<string, unknown> = {};
  for (const field of EV_EDITOR_FIELDS) {
    if (safe.options[field.key] !== base.options[field.key]) {
      changed[field.key] = safe.options[field.key];
    }
  }
  const compact: Record<string, unknown> = { b: safe.base, n: safe.name, o: changed };
  if (safe.prompt !== base.voice.prompt) compact.p = safe.prompt;
  if (safe.bigWord !== base.voice.bigWord) compact.w = safe.bigWord;
  return CODE_PREFIX + toBase64Url(JSON.stringify(compact));
}

/** The buddy a code stands for, or null when the code is not one of ours. */
export function decodeEvCustomBuddy(code: unknown): EvCustomBuddy | null {
  if (typeof code !== 'string') return null;
  const trimmed = code.trim();
  if (!trimmed.startsWith(CODE_PREFIX) || trimmed.length > EV_CUSTOM_LIMITS.code) return null;
  try {
    const compact: unknown = JSON.parse(fromBase64Url(trimmed.slice(CODE_PREFIX.length)));
    if (!compact || typeof compact !== 'object') return null;
    const raw = compact as Record<string, unknown>;
    return parseEvCustomBuddy({
      version: 1,
      base: raw.b,
      name: raw.n,
      options: raw.o,
      prompt: raw.p,
      bigWord: raw.w,
    });
  } catch {
    return null;
  }
}

/**
 * The custom buddy as a character the rest of the system can play. It keeps
 * its base's habits; the base's own screen lines are kept only while the
 * prompt is the base's, since they start with it.
 */
export function evCharacterOf(buddy: EvCustomBuddy): EvCharacter {
  const base = EV_CHARACTERS[buddy.base];
  return {
    id: base.id,
    name: buddy.name,
    options: Object.freeze({ ...buddy.options }),
    voice: {
      prompt: buddy.prompt,
      bigWord: buddy.bigWord,
      lines: buddy.prompt === base.voice.prompt ? base.voice.lines : {},
    },
    habits: base.habits,
  };
}

/** The family, for an editor's "start from" list. */
export const EV_EDITOR_BASES: readonly EvCharacterId[] = EV_CHARACTER_IDS;
