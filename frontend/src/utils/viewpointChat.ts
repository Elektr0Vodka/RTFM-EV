/**
 * Channel messages in a viewpoint: what observers heard, with those of our own chat in
 * between when our own radio takes part. A LAN message keeps its own type; the two only
 * share the row they are shown in.
 */
import type { Contact, LanMessage, Message } from '../types';
import { nameKey, nameListed } from './meshNames';
import { parseSenderFromText } from './messageParser';

export interface ViewpointMessage {
  key: string;
  channelKey: string;
  sender: string | null;
  /** What a stranger typed: only ever shown as plain text. */
  text: string;
  at: number;
  /** Our own radio has it too, or the user sent it. */
  ownRadio: boolean;
  /** Set for one an observer reported. */
  lan: LanMessage | null;
  /** Set for one of our own chat. */
  own: Message | null;
}

/** Newest first, as the server gives them; `more` when it has older ones. */
export interface Loaded<T> {
  rows: T[];
  more: boolean;
}

type Row = { received_at: number };

/**
 * The newest page asked again, on top of what is loaded. In the time the page covers it
 * says all there is, so a message that was deleted, or that our own radio has by now, goes.
 */
export function withNewest<T extends Row>(
  loaded: Loaded<T> | null,
  page: Loaded<T>,
  idOf: (row: T) => string
): Loaded<T> {
  if (!loaded || !page.more) return page;
  const inPage = new Set(page.rows.map(idOf));
  // Nothing in common: there may be messages in between, so older ones are loaded anew.
  const last = Math.max(...loaded.rows.map((row, index) => (inPage.has(idOf(row)) ? index : -1)));
  if (!(last >= 0)) return page;
  return { rows: [...page.rows, ...loaded.rows.slice(last + 1)], more: loaded.more };
}

export const oldest = <T>({ rows }: Loaded<T>): T | undefined => rows[rows.length - 1];

export function withOlder<T extends Row>(
  loaded: Loaded<T>,
  page: Loaded<T>,
  idOf: (row: T) => string
): Loaded<T> {
  const known = new Set(loaded.rows.map(idOf));
  return {
    rows: [...loaded.rows, ...page.rows.filter((row) => !known.has(idOf(row)))],
    more: page.more,
  };
}

function fromLan(message: LanMessage): ViewpointMessage {
  return {
    key: `lan-${message.hash}`,
    channelKey: message.channel_key,
    sender: message.sender,
    text: message.text,
    at: message.received_at,
    ownRadio: message.own_radio,
    lan: message,
    own: null,
  };
}

function fromOwn(message: Message): ViewpointMessage {
  const { sender, content } = parseSenderFromText(message.text);
  return {
    key: `own-${message.id}`,
    channelKey: message.conversation_key,
    sender: sender ?? message.sender_name,
    text: content,
    at: message.received_at,
    ownRadio: true,
    lan: null,
    own: message,
  };
}

/**
 * Both in one list, the newest first. Up to the point where both are loaded: further back
 * one of them would look as if it had nothing.
 */
export function mergeMessages(
  lan: Loaded<LanMessage>,
  own: Loaded<Message>
): { messages: ViewpointMessage[]; more: boolean } {
  const from = Math.max(
    lan.more ? (oldest(lan)?.received_at ?? 0) : 0,
    own.more ? (oldest(own)?.received_at ?? 0) : 0
  );
  const mine = own.rows.filter(({ received_at }) => received_at >= from);
  // Heard by our own radio between the two answers.
  const said = new Set(mine.map((m) => `${m.conversation_key} ${m.sender_timestamp} ${m.text}`));
  const theirs = lan.rows.filter(
    ({ received_at, channel_key, sent_at, sender, text }) =>
      received_at >= from &&
      !said.has(`${channel_key} ${sent_at} ${sender === null ? text : `${sender}: ${text}`}`)
  );
  return {
    messages: [...theirs.map(fromLan), ...mine.map(fromOwn)].sort((a, b) => b.at - a.at),
    more: lan.more || own.more,
  };
}

/**
 * Whether the user blocked the sender of a message, by name or by key. A channel message
 * has no key, only a name: it is that of a blocked key when the contact of that name is
 * blocked, and every contact with the name when there are more, as in our own chat.
 */
export function blockedSender(
  names: string[] | undefined,
  keys: string[] | undefined,
  contacts: Contact[]
): (message: ViewpointMessage) => boolean {
  const blocked = new Set((keys ?? []).map((key) => key.toLowerCase()));
  const byName = new Map<string, boolean>();
  if (blocked.size > 0) {
    for (const { name, public_key } of contacts) {
      const key = nameKey(name);
      if (key) byName.set(key, (byName.get(key) ?? true) && blocked.has(public_key.toLowerCase()));
    }
  }
  return ({ sender, own }) => {
    if (nameListed(names, sender)) return true;
    if (own?.outgoing) return false;
    if (own?.sender_key) return blocked.has(own.sender_key.toLowerCase());
    return byName.get(nameKey(sender)) === true;
  };
}
