import { useSyncExternalStore } from 'react';

import type { RawPacket } from '../types';
import { getRawPacketObservationKey } from '../utils/rawPacketIdentity';
import {
  MAX_RAW_PACKET_STATS_OBSERVATIONS,
  summarizeRawPacketForStats,
  type RawPacketStatsObservation,
  type RawPacketStatsSessionState,
} from '../utils/rawPacketStats';

/**
 * Live radio traffic arrives continuously - every packet the node overhears, not
 * just our own conversations. Holding that stream in App state re-rendered the whole
 * tree (including the message list) on every packet, which made typing crawl in
 * conversations with a lot of history.
 *
 * The stream lives here instead, outside React, so only the views that actually read
 * packets (map, visualizer, raw feed, cracker) re-render when one arrives.
 */

export const MAX_RAW_PACKETS = 500;

function createStatsSession(): RawPacketStatsSessionState {
  return {
    sessionStartedAt: Date.now(),
    totalObservedPackets: 0,
    trimmedObservationCount: 0,
    observations: [],
  };
}

/**
 * Keys held in a buffer, counted so a key seeded twice stays known until its
 * last copy leaves. Gives O(1) duplicate checks instead of a scan per packet.
 */
class KeyCounts {
  private counts = new Map<string, number>();
  constructor(keys: Iterable<string> = []) {
    for (const key of keys) this.add(key);
  }
  has(key: string): boolean {
    return this.counts.has(key);
  }
  add(key: string): void {
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
  }
  remove(key: string): void {
    const n = this.counts.get(key) ?? 0;
    if (n <= 1) this.counts.delete(key);
    else this.counts.set(key, n - 1);
  }
}

let packets: RawPacket[] = [];
let packetKeys = new KeyCounts();

// Session stats are kept in a mutable buffer (live entries start at obsHead) and
// the immutable snapshot readers get is built only when someone reads it after a
// change. Recording a packet is then O(1) instead of copying and scanning up to
// MAX_RAW_PACKET_STATS_OBSERVATIONS entries.
let statsMeta: Omit<RawPacketStatsSessionState, 'observations'> = createStatsSession();
let obsBuffer: RawPacketStatsObservation[] = [];
let obsHead = 0;
let obsKeys = new KeyCounts();
let statsSnapshot: RawPacketStatsSessionState | null = null;
const listeners = new Set<() => void>();

function loadStatsSession(session: RawPacketStatsSessionState): void {
  const { observations, ...meta } = session;
  statsMeta = meta;
  obsBuffer = [...observations];
  obsHead = 0;
  obsKeys = new KeyCounts(obsBuffer.map((o) => o.observationKey));
  statsSnapshot = null;
}

function loadPackets(next: RawPacket[]): void {
  packets = next;
  packetKeys = new KeyCounts(next.map(getRawPacketObservationKey));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

/** Append to the rolling packet buffer unless already held; true when it changed. */
function appendPacket(packet: RawPacket, maxPackets: number): boolean {
  const key = getRawPacketObservationKey(packet);
  if (packetKeys.has(key)) return false;
  const next = [...packets, packet];
  const overflow = next.length - maxPackets;
  if (overflow > 0) {
    for (let i = 0; i < overflow; i++) packetKeys.remove(getRawPacketObservationKey(next[i]));
  }
  packetKeys.add(key);
  packets = overflow > 0 ? next.slice(overflow) : next;
  return true;
}

/** Add one observation to the session stats unless already held; true when it changed. */
function observePacket(packet: RawPacket): boolean {
  const observation = summarizeRawPacketForStats(packet);
  if (obsKeys.has(observation.observationKey)) return false;

  obsBuffer.push(observation);
  obsKeys.add(observation.observationKey);
  let trimmed = 0;
  while (obsBuffer.length - obsHead > MAX_RAW_PACKET_STATS_OBSERVATIONS) {
    obsKeys.remove(obsBuffer[obsHead].observationKey);
    obsHead += 1;
    trimmed += 1;
  }
  // Drop the dead head now and then so the buffer stays about cap-sized.
  if (obsHead >= MAX_RAW_PACKET_STATS_OBSERVATIONS) {
    obsBuffer = obsBuffer.slice(obsHead);
    obsHead = 0;
  }
  statsMeta = {
    ...statsMeta,
    totalObservedPackets: statsMeta.totalObservedPackets + 1,
    trimmedObservationCount: statsMeta.trimmedObservationCount + trimmed,
  };
  statsSnapshot = null;
  return true;
}

/** Record one observed packet into both the rolling buffer and the session stats. */
export function recordRawPacket(packet: RawPacket, maxPackets: number = MAX_RAW_PACKETS): void {
  const packetsChanged = appendPacket(packet, maxPackets);
  const statsChanged = observePacket(packet);
  if (!packetsChanged && !statsChanged) {
    return;
  }
  emit();
}

/**
 * Drop the buffered packets on reconnect - we may have missed traffic while offline.
 * Session stats deliberately survive: they describe the whole observation session.
 */
export function clearRawPackets(): void {
  if (packets.length === 0) {
    return;
  }
  loadPackets([]);
  emit();
}

/** Full reset, including session stats. Used by tests to isolate cases. */
export function resetRawPacketStore(): void {
  loadPackets([]);
  loadStatsSession(createStatsSession());
  emit();
}

/**
 * Install a specific stream/stats snapshot. Exists so tests can drive the views
 * from fixed fixtures - including stats shapes that a live packet feed would take
 * minutes to produce - without reintroducing prop drilling through the app tree.
 */
export function seedRawPacketStore(next: {
  packets?: RawPacket[];
  statsSession?: RawPacketStatsSessionState;
}): void {
  // Copy rather than alias. The whole store rests on "a snapshot is immutable, and its
  // identity changes only when its contents do". Holding the caller's array would let
  // them mutate the live snapshot in place, and because useSyncExternalStore compares
  // snapshots with Object.is, React would then bail out of every subsequent render -
  // leaving the UI permanently disagreeing with getRawPackets() and no way to tell why.
  if (next.packets) {
    loadPackets([...next.packets]);
  }
  if (next.statsSession) {
    loadStatsSession(next.statsSession);
  }
  emit();
}

export function getRawPackets(): RawPacket[] {
  return packets;
}

export function getRawPacketStatsSession(): RawPacketStatsSessionState {
  // Same object until the stats change, as useSyncExternalStore requires.
  if (!statsSnapshot) {
    statsSnapshot = { ...statsMeta, observations: obsBuffer.slice(obsHead) };
  }
  return statsSnapshot;
}

/**
 * Listen for store changes without rendering on every packet (read the newest
 * with getRawPackets()). Returns the unsubscribe function.
 */
export function subscribeRawPackets(listener: () => void): () => void {
  return subscribe(listener);
}

export function useRawPackets(): RawPacket[] {
  return useSyncExternalStore(subscribe, getRawPackets);
}

export function useRawPacketStatsSession(): RawPacketStatsSessionState {
  return useSyncExternalStore(subscribe, getRawPacketStatsSession);
}
