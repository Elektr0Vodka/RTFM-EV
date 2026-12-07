import type {
  Channel,
  Contact,
  MeshDeckColumn,
  MeshDeckFilter,
  MeshDeckHide,
  MeshDeckSort,
  Message,
} from '../types';
import { CONTACT_TYPE_ROOM } from '../types';
import { parseSenderFromText } from './messageParser';

/** Same caps as the server (`app/models.py` MESHDECK_*). */
export const MESHDECK_MAX_COLUMNS = 24;
export const MESHDECK_KEYWORD_MAX = 100;
export const MESHDECK_SENDER_MAX = 64;
/** Messages a column keeps in memory; older ones drop off the bottom. */
export const MESHDECK_COLUMN_CAP = 400;
/** Messages per history page (`GET /messages`). */
export const MESHDECK_PAGE_SIZE = 50;

export const MESHDECK_HIDE_OPTIONS: MeshDeckHide[] = [
  'spam',
  'duplicates',
  'malformed',
  'name_filtered',
  'bots',
  'unscoped',
];

export function emptyDeckFilter(): MeshDeckFilter {
  return { sender: '', hide: [] };
}

export function newDeckColumnId(): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `col-${random}`;
}

/**
 * Whether a message belongs in a column, before its filter. A keyword is
 * matched case-insensitively against the stored text, the same text
 * `GET /messages?q=` searches (a channel row keeps its "Sender: " prefix, so a
 * sender name matches too, as in Message Search).
 */
/** What a column follows: its kind, key and keyword (not its filter or order). */
export type DeckTarget = Pick<MeshDeckColumn, 'kind' | 'key' | 'keyword'>;

export function deckColumnMatches(column: DeckTarget, message: Message): boolean {
  switch (column.kind) {
    case 'channel':
      return message.type === 'CHAN' && message.conversation_key.toUpperCase() === column.key;
    case 'contact':
      return message.type === 'PRIV' && message.conversation_key.toLowerCase() === column.key;
    case 'keyword': {
      if (!column.keyword) return false;
      if (
        column.key !== null &&
        !(message.type === 'CHAN' && message.conversation_key.toUpperCase() === column.key)
      ) {
        return false;
      }
      return message.text.toLowerCase().includes(column.keyword.toLowerCase());
    }
  }
}

/** History query for a column: one bounded, indexed `GET /messages` page. */
export function deckHistoryParams(column: DeckTarget): {
  type?: 'PRIV' | 'CHAN';
  conversation_key?: string;
  q?: string;
} {
  switch (column.kind) {
    case 'channel':
      return { type: 'CHAN', conversation_key: column.key ?? '' };
    case 'contact':
      return { type: 'PRIV', conversation_key: column.key ?? '' };
    case 'keyword':
      return column.key
        ? { type: 'CHAN', conversation_key: column.key, q: column.keyword ?? '' }
        : { q: column.keyword ?? '' };
  }
}

/** The sender a card shows: the channel sender, the room author, or the DM contact. */
export function deckSenderName(
  message: Message,
  contacts: Contact[],
  ownName: string | null
): string | null {
  if (message.outgoing) return ownName;
  if (message.type === 'CHAN') {
    return message.sender_name || parseSenderFromText(message.text).sender;
  }
  const key = message.conversation_key.toLowerCase();
  const contact = contacts.find((c) => c.public_key.toLowerCase() === key);
  if (contact?.type === CONTACT_TYPE_ROOM) {
    return message.sender_name || (message.sender_key ? message.sender_key.slice(0, 8) : null);
  }
  return contact?.name || message.conversation_key.slice(0, 12);
}

/** The message body without the channel "Sender: " prefix. */
export function deckMessageBody(message: Message): string {
  return message.type === 'CHAN' ? parseSenderFromText(message.text).content : message.text;
}

/**
 * The column's view filter. The sender match applies to every message; the
 * hide kinds, like the chat's filters, never hide your own sends.
 */
export function passesDeckFilter(
  filter: MeshDeckFilter,
  message: Message,
  senderName: string | null,
  isBot: (message: Message) => boolean
): boolean {
  const sender = filter.sender.trim().toLowerCase();
  if (sender && !(senderName ?? '').toLowerCase().includes(sender)) return false;
  if (message.outgoing) return true;
  for (const kind of filter.hide) {
    if (kind === 'spam' && message.spam) return false;
    if (kind === 'duplicates' && message.duplicate && !message.spam) return false;
    if (kind === 'malformed' && message.malformed) return false;
    if (kind === 'name_filtered' && message.name_filtered) return false;
    if (kind === 'unscoped' && message.type === 'CHAN' && !message.region) return false;
    if (kind === 'bots' && isBot(message)) return false;
  }
  return true;
}

function newerFirst(a: Message, b: Message): number {
  return b.received_at - a.received_at || b.id - a.id;
}

/** Adds (or replaces) messages in a newest-first list, deduped by id, capped. */
export function mergeDeckMessages(
  list: Message[],
  incoming: Message[],
  cap = MESHDECK_COLUMN_CAP
): Message[] {
  if (incoming.length === 0) return list;
  const byId = new Map<number, Message>();
  for (const message of list) byId.set(message.id, message);
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort(newerFirst).slice(0, cap);
}

export const MESHDECK_SORT_OPTIONS: MeshDeckSort[] = ['newest', 'oldest', 'heard', 'hops'];

/** Times a message was heard: its paths, or the repeats heard of your own send. */
export function deckHeardCount(message: Message): number {
  return message.outgoing ? message.acked : (message.paths?.length ?? 0);
}

/** Fewest hops over the message's paths; null without a path (your own sends). */
export function deckFewestHops(message: Message): number | null {
  let best: number | null = null;
  for (const path of message.paths ?? []) {
    const hops = path.path_len ?? Math.floor(path.path.length / 2);
    if (best === null || hops < best) best = hops;
  }
  return best;
}

/**
 * A newest-first list in the column's order. Heard and hop ties keep the
 * newest first; a message without a path goes after every one with a path.
 */
export function sortDeckMessages(newestFirst: Message[], sort: MeshDeckSort): Message[] {
  switch (sort) {
    case 'newest':
      return newestFirst;
    case 'oldest':
      return [...newestFirst].reverse();
    case 'heard':
      return [...newestFirst].sort(
        (a, b) => deckHeardCount(b) - deckHeardCount(a) || newerFirst(a, b)
      );
    case 'hops':
      return [...newestFirst].sort((a, b) => {
        const ha = deckFewestHops(a);
        const hb = deckFewestHops(b);
        if (ha === hb) return newerFirst(a, b);
        if (ha === null) return 1;
        if (hb === null) return -1;
        return ha - hb;
      });
  }
}

/** Where new live messages show up: top, bottom, or in place (heard / hops order). */
export function deckLiveEdge(sort: MeshDeckSort): 'top' | 'bottom' | null {
  return sort === 'newest' ? 'top' : sort === 'oldest' ? 'bottom' : null;
}

export type DeckColumnOrder = 'name' | 'kind' | 'latest';

const KIND_ORDER: Record<MeshDeckColumn['kind'], number> = { channel: 0, contact: 1, keyword: 2 };

/**
 * The columns in a one-off order: by title, by kind (channels, DMs and rooms,
 * keywords; then title), or by their newest loaded message (none = last).
 * Ties keep the current order.
 */
export function sortDeckColumns(
  columns: MeshDeckColumn[],
  order: DeckColumnOrder,
  title: (column: MeshDeckColumn) => string,
  latest: (column: MeshDeckColumn) => number | undefined
): MeshDeckColumn[] {
  const byTitle = (a: MeshDeckColumn, b: MeshDeckColumn) =>
    title(a).localeCompare(title(b), undefined, { sensitivity: 'base' });
  const indexed = columns.map((column, index) => ({ column, index }));
  indexed.sort((a, b) => {
    const diff = (() => {
      if (order === 'name') return byTitle(a.column, b.column);
      if (order === 'kind') {
        return KIND_ORDER[a.column.kind] - KIND_ORDER[b.column.kind] || byTitle(a.column, b.column);
      }
      const la = latest(a.column);
      const lb = latest(b.column);
      return la === lb ? 0 : la === undefined ? 1 : lb === undefined ? -1 : lb - la;
    })();
    return diff || a.index - b.index;
  });
  return indexed.map((entry) => entry.column);
}

/** Moves a column to `toIndex` (clamped); the same list when nothing moves. */
export function moveDeckColumn(
  columns: MeshDeckColumn[],
  id: string,
  toIndex: number
): MeshDeckColumn[] {
  const from = columns.findIndex((c) => c.id === id);
  if (from === -1) return columns;
  const to = Math.max(0, Math.min(columns.length - 1, toIndex));
  if (to === from) return columns;
  const next = [...columns];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export function findDeckChannel(channels: Channel[], key: string | null): Channel | undefined {
  if (!key) return undefined;
  return channels.find((c) => c.key.toUpperCase() === key);
}

export function findDeckContact(contacts: Contact[], key: string | null): Contact | undefined {
  if (!key) return undefined;
  return contacts.find((c) => c.public_key.toLowerCase() === key);
}

/** Local calendar day of a unix time, for date separators. */
export function deckDayKey(receivedAt: number): string {
  const d = new Date(receivedAt * 1000);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
