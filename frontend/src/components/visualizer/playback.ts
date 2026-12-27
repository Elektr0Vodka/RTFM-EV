// Playback of the stored flood copies, without React: what is loaded, and what the graph
// shows at a moment. The clock itself is the one of the Node Map (map/packets).
import type { PlaybackFloods, PlaybackSpan } from '../../types';
import { buildLinkKey, type PacketLabel } from '../../utils/visualizerUtils';
import type { AgeStep } from './storedMesh';

export type PlaybackHours = 1 | 3 | 12 | 24;

interface PlaybackDef {
  /** A line stays this many seconds after its last packet. Also what is loaded at a time. */
  trail: number;
  /** The speed it starts with. */
  rate: number;
}

export const PLAYBACKS: Record<PlaybackHours, PlaybackDef> = {
  1: { trail: 600, rate: 60 },
  3: { trail: 900, rate: 60 },
  12: { trail: 1800, rate: 300 },
  24: { trail: 3600, rate: 300 },
};
export const PLAYBACK_HOURS: readonly PlaybackHours[] = [1, 3, 12, 24];
/** How many times faster than it happened. */
export const PLAYBACK_RATES = [10, 60, 300, 900] as const;

/** Packets in the trail from which a line is wider. Fixed: a legend must not move. */
export const PLAYBACK_WIDTHS = [3, 10, 30];
export const playbackAges = (trail: number): [number, number] => [trail / 3, (trail * 2) / 3];

export interface Flood {
  /** Unix seconds. */
  at: number;
  packet: number;
  label: PacketLabel;
  /** Node to node, in travel order. A step over a node nobody knows is missing. */
  hops: [string, string][];
  /** The link of each hop. */
  keys: string[];
}

const LABELS: Record<string, PacketLabel> = {
  ADVERT: 'AD',
  GROUP_TEXT: 'GT',
  TEXT_MESSAGE: 'DM',
  ACK: 'ACK',
  REQUEST: 'RQ',
  ANON_REQUEST: 'RQ',
  RESPONSE: 'RS',
};

export function readFloods({ nodes, floods }: PlaybackFloods, ownKey: string): Flood[] {
  const own = ownKey.toLowerCase();
  const ids = nodes.map((key) => (key === own ? 'self' : key.slice(0, 12)));
  return floods.map(({ at, packet, type, links }) => {
    const hops = links.map(([a, b]): [string, string] => [ids[a], ids[b]]);
    return {
      at,
      packet,
      label: LABELS[type] ?? '?',
      hops,
      keys: hops.map(([a, b]) => buildLinkKey(a, b)),
    };
  });
}

export type Gap = PlaybackSpan['gaps'][number];

/**
 * What the lines at a moment stand for: the packets since `from`. That is shorter than the
 * trail just after the start and just after a gap, because what came before is not known.
 */
export type Stretch = { gap: Gap } | { gap: null; from: number; cut: 'start' | 'gap' | null };

export function stretchAt(at: number, { start, gaps }: PlaybackSpan, trail: number): Stretch {
  let from = Math.max(start, at - trail);
  let cut: 'start' | 'gap' | null = at - trail < start ? 'start' : null;
  for (const gap of gaps) {
    if (at >= gap.start && at < gap.end) return { gap };
    if (gap.end <= at && gap.end > from) {
      from = gap.end;
      cut = 'gap';
    }
  }
  return { gap: null, from, cut };
}

/** How the links that carried a packet lately are drawn. A link that is not in it is not drawn. */
export type Moment = ReadonlyMap<string, { widthStep: number; ageStep: AgeStep }>;

export const NO_LINKS: Moment = new Map();

export function momentOf(floods: Iterable<Flood>, at: number, trail: number): Moment {
  const seen = new Map<string, { packets: Set<number>; last: number }>();
  for (const flood of floods) {
    for (const key of flood.keys) {
      const link = seen.get(key);
      if (link) {
        link.packets.add(flood.packet);
        link.last = Math.max(link.last, flood.at);
      } else seen.set(key, { packets: new Set([flood.packet]), last: flood.at });
    }
  }
  const [fresh, older] = playbackAges(trail);
  const moment = new Map<string, { widthStep: number; ageStep: AgeStep }>();
  for (const [key, { packets, last }] of seen) {
    const age = at - last;
    moment.set(key, {
      widthStep: PLAYBACK_WIDTHS.filter((step) => packets.size >= step).length,
      ageStep: age <= fresh ? 0 : age <= older ? 1 : 2,
    });
  }
  return moment;
}

/** Parts kept in memory; the ones furthest from the clock go first. */
const MAX_PARTS = 16;

/**
 * The copies of a span in parts of `size` seconds, one request at a time: the part the clock
 * is in first, then what comes after it.
 */
export function createFloodParts({
  span,
  size,
  load,
  onChange,
}: {
  span: Pick<PlaybackSpan, 'start' | 'end'>;
  size: number;
  /** The copies from `start` up to `end`, and where the rest of them starts. */
  load: (
    start: number,
    end: number,
    signal: AbortSignal
  ) => Promise<{ floods: Flood[]; next: number | null }>;
  /** A part came in, or a request failed. */
  onChange: () => void;
}) {
  const parts = new Map<number, Flood[]>();
  const stopped = new AbortController();
  const last = Math.max(0, Math.ceil((span.end - span.start) / size) - 1);
  const partOf = (at: number) => Math.min(last, Math.max(0, Math.floor((at - span.start) / size)));
  let wanted: number[] = [];
  let busy = false;
  let failed = false;

  const pump = async () => {
    const part = wanted.find((one) => !parts.has(one));
    if (busy || failed || part === undefined || stopped.signal.aborted) return;
    busy = true;
    try {
      const end = Math.min(span.end, span.start + (part + 1) * size);
      const floods: Flood[] = [];
      let from: number | null = span.start + part * size;
      while (from !== null) {
        const answer = await load(from, end, stopped.signal);
        floods.push(...answer.floods);
        from = answer.next;
      }
      parts.set(part, floods);
      if (parts.size > MAX_PARTS) {
        const far = (one: number) => Math.abs(one - wanted[0]);
        parts.delete([...parts.keys()].reduce((a, b) => (far(b) > far(a) ? b : a)));
      }
    } catch {
      failed = true;
    }
    busy = false;
    if (stopped.signal.aborted) return;
    onChange();
    void pump();
  };

  return {
    /** Load what the clock needs at `at`, and what it reaches within `ahead` seconds. */
    want(at: number, ahead: number) {
      const now = partOf(at);
      const until = Math.min(partOf(at + ahead), now + MAX_PARTS - 3);
      wanted = [now, Math.max(0, now - 1)];
      for (let part = now + 1; part <= until; part++) wanted.push(part);
      void pump();
    },
    /** Is everything there from `from` up to `to`? */
    has(from: number, to: number) {
      for (let part = partOf(from); part <= partOf(to); part++) {
        if (!parts.has(part)) return false;
      }
      return true;
    },
    /** The copies heard after `after` and not after `to`. */
    *between(after: number, to: number): Generator<Flood> {
      for (let part = partOf(after); part <= partOf(to); part++) {
        for (const flood of parts.get(part) ?? []) {
          if (flood.at > after && flood.at <= to) yield flood;
        }
      }
    },
    failed: () => failed,
    retry() {
      failed = false;
      onChange();
      void pump();
    },
    stop: () => stopped.abort(),
  };
}

export type FloodParts = ReturnType<typeof createFloodParts>;
