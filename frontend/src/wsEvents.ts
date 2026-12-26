import type {
  ContactRadioProfile,
  ContactRadioSighting,
  RadioScanState,
  TempRadioState,
  BotListsState,
  Channel,
  Contact,
  DistressEventPayload,
  DmOutboxItem,
  HealthStatus,
  HostRepeaterEventPayload,
  Message,
  MessagePath,
  MessageBookmarkPayload,
  MessageSpamPayload,
  NodeWatchEventPayload,
  RouteWatchEventPayload,
  LanObserverEventPayload,
  LanPacketsEventPayload,
  RawPacket,
  SharedSettingsPayload,
  SpamGuardSummary,
} from './types';
import type { RxBadFrame } from './utils/damagedFrames';
import type { TrackerEventPayload } from './utils/trackerEvents';

export interface MessageAckedPayload {
  message_id: number;
  ack_count: number;
  paths?: MessagePath[];
  packet_id?: number | null;
}

export interface MessageFailedPayload {
  message_id: number;
  failed_at: number;
}

export interface MessageDeletedPayload {
  message_id: number;
  type: 'PRIV' | 'CHAN';
  conversation_key: string;
}

export interface ContactDeletedPayload {
  public_key: string;
  /** True when its DMs and channel posts were deleted too. */
  messages_deleted?: boolean;
}

export interface ContactResolvedPayload {
  previous_public_key: string;
  contact: Contact;
}

export interface ChannelDeletedPayload {
  key: string;
}

/** A conversation's read state changed on the server (another browser read it,
 * or marked it unread). `type: 'all'` is "mark all read".
 *
 * `has_unread` false: nothing incoming is left past the read cursor, so the
 * badge can be cleared as is. True: unread messages may be left, so the
 * client asks /unreads for the real count. */
export interface ReadStatePayload {
  type: 'channel' | 'contact' | 'all';
  key: string | null;
  last_read_at: number | null;
  has_unread: boolean;
}

export interface ToastPayload {
  message: string;
  details?: string;
}

/** A first-ever-seen contact, or a batched summary on a busy mesh.
 *
 * `batched=false` carries one contact's detail (`public_key`/`name`/`type`
 * set, `count` is always 1). `batched=true` is a summary only (those three
 * fields are null); `types` is a per-contact-type breakdown (e.g.
 * `{ "1": 2, "2": 1 }`) so the frontend can filter a batch by the user's
 * enabled notification types without per-node detail.
 */
export interface NewNodePayload {
  batched: boolean;
  count: number;
  public_key: string | null;
  name: string | null;
  type: number | null;
  types: Record<string, number>;
}

export type KnownWsEvent =
  | { type: 'health'; data: HealthStatus }
  | { type: 'message'; data: Message }
  | { type: 'contact'; data: Contact }
  | { type: 'contact_resolved'; data: ContactResolvedPayload }
  | { type: 'channel'; data: Channel }
  | { type: 'contact_deleted'; data: ContactDeletedPayload }
  | { type: 'channel_deleted'; data: ChannelDeletedPayload }
  | { type: 'raw_packet'; data: RawPacket }
  | { type: 'rx_bad_frame'; data: RxBadFrame }
  | { type: 'message_acked'; data: MessageAckedPayload }
  | { type: 'message_failed'; data: MessageFailedPayload }
  | { type: 'message_deleted'; data: MessageDeletedPayload }
  | { type: 'read_state'; data: ReadStatePayload }
  | { type: 'new_node'; data: NewNodePayload }
  | { type: 'host_repeater'; data: HostRepeaterEventPayload }
  | { type: 'shared_settings'; data: SharedSettingsPayload }
  | { type: 'spam_guard'; data: SpamGuardSummary }
  | { type: 'message_spam'; data: MessageSpamPayload }
  | { type: 'message_bookmark'; data: MessageBookmarkPayload }
  | { type: 'distress'; data: DistressEventPayload }
  | { type: 'distress_ack'; data: { ids: number[] } }
  | { type: 'node_watch'; data: NodeWatchEventPayload }
  | { type: 'event_marks'; data: Record<string, never> }
  | { type: 'made_cockpits'; data: Record<string, never> }
  | { type: 'made_themes'; data: Record<string, never> }
  | { type: 'dm_outbox'; data: { items: DmOutboxItem[] } }
  | { type: 'route_watch'; data: RouteWatchEventPayload }
  | { type: 'lan_observer'; data: LanObserverEventPayload }
  | { type: 'lan_packets'; data: LanPacketsEventPayload }
  | { type: 'name_filter_applied'; data: { changed: number } }
  | { type: 'malformed_applied'; data: { changed: number } }
  | { type: 'bot_lists'; data: BotListsState }
  | { type: 'tracker'; data: TrackerEventPayload }
  | { type: 'temp_radio_state'; data: TempRadioState }
  | { type: 'temp_radio_dropped'; data: { reason: string } }
  | { type: 'radio_scan_state'; data: RadioScanState }
  | {
      type: 'contact_radio_sighting';
      data: { public_key: string; sighting: ContactRadioSighting };
    }
  | {
      type: 'contact_radio_profile';
      data: { public_key: string; profile: ContactRadioProfile | null };
    }
  | { type: 'error'; data: ToastPayload }
  | { type: 'success'; data: ToastPayload }
  | { type: 'pong'; data?: null };

export interface UnknownWsEvent {
  type: 'unknown';
  rawType: string;
  data: unknown;
}

export type ParsedWsEvent = KnownWsEvent | UnknownWsEvent;

interface RawWsEnvelope {
  type?: unknown;
  data?: unknown;
}

export function parseWsEvent(raw: string): ParsedWsEvent {
  const parsed: RawWsEnvelope = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
    throw new Error('Invalid WebSocket event envelope');
  }

  switch (parsed.type) {
    case 'health':
    case 'message':
    case 'contact':
    case 'contact_resolved':
    case 'channel':
    case 'contact_deleted':
    case 'channel_deleted':
    case 'raw_packet':
    case 'rx_bad_frame':
    case 'message_acked':
    case 'message_failed':
    case 'message_deleted':
    case 'read_state':
    case 'new_node':
    case 'host_repeater':
    case 'shared_settings':
    case 'spam_guard':
    case 'message_spam':
    case 'message_bookmark':
    case 'distress':
    case 'distress_ack':
    case 'node_watch':
    case 'event_marks':
    case 'made_cockpits':
    case 'made_themes':
    case 'dm_outbox':
    case 'route_watch':
    case 'lan_observer':
    case 'lan_packets':
    case 'name_filter_applied':
    case 'malformed_applied':
    case 'bot_lists':
    case 'tracker':
    case 'temp_radio_state':
    case 'temp_radio_dropped':
    case 'radio_scan_state':
    case 'contact_radio_sighting':
    case 'contact_radio_profile':
    case 'error':
    case 'success':
      return {
        type: parsed.type,
        data: parsed.data,
      } as KnownWsEvent;
    case 'pong':
      return { type: 'pong', data: parsed.data as null | undefined };
    default:
      return {
        type: 'unknown',
        rawType: parsed.type,
        data: parsed.data,
      };
  }
}
