import { describe, expect, it } from 'vitest';

import {
  CHAT_KEEP_LINES,
  CHAT_KEEP_MESSAGES,
  CHAT_NAME_MAX,
  CHAT_TEXT_MAX,
  ChatFeed,
  boundText,
  buildChatView,
  chatLineOf,
  openChatNews,
  type ChatContext,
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

  it('keeps the newest messages and no message twice', () => {
    const feed = new ChatFeed();
    const first = chan({ id: 9000, received_at: 5 });
    expect(feed.add(first, false)).toBe(true);
    expect(feed.add(first, false)).toBe(false);
    expect(feed.lines(ctx())).toHaveLength(1);
    for (let i = 0; i < CHAT_KEEP_MESSAGES + 10; i++)
      feed.add(chan({ received_at: 100 + i }), false);
    const lines = feed.lines(ctx());
    expect(lines).toHaveLength(CHAT_KEEP_LINES);
    expect(lines[lines.length - 1].at).toBe(100 + CHAT_KEEP_MESSAGES + 9);
    expect(lines.some((l) => l.id === 9000)).toBe(false);
  });

  it('drops a message that was flagged afterwards', () => {
    const feed = new ChatFeed();
    feed.add(chan({ id: 501 }), false);
    feed.add(chan({ id: 502 }), false);
    feed.drop([501]);
    expect(feed.lines(ctx()).map((l) => l.id)).toEqual([502]);
  });

  it('applies the lists of the moment the lines are asked for', () => {
    const feed = new ChatFeed();
    // Kept while nothing was known: no muted channel, no blocked contact.
    feed.add(chan({ id: 601 }), false);
    feed.add(dm({ id: 602 }), false);
    feed.add(chan({ id: 603, sender_name: 'Mallory', text: 'Mallory: hi' }), false);
    const nothingKnown = ctx({ channelNames: new Map(), contactNames: new Map() });
    expect(feed.lines(nothingKnown).map((l) => l.id)).toEqual([601, 602, 603]);
    // The same messages under the real lists.
    expect(feed.lines(ctx({ mutedChannels: new Set([CHANNEL]) })).map((l) => l.id)).toEqual([602]);
    expect(
      feed.lines(ctx({ blockedKeys: new Set([PEER.toLowerCase()]) })).map((l) => l.id)
    ).toEqual([601, 603]);
    expect(feed.lines(ctx({ blockedNames: new Set(['Mallory']) })).map((l) => l.id)).toEqual([
      601, 602,
    ]);
    // And when a list is lifted again the line is back.
    expect(feed.lines(ctx()).map((l) => l.id)).toEqual([601, 602, 603]);
  });

  it('a hidden or flagged message never becomes a line, whatever the lists say', () => {
    const feed = new ChatFeed();
    feed.add(chan({ id: 701 }), true);
    feed.add(chan({ id: 702, spam: true }), false);
    feed.add(chan({ id: 703, outgoing: true }), false);
    expect(feed.lines(ctx())).toEqual([]);
  });
});

describe('news in the chat that is open under the screensaver', () => {
  const openChannel = ctx({ openChat: { kind: 'channel', key: CHANNEL }, ownName: 'Skiff One' });
  const openDirect = ctx({ openChat: { kind: 'direct', key: PEER } });

  it('is a message in that chat, and nothing else', () => {
    expect(openChatNews(chan(), false, ctx())).toBeNull();
    expect(openChatNews(chan(), false, openChannel)).toEqual({ kind: 'channel', mention: false });
    expect(openChatNews(chan({ conversation_key: 'other' }), false, openChannel)).toBeNull();
    expect(openChatNews(dm(), false, openChannel)).toBeNull();
    expect(openChatNews(dm(), false, openDirect)).toEqual({ kind: 'direct', mention: false });
    expect(openChatNews(dm({ conversation_key: 'ffff' }), false, openDirect)).toBeNull();
  });

  it('sees a mention of the own name in the open channel', () => {
    const mention = chan({ text: 'Tobi: @[Skiff One] are you there' });
    expect(openChatNews(mention, false, openChannel)).toEqual({ kind: 'channel', mention: true });
    expect(openChatNews(mention, false, { ...openChannel, ownName: null })?.mention).toBe(false);
  });

  it('is nothing for a message that may not be shown', () => {
    expect(openChatNews(chan(), true, openChannel)).toBeNull();
    expect(openChatNews(chan({ spam: true }), false, openChannel)).toBeNull();
    expect(openChatNews(chan({ outgoing: true }), false, openChannel)).toBeNull();
    expect(
      openChatNews(chan(), false, { ...openChannel, mutedChannels: new Set([CHANNEL]) })
    ).toBeNull();
    expect(
      openChatNews(dm(), false, { ...openDirect, blockedKeys: new Set([PEER.toLowerCase()]) })
    ).toBeNull();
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
