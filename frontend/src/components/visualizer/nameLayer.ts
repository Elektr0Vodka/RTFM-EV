// The names over the graph, as plain elements in one layer. Which ones there is room for
// is up to placeNames; this measures and writes them.
import { NAME_HEIGHT, placeNames, type Dot, type NameWish, type PlacedName } from './placeNames';

const FONT_SIZE = '11px';
/** A longer name is cut short, except of the node pointed at or tapped. */
const MAX_WIDTH = 130;
/** Where the text of a ring is tried, from the top and to both sides. */
const RING_ANGLES = Array.from(
  { length: 25 },
  (_, i) => (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 0.25
);

export interface SceneName extends Dot {
  id: string;
  text: string;
  /** Handhelds that are folded into this relay. */
  folded: number;
  /** A guess: written less bright. */
  muted: boolean;
  /** 0 first. Up to `MUST_RANK` written over nodes when there is no other way. */
  rank: number;
  uses: number;
}

const MUST_RANK = 2;

export interface RingName {
  text: string;
  at: (angle: number) => { x: number; y: number };
}

export class NameLayer {
  private readonly layer = document.createElement('div');
  private readonly elements = new Map<string, HTMLDivElement>();
  private readonly widths = new Map<string, number>();
  private readonly context = document.createElement('canvas').getContext('2d');
  private placed = new Map<string, PlacedName>();
  /** The page's own font, from the element itself: a canvas does not know `inherit`. */
  private font = '';

  constructor(container: HTMLElement) {
    this.layer.dataset.testid = 'visualizer-names';
    Object.assign(this.layer.style, {
      position: 'absolute',
      inset: '0',
      overflow: 'hidden',
      pointerEvents: 'none',
      zIndex: '1',
      fontSize: FONT_SIZE,
      lineHeight: `${NAME_HEIGHT}px`,
      textAlign: 'center',
      whiteSpace: 'nowrap',
      textShadow: '0 0 4px hsl(var(--background)), 0 0 2px hsl(var(--background))',
    });
    container.appendChild(this.layer);
  }

  /** Another font on the page, or one that has only now arrived: every name is measured again. */
  fontChanged() {
    this.font = '';
    this.widths.clear();
  }

  dispose() {
    this.layer.remove();
  }

  /** The node whose name is written at this place. */
  nodeAt({ x, y }: { x: number; y: number }): string | null {
    for (const [id, { left, top, width }] of this.placed) {
      if (id.startsWith('ring ')) continue;
      if (x >= left && x <= left + width && y >= top && y <= top + NAME_HEIGHT) return id;
    }
    return null;
  }

  draw(nodes: SceneName[], rings: RingName[], picture: { width: number; height: number }) {
    const count = ({ folded }: SceneName) => (folded > 0 ? `+${folded}` : '');
    const sorted = [...nodes].sort(
      (a, b) => a.rank - b.rank || b.uses - a.uses || (a.id < b.id ? -1 : 1)
    );
    const wishes = sorted.map((node): NameWish => {
      const extra = count(node);
      const name = this.width(node.text);
      return {
        ...node,
        width:
          (node.rank === 0 ? name : Math.min(name, MAX_WIDTH)) +
          (extra ? this.width(` ${extra}`) : 0),
        shortWidth: extra ? this.width(extra) : null,
        must: node.rank <= MUST_RANK,
      };
    });
    const first = wishes.findIndex((_, i) => sorted[i].rank > 1);
    // The rings say what the picture means, so they go right after your own radio.
    wishes.splice(first < 0 ? wishes.length : first, 0, ...this.ringWishes(rings, nodes));
    this.placed = placeNames(wishes, nodes, picture);

    const byId = new Map(nodes.map((node) => [node.id, node]));
    for (const [id, { left, top, width, short }] of this.placed) {
      const node = byId.get(id);
      const element = this.element(id);
      const extra = node ? count(node) : '';
      const text = node ? (short ? extra : node.text) : rings[Number(id.slice(5))].text;
      const [name, badge] = element.children as unknown as [HTMLElement, HTMLElement];
      if (name.textContent !== text) name.textContent = text;
      const badgeText = short || !extra ? '' : `\u00a0${extra}`;
      if (badge.textContent !== badgeText) badge.textContent = badgeText;
      const color = node && !node.muted ? 'hsl(var(--foreground))' : 'hsl(var(--muted-foreground))';
      const { style } = element;
      if (style.color !== color) style.color = color;
      style.width = `${Math.ceil(width) + 1}px`;
      style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
      style.display = 'flex';
    }
    for (const [id, element] of this.elements) {
      if (this.placed.has(id)) continue;
      if (byId.has(id)) element.style.display = 'none';
      else {
        element.remove();
        this.elements.delete(id);
      }
    }
  }

  private ringWishes(rings: RingName[], nodes: SceneName[]): NameWish[] {
    return rings.map(({ text, at }, i) => {
      const width = this.width(text);
      const beside = (angle: number) => {
        const { x, y } = at(angle);
        return nodes.reduce(
          (min, node) => Math.min(min, Math.hypot((node.x - x) / 2, node.y - y) - node.r),
          Infinity
        );
      };
      const angle = RING_ANGLES.find((one) => beside(one) > NAME_HEIGHT) ?? 0;
      const { x, y } = at(angle);
      // On the line itself: its box starts at the middle of nothing.
      return {
        id: `ring ${i}`,
        x,
        y: y - NAME_HEIGHT / 2 - 2,
        r: 0,
        width,
        shortWidth: null,
        must: false,
      };
    });
  }

  private element(id: string): HTMLDivElement {
    let element = this.elements.get(id);
    if (!element) {
      element = document.createElement('div');
      Object.assign(element.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        justifyContent: 'center',
        borderRadius: '3px',
        background: 'color-mix(in srgb, hsl(var(--background)) 65%, transparent)',
      });
      const name = document.createElement('span');
      Object.assign(name.style, { overflow: 'hidden', textOverflow: 'ellipsis', minWidth: '0' });
      const badge = document.createElement('span');
      badge.style.flexShrink = '0';
      element.append(name, badge);
      this.layer.appendChild(element);
      this.elements.set(id, element);
    }
    return element;
  }

  private width(text: string): number {
    let width = this.widths.get(text);
    if (width === undefined) {
      this.font ||= `${FONT_SIZE} ${getComputedStyle(this.layer).fontFamily || 'sans-serif'}`;
      if (this.context) this.context.font = this.font;
      width = this.context?.measureText(text).width ?? 6 * text.length;
      // Names of a mesh, not of a day: a reload empties it.
      this.widths.set(text, width);
    }
    return width;
  }
}
