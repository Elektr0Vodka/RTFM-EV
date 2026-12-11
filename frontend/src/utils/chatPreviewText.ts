import type { TFn } from '../i18n';
import type { ConversationPreview } from '../types';
import { plainMessageText } from './chatMarkup';
import { formatDateTime } from './dateTimeFormat';
import {
  parseGifPayload,
  parseMarker,
  parseReaction,
  parseReactionV1,
} from './meshcoreOpenPayloads';
import { parseSenderFromText } from './messageParser';

export interface ChatPreviewLine {
  /** Who wrote it: null for your own message and for the other side of a DM. */
  sender: string | null;
  /** The message as one line of readable text. */
  text: string;
  own: boolean;
}

const MENTION = /@\[([^\]\n]+)\]/g;

/** Chat text as one plain line: no markup markers, `@[Name]` as `@Name`, no line breaks. */
export function previewPlainText(text: string): string {
  return plainMessageText(text).replace(MENTION, '@$1').replace(/\s+/g, ' ').trim();
}

function payloadSummary(body: string, t: TFn): string | null {
  const trimmed = body.trim();
  const reaction = parseReaction(trimmed) ?? parseReactionV1(trimmed);
  if (reaction) return t('chat_list_preview_reaction', { emoji: reaction.emoji });
  if (parseGifPayload(trimmed)) return t('chat_list_preview_gif');
  const marker = parseMarker(trimmed);
  if (marker) {
    return marker.label
      ? t('chat_list_preview_location_named', { label: marker.label })
      : t('chat_list_preview_location');
  }
  return null;
}

/**
 * The parts of a chat list preview line. A channel row keeps its sender in a
 * "Sender: " prefix (and usually in `sender_name` too); the prefix comes off
 * the text. In a DM the other side's name is the row itself, so only a room
 * server post (which names its author) keeps a sender.
 */
export function buildChatPreviewLine(
  preview: ConversationPreview,
  kind: 'channel' | 'contact',
  conversationName: string,
  t: TFn
): ChatPreviewLine {
  let sender: string | null = preview.sender_name?.trim() || null;
  let body = preview.text;
  if (kind === 'channel') {
    if (sender && body.startsWith(`${sender}: `)) {
      body = body.slice(sender.length + 2);
    } else {
      const parsed = parseSenderFromText(body);
      if (parsed.sender) {
        sender = sender ?? parsed.sender;
        body = parsed.content;
      }
    }
  } else if (sender === conversationName) {
    sender = null;
  }
  const own = preview.outgoing;
  const text = payloadSummary(body, t) ?? previewPlainText(body);
  return { sender: own ? null : sender, text, own };
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Short time of the last message: "now", minutes, hours, then the weekday for
 * the last week and a date (in the date format setting) for anything older.
 */
export function formatChatListTime(unixSeconds: number, nowMs: number, t: TFn): string {
  const age = Math.floor(nowMs / 1000) - unixSeconds;
  if (age < MINUTE) return t('chat_list_time_now');
  if (age < HOUR) return t('chat_list_time_minutes', { count: Math.floor(age / MINUTE) });
  if (age < DAY) return t('chat_list_time_hours', { count: Math.floor(age / HOUR) });
  const date = new Date(unixSeconds * 1000);
  if (age < 6 * DAY) return formatDateTime(date, { weekday: 'short' });
  const sameYear = date.getFullYear() === new Date(nowMs).getFullYear();
  return formatDateTime(
    date,
    sameYear
      ? { day: 'numeric', month: 'short' }
      : { day: 'numeric', month: 'short', year: '2-digit' }
  );
}

/** Full date and time for the time's tooltip. */
export function formatChatListTimeTitle(unixSeconds: number): string {
  return formatDateTime(unixSeconds * 1000, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
