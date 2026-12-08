import { describe, expect, it } from 'vitest';
import {
  applyGridLayout,
  collapseHidden,
  fitHeights,
  rowsFor,
  tabletLayout,
  moveCard,
  moveInStack,
  placeNewCard,
  resizeCard,
  stackOrder,
  toGridLayout,
} from '../lib/dashboards/layout';
import type { CardDefinition } from '../components/dashboards/cardTypes';
import type { DashboardCard } from '../types';

function card(id: string, x: number, y: number, w = 4, h = 3, type = 'core.note'): DashboardCard {
  return { id, type, x, y, w, h, config: { text: id } };
}

const NOTE = {
  type: 'core.note',
  minSize: { w: 2, h: 2 },
  defaultSize: { w: 4, h: 3 },
  defaultConfig: () => ({ text: '' }),
} as unknown as CardDefinition;

const getDef = (type: string) => (type === 'core.note' ? NOTE : undefined);

function pos(cards: DashboardCard[]): Record<string, [number, number, number, number]> {
  return Object.fromEntries(cards.map((c) => [c.id, [c.x, c.y, c.w, c.h]]));
}

describe('toGridLayout / applyGridLayout', () => {
  it('maps cards to grid items with min sizes; unknown types get 1x1', () => {
    const layout = toGridLayout([card('a', 0, 0), card('b', 4, 0, 4, 3, 'x.future')], getDef);
    expect(layout).toEqual([
      { i: 'a', x: 0, y: 0, w: 4, h: 3, minW: 2, minH: 2 },
      { i: 'b', x: 4, y: 0, w: 4, h: 3, minW: 1, minH: 1 },
    ]);
  });

  it('copies x/y/w/h back by id and keeps order and config', () => {
    const cards = [card('a', 0, 0), card('b', 4, 0)];
    const next = applyGridLayout(cards, [
      { i: 'b', x: 0, y: 3, w: 6, h: 2 },
      { i: 'a', x: 2, y: 0, w: 4, h: 3 },
    ]);
    expect(next.map((c) => c.id)).toEqual(['a', 'b']);
    expect(pos(next)).toEqual({ a: [2, 0, 4, 3], b: [0, 3, 6, 2] });
    expect(next[1].config).toEqual({ text: 'b' });
  });
});

describe('stackOrder', () => {
  it('sorts by y, then x, then id', () => {
    const cards = [
      card('c', 4, 3),
      card('b', 8, 0),
      card('a', 0, 3),
      card('d', 0, 0),
      card('e', 0, 0),
    ];
    expect(stackOrder(cards).map((c) => c.id)).toEqual(['d', 'e', 'b', 'a', 'c']);
  });
});

describe('moveCard', () => {
  it('moves right by one column', () => {
    expect(pos(moveCard([card('a', 0, 0)], 'a', 'right'))).toEqual({ a: [1, 0, 4, 3] });
  });

  it('is a no-op moving right at x + w = 12 and left at x = 0', () => {
    expect(pos(moveCard([card('a', 8, 0)], 'a', 'right'))).toEqual({ a: [8, 0, 4, 3] });
    expect(pos(moveCard([card('a', 0, 0)], 'a', 'left'))).toEqual({ a: [0, 0, 4, 3] });
  });

  it('pushes a card it moves into, so nothing overlaps', () => {
    const next = moveCard([card('a', 0, 0), card('b', 4, 0)], 'a', 'right');
    expect(pos(next).a).toEqual([1, 0, 4, 3]);
    expect(pos(next).b[1]).toBeGreaterThanOrEqual(3);
  });

  it('moves up past the card above it in the same columns', () => {
    const next = moveCard([card('a', 0, 0), card('b', 0, 3)], 'b', 'up');
    expect(pos(next)).toEqual({ a: [0, 3, 4, 3], b: [0, 0, 4, 3] });
  });

  it('moves down past the card below it', () => {
    const next = moveCard([card('a', 0, 0, 4, 2), card('b', 0, 2)], 'a', 'down');
    expect(pos(next)).toEqual({ a: [0, 3, 4, 2], b: [0, 0, 4, 3] });
  });

  it('is a no-op moving up at the top or down at the bottom', () => {
    const cards = [card('a', 0, 0), card('b', 0, 3)];
    expect(pos(moveCard(cards, 'a', 'up'))).toEqual(pos(cards));
    expect(pos(moveCard(cards, 'b', 'down'))).toEqual(pos(cards));
  });
});

describe('moveInStack (narrow screens)', () => {
  it('moves a card before its stack neighbour, even when they sit side by side', () => {
    const next = moveInStack([card('a', 0, 0), card('b', 4, 0)], 'b', 'up');
    expect(stackOrder(next).map((c) => c.id)).toEqual(['b', 'a']);
  });

  it('moves a card after its stack neighbour', () => {
    const next = moveInStack([card('a', 0, 0), card('b', 0, 3), card('c', 0, 6)], 'a', 'down');
    expect(stackOrder(next).map((c) => c.id)).toEqual(['b', 'a', 'c']);
  });

  it('is a no-op at either end', () => {
    const cards = [card('a', 0, 0), card('b', 0, 3)];
    expect(stackOrder(moveInStack(cards, 'a', 'up')).map((c) => c.id)).toEqual(['a', 'b']);
    expect(stackOrder(moveInStack(cards, 'b', 'down')).map((c) => c.id)).toEqual(['a', 'b']);
  });
});

describe('resizeCard', () => {
  it('grows and shrinks', () => {
    expect(pos(resizeCard([card('a', 0, 0)], 'a', 1, 1, getDef))).toEqual({ a: [0, 0, 5, 4] });
  });

  it('clamps at the minimum size', () => {
    const next = resizeCard([card('a', 0, 0, 2, 2)], 'a', -1, -1, getDef);
    expect(pos(next)).toEqual({ a: [0, 0, 2, 2] });
  });

  it('clamps at column 12 and at 40 rows', () => {
    const next = resizeCard([card('a', 6, 0, 6, 40)], 'a', 1, 1, getDef);
    expect(pos(next)).toEqual({ a: [6, 0, 6, 40] });
  });

  it('lets an unknown type shrink to 1x1', () => {
    const next = resizeCard([card('a', 0, 0, 2, 2, 'x.future')], 'a', -1, -1, getDef);
    expect(pos(next)).toEqual({ a: [0, 0, 1, 1] });
  });
});

describe('placeNewCard', () => {
  it('lands below the lowest card at x 0 with the default size and config', () => {
    const placed = placeNewCard([card('a', 0, 0), card('b', 4, 0, 4, 5)], NOTE);
    expect(placed).toMatchObject({
      type: 'core.note',
      x: 0,
      y: 5,
      w: 4,
      h: 3,
      config: { text: '' },
    });
    expect(placed.id).toMatch(/^[A-Za-z0-9_-]{1,40}$/);
  });

  it('starts at y 0 on an empty dashboard and never reuses an id', () => {
    const first = placeNewCard([], NOTE);
    expect(first.y).toBe(0);
    expect(placeNewCard([first], NOTE).id).not.toBe(first.id);
  });
});

describe('collapseHidden', () => {
  const row = [card('a', 0, 0), card('b', 4, 0), card('c', 8, 0), card('d', 0, 3, 12, 2)];

  it('closes the gap a hidden card leaves on its row', () => {
    const out = collapseHidden(row, new Set(['a']));
    expect(out.map((c) => [c.id, c.x, c.y])).toEqual([
      ['b', 0, 0],
      ['c', 4, 0],
      ['d', 0, 3],
    ]);
  });

  it('closes the gap of two hidden cards', () => {
    const out = collapseHidden(row, new Set(['a', 'b']));
    expect(out.find((c) => c.id === 'c')).toMatchObject({ x: 0, y: 0 });
  });

  it('pulls the next row up when a whole row is hidden', () => {
    const out = collapseHidden(row, new Set(['a', 'b', 'c']));
    expect(out).toEqual([expect.objectContaining({ id: 'd', x: 0, y: 0 })]);
  });

  it('returns the cards unchanged when nothing is hidden', () => {
    expect(collapseHidden(row, new Set())).toEqual(row);
  });
});

describe('tabletLayout', () => {
  it('keeps wide cards on a full row and pairs the others', () => {
    const items = tabletLayout([card('wide', 0, 0, 12, 2), card('l', 0, 2), card('r', 4, 2)]);
    expect(items.map(({ i, x, w, h }) => ({ i, x, w, h }))).toEqual([
      { i: 'wide', x: 0, w: 6, h: 2 },
      { i: 'l', x: 0, w: 3, h: 3 },
      { i: 'r', x: 3, w: 3, h: 3 },
    ]);
    expect(items[1].y).toBe(items[2].y);
    expect(items[1].y).toBeGreaterThanOrEqual(2);
  });

  it('starts a new pair after a wide card', () => {
    const items = tabletLayout([card('l', 0, 0), card('wide', 0, 3, 12, 2), card('r', 0, 5)]);
    expect(items.map(({ i, x, w }) => ({ i, x, w }))).toEqual([
      { i: 'l', x: 0, w: 3 },
      { i: 'wide', x: 0, w: 6 },
      { i: 'r', x: 0, w: 3 },
    ]);
  });
});

describe('rowsFor', () => {
  it('rounds a pixel height up to whole grid rows', () => {
    expect(rowsFor(124, 56, 12)).toBe(2);
    expect(rowsFor(125, 56, 12)).toBe(3);
    expect(rowsFor(0, 56, 12)).toBe(1);
  });
});

describe('fitHeights', () => {
  const fits = (c: DashboardCard) => c.id !== 'fixed';

  it('gives fit-content cards their measured rows, taller or shorter, and compacts', () => {
    const cards = [card('a', 0, 0, 12, 6), card('b', 0, 6, 12, 2), card('fixed', 0, 8, 12, 4)];
    const out = fitHeights(
      cards,
      new Map([
        ['a', 2],
        ['b', 3],
        ['fixed', 1],
      ]),
      fits
    );
    expect(out.map(({ id, y, h }) => ({ id, y, h }))).toEqual([
      { id: 'a', y: 0, h: 2 },
      { id: 'b', y: 2, h: 3 },
      { id: 'fixed', y: 5, h: 4 },
    ]);
  });

  it('keeps the stored height until a card is measured', () => {
    const cards = [card('a', 0, 0, 12, 6)];
    expect(fitHeights(cards, new Map(), fits)).toBe(cards);
  });
});
