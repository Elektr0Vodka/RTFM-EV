/**
 * Integration tests for useWebSocket onmessage dispatch.
 *
 * Verifies that the switch statement in useWebSocket.ts:91-134 routes
 * incoming JSON messages to the correct handler callbacks with the
 * correct data shapes.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useWebSocket } from '../useWebSocket';
import { subscribeHostRepeaterEvents } from '../utils/hostRepeaterEvents';
import { subscribeLanObserverEvents, subscribeLanPacketsEvents } from '../utils/lanObserverEvents';
import { subscribeSpamGuardEvents } from '../utils/spamGuardEvents';
import fixtures from './fixtures/websocket_events.json';

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  url: string;
  readyState = MockWebSocket.OPEN;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((error: unknown) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  close(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }

  send(): void {}
}

const originalWebSocket = globalThis.WebSocket;

/** Send a JSON message through the most recent MockWebSocket instance. */
function fireMessage(data: unknown): void {
  const ws = MockWebSocket.instances[MockWebSocket.instances.length - 1];
  act(() => {
    ws.onmessage?.({ data: JSON.stringify(data) });
  });
}

describe('useWebSocket dispatch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    MockWebSocket.instances = [];
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
  });

  afterEach(() => {
    globalThis.WebSocket = originalWebSocket;
    vi.useRealTimers();
  });

  it('routes health message to onHealth', () => {
    const onHealth = vi.fn();
    renderHook(() => useWebSocket({ onHealth }));

    const healthData = {
      status: 'ok',
      radio_connected: true,
      radio_initializing: false,
      connection_info: 'TCP: 1.2.3.4:4000',
      database_size_mb: 1.5,
      oldest_undecrypted_timestamp: null,
    };
    fireMessage({ type: 'health', data: healthData });

    expect(onHealth).toHaveBeenCalledOnce();
    expect(onHealth).toHaveBeenCalledWith(healthData);
  });

  it('routes message event to onMessage with correct Message shape', () => {
    const onMessage = vi.fn();
    renderHook(() => useWebSocket({ onMessage }));

    const { type, data } = fixtures.channel_message.expected_ws_event;
    fireMessage({ type, data });

    expect(onMessage).toHaveBeenCalledOnce();
    expect(onMessage).toHaveBeenCalledWith(data);
  });

  it('routes contact event to onContact with correct Contact shape', () => {
    const onContact = vi.fn();
    renderHook(() => useWebSocket({ onContact }));

    const { type, data } = fixtures.advertisement_with_gps.expected_ws_event;
    fireMessage({ type, data });

    expect(onContact).toHaveBeenCalledOnce();
    expect(onContact).toHaveBeenCalledWith(data);
    expect(onContact.mock.calls[0][0]).toHaveProperty('public_key');
    expect(onContact.mock.calls[0][0]).toHaveProperty('name');
  });

  it('routes contact_resolved event to onContactResolved', () => {
    const onContactResolved = vi.fn();
    renderHook(() => useWebSocket({ onContactResolved }));

    const contact = {
      public_key: 'aa'.repeat(32),
      name: null,
      type: 0,
      flags: 0,
      direct_path: null,
      direct_path_len: -1,
      direct_path_hash_mode: -1,
      last_advert: null,
      lat: null,
      lon: null,
      last_seen: null,
      on_radio: false,
      last_contacted: null,
      last_read_at: null,
      first_seen: null,
    };
    fireMessage({
      type: 'contact_resolved',
      data: {
        previous_public_key: 'abc123def456',
        contact,
      },
    });

    expect(onContactResolved).toHaveBeenCalledOnce();
    expect(onContactResolved).toHaveBeenCalledWith('abc123def456', contact);
  });

  it('routes message_acked to onMessageAcked with (messageId, ackCount, paths, packetId)', () => {
    const onMessageAcked = vi.fn();
    renderHook(() => useWebSocket({ onMessageAcked }));

    const { type, data } = fixtures.message_acked.expected_ws_event;
    fireMessage({ type, data });

    expect(onMessageAcked).toHaveBeenCalledOnce();
    expect(onMessageAcked).toHaveBeenCalledWith(42, 1, undefined, undefined);
  });

  it('routes message_acked with paths', () => {
    const onMessageAcked = vi.fn();
    renderHook(() => useWebSocket({ onMessageAcked }));

    const paths = [{ path: 'aabb', received_at: 1700000000 }];
    fireMessage({ type: 'message_acked', data: { message_id: 7, ack_count: 2, paths } });

    expect(onMessageAcked).toHaveBeenCalledWith(7, 2, paths, undefined);
  });

  it('routes message_acked with packet_id', () => {
    const onMessageAcked = vi.fn();
    renderHook(() => useWebSocket({ onMessageAcked }));

    fireMessage({ type: 'message_acked', data: { message_id: 7, ack_count: 2, packet_id: 99 } });

    expect(onMessageAcked).toHaveBeenCalledWith(7, 2, undefined, 99);
  });

  it('routes message_failed and message_deleted to their handlers', () => {
    const onMessageFailed = vi.fn();
    const onMessageDeleted = vi.fn();
    const onNewNode = vi.fn();
    renderHook(() => useWebSocket({ onMessageFailed, onMessageDeleted, onNewNode }));

    fireMessage({ type: 'message_failed', data: { message_id: 7, failed_at: 1700000100 } });
    fireMessage({
      type: 'message_deleted',
      data: { message_id: 7, type: 'PRIV', conversation_key: 'ab' },
    });

    expect(onMessageFailed).toHaveBeenCalledWith(7, 1700000100);
    expect(onMessageDeleted).toHaveBeenCalledWith(7);
    // Each event reaches only its own handler (no switch fall-through).
    expect(onNewNode).not.toHaveBeenCalled();
  });

  it('routes read_state to onReadState with the payload as sent', () => {
    const onReadState = vi.fn();
    const onMessageDeleted = vi.fn();
    renderHook(() => useWebSocket({ onReadState, onMessageDeleted }));

    const payload = { type: 'channel', key: 'AB', last_read_at: 1700000200, has_unread: false };
    fireMessage({ type: 'read_state', data: payload });

    expect(onReadState).toHaveBeenCalledWith(payload);
    expect(onMessageDeleted).not.toHaveBeenCalled();
  });

  it('routes shared_settings to onSharedSettings', () => {
    const onSharedSettings = vi.fn();
    renderHook(() => useWebSocket({ onSharedSettings }));
    const payload = { interface_settings: { theme: 'ios' }, mention_sound_volume: 80 };
    fireMessage({ type: 'shared_settings', data: payload });
    expect(onSharedSettings).toHaveBeenCalledWith(payload);
  });

  it('routes new_node event to onNewNode', () => {
    const onNewNode = vi.fn();
    renderHook(() => useWebSocket({ onNewNode }));

    const newNodeData = {
      batched: false,
      count: 1,
      public_key: 'aa'.repeat(32),
      name: 'Alice',
      type: 2,
      types: { '2': 1 },
    };
    fireMessage({ type: 'new_node', data: newNodeData });

    expect(onNewNode).toHaveBeenCalledOnce();
    expect(onNewNode).toHaveBeenCalledWith(newNodeData);
  });

  it('fans host_repeater events out to window listeners', () => {
    const received: unknown[] = [];
    const unsubscribe = subscribeHostRepeaterEvents((payload) => received.push(payload));
    renderHook(() => useWebSocket({}));

    const payload = { version: 3, settings: {}, state: 'shadow', env_enabled: false };
    fireMessage({ type: 'host_repeater', data: payload });
    unsubscribe();

    expect(received).toEqual([payload]);
  });

  it('fans spam_guard events out to window listeners', () => {
    const received: unknown[] = [];
    const unsubscribe = subscribeSpamGuardEvents((payload) => received.push(payload));
    renderHook(() => useWebSocket({}));

    const payload = { enabled: true, version: 2, mode: 'protect', paused: false, blocks: 3 };
    fireMessage({ type: 'spam_guard', data: payload });
    unsubscribe();

    expect(received).toEqual([payload]);
  });

  it('fans lan_observer events out to window listeners', () => {
    const received: unknown[] = [];
    const unsubscribe = subscribeLanObserverEvents((payload) => received.push(payload));
    renderHook(() => useWebSocket({}));

    const payload = { link: { state: 'connected' } };
    fireMessage({ type: 'lan_observer', data: payload });
    unsubscribe();

    expect(received).toEqual([payload]);
  });

  it('fans lan_packets events out to window listeners', () => {
    const received: unknown[] = [];
    const unsubscribe = subscribeLanPacketsEvents((payload) => received.push(payload));
    renderHook(() => useWebSocket({}));

    const payload = { receptions: [], more: 3 };
    fireMessage({ type: 'lan_packets', data: payload });
    unsubscribe();

    expect(received).toEqual([payload]);
  });

  it('routes name_filter_applied to onNameFilterApplied', () => {
    const onNameFilterApplied = vi.fn();
    renderHook(() => useWebSocket({ onNameFilterApplied }));

    fireMessage({ type: 'name_filter_applied', data: { changed: 3 } });

    expect(onNameFilterApplied).toHaveBeenCalledOnce();
  });

  it('routes malformed_applied to the same reload as the name filter', () => {
    const onNameFilterApplied = vi.fn();
    renderHook(() => useWebSocket({ onNameFilterApplied }));

    fireMessage({ type: 'malformed_applied', data: { changed: 2 } });

    expect(onNameFilterApplied).toHaveBeenCalledOnce();
  });

  it('routes message_spam to onMessageSpam', () => {
    const onMessageSpam = vi.fn();
    renderHook(() => useWebSocket({ onMessageSpam }));

    fireMessage({ type: 'message_spam', data: { message_ids: [4, 5], spam: true } });

    expect(onMessageSpam).toHaveBeenCalledOnce();
    expect(onMessageSpam).toHaveBeenCalledWith([4, 5], true);
  });

  it('passes the duplicate marker along when message_spam carries it', () => {
    const onMessageSpam = vi.fn();
    renderHook(() => useWebSocket({ onMessageSpam }));

    fireMessage({
      type: 'message_spam',
      data: { message_ids: [6], spam: false, duplicate: false },
    });

    expect(onMessageSpam).toHaveBeenCalledWith([6], false, false);
  });

  it('routes error event to onError', () => {
    const onError = vi.fn();
    renderHook(() => useWebSocket({ onError }));

    const errorData = { message: 'Send failed', details: 'Radio busy' };
    fireMessage({ type: 'error', data: errorData });

    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith(errorData);
  });

  it('routes success event to onSuccess', () => {
    const onSuccess = vi.fn();
    renderHook(() => useWebSocket({ onSuccess }));

    const successData = { message: 'Message sent' };
    fireMessage({ type: 'success', data: successData });

    expect(onSuccess).toHaveBeenCalledOnce();
    expect(onSuccess).toHaveBeenCalledWith(successData);
  });

  it('pong message calls no handlers', () => {
    const handlers = {
      onHealth: vi.fn(),
      onMessage: vi.fn(),
      onContact: vi.fn(),
      onMessageAcked: vi.fn(),
      onError: vi.fn(),
      onSuccess: vi.fn(),
    };
    renderHook(() => useWebSocket(handlers));

    fireMessage({ type: 'pong', data: null });

    Object.values(handlers).forEach((fn) => expect(fn).not.toHaveBeenCalled());
  });

  it('unknown message type calls no handlers', () => {
    const handlers = {
      onHealth: vi.fn(),
      onMessage: vi.fn(),
      onContact: vi.fn(),
      onMessageAcked: vi.fn(),
      onError: vi.fn(),
      onSuccess: vi.fn(),
    };
    renderHook(() => useWebSocket(handlers));

    fireMessage({ type: 'something_unexpected', data: {} });

    Object.values(handlers).forEach((fn) => expect(fn).not.toHaveBeenCalled());
  });

  it('routes raw_packet event to onRawPacket with observation_id', () => {
    const onRawPacket = vi.fn();
    renderHook(() => useWebSocket({ onRawPacket }));

    const rawPacketData = {
      id: 5,
      observation_id: 42,
      timestamp: 1700000000,
      data: 'aabbccdd',
      payload_type: 'GROUP_TEXT',
      snr: 7.5,
      rssi: -85,
      decrypted: true,
      decrypted_info: {
        channel_name: '#general',
        sender: 'Alice',
      },
    };
    fireMessage({ type: 'raw_packet', data: rawPacketData });

    expect(onRawPacket).toHaveBeenCalledOnce();
    expect(onRawPacket).toHaveBeenCalledWith(rawPacketData);
    expect(onRawPacket.mock.calls[0][0]).toHaveProperty('observation_id', 42);
    expect(onRawPacket.mock.calls[0][0]).toHaveProperty('id', 5);
  });

  it('malformed JSON calls no handlers (catch branch)', () => {
    const handlers = {
      onHealth: vi.fn(),
      onMessage: vi.fn(),
      onContact: vi.fn(),
      onMessageAcked: vi.fn(),
      onError: vi.fn(),
      onSuccess: vi.fn(),
    };
    renderHook(() => useWebSocket(handlers));

    const ws = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    act(() => {
      ws.onmessage?.({ data: 'not valid json{{{' });
    });

    Object.values(handlers).forEach((fn) => expect(fn).not.toHaveBeenCalled());
  });
});
