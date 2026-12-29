import { formatDateTime } from './dateTimeFormat';
import { isReactionPayload } from './meshcoreOpenPayloads';

/**
 * Parse sender from channel message text.
 * Channel messages have format "sender: message".
 */
export const HASHTAG_CHANNEL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// A name as typed: "#Test" and "#test" are different channels. A name with a space
// cannot be told from the text after it, so it ends there. The prefixes of MeshCore
// TEAM messages (utils/teamPayloads.ts) are no channels.
const HASHTAG_CHANNEL_REFERENCE_PATTERN =
  /(^|\s)(#(?!(?:TEL|T|WAY|WRC|CAP):)[\p{L}\p{N}]+(?:[-_][\p{L}\p{N}]+)*)(?=$|[\s.,;:])/gu;
/** The radio's channel name field, "#" included. */
const MAX_CHANNEL_NAME_BYTES = 32;

export function parseSenderFromText(text: string): { sender: string | null; content: string } {
  const colonIndex = text.indexOf(': ');
  if (colonIndex > 0 && colonIndex < 50) {
    const potentialSender = text.substring(0, colonIndex);
    // Check for colon in potential sender (would indicate it's not a simple name)
    if (!potentialSender.includes(':')) {
      return {
        sender: potentialSender,
        content: text.substring(colonIndex + 2),
      };
    }
  }
  return { sender: null, content: text };
}

export interface HashtagChannelReference {
  label: string;
  start: number;
  end: number;
}

export function findLinkedChannelReferences(text: string): HashtagChannelReference[] {
  const references: HashtagChannelReference[] = [];
  let match: RegExpExecArray | null;

  HASHTAG_CHANNEL_REFERENCE_PATTERN.lastIndex = 0;
  while ((match = HASHTAG_CHANNEL_REFERENCE_PATTERN.exec(text)) !== null) {
    const prefix = match[1];
    const label = match[2];
    if (new TextEncoder().encode(label).length > MAX_CHANNEL_NAME_BYTES) continue;
    const start = match.index + prefix.length;
    references.push({
      label,
      start,
      end: start + label.length,
    });
  }

  return references;
}

/**
 * Format a Unix timestamp to a time string.
 * Shows date for messages not from today.
 */
export function formatTime(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();

  const time = formatDateTime(date, { hour: '2-digit', minute: '2-digit' });

  if (isToday) {
    return time;
  }

  // Show short date for older messages
  const dateStr = formatDateTime(date, { month: 'short', day: 'numeric' });
  return `${dateStr} ${time}`;
}

/**
 * Check if a message text contains a mention of the given name in @[name] format.
 * Reactions are not mentions, even though a channel reaction names its target.
 */
export function messageContainsMention(text: string, name: string | null): boolean {
  if (!name) return false;
  if (isReactionPayload(parseSenderFromText(text).content)) return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const mentionPattern = new RegExp(`@\\[${escaped}\\]`, 'i');
  return mentionPattern.test(text);
}
