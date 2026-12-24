import { describe, expect, it } from 'vitest';
import {
  BUDDY_AGENT_IDS,
  isBuddyAgentId,
  isMadeBuddy,
  isOwnBuddy,
  madeAgentId,
} from '../buddy/agents';

describe('own buddies in the buddy list', () => {
  it('is listed with the other buddies, and a made buddy has its own kind of id', () => {
    for (const id of ['elektrovodka', 'sarkasper', 'richard']) {
      expect(BUDDY_AGENT_IDS).toContain(id);
      expect(isBuddyAgentId(id)).toBe(true);
    }
    const made = madeAgentId('0123456789abcdef0123456789abcdef');
    expect(isMadeBuddy(made)).toBe(true);
    expect(isBuddyAgentId(made)).toBe(true);
    expect(isOwnBuddy(made)).toBe(true);
    expect(isBuddyAgentId('made:../../etc')).toBe(false);
    expect(isOwnBuddy('clippy')).toBe(false);
  });
});
