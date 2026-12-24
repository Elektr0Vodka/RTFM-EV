import { describe, expect, it } from 'vitest';
import {
  BUDDY_AGENT_IDS,
  OWN_BUDDY_IDS,
  isBuddyAgentId,
  isMadeBuddy,
  isOwnBuddy,
  madeAgentId,
} from '../buddy/agents';

import { EV_CHARACTERS } from '../buddy/own/evCharacters';
import { EV_CHARACTER_IDS, EV_CHARACTER_NAMES } from '../buddy/own/evIds';

describe('own buddies in the buddy list', () => {
  it('is listed with the other buddies, and a made buddy has its own kind of id', () => {
    for (const id of ['elektrovodka', 'sarkasper', 'richard']) {
      // The sprite list stays sprites only; the own ones have their own list.
      expect(BUDDY_AGENT_IDS).not.toContain(id);
      expect(OWN_BUDDY_IDS).toContain(id);
      expect(isBuddyAgentId(id)).toBe(true);
    }
    const made = madeAgentId('0123456789abcdef0123456789abcdef');
    expect(isMadeBuddy(made)).toBe(true);
    expect(isBuddyAgentId(made)).toBe(true);
    expect(isOwnBuddy(made)).toBe(true);
    expect(isBuddyAgentId('made:../../etc')).toBe(false);
    expect(isOwnBuddy('clippy')).toBe(false);
  });

  it('names the family as their presets do', () => {
    for (const id of EV_CHARACTER_IDS) expect(EV_CHARACTER_NAMES[id]).toBe(EV_CHARACTERS[id].name);
    expect(Object.keys(EV_CHARACTER_NAMES)).toEqual([...EV_CHARACTER_IDS]);
  });
});
