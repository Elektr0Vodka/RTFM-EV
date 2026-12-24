/**
 * Who the own buddies are, and nothing else. The buddy list and the settings
 * need the ids and names of the family without the character system, so the
 * main bundle stays free of it: everything else in this folder is reached
 * through a dynamic import. A name here must match its preset
 * (`ownBuddyIds.test.ts` checks it).
 */
export const EV_CHARACTER_IDS = ['elektrovodka', 'sarkasper', 'richard'] as const;
export type EvCharacterId = (typeof EV_CHARACTER_IDS)[number];

export const EV_CHARACTER_NAMES: Record<EvCharacterId, string> = {
  elektrovodka: 'ElektroVodka',
  sarkasper: 'Sarkasper',
  richard: 'Richard',
};

export function isEvCharacterId(value: unknown): value is EvCharacterId {
  return typeof value === 'string' && (EV_CHARACTER_IDS as readonly string[]).includes(value);
}
