import type { EvActionName } from './evClips';
import { type EvFaceStyle } from './evFace';
import type { EvOptions } from './evOptions';
import { loadEvPreset } from './evPreset';
import elektrovodka from './presets/elektrovodka.json';
import richard from './presets/richard.json';
import sarkasper from './presets/sarkasper.json';

/**
 * RTFM-EV's own buddies. They are one family: the same rig, the same
 * movements, the same screen grid, the same options. A character is a preset,
 * a JSON file in `presets/` (see `evPreset.ts` for what it may hold): his
 * parts and colours, the voice of his screen, and the small things he does
 * when nothing happens. What he says is not there: the lines are translated
 * text and belong to the app's catalogs.
 *
 * A new character: a preset file, its id in `EV_CHARACTER_IDS`, an entry in
 * `EV_CHARACTERS`, and its lines. `docs/features/making-a-buddy.md` has the steps.
 */

export const EV_CHARACTER_IDS = ['elektrovodka', 'sarkasper', 'richard'] as const;
export type EvCharacterId = (typeof EV_CHARACTER_IDS)[number];

export interface EvHabit {
  action: EvActionName;
  /** How often compared with his other habits. */
  weight: number;
}

export interface EvCharacter {
  /** The preset's id; also the voice his lines are looked up with. */
  id: string;
  /** Proper noun, the same in every language. */
  name: string;
  options: Readonly<EvOptions>;
  /** Prompt, the large word and his own stock lines on screen. The eye shape is an option. */
  voice: Omit<EvFaceStyle, 'eyes'>;
  /** Unasked small movements while idle; one that needs a prop he lacks is skipped. */
  habits: readonly EvHabit[];
  /** His own movement for an animation name of the buddy player, over the family's table. */
  moves?: Readonly<Record<string, EvActionName>>;
}

export const EV_CHARACTERS: Record<EvCharacterId, EvCharacter> = {
  elektrovodka: loadEvPreset(elektrovodka, 'elektrovodka.json'),
  sarkasper: loadEvPreset(sarkasper, 'sarkasper.json'),
  richard: loadEvPreset(richard, 'richard.json'),
};

export function isEvCharacterId(value: unknown): value is EvCharacterId {
  return typeof value === 'string' && (EV_CHARACTER_IDS as readonly string[]).includes(value);
}

/** The face style of a character wearing these options. */
export function evFaceStyleOf(character: EvCharacter, options: EvOptions): EvFaceStyle {
  return { ...character.voice, eyes: options.eyes };
}
