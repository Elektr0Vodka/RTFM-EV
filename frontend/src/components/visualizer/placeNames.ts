// Which names are written in the graph, and on which side of their node. In pixels and
// without React: the scene gives the nodes in order of importance.

export const NAME_HEIGHT = 14;
/** Between two names, and between a name and a node that is not its own. */
const AIR = 2;
const CELL = 48;

export interface NameWish {
  id: string;
  /** Middle of the node. */
  x: number;
  y: number;
  /** Radius of the node. */
  r: number;
  width: number;
  /** Of what is written when the name does not fit, like a count. */
  shortWidth: number | null;
  /** Written over other nodes when there is no other way, never over another name. */
  must: boolean;
  /** Where it was written last time: tried first, so a name does not jump to and fro. */
  side?: number;
}

export interface PlacedName {
  left: number;
  top: number;
  width: number;
  short: boolean;
  /** Which of the places around the node: 0 under it, then above, right and left. */
  side: number;
}

export interface Dot {
  x: number;
  y: number;
  r: number;
}

/** Boxes by the squares they touch, so each only looks at what is near. */
class Squares {
  private readonly cells = new Map<string, [number, number, number, number][]>();

  private *keys(x0: number, y0: number, x1: number, y1: number) {
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
      for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) yield `${cx},${cy}`;
    }
  }

  add(x0: number, y0: number, x1: number, y1: number) {
    for (const key of this.keys(x0, y0, x1, y1)) {
      const cell = this.cells.get(key);
      if (cell) cell.push([x0, y0, x1, y1]);
      else this.cells.set(key, [[x0, y0, x1, y1]]);
    }
  }

  isFree(x0: number, y0: number, x1: number, y1: number): boolean {
    for (const key of this.keys(x0, y0, x1, y1)) {
      for (const [a0, b0, a1, b1] of this.cells.get(key) ?? []) {
        if (a0 < x1 && x0 < a1 && b0 < y1 && y0 < b1) return false;
      }
    }
    return true;
  }
}

/** The places around a node for a name, as left and top. */
const spotsAround = ({ x, y, r }: Dot, width: number): [number, number][] => [
  [x - width / 2, y + r + AIR],
  [x - width / 2, y - r - AIR - NAME_HEIGHT],
  [x + r + AIR, y - NAME_HEIGHT / 2],
  [x - r - AIR - width, y - NAME_HEIGHT / 2],
];

/** Every name right under its node, also over another name and over the edge. */
export function placeUnder(wishes: NameWish[]): Map<string, PlacedName> {
  return new Map(
    wishes.map((wish) => {
      const [left, top] = spotsAround(wish, wish.width)[0];
      return [wish.id, { left, top, width: wish.width, short: false, side: 0 }];
    })
  );
}

/**
 * `wishes`: the most important first. A name that has no room, or that would be cut off by
 * the edge of the picture, is not in the result.
 */
export function placeNames(
  wishes: NameWish[],
  dots: Iterable<Dot>,
  picture: { width: number; height: number }
): Map<string, PlacedName> {
  const names = new Squares();
  const nodes = new Squares();
  for (const { x, y, r } of dots) nodes.add(x - r, y - r, x + r, y + r);

  const placed = new Map<string, PlacedName>();
  const tryPlace = (wish: NameWish, width: number, short: boolean, overNodes: boolean) => {
    const spots = spotsAround(wish, width);
    const last = wish.side ?? 0;
    for (const side of [last, ...[0, 1, 2, 3].filter((one) => one !== last)]) {
      const [left, top] = spots[side];
      if (left < 0 || top < 0) continue;
      if (left + width > picture.width || top + NAME_HEIGHT > picture.height) continue;
      const box = [left, top, left + width, top + NAME_HEIGHT] as const;
      if (!names.isFree(...box) || !(overNodes || nodes.isFree(...box))) continue;
      names.add(left - AIR, top - AIR, left + width + AIR, top + NAME_HEIGHT + AIR);
      placed.set(wish.id, { left, top, width, short, side });
      return true;
    }
    return false;
  };
  for (const wish of wishes) {
    if (tryPlace(wish, wish.width, false, false)) continue;
    if (wish.must && tryPlace(wish, wish.width, false, true)) continue;
    if (wish.shortWidth !== null) tryPlace(wish, wish.shortWidth, true, false);
  }
  return placed;
}
