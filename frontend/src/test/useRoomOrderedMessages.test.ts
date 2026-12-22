import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useRoomOrderedMessages } from '../hooks/useRoomOrderedMessages';
import { CONTACT_TYPE_ROOM, type Contact, type Conversation, type Message } from '../types';

const ROOM = 'aa'.repeat(32);
const NOW = 1_700_000_000;
const HOUR = 3600;

let nextId = 1;
/** A post from the room: `clock` is what the room server's clock said. */
const post = (text: string, received: number, clock: number | null): Message =>
  ({
    id: nextId++,
    type: 'PRIV',
    conversation_key: ROOM,
    text,
    received_at: NOW + received,
    sender_timestamp: clock === null ? null : NOW + clock,
    outgoing: false,
  }) as Message;
const mine = (text: string, sent: number): Message =>
  ({ ...post(text, sent, sent), outgoing: true }) as Message;

function order(messages: Message[], type = CONTACT_TYPE_ROOM): string {
  const conversation = { type: 'contact', id: ROOM, name: 'Room' } as Conversation;
  const contacts = [{ public_key: ROOM, type } as Contact];
  // The caller's list is in no particular order: give it newest first.
  const input = [...messages].reverse();
  const { result } = renderHook(() => useRoomOrderedMessages(conversation, contacts, input));
  return result.current.sortedMessages.map((m) => m.text).join(' ');
}

describe('useRoomOrderedMessages', () => {
  it('leaves other conversations alone', () => {
    expect(order([post('a', 0, 0), post('b', 1, 1)], 1)).toBe('b a');
  });

  it.each([
    ['right', 0],
    ['10 minutes fast', 600],
    ['10 minutes slow', -600],
    ['years slow (never set)', -80_000_000],
  ])('keeps live posts and our replies in arrival order: clock %s', (_name, skew) => {
    const messages = [
      post('q1', 0, 0 + skew),
      mine('r1', 20),
      post('q2', 45, 44 + skew),
      mine('r2', 60),
      post('q3', 4 * HOUR, 4 * HOUR + skew),
      mine('r3', 4 * HOUR + 30),
    ];
    expect(order(messages)).toBe('q1 r1 q2 r2 q3 r3');
  });

  it('puts one reply under the one post it answers when the clock is slow', () => {
    expect(order([mine('hello', 0), post('hi', 10, -600), mine('bye', 20)])).toBe('hello hi bye');
  });

  it.each([
    ['right', 0],
    ['fast', 600],
  ])('puts replayed history between our own older posts: clock %s', (_name, skew) => {
    // We posted while the room's other posts did not reach us; a login two
    // hours later replays them within seconds.
    const messages = [
      mine('m1', 1000),
      mine('m2', 3000),
      post('h1', 2 * HOUR, 500 + skew),
      post('h2', 2 * HOUR + 2, 2000 + skew),
      post('h3', 2 * HOUR + 4, 4000 + skew),
      post('live', 2 * HOUR + 30, 2 * HOUR + 29 + skew),
      mine('reply', 2 * HOUR + 40),
    ];
    expect(order(messages)).toBe('h1 m1 h2 m2 h3 live reply');
  });

  it('uses the clock offset seen on live posts for a replay from a slow room', () => {
    const slow = -HOUR;
    const messages = [
      post('early', 0, slow),
      mine('m1', 1000),
      post('h1', 5 * HOUR, 500 + slow),
      post('h2', 5 * HOUR + 2, 2000 + slow),
      post('live', 5 * HOUR + 20, 5 * HOUR + 19 + slow),
      mine('reply', 5 * HOUR + 30),
    ];
    expect(order(messages)).toBe('early h1 m1 h2 live reply');
  });

  it('restores the original order of a replay that arrived out of order', () => {
    const messages = [
      post('h3', 2 * HOUR, 3000),
      post('h1', 2 * HOUR, 1000),
      post('h2', 2 * HOUR + 1, 2000),
    ];
    expect(order(messages)).toBe('h1 h2 h3');
  });

  it('keeps a replay in order when it stops and carries on later', () => {
    const messages = [
      post('h1', 5 * HOUR, 0),
      post('h2', 5 * HOUR + 2, 1800),
      post('h3', 5 * HOUR + 600, 3600),
      post('h4', 5 * HOUR + 602, 5400),
    ];
    expect(order(messages)).toBe('h1 h2 h3 h4');
  });

  it('orders a post without a timestamp by its arrival', () => {
    expect(order([mine('a', 0), post('b', 10, null), mine('c', 20)])).toBe('a b c');
  });
});
