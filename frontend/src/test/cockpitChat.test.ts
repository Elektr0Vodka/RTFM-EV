import { describe, expect, it } from 'vitest';

import {
  CHAT_KEEP_LINES,
  CHAT_NAME_MAX,
  CHAT_TEXT_MAX,
  addChatLine,
  boundText,
  buildChatView,
  chatLineOf,
  dropChatLines,
  type ChatContext,
  type ChatLine,
  type ChatMessageLike,
} from '../cockpit/data/chatModel';

const CHANNEL = 'c0ffee';
const PEER = 'AB12CD34';

const ctx = (over: Partial<ChatContext> = {}): ChatContext => ({
  blockedKeys: new Set(),
  blockedNames: new Set(),
  mutedChannels: new Set(),
  channelNames: new Map([[CHANNEL, 'testing']]),
  contactNames: new Map([[PEER.toLowerCase(), 'Mara']]),
  ...over,
});

let nextId = 1;
const chan = (over: Partial<ChatMessageLike> = {}): ChatMessageLike => ({
  id: nextId++,
  type: 'CHAN',
  conversation_key: CHANNEL,
  text: 'Tobi: antenna is up',
  received_at: 1000 + nextId,
  outgoing: false,
  sender_key: 'ff00',
  sender_name: 'Tobi',
  ...over,
});
const dm = (over: Partial<ChatMessageLike> = {}): ChatMessageLike => ({
  id: nextId++,
  type: 'PRIV',
  conversation_key: PEER,
  text: 'see you at eight',
  received_at: 1000 + nextId,
  outgoing: false,
  sender_key: PEER,
  sender_name: null,
  ...over,
});

const counts = { channels: 3, direct: 1, mention: false };

describe('chat lines', () => {
  it('turns a channel message into sender, channel and text', () => {
    const line = chatLineOf(chan(), false, ctx());
    expect(line).toMatchObject({
      kind: 'channel',
      sender: 'Tobi',
      where: '#testing',
      text: 'antenna is up',
    });
  });

  it('turns a direct message into the contact name and text', () => {
    expect(chatLineOf(dm(), false, ctx())).toMatchObject({
      kind: 'direct',
      sender: 'Mara',
      where: '',
      text: 'see you at eight',
      from: PEER.toLowerCase(),
    });
  });

  it('never shows a message the server flagged', () => {
    expect(chatLineOf(chan({ spam: true }), false, ctx())).toBeNull();
    expect(chatLineOf(chan({ name_filtered: true }), false, ctx())).toBeNull();
    expect(chatLineOf(chan({ malformed: true }), false, ctx())).toBeNull();
    expect(chatLineOf(dm({ spam: true }), false, ctx())).toBeNull();
  });

  it('never shows a message from a blocked contact', () => {
    expect(chatLineOf(chan(), false, ctx({ blockedKeys: new Set(['ff00']) }))).toBeNull();
    expect(chatLineOf(chan(), false, ctx({ blockedNames: new Set(['Tobi']) }))).toBeNull();
    expect(chatLineOf(dm(), false, ctx({ blockedKeys: new Set([PEER.toLowerCase()]) }))).toBeNull();
    expect(chatLineOf(dm(), false, ctx({ blockedNames: new Set(['Mara']) }))).toBeNull();
  });

  it('never shows a message in a muted channel', () => {
    expect(chatLineOf(chan(), false, ctx({ mutedChannels: new Set([CHANNEL]) }))).toBeNull();
    // A direct message is not in that channel.
    expect(chatLineOf(dm(), false, ctx({ mutedChannels: new Set([CHANNEL]) }))).not.toBeNull();
  });

  it('never shows what the chat itself hides, or what the user sent', () => {
    expect(chatLineOf(chan(), true, ctx())).toBeNull();
    expect(chatLineOf(chan({ outgoing: true }), false, ctx())).toBeNull();
  });

  it('bounds names and text from the mesh', () => {
    const line = chatLineOf(
      chan({
        sender_name: 'N'.repeat(80),
        text: `${'N'.repeat(80)}: ${'long '.repeat(80)}`,
      }),
      false,
      ctx({ channelNames: new Map([[CHANNEL, 'c'.repeat(90)]]) })
    )!;
    expect(Array.from(line.sender).length).toBeLessThanOrEqual(CHAT_NAME_MAX);
    expect(Array.from(line.text).length).toBeLessThanOrEqual(CHAT_TEXT_MAX);
    expect(Array.from(line.where).length).toBeLessThanOrEqual(19);
  });

  it('makes text one plain line', () => {
    expect(boundText('one\ntwo\tthree\u0000four', 40)).toBe('one two three four');
    expect(boundText('right\u202eleft\u200b!', 40)).toBe('right left !');
    expect(boundText('<b onclick="x()">hi</b>', 60)).toBe('<b onclick="x()">hi</b>');
    expect(boundText('abcdefghij', 5)).toBe('abcd\u2026');
    expect(boundText(null, 5)).toBe('');
    // Counted by character, not by half of an emoji.
    expect(boundText('\u{1F600}\u{1F600}\u{1F600}', 2)).toBe('\u{1F600}\u2026');
  });

  it('keeps the newest lines and no line twice', () => {
    let lines: ChatLine[] = [];
    const first = chatLineOf(chan({ id: 9000, received_at: 5 }), false, ctx())!;
    lines = addChatLine(lines, first);
    lines = addChatLine(lines, first);
    expect(lines).toHaveLength(1);
    for (let i = 0; i < 30; i++) {
      lines = addChatLine(lines, chatLineOf(chan({ received_at: 100 + i }), false, ctx())!);
    }
    expect(lines).toHaveLength(CHAT_KEEP_LINES);
    expect(lines[lines.length - 1].at).toBe(129);
    expect(lines.some((l) => l.id === 9000)).toBe(false);
  });

  it('drops a line that was flagged afterwards', () => {
    const a = chatLineOf(chan({ id: 501 }), false, ctx())!;
    const b = chatLineOf(chan({ id: 502 }), false, ctx())!;
    expect(dropChatLines([a, b], [501]).map((l) => l.id)).toEqual([502]);
  });
});

describe('chat privacy levels', () => {
  const lines = [
    chatLineOf(chan({ received_at: 10 }), false, ctx())!,
    chatLineOf(dm({ received_at: 20 }), false, ctx())!,
    chatLineOf(dm({ received_at: 30, text: 'are you there' }), false, ctx())!,
    chatLineOf(chan({ received_at: 40, text: 'Tobi: copy that' }), false, ctx())!,
  ];

  it('off shows nothing at all', () => {
    expect(buildChatView({ level: 'off', dmText: true, lines, counts, maxRows: 4 })).toEqual({
      mode: 'off',
    });
  });

  it('counts only carries numbers and a time, no names and no text', () => {
    const view = buildChatView({ level: 'counts', dmText: true, lines, counts, maxRows: 4 });
    expect(view).toEqual({ mode: 'counts', counts, lastAt: 40 });
    expect(JSON.stringify(view)).not.toMatch(/Tobi|Mara|antenna|eight/);
  });

  it('names and text shows channel lines, and direct messages as sender and count', () => {
    const view = buildChatView({ level: 'text', dmText: false, lines, counts, maxRows: 4 });
    if (view.mode !== 'text') throw new Error('expected text');
    expect(view.rows).toEqual([
      {
        kind: 'channel',
        sender: 'Tobi',
        where: '#testing',
        text: 'antenna is up',
        count: 1,
        at: 10,
      },
      { kind: 'direct', sender: 'Mara', where: '', text: null, count: 2, at: 30 },
      { kind: 'channel', sender: 'Tobi', where: '#testing', text: 'copy that', count: 1, at: 40 },
    ]);
    expect(JSON.stringify(view)).not.toMatch(/eight|are you there/);
  });

  it('the second switch adds the text of direct messages', () => {
    const view = buildChatView({ level: 'text', dmText: true, lines, counts, maxRows: 4 });
    if (view.mode !== 'text') throw new Error('expected text');
    expect(view.rows.map((r) => r.text)).toEqual([
      'antenna is up',
      'see you at eight',
      'are you there',
      'copy that',
    ]);
  });

  it('the second switch does nothing at counts only', () => {
    const view = buildChatView({ level: 'counts', dmText: true, lines, counts, maxRows: 4 });
    expect(JSON.stringify(view)).not.toMatch(/eight/);
  });

  it('shows the newest rows that fit', () => {
    const view = buildChatView({ level: 'text', dmText: true, lines, counts, maxRows: 2 });
    if (view.mode !== 'text') throw new Error('expected text');
    expect(view.rows.map((r) => r.at)).toEqual([30, 40]);
  });
});
