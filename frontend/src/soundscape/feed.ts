// The packets the soundscape hears: every packet the radio overhears, read from the raw packet
// store's session observations (already decoded once there for the packet stats: payload type,
// SNR, hops and the sender's key), so nothing is decoded twice. Only packets that arrive while the
// sound plays are heard; the backlog in the store is never replayed.

import { getRawPacketStatsSession, subscribeRawPackets } from '../stores/rawPacketStore';
import type { RawPacketStatsObservation } from '../utils/rawPacketStats';
import { soundOfPacket, type Locate, type SoundEvent } from './rules';

export interface PacketSelection {
  fresh: RawPacketStatsObservation[];
  lastKey: string | null;
}

/** lastKey of a feed that opened on an empty store: everything that arrives is new. */
export const FROM_START = '';

/**
 * The observations appended after the one with lastKey. A first call (lastKey null) only takes
 * its place at the newest (or at FROM_START when there is none yet); a key that is gone (trimmed
 * off the front) also takes its place at the newest, so a gap is never played as a burst.
 */
export function newObservations(
  observations: readonly RawPacketStatsObservation[],
  lastKey: string | null
): PacketSelection {
  if (observations.length === 0) return { fresh: [], lastKey: lastKey ?? FROM_START };
  const newest = observations[observations.length - 1].observationKey;
  if (lastKey === FROM_START) return { fresh: [...observations], lastKey: newest };
  if (lastKey === null) return { fresh: [], lastKey: newest };
  for (let i = observations.length - 1; i >= 0; i--) {
    if (observations[i].observationKey === lastKey) {
      return { fresh: observations.slice(i + 1), lastKey: newest };
    }
  }
  return { fresh: [], lastKey: newest };
}

/** Opens the packet source: onEvent gets one sound event per new packet; close() ends it. */
export function openPacketFeed(
  onEvent: (se: SoundEvent) => void,
  locate?: Locate
): { close(): void } {
  let lastKey: string | null = null;
  let closed = false;
  const read = () => {
    if (closed) return;
    const sel = newObservations(getRawPacketStatsSession().observations, lastKey);
    lastKey = sel.lastKey;
    for (const obs of sel.fresh) onEvent(soundOfPacket(obs, locate));
  };
  read(); // take our place at the newest packet
  const unsubscribe = subscribeRawPackets(read);
  return {
    close() {
      closed = true;
      unsubscribe();
    },
  };
}
