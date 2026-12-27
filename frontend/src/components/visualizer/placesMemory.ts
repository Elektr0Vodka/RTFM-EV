// Where each node was in the ring layout, kept in this browser per radio, so the graph
// looks the same on the next visit.
import type { RingMemory } from './ringLayout';

const KEY = 'remoteterm-visualizer-places';

interface Saved {
  own: string;
  arranged: number;
  radii: [hop: number, radius: number][];
  known: [id: string, hop: number, angle: number][];
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export function loadPlaces(own: string): RingMemory | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    if (saved?.own !== own || !isNumber(saved.arranged)) return undefined;
    return {
      arranged: saved.arranged,
      radii: new Map(saved.radii.filter(([hop, radius]) => isNumber(hop) && isNumber(radius))),
      known: new Map(
        saved.known
          .filter(([, hop, angle]) => isNumber(hop) && isNumber(angle))
          .map(([id, hop, angle]) => [id, { hop, angle }])
      ),
    };
  } catch {
    return undefined;
  }
}

export function savePlaces(own: string, { arranged, radii, known }: RingMemory): void {
  try {
    const saved: Saved = {
      own,
      arranged,
      radii: [...radii],
      known: [...known].map(([id, { hop, angle }]) => [id, hop, Number(angle.toFixed(4))]),
    };
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // localStorage may be full or unavailable: the next visit is arranged again.
  }
}
