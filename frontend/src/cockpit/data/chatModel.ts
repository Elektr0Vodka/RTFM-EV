import type { CockpitChatLevel } from '../cockpitSettings';

/**
 * What the chat instrument may show. A screensaver is seen by whoever walks
 * past, so the user picks a level: nothing, counts only, or names and text.
 *
 * Whatever the level and whatever the chat's own show or hide switches say:
 * a message the server flagged (spam, name filter, malformed) never appears,
 * and neither does one from a blocked contact or in a muted channel. With
 * names and text on, a direct message still shows its sender and a count only,
 * unless the second switch for direct message text is on.
 *
 * Names and text come from the mesh: they are bounded here and drawn as plain
 * canvas text by the instrument, never as HTML.
 */

export const CHAT_NAME_MAX = 22;
export const CHAT_WHERE_MAX = 18;
export const CHAT_TEXT_MAX = 110;
export const CHAT_KEEP_LINES = 12;

/** The fields of a stored message the cockpit reads. */
export interface ChatMessageLike {
  id: number;
  type: 'PRIV' | 'CHAN';
  conversation_key: string;
  text: string;
  received_at: number;
  outgoing: boolean;
  sender_key: string | null;
  sender_name: string | null;
  channel_name?: string | null;
  spam?: boolean;
  name_filtered?: boolean;
  malformed?: boolean;
}

export interface ChatContext {
  /** Lower-case public keys of blocked contacts. */
  blockedKeys: ReadonlySet<string>;
  blockedNames: ReadonlySet<string>;
  /** Keys of muted channels. */
  mutedChannels: ReadonlySet<string>;
  /** Channel key to name, and lower-case contact key to name. */
  channelNames: ReadonlyMap<string, string>;
  contactNames: ReadonlyMap<string, string>;
}

export interface ChatLine {
  id: number;
  kind: 'channel' | 'direct';
  /** Lower-case sender key for a direct message, the channel key otherwise. */
  from: string;
  sender: string;
  /** The channel's name with its `#`, empty for a direct message. */
  where: string;
  text: string;
  at: number;
}

/** Control characters, and the marks that turn or hide text (bidi and zero width). */
function isUnsafe(code: number): boolean {
  return (
    code < 0x20 ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x2069) ||
    code === 0xfeff
  );
}

/** Text from outside made safe to draw: one line, no control characters, at most `max` long. */
export function boundText(value: string | null | undefined, max: number): string {
  if (!value) return '';
  const cleaned = Array.from(value, (ch) => (isUnsafe(ch.codePointAt(0) ?? 0) ? ' ' : ch)).join('');
  const flat = cleaned.replace(/\s+/g, ' ').trim();
  const points = Array.from(flat);
  if (points.length <= max) return flat;
  return `${points
    .slice(0, Math.max(1, max - 1))
    .join('')
    .trimEnd()}\u2026`;
}

/**
 * The line a message becomes, or null when it must not be shown. `hidden` is
 * what the app's live filters decided (hop width, radio setting, bots, a
 * command to the radio): hidden from chat is hidden here too.
 */
export function chatLineOf(
  message: ChatMessageLike,
  hidden: boolean,
  ctx: ChatContext
): ChatLine | null {
  if (message.outgoing || hidden) return null;
  if (message.spam || message.name_filtered || message.malformed) return null;
  const senderKey = message.sender_key?.toLowerCase() ?? null;
  if (senderKey && ctx.blockedKeys.has(senderKey)) return null;
  if (message.sender_name && ctx.blockedNames.has(message.sender_name)) return null;

  if (message.type === 'CHAN') {
    if (ctx.mutedChannels.has(message.conversation_key)) return null;
    const name = message.sender_name ?? '';
    // A stored channel row keeps "Sender: " in front of its text.
    const prefix = name ? `${name}: ` : '';
    const body =
      prefix && message.text.startsWith(prefix) ? message.text.slice(prefix.length) : message.text;
    const channel = ctx.channelNames.get(message.conversation_key) ?? message.channel_name ?? '';
    return {
      id: message.id,
      kind: 'channel',
      from: message.conversation_key,
      sender: boundText(name, CHAT_NAME_MAX),
      where: channel ? `#${boundText(channel.replace(/^#/, ''), CHAT_WHERE_MAX)}` : '',
      text: boundText(body, CHAT_TEXT_MAX),
      at: message.received_at,
    };
  }

  const peer = message.conversation_key.toLowerCase();
  if (ctx.blockedKeys.has(peer)) return null;
  const name = ctx.contactNames.get(peer) ?? message.sender_name ?? '';
  if (name && ctx.blockedNames.has(name)) return null;
  return {
    id: message.id,
    kind: 'direct',
    from: peer,
    sender: boundText(name, CHAT_NAME_MAX),
    where: '',
    text: boundText(message.text, CHAT_TEXT_MAX),
    at: message.received_at,
  };
}

/** Keep the newest lines; a message seen twice stays once. */
export function addChatLine(lines: readonly ChatLine[], line: ChatLine): ChatLine[] {
  if (lines.some((l) => l.id === line.id)) return [...lines];
  return [...lines, line].sort((a, b) => a.at - b.at || a.id - b.id).slice(-CHAT_KEEP_LINES);
}

/** Lines of messages that were flagged or deleted after they came in. */
export function dropChatLines(lines: readonly ChatLine[], ids: readonly number[]): ChatLine[] {
  const gone = new Set(ids);
  return lines.filter((l) => !gone.has(l.id));
}

export interface ChatCounts {
  /** Unread in channels that are not muted. */
  channels: number;
  /** Unread direct messages from contacts that are not blocked. */
  direct: number;
  /** A channel message mentions the user. */
  mention: boolean;
}

export interface ChatRow {
  kind: 'channel' | 'direct';
  sender: string;
  where: string;
  /** null: the text is not shown (a direct message without the second switch). */
  text: string | null;
  /** Messages this row stands for (direct messages from one sender are one row). */
  count: number;
  at: number;
}

export type ChatView =
  | { mode: 'off' }
  | { mode: 'counts'; counts: ChatCounts; lastAt: number | null }
  | { mode: 'text'; counts: ChatCounts; rows: ChatRow[]; lastAt: number | null };

export interface ChatViewInput {
  level: CockpitChatLevel;
  /** Also show the text of direct messages (only with level `text`). */
  dmText: boolean;
  lines: readonly ChatLine[];
  counts: ChatCounts;
  maxRows: number;
}

export function buildChatView({ level, dmText, lines, counts, maxRows }: ChatViewInput): ChatView {
  if (level === 'off') return { mode: 'off' };
  const lastAt = lines.length > 0 ? lines[lines.length - 1].at : null;
  if (level === 'counts') return { mode: 'counts', counts, lastAt };

  const rows: ChatRow[] = [];
  for (const line of lines) {
    if (line.kind === 'direct' && !dmText) {
      // One row per sender: who wrote, and how many, never what.
      const last = rows[rows.length - 1];
      if (last && last.kind === 'direct' && last.text === null && last.sender === line.sender) {
        last.count += 1;
        last.at = line.at;
        continue;
      }
      rows.push({
        kind: 'direct',
        sender: line.sender,
        where: '',
        text: null,
        count: 1,
        at: line.at,
      });
      continue;
    }
    rows.push({
      kind: line.kind,
      sender: line.sender,
      where: line.where,
      text: line.text,
      count: 1,
      at: line.at,
    });
  }
  return { mode: 'text', counts, rows: rows.slice(-Math.max(1, maxRows)), lastAt };
}
