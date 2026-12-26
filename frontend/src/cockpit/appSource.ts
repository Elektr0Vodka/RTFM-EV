import { api } from '../api';
import { subscribeBuddyEvents } from '../buddy/buddyEvents';
import { newObservations } from '../soundscape/feed';
import { getRawPacketStatsSession, subscribeRawPackets } from '../stores/rawPacketStore';
import { subscribeLiveMessageEvents } from '../utils/messageEvents';
import { subscribeSpamGuardEvents } from '../utils/spamGuardEvents';
import { recentCockpitMessages } from './chatLog';
import type { CockpitEvent, CockpitSource, HeardPacket } from './cockpitRuntime';
import { boundText } from './data/chatModel';
import { FACT_NAME_MAX } from './data/nodeFacts';
import { packetBrightness, packetKindOf } from './data/packetKinds';

/**
 * The cockpit's live data, taken from what the app already receives: the raw
 * packet store, the fan-out of live messages, and the buddy's and Spam Guard's
 * events. Everything here listens or reads; nothing sends, and nothing is
 * asked of the mesh. The two requests it makes go to this server's own stored
 * state (is Spam Guard in lockdown, is a node watch condition open).
 *
 * They are not the cockpit's only requests. Two modules it uses read from
 * this server too: `useAdvertPathSummaries` asks for the stored advert paths
 * every minute (hop counts, guessed positions), and `findMadeBuddy` reads the
 * list of made buddies once for a pilot the user made. All four are reads of
 * stored state; `cockpitNoSend.test.ts` names each of them.
 */
export class AppCockpitSource implements CockpitSource {
  private readonly packetHandlers = new Set<(packet: HeardPacket) => void>();
  private readonly eventHandlers = new Set<(event: CockpitEvent) => void>();
  private readonly stops: (() => void)[] = [];
  private lastKey: string | null = null;
  private closed = false;
  /** The watched node whose condition is shown. */
  private watchKey: string | null = null;
  /** A live Spam Guard event has come: the standing state is not read over it. */
  private guardTold = false;
  /** Nodes whose watch cleared since the start: the stored list read at the start is older. */
  private readonly clearedSince = new Set<string>();

  constructor() {
    // Take a place at the newest packet: the backlog in the store is not replayed.
    this.readPackets();
    this.stops.push(
      subscribeRawPackets(() => this.readPackets()),
      subscribeLiveMessageEvents((event) => {
        if (event.kind === 'message') {
          this.emit({ type: 'message', message: event.message, hidden: event.hidden === true });
        } else if (event.kind === 'deleted') {
          this.emit({ type: 'messages-gone', ids: [event.messageId] });
        } else if (event.kind === 'spam' && event.spam) {
          this.emit({ type: 'messages-gone', ids: event.messageIds });
        }
      }),
      subscribeBuddyEvents((event) => {
        if (event.kind === 'dm') this.emit({ type: 'direct' });
        else if (event.kind === 'mention') this.emit({ type: 'mention' });
        else if (event.kind === 'node-watch') {
          if (event.phase !== 'fired') this.clearedSince.add(event.publicKey);
          if (event.phase === 'fired') {
            this.watchKey = event.publicKey;
            this.emit({
              type: 'watch',
              watch: {
                name: boundText(event.name, FACT_NAME_MAX) || event.publicKey.slice(0, 8),
                kind: event.watchKind,
              },
            });
          } else if (event.publicKey === this.watchKey) {
            this.watchKey = null;
            this.emit({ type: 'watch', watch: null });
          }
        }
      }),
      subscribeSpamGuardEvents((summary) => {
        this.guardTold = true;
        this.emit({
          type: 'lockdown',
          on: summary.enabled && summary.lockdown,
          enabled: summary.enabled,
        });
      })
    );
    void this.loadStanding();
  }

  /** What was already the case before the cockpit started. */
  private async loadStanding(): Promise<void> {
    try {
      const guard = await api.getSpamGuard();
      // An event that came while this read was under way is newer than its answer.
      if (!this.closed && !this.guardTold) {
        this.emit({
          type: 'lockdown',
          on: guard.enabled && guard.lockdown,
          enabled: guard.enabled,
        });
      }
    } catch {
      /* no Spam Guard state: no lockdown to show */
    }
    try {
      const events = await api.getNodeWatchEvents(undefined, 20);
      // A watch that cleared while this read was under way is newer than its answer:
      // it is not shown as open.
      const open = events.find(
        (event) => event.cleared_at === null && !this.clearedSince.has(event.public_key)
      );
      if (!this.closed && open && this.watchKey === null) {
        this.watchKey = open.public_key;
        this.emit({
          type: 'watch',
          watch: {
            name: boundText(open.name, FACT_NAME_MAX) || open.public_key.slice(0, 8),
            kind: open.kind,
          },
        });
      } else if (!this.closed && this.watchKey === null) {
        // Read, and nothing is open: that is what "all quiet" stands on.
        this.emit({ type: 'watch', watch: null, known: true });
      }
    } catch {
      /* no node watch state: the instrument says it does not know, not that all is quiet */
    }
  }

  private readPackets(): void {
    if (this.closed) return;
    const selection = newObservations(getRawPacketStatsSession().observations, this.lastKey);
    this.lastKey = selection.lastKey;
    for (const observation of selection.fresh) {
      const packet: HeardPacket = {
        kind: packetKindOf(observation.payloadType),
        brightness: packetBrightness(observation.snr, observation.rssi),
        sourceKey: observation.sourceKey?.toLowerCase() ?? null,
        snr: observation.snr,
        rssi: observation.rssi,
        direct: observation.pathTokenCount === 0,
      };
      for (const handler of this.packetHandlers) handler(packet);
    }
  }

  /** The host hands over what it follows itself (a distress call that is open). */
  emit(event: CockpitEvent): void {
    if (this.closed) return;
    for (const handler of this.eventHandlers) handler(event);
  }

  onPacket(handler: (packet: HeardPacket) => void): () => void {
    this.packetHandlers.add(handler);
    return () => this.packetHandlers.delete(handler);
  }

  onEvent(handler: (event: CockpitEvent) => void): () => void {
    this.eventHandlers.add(handler);
    // The lines that came in before the cockpit started, when the user asked for text.
    for (const entry of recentCockpitMessages()) {
      handler({ type: 'message', message: entry.message, hidden: entry.hidden, replay: true });
    }
    return () => this.eventHandlers.delete(handler);
  }

  close(): void {
    this.closed = true;
    for (const stop of this.stops) stop();
    this.packetHandlers.clear();
    this.eventHandlers.clear();
  }
}
