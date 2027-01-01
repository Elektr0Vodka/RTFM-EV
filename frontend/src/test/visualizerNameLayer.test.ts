import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NameLayer, type SceneName } from '../components/visualizer/nameLayer';

const picture = { width: 800, height: 600 };
const name = (id: string, x: number, y: number, over: Partial<SceneName> = {}): SceneName => ({
  id,
  text: id,
  x,
  y,
  r: 6,
  away: 100,
  folded: 0,
  muted: false,
  rank: 3,
  uses: 0,
  ...over,
});

let container: HTMLElement;
let layer: NameLayer;
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (text: string) => ({ width: 6 * text.length }),
  } as never);
  container = document.createElement('div');
  layer = new NameLayer(container);
});
afterEach(() => {
  layer.dispose();
  vi.restoreAllMocks();
});

const written = () =>
  new Map(
    [...container.querySelectorAll<HTMLElement>('[data-testid="visualizer-names"] > div')]
      .filter((element) => element.style.display !== 'none')
      .map((element) => [element.textContent, element] as const)
  );
const place = (id: string) =>
  written()
    .get(id)!
    .style.transform.match(/-?[\d.]+/g)!
    .map(Number);

describe('names from one picture to the next', () => {
  // So close together that only some of the names have room.
  const crowd = (busiest: 'first' | 'last') =>
    Array.from({ length: 12 }, (_, i) =>
      name(`node-with-a-name-${i}`, 400 + 30 * (i % 4), 300 + 20 * Math.floor(i / 4), {
        uses: busiest === 'first' ? 12 - i : i,
      })
    );

  it('are the same while nothing moves, also when other nodes get busier', () => {
    layer.draw(crowd('first'), [], picture, false);
    const before = [...written().keys()].sort();
    expect(before.length).toBeGreaterThan(0);
    expect(before.length).toBeLessThan(12);
    layer.draw(crowd('last'), [], picture, false);
    expect([...written().keys()].sort()).toEqual(before);
  });

  it('give way to the node that is pointed at', () => {
    layer.draw(crowd('first'), [], picture, false);
    const left = crowd('first').find((one) => !written().has(one.id))!;
    layer.draw(
      crowd('first').map((one) => (one.id === left.id ? { ...one, rank: 0 } : one)),
      [],
      picture,
      false
    );
    expect([...written().keys()]).toContain(left.id);
  });

  it('stay on their side of the node as long as there is room', () => {
    const other = (y: number) => name('other', 400, y);
    layer.draw([name('mine', 400, 300), other(316)], [], picture, false);
    const [, above] = place('mine');
    expect(above).toBeLessThan(300);
    layer.draw([name('mine', 400, 300), other(500)], [], picture, false);
    expect(place('mine')[1]).toBe(above);
  });
});

describe('names that are kept in place', () => {
  it('are all written right under their node, over each other when they have to', () => {
    const nodes = [name('far', 400, 300, { away: 300 }), name('near', 403, 302, { away: 100 })];
    layer.draw(nodes, [], picture, true);
    expect(place('far')).toEqual([400 - 9, 308]);
    expect(place('near')).toEqual([403 - 12, 310]);
    const order = (id: string) => Number(written().get(id)!.style.zIndex);
    expect(order('near')).toBeGreaterThan(order('far'));
    // And the one you see is the one you click.
    expect(layer.nodeAt({ x: 403, y: 315 })).toBe('near');
  });

  it('have your radio on top of nearer nodes', () => {
    const nodes = [name('near', 400, 300, { away: 1 }), name('me', 400, 300, { rank: 1 })];
    layer.draw(nodes, [], picture, true);
    expect(layer.nodeAt({ x: 400, y: 315 })).toBe('me');
  });

  it('stay there at the edge of the picture and when the nodes pass each other', () => {
    for (let x = -20; x <= 820; x += 20) {
      layer.draw([name('a', x, 300), name('b', 800 - x, 300)], [], picture, true);
      expect(place('a')).toEqual([x - 3, 308]);
      expect(place('b')).toEqual([800 - x - 3, 308]);
    }
  });

  it('have the node that is pointed at on top, and go back to names with room', () => {
    const nodes = [
      name('far', 400, 300, { away: 300, rank: 0 }),
      name('near', 400, 300, { away: 1 }),
    ];
    layer.draw(nodes, [], picture, true);
    expect(layer.nodeAt({ x: 400, y: 315 })).toBe('far');
    layer.draw(nodes, [], picture, false);
    expect(written().get('far')!.style.zIndex).toBe('');
    expect(place('far')).not.toEqual(place('near'));
  });
});
