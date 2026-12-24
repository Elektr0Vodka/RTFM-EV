import type { EvCharacter, EvHabit } from './evCharacters';
import { EV_ACTION_NAMES, EV_ACTIONS, type EvActionName, type EvClip } from './evClips';
import { EV_EXPRESSIONS, EV_EYE_SHAPES, EV_FACE_COLS, type EvExpression } from './evFace';
import { toEvText } from './evFont';
import {
  EV_ANTENNAS,
  EV_BALLOONS,
  EV_DEFAULT_OPTIONS,
  EV_GLASSES,
  EV_HAIR_STYLES,
  EV_HAND_ITEMS,
  EV_HEADWEAR,
  EV_MOUSTACHE_STYLES,
  EV_MUGS,
  EV_NECKWEAR,
  EV_OUTLINES,
  EV_SHOES,
  EV_TEXT_LIMITS,
  EV_TOPS,
  evPropsOf,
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
 * A character as data. A preset is a JSON file in `presets/`: parts and
 * colours, the voice of the screen, idle habits and, when wanted, which
 * movement stands for which animation name. It holds values only: no code, no
 * address, nothing that is fetched. `parseEvPreset` checks every value against
 * what the shared system can build and says what is wrong in words a person
 * can act on, so a new character is a new file plus its lines.
 */

export const EV_PRESET_FORMAT = 1;
export const EV_PRESET_LIMITS = { id: 24, name: 24, prompt: 3, bigWord: 7, moves: 40 } as const;

type Rule =
  | { kind: 'choice'; choices: readonly string[] }
  | { kind: 'colour'; presets: Readonly<Record<string, EvColour>> }
  | { kind: 'text'; maxLength: number };

/** Every option a preset may set and what it may hold. */
export const EV_PRESET_OPTION_RULES: Readonly<Record<keyof EvOptions, Rule>> = {
  screen: { kind: 'colour', presets: EV_SCREEN_COLOURS },
  eyes: { kind: 'choice', choices: EV_EYE_SHAPES },
  caseColour: { kind: 'colour', presets: EV_CASE_COLOURS },
  antenna: { kind: 'choice', choices: EV_ANTENNAS },
  badge: { kind: 'text', maxLength: EV_TEXT_LIMITS.badge },
  moustache: { kind: 'choice', choices: EV_MOUSTACHE_STYLES },
  moustacheColour: { kind: 'colour', presets: EV_HAIR_COLOURS },
  hair: { kind: 'choice', choices: EV_HAIR_STYLES },
  hairColour: { kind: 'colour', presets: EV_HAIR_COLOURS },
  headwear: { kind: 'choice', choices: EV_HEADWEAR },
  headwearColour: { kind: 'colour', presets: EV_ITEM_COLOURS },
  glasses: { kind: 'choice', choices: EV_GLASSES },
  top: { kind: 'choice', choices: EV_TOPS },
  topColour: { kind: 'colour', presets: EV_TOP_COLOURS },
  chestText: { kind: 'text', maxLength: EV_TEXT_LIMITS.chestText },
  neckwear: { kind: 'choice', choices: EV_NECKWEAR },
  neckwearColour: { kind: 'colour', presets: EV_ITEM_COLOURS },
  trousers: { kind: 'colour', presets: EV_TROUSER_COLOURS },
  shoes: { kind: 'choice', choices: EV_SHOES },
  mug: { kind: 'choice', choices: EV_MUGS },
  mugText: { kind: 'text', maxLength: EV_TEXT_LIMITS.mugText },
  handItem: { kind: 'choice', choices: EV_HAND_ITEMS },
  balloon: { kind: 'choice', choices: EV_BALLOONS },
  outline: { kind: 'choice', choices: EV_OUTLINES },
};

export type EvPresetResult = { ok: true; character: EvCharacter } | { ok: false; errors: string[] };

const TOP_KEYS = ['format', 'id', 'name', 'description', 'options', 'voice', 'habits', 'moves'];
const VOICE_KEYS = ['prompt', 'bigWord', 'lines'];
const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[a-z][a-z0-9-]*$/;
const MOVE_NAME = /^[A-Za-z][A-Za-z0-9]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function quote(list: readonly string[]): string {
  return list.map((item) => `"${item}"`).join(', ');
}

function show(value: unknown): string {
  return typeof value === 'string' ? `"${value}"` : JSON.stringify(value);
}

function unknownKeys(raw: Record<string, unknown>, allowed: readonly string[], where: string) {
  return Object.keys(raw)
    .filter((key) => !allowed.includes(key))
    .map((key) => `${where}: unknown field "${key}". Allowed: ${quote(allowed)}.`);
}

/** Text the screen font can draw as it stands, within its length; else what is wrong. */
function textProblem(value: unknown, maxLength: number, allowEmpty: boolean): string | null {
  if (typeof value !== 'string') return `must be text, got ${show(value)}`;
  if (!allowEmpty && value.trim() === '') return 'must not be empty';
  if (value.length > maxLength) return `is ${value.length} characters, at most ${maxLength} fit`;
  if (toEvText(value) !== value || value !== value.trim()) {
    return `${show(value)} has characters the screen font cannot draw, or spaces at an end`;
  }
  return null;
}

function parseOptions(input: unknown, errors: string[]): EvOptions {
  const options: Record<string, unknown> = { ...EV_DEFAULT_OPTIONS };
  if (input === undefined) return options as unknown as EvOptions;
  if (!isRecord(input)) {
    errors.push('options: must be an object of option names and values.');
    return options as unknown as EvOptions;
  }
  const rules = EV_PRESET_OPTION_RULES as Readonly<Record<string, Rule>>;
  for (const [key, value] of Object.entries(input)) {
    const rule = rules[key];
    if (!rule) {
      errors.push(`options: unknown option "${key}". Allowed: ${quote(Object.keys(rules))}.`);
    } else if (rule.kind === 'choice') {
      if (typeof value === 'string' && rule.choices.includes(value)) options[key] = value;
      else errors.push(`options.${key}: ${show(value)} is not one of ${quote(rule.choices)}.`);
    } else if (rule.kind === 'colour') {
      const names = Object.keys(rule.presets);
      if (typeof value === 'string' && names.includes(value)) options[key] = value;
      else if (typeof value === 'string' && HEX.test(value)) {
        options[key] = parseInt(value.slice(1), 16);
      } else {
        errors.push(
          `options.${key}: ${show(value)} is not a colour. Use one of ${quote(names)} or "#rrggbb".`
        );
      }
    } else {
      const problem = textProblem(value, rule.maxLength, true);
      if (problem) errors.push(`options.${key}: ${problem}.`);
      else options[key] = value;
    }
  }
  return options as unknown as EvOptions;
}

function parseVoice(input: unknown, errors: string[]): EvCharacter['voice'] {
  const voice: EvCharacter['voice'] = { prompt: '>', bigWord: 'RTFM.', lines: {} };
  if (!isRecord(input)) {
    errors.push('voice: required, an object with "prompt", "bigWord" and optionally "lines".');
    return voice;
  }
  errors.push(...unknownKeys(input, VOICE_KEYS, 'voice'));
  const prompt = textProblem(input.prompt, EV_PRESET_LIMITS.prompt, false);
  if (prompt) errors.push(`voice.prompt: ${prompt}.`);
  else voice.prompt = input.prompt as string;
  const bigWord = textProblem(input.bigWord, EV_PRESET_LIMITS.bigWord, false);
  if (bigWord) errors.push(`voice.bigWord: ${bigWord}.`);
  else voice.bigWord = input.bigWord as string;
  if (input.lines !== undefined) {
    if (!isRecord(input.lines)) errors.push('voice.lines: must be an object of expression: text.');
    else {
      const lines: Partial<Record<EvExpression, string>> = {};
      for (const [expr, text] of Object.entries(input.lines)) {
        if (!(EV_EXPRESSIONS as readonly string[]).includes(expr)) {
          errors.push(
            `voice.lines: "${expr}" is not an expression. Allowed: ${quote(EV_EXPRESSIONS)}.`
          );
          continue;
        }
        const problem = textProblem(text, EV_FACE_COLS, false);
        if (problem) errors.push(`voice.lines.${expr}: ${problem}.`);
        else lines[expr as EvExpression] = text as string;
      }
      voice.lines = lines;
    }
  }
  return voice;
}

function isAction(value: unknown): value is EvActionName {
  return typeof value === 'string' && (EV_ACTION_NAMES as readonly string[]).includes(value);
}

/** The prop a movement needs that these options do not give him, if any. */
function missingProp(action: EvActionName, options: EvOptions): string | null {
  const clip: EvClip = EV_ACTIONS[action];
  const needs = clip.needs;
  return needs && !evPropsOf(options)[needs] ? needs : null;
}

function parseHabits(input: unknown, options: EvOptions, errors: string[]): EvHabit[] {
  if (!Array.isArray(input) || input.length === 0) {
    errors.push('habits: required, a list with at least one { "action", "weight" }.');
    return [];
  }
  const habits: EvHabit[] = [];
  input.forEach((entry: unknown, i) => {
    const where = `habits[${i}]`;
    if (!isRecord(entry)) return void errors.push(`${where}: must be { "action", "weight" }.`);
    errors.push(...unknownKeys(entry, ['action', 'weight'], where));
    const { action, weight } = entry;
    if (!isAction(action)) {
      errors.push(
        `${where}.action: ${show(action)} is not a movement. Allowed: ${quote(EV_ACTION_NAMES)}.`
      );
      return;
    }
    const missing = missingProp(action, options);
    if (missing) {
      errors.push(
        `${where}.action: "${action}" needs "${missing}", which his options do not give him.`
      );
    }
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight <= 0 || weight > 100) {
      errors.push(`${where}.weight: ${show(weight)} must be a number above 0, at most 100.`);
      return;
    }
    habits.push({ action, weight });
  });
  return habits;
}

function parseMoves(input: unknown, options: EvOptions, errors: string[]) {
  if (input === undefined) return undefined;
  if (!isRecord(input)) {
    errors.push('moves: must be an object of animation name: movement.');
    return undefined;
  }
  const entries = Object.entries(input);
  if (entries.length > EV_PRESET_LIMITS.moves) {
    errors.push(`moves: at most ${EV_PRESET_LIMITS.moves} entries.`);
  }
  const moves: Record<string, EvActionName> = {};
  for (const [name, action] of entries) {
    if (!MOVE_NAME.test(name)) {
      errors.push(`moves: "${name}" is not an animation name (letters and digits only).`);
    } else if (!isAction(action)) {
      errors.push(
        `moves.${name}: ${show(action)} is not a movement. Allowed: ${quote(EV_ACTION_NAMES)}.`
      );
    } else if (missingProp(action, options)) {
      errors.push(
        `moves.${name}: "${action}" needs "${missingProp(action, options)}", which his options do not give him.`
      );
    } else moves[name] = action;
  }
  return moves;
}

/** A preset from a file made into a character, or everything that is wrong with it. Never throws. */
export function parseEvPreset(input: unknown): EvPresetResult {
  if (!isRecord(input)) return { ok: false, errors: ['A preset must be a JSON object.'] };
  const errors = unknownKeys(input, TOP_KEYS, 'preset');
  if (input.format !== EV_PRESET_FORMAT) {
    errors.push(`format: must be ${EV_PRESET_FORMAT}, got ${show(input.format)}.`);
  }
  const { id, name, description } = input;
  if (typeof id !== 'string' || !ID.test(id) || id.length > EV_PRESET_LIMITS.id) {
    errors.push(
      `id: ${show(id)} must be lower-case letters, digits and "-", start with a letter, at most ${EV_PRESET_LIMITS.id} long.`
    );
  }
  if (typeof name !== 'string' || name.trim() === '' || name.length > EV_PRESET_LIMITS.name) {
    errors.push(`name: required text of at most ${EV_PRESET_LIMITS.name} characters.`);
  }
  if (description !== undefined && typeof description !== 'string') {
    errors.push('description: must be text.');
  }
  const options = parseOptions(input.options, errors);
  const voice = parseVoice(input.voice, errors);
  const habits = parseHabits(input.habits, options, errors);
  const moves = parseMoves(input.moves, options, errors);
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    character: {
      id: id as string,
      name: (name as string).trim(),
      options: Object.freeze(options),
      voice,
      habits,
      ...(moves ? { moves } : {}),
    },
  };
}

/** The character of a preset that ships with the app; a broken one stops the load and says why. */
export function loadEvPreset(input: unknown, file: string): EvCharacter {
  const result = parseEvPreset(input);
  if (result.ok) return result.character;
  throw new Error(`Buddy preset ${file} is not valid:\n- ${result.errors.join('\n- ')}`);
}

/** A character back as a preset: what `parseEvPreset` reads, ready for `JSON.stringify`. */
export function evPresetOf(character: EvCharacter): Record<string, unknown> {
  const rules = EV_PRESET_OPTION_RULES as Readonly<Record<string, Rule>>;
  const options = Object.fromEntries(
    Object.entries(character.options).map(([key, value]) => [
      key,
      rules[key]?.kind === 'colour' && typeof value === 'number'
        ? `#${value.toString(16).padStart(6, '0')}`
        : value,
    ])
  );
  return {
    format: EV_PRESET_FORMAT,
    id: character.id,
    name: character.name,
    options,
    voice: { ...character.voice, lines: { ...character.voice.lines } },
    habits: character.habits.map((habit) => ({ ...habit })),
    ...(character.moves ? { moves: { ...character.moves } } : {}),
  };
}
