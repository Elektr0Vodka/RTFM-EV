import { describe, expect, it } from 'vitest';

import { parseWsEvent } from '../wsEvents';

describe('wsEvents', () => {
  it('parses contact_deleted events', () => {
    const event = parseWsEvent(
      JSON.stringify({ type: 'contact_deleted', data: { public_key: 'aa' } })
    );

    expect(event).toEqual({
      type: 'contact_deleted',
      data: { public_key: 'aa' },
    });
  });

  it('parses contact_resolved events', () => {
    const event = parseWsEvent(
      JSON.stringify({
        type: 'contact_resolved',
        data: {
          previous_public_key: 'abc123def456',
          contact: {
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
          },
        },
      })
    );

    expect(event).toEqual({
      type: 'contact_resolved',
      data: {
        previous_public_key: 'abc123def456',
        contact: {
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
        },
      },
    });
  });

  it('parses channel_deleted events', () => {
    const event = parseWsEvent(JSON.stringify({ type: 'channel_deleted', data: { key: 'bb' } }));

    expect(event).toEqual({
      type: 'channel_deleted',
      data: { key: 'bb' },
    });
  });

  it('parses message_deleted events', () => {
    const event = parseWsEvent(
      JSON.stringify({
        type: 'message_deleted',
        data: { message_id: 42, type: 'CHAN', conversation_key: 'bb' },
      })
    );

    expect(event).toEqual({
      type: 'message_deleted',
      data: { message_id: 42, type: 'CHAN', conversation_key: 'bb' },
    });
  });

  it('parses read_state events', () => {
    const data = { type: 'all', key: null, last_read_at: 1700000300, has_unread: false };
    expect(parseWsEvent(JSON.stringify({ type: 'read_state', data }))).toEqual({
      type: 'read_state',
      data,
    });
  });

  it('parses new_node events (single node)', () => {
    const event = parseWsEvent(
      JSON.stringify({
        type: 'new_node',
        data: {
          batched: false,
          count: 1,
          public_key: 'aa'.repeat(32),
          name: 'Alice',
          type: 2,
          types: { '2': 1 },
        },
      })
    );

    expect(event).toEqual({
      type: 'new_node',
      data: {
        batched: false,
        count: 1,
        public_key: 'aa'.repeat(32),
        name: 'Alice',
        type: 2,
        types: { '2': 1 },
      },
    });
  });

  it('parses new_node events (batched summary)', () => {
    const event = parseWsEvent(
      JSON.stringify({
        type: 'new_node',
        data: {
          batched: true,
          count: 3,
          public_key: null,
          name: null,
          type: null,
          types: { '2': 2, '4': 1 },
        },
      })
    );

    expect(event).toEqual({
      type: 'new_node',
      data: {
        batched: true,
        count: 3,
        public_key: null,
        name: null,
        type: null,
        types: { '2': 2, '4': 1 },
      },
    });
  });

  it('returns unknown events with rawType preserved', () => {
    const event = parseWsEvent(JSON.stringify({ type: 'mystery', data: { ok: true } }));

    expect(event).toEqual({
      type: 'unknown',
      rawType: 'mystery',
      data: { ok: true },
    });
  });

  it('rejects invalid envelopes', () => {
    expect(() => parseWsEvent(JSON.stringify({ data: {} }))).toThrow(
      'Invalid WebSocket event envelope'
    );
  });
});
