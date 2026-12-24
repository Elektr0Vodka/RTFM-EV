import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CUSTOM_BUDDY_AGENTS, type CustomBuddyAgent } from '../buddy/customAgents';
import { buddyAgentData } from './helpers/buddyAgentData';

const AGENTS = Object.entries(CUSTOM_BUDDY_AGENTS as Record<string, CustomBuddyAgent>);
const file = (id: string) => join(process.cwd(), 'src/buddy/custom', id, 'mouth.png');

describe('the mouths that ship with the app', () => {
  it('are there for the characters that can talk', () => {
    const talkers = AGENTS.filter(([, { mouth }]) => mouth).map(([id]) => id);
    expect(talkers).toHaveLength(20);
    expect(AGENTS.filter(([id]) => existsSync(file(id))).map(([id]) => id)).toEqual(talkers);
  });

  it.each(AGENTS.map(([id]) => id))('%s: data, picture and entry agree', async (id) => {
    const { framesize, animations, mouths } = await buddyAgentData(id);
    const entry = (CUSTOM_BUDDY_AGENTS as Record<string, CustomBuddyAgent>)[id];
    expect(!!mouths).toBe(!!entry.mouth);
    if (!mouths) return;

    const cells = new Set(
      Object.values(animations).flatMap(({ frames }) =>
        frames.flatMap(({ images }) => (images ?? []).map(String))
      )
    );
    const numbers = mouths.poses.flatMap(({ shapes }) => shapes).filter((n) => n !== null);
    for (const { at, box, shapes } of mouths.poses) {
      expect(cells.has(String(at)), `cell ${at}`).toBe(true);
      expect(shapes).toHaveLength(7);
      expect(shapes.filter((n) => n !== null).length).toBeGreaterThan(1);
      const [x, y, width, height] = box;
      expect(x + width).toBeLessThanOrEqual(framesize[0]);
      expect(y + height).toBeLessThanOrEqual(framesize[1]);
      expect(width).toBeLessThanOrEqual(mouths.size[0]);
      expect(height).toBeLessThanOrEqual(mouths.size[1]);
    }
    // Width and height are at the same place in every PNG.
    const png = readFileSync(file(id));
    expect(png.readUInt32BE(16)).toBe(mouths.size[0]);
    expect(png.readUInt32BE(20)).toBe(mouths.size[1] * (Math.max(...numbers) + 1));
  });
});
