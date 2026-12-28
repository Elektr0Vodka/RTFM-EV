import { describe, expect, it } from 'vitest';

import type { Contact } from '../types';
import { chatListMarks } from '../utils/chatListMarks';
import { sortChatListEntries, type ChatListEntry } from '../utils/chatListRows';

const NOW = new Date(2026, 11, 28, 12);
const at = (daysAgo: number) => new Date(2026, 11, 28 - daysAgo, 9).getTime() / 1000;

let next = 0;
function chat(over: Partial<ChatListEntry> & { heard?: number } = {}): ChatListEntry {
  const id = (next++).toString(16).padStart(4, '0').padEnd(64, 'a');
  const { heard = 0, ...rest } = over;
  return {
    key: `contact-${id}`,
    type: 'contact',
    id,
    name: 'Node',
    contact: { public_key: id, last_seen: heard, last_advert: null } as Contact,
    favorite: false,
    muted: false,
    unreadCount: 0,
    isMention: false,
    highlight: false,
    time: 0,
    ...rest,
  };
}
const many = (count: number, over: Parameters<typeof chat>[0]) =>
  Array.from({ length: count }, () => chat(over));

function marks(entries: ChatListEntry[], sort: 'recent' | 'name' = 'recent', max = 24) {
  return chatListMarks(sortChatListEntries(entries, sort), sort, { max, now: NOW });
}
const brief = (list: ReturnType<typeof marks>) => list.map((m) => [m.id, m.start, m.count]);

describe('chatListMarks', () => {
  it('has favourites, then message days, then chats without messages by last heard', () => {
    const list = marks([
      ...many(2, { favorite: true, time: at(90) }),
      ...many(3, { time: at(0) }),
      ...many(4, { time: at(1) }),
      ...many(5, { heard: at(0) }),
      ...many(6, {}),
    ]);
    expect(brief(list)).toEqual([
      ['favorites', 0, 2],
      ['rest:message:today', 2, 3],
      ['rest:message:yesterday', 5, 4],
      ['rest:heard:today', 9, 5],
      ['rest:heard:never', 14, 6],
    ]);
    expect(list[3].label.kind).toBe('quiet');
    expect(list[4].label).toEqual({ kind: 'key', key: 'chat_rail_no_messages' });
  });

  it('covers every row once and keeps both parts apart when there is little room', () => {
    const entries = [
      ...many(2, { favorite: true }),
      ...Array.from({ length: 200 }, (_, i) => chat({ time: at(i * 2) })),
      ...Array.from({ length: 300 }, (_, i) => chat({ heard: at(i * 2) })),
    ];
    for (const max of [2, 3, 5, 12, 24]) {
      const list = marks(entries, 'recent', max);
      expect(list.length).toBeLessThanOrEqual(max);
      expect(list[0].start).toBe(0);
      list.forEach((m, i) => expect(m.start + m.count).toBe(list[i + 1]?.start ?? entries.length));
      if (max >= 3) expect(list.some((m) => m.start === 202)).toBe(true);
    }
  });

  it('spreads the names after the favourites', () => {
    const entries = [
      ...many(3, { favorite: true, name: 'Zed' }),
      ...Array.from({ length: 80 }, (_, i) =>
        chat({ name: `${String.fromCharCode(65 + Math.floor(i / 8))}${i}` })
      ),
    ];
    const list = marks(entries, 'name', 6);
    expect(brief(list)[0]).toEqual(['favorites', 0, 3]);
    expect(list).toHaveLength(6);
    expect(list[1]).toMatchObject({ start: 3, label: { kind: 'text', text: 'A' } });
  });

  it('is empty for one group, only favourites of one day, or no chats', () => {
    expect(marks([])).toEqual([]);
    expect(marks([], 'name')).toEqual([]);
    expect(marks(many(50, { time: at(0) }))).toEqual([]);
    expect(marks(many(50, { favorite: true, time: at(0) }))).toEqual([]);
  });

  it('says nothing about the messages of blocked chats', () => {
    const list = marks([
      ...many(9, { blocked: true, heard: at(0) }),
      ...many(9, { blocked: true }),
    ]);
    expect(list.map((m) => m.label)).toEqual([
      { kind: 'key', key: 'contacts_rail_today' },
      { kind: 'key', key: 'contacts_page_never' },
    ]);
  });
});
