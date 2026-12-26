import { useEffect, useRef, useCallback } from 'react';
import type {
  Channel,
  HealthStatus,
  Contact,
  Message,
  MessagePath,
  RawPacket,
  SharedSettingsPayload,
} from './types';
import { parseWsEvent, type NewNodePayload, type ReadStatePayload } from './wsEvents';
import { emitHostRepeaterEvent } from './utils/hostRepeaterEvents';
import { emitBookmarkEvent } from './utils/bookmarkEvents';
import { MADE_COCKPITS_STALE_EVENT } from './cockpit/setup/madeCockpitEvents';
import { MADE_THEMES_STALE_EVENT } from './lib/themes/madeThemes';
import { eventMarksChanged } from './utils/eventMarkEvents';
import { emitNodeWatchEvent } from './utils/nodeWatchEvents';
import { emitRouteWatchEvent } from './utils/routeWatchEvents';
import { emitLanObserverEvent, emitLanPacketsEvent } from './utils/lanObserverEvents';
import { emitSpamGuardEvent } from './utils/spamGuardEvents';
import { emitTrackerEvent } from './utils/trackerEvents';
import { recordDamagedFrame } from './stores/damagedFrameStore';
import { markDistressAcknowledged, recordDistressEvent } from './stores/distressStore';
import { setDmOutboxItems } from './stores/dmOutboxStore';
import { emitBuddyEvent } from './buddy/buddyEvents';
import { setBotListsState } from './utils/botLists';
import {
  addContactSighting,
  notifyTempRadioDropped,
  setContactProfile,
  setScanState,
  setTempRadioState,
} from './utils/tempRadio';
import { probeAuthSession } from './utils/authRedirect';
import { checkDatabaseUpdate, clearDatabaseUpdate } from './stores/databaseUpdateStore';

// A browser hides the HTTP status of a refused WebSocket handshake: a lost
// reverse-proxy session and a stopped server both end in a plain close. After
// this many closes in a row, ask over HTTP, which does show the status.
const AUTH_PROBE_AFTER_FAILURES = 3;

interface ErrorEvent {
  message: string;
  details?: string;
  code?: string;
}

interface SuccessEvent {
  message: string;
  details?: string;
}

export interface UseWebSocketOptions {
  onHealth?: (health: HealthStatus) => void;
  onMessage?: (message: Message) => void;
  onContact?: (contact: Contact) => void;
  onContactResolved?: (previousPublicKey: string, contact: Contact) => void;
  onContactDeleted?: (publicKey: string, messagesDeleted?: boolean) => void;
  onChannel?: (channel: Channel) => void;
  onChannelDeleted?: (key: string) => void;
  onRawPacket?: (packet: RawPacket) => void;
  onMessageAcked?: (
    messageId: number,
    ackCount: number,
    paths?: MessagePath[],
    packetId?: number | null
  ) => void;
  onMessageFailed?: (messageId: number, failedAt: number) => void;
  onMessageDeleted?: (messageId: number) => void;
  /** Read state changed on the server, possibly from another browser. */
  onReadState?: (payload: ReadStatePayload) => void;
  /** Another browser changed a setting that all browsers share. */
  onSharedSettings?: (payload: SharedSettingsPayload) => void;
  /** Spam Guard set or cleared the spam flag on messages already in chat. */
  onMessageSpam?: (messageIds: number[], spam: boolean, duplicate?: boolean) => void;
  /** New name patterns changed the flag on stored messages. */
  onNameFilterApplied?: () => void;
  onNewNode?: (payload: NewNodePayload) => void;
  onError?: (error: ErrorEvent) => void;
  onSuccess?: (success: SuccessEvent) => void;
  onReconnect?: () => void;
}

/**
 * `events` names a server-side event profile (`/ws?events=`). The chat popup
 * passes 'chat' so the busy `raw_packet` stream is never sent to it.
 */
export function useWebSocket(options: UseWebSocketOptions, events?: 'chat') {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);
  const shouldReconnectRef = useRef(true);
  const hasConnectedRef = useRef(false);
  const failedConnectionsRef = useRef(0);

  // Store options in ref to avoid stale closures in WebSocket handlers.
  // The onmessage callback captures this ref, and we keep the ref updated
  // with the latest handlers. This way, even though the WebSocket connection
  // is only created once, it always calls the current handlers.
  const optionsRef = useRef<UseWebSocketOptions>(options);

  // Keep the ref updated with latest options
  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  // Connect function - uses ref for handlers to avoid stale closures
  // No dependencies needed since we access handlers through ref
  const connect = useCallback(() => {
    // Determine WebSocket URL based on current location
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    // Resolve relative to the page so sub-path reverse proxies work
    const base = new URL('./api/ws', window.location.href);
    const wsUrl = `${protocol}//${base.host}${base.pathname}${events ? `?events=${events}` : ''}`;

    const ws = new WebSocket(wsUrl);
    // Closing is asynchronous: a socket that was replaced or unmounted can still
    // report events, and those must not touch the connection that took its place.
    const isCurrent = () => wsRef.current === ws;

    ws.onopen = () => {
      if (!isCurrent()) return;
      // Connection established (or re-established after disconnect)
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      if (hasConnectedRef.current) {
        // Changes made while the socket was down are not sent again.
        eventMarksChanged();
        optionsRef.current.onReconnect?.();
      }
      hasConnectedRef.current = true;
      failedConnectionsRef.current = 0;
      clearDatabaseUpdate();
    };

    ws.onclose = () => {
      if (!isCurrent()) return;
      // Connection lost - will auto-reconnect after delay
      if (!shouldReconnectRef.current) {
        return;
      }

      failedConnectionsRef.current += 1;
      void checkDatabaseUpdate();
      if (failedConnectionsRef.current === AUTH_PROBE_AFTER_FAILURES) {
        void probeAuthSession();
      }

      // Reconnect after 3 seconds
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      reconnectTimeoutRef.current = window.setTimeout(() => {
        // Reconnect attempt after disconnect
        connect();
      }, 3000);
    };

    ws.onerror = (error) => {
      if (!isCurrent()) return;
      console.error('WebSocket error:', error);
    };

    ws.onmessage = (event) => {
      if (!isCurrent()) return;
      try {
        const msg = parseWsEvent(event.data);
        // Access handlers through ref to always use current versions
        const handlers = optionsRef.current;

        switch (msg.type) {
          case 'health':
            handlers.onHealth?.(msg.data as HealthStatus);
            break;
          case 'message':
            handlers.onMessage?.(msg.data as Message);
            break;
          case 'contact':
            handlers.onContact?.(msg.data as Contact);
            break;
          case 'contact_resolved': {
            const resolved = msg.data as {
              previous_public_key: string;
              contact: Contact;
            };
            handlers.onContactResolved?.(resolved.previous_public_key, resolved.contact);
            break;
          }
          case 'channel':
            handlers.onChannel?.(msg.data as Channel);
            break;
          case 'contact_deleted': {
            const deleted = msg.data as { public_key: string; messages_deleted?: boolean };
            handlers.onContactDeleted?.(deleted.public_key, deleted.messages_deleted === true);
            break;
          }
          case 'channel_deleted':
            handlers.onChannelDeleted?.((msg.data as { key: string }).key);
            break;
          case 'raw_packet':
            handlers.onRawPacket?.(msg.data as RawPacket);
            break;
          case 'message_acked': {
            const ackData = msg.data as {
              message_id: number;
              ack_count: number;
              paths?: MessagePath[];
              packet_id?: number | null;
            };
            handlers.onMessageAcked?.(
              ackData.message_id,
              ackData.ack_count,
              ackData.paths,
              ackData.packet_id
            );
            break;
          }
          case 'message_failed':
            handlers.onMessageFailed?.(msg.data.message_id, msg.data.failed_at);
            break;
          case 'read_state':
            handlers.onReadState?.(msg.data);
            break;
          case 'message_deleted':
            handlers.onMessageDeleted?.(msg.data.message_id);
            // A deleted message takes its bookmark with it (FK cascade).
            emitBookmarkEvent({
              message_id: msg.data.message_id,
              type: msg.data.type,
              conversation_key: msg.data.conversation_key,
              bookmarked: false,
              note: null,
            });
            break;
          case 'message_bookmark':
            emitBookmarkEvent(msg.data);
            break;
          case 'distress':
            recordDistressEvent(msg.data);
            if (msg.data.notify) {
              emitBuddyEvent({
                kind: 'distress',
                eventId: msg.data.id,
                messageId: msg.data.message_id,
                msgType: msg.data.msg_type,
                conversationKey: msg.data.conversation_key,
                senderName: msg.data.sender_name,
                severity: msg.data.severity,
                distressKind: msg.data.kind,
              });
            }
            break;
          case 'distress_ack':
            markDistressAcknowledged(msg.data.ids);
            break;
          case 'dm_outbox':
            setDmOutboxItems(msg.data.items);
            break;
          case 'node_watch':
            emitNodeWatchEvent(msg.data);
            if (msg.data.notify) {
              emitBuddyEvent({
                kind: 'node-watch',
                phase: msg.data.phase,
                watchKind: msg.data.event.kind,
                publicKey: msg.data.event.public_key,
                name: msg.data.event.name,
                value: msg.data.event.value,
                detail: msg.data.event.detail,
                clearValue: msg.data.event.clear_value,
              });
            }
            break;
          case 'event_marks':
            eventMarksChanged();
            break;
          case 'made_cockpits':
            window.dispatchEvent(new Event(MADE_COCKPITS_STALE_EVENT));
            break;
          case 'made_themes':
            window.dispatchEvent(new Event(MADE_THEMES_STALE_EVENT));
            break;
          case 'lan_observer':
            emitLanObserverEvent(msg.data);
            break;
          case 'lan_packets':
            emitLanPacketsEvent(msg.data);
            break;
          case 'route_watch':
            emitRouteWatchEvent(msg.data);
            if (msg.data.notify) {
              emitBuddyEvent({
                kind: 'route-watch',
                phase: msg.data.phase,
                state: msg.data.event.state,
                routeId: msg.data.event.route_id,
                name: msg.data.event.name,
                matched: msg.data.event.matched,
                clearMatched: msg.data.event.clear_matched,
                missing:
                  typeof msg.data.event.detail.missing === 'string'
                    ? msg.data.event.detail.missing
                    : '',
              });
            }
            break;
          case 'new_node':
            handlers.onNewNode?.(msg.data as NewNodePayload);
            break;
          case 'host_repeater':
            emitHostRepeaterEvent(msg.data);
            break;
          case 'shared_settings':
            handlers.onSharedSettings?.(msg.data);
            break;
          case 'spam_guard':
            emitSpamGuardEvent(msg.data);
            break;
          case 'message_spam':
            // The duplicate marker only travels along when it changed too.
            if (msg.data.duplicate === undefined) {
              handlers.onMessageSpam?.(msg.data.message_ids, msg.data.spam);
            } else {
              handlers.onMessageSpam?.(msg.data.message_ids, msg.data.spam, msg.data.duplicate);
            }
            break;
          // Stored flags changed on the server (name patterns, or the malformed
          // clock-ahead limit): the loaded messages are reloaded either way.
          case 'name_filter_applied':
          case 'malformed_applied':
            handlers.onNameFilterApplied?.();
            break;
          case 'bot_lists':
            setBotListsState(msg.data);
            break;
          case 'tracker':
            emitTrackerEvent(msg.data);
            break;
          case 'rx_bad_frame':
            recordDamagedFrame(msg.data);
            break;
          case 'temp_radio_state':
            setTempRadioState(msg.data);
            break;
          case 'temp_radio_dropped':
            notifyTempRadioDropped(msg.data.reason);
            break;
          case 'radio_scan_state':
            setScanState(msg.data);
            break;
          case 'contact_radio_sighting':
            addContactSighting(msg.data.public_key, msg.data.sighting);
            break;
          case 'contact_radio_profile':
            setContactProfile(msg.data.public_key, msg.data.profile);
            break;
          case 'error':
            handlers.onError?.(msg.data as ErrorEvent);
            break;
          case 'success':
            handlers.onSuccess?.(msg.data as SuccessEvent);
            break;
          case 'pong':
            // Heartbeat response, ignore
            break;
          case 'unknown':
            console.warn('Unknown WebSocket message type:', msg.rawType);
        }
      } catch (e) {
        console.error('Failed to parse WebSocket message:', e);
      }
    };

    wsRef.current = ws;
    // `events` is fixed for the lifetime of the page (it follows the URL).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // No dependencies - handlers accessed through ref

  useEffect(() => {
    shouldReconnectRef.current = true;
    connect();

    // Ping every 30 seconds to keep connection alive
    const pingInterval = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send('ping');
      }
    }, 30000);

    return () => {
      shouldReconnectRef.current = false;
      clearInterval(pingInterval);
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      const ws = wsRef.current;
      wsRef.current = null;
      ws?.close();
    };
  }, [connect]);
}
