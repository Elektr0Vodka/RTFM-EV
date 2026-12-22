import { useMemo } from 'react';

import { CONTACT_TYPE_ROOM, type Contact, type Conversation, type Message } from '../types';

/** Posts that arrive within this of each other belong to one batch, and posts whose
 *  delay differs by more than this were not all written just before they arrived. */
const BATCH_SECONDS = 60;

/** Seconds between the room server's timestamp and the arrival here. */
const lagOf = (m: Message) => m.received_at - (m.sender_timestamp ?? m.received_at);

/**
 * Sort key per message, on our own clock.
 *
 * A room server stamps posts with its own clock, which can be wrong, and replays stored
 * posts in a quick batch after a login. The rule:
 *
 * - Our own posts and live posts sort by `received_at`, so the server's clock does not matter.
 * - In a batch of posts that arrived together, the delay (`lagOf`) of live posts is the same,
 *   and it is the smallest one. A post with a clearly larger delay was written earlier: it is
 *   a replay, and sorts by the time it was written, corrected for the server's clock.
 * - The clock correction is the delay of the nearest batch without replays, or none if there
 *   is no such batch. It is never more than the smallest delay in the replay's own batch,
 *   which also catches a fast clock.
 * - A replayed post never sorts above an earlier arrival that the server stamped before it.
 *
 * One old post that arrives alone looks the same as a live post from a slow clock. It is
 * taken as live.
 */
function sortKeys(messages: Message[]): Map<Message, number> {
  const keys = new Map(messages.map((m) => [m, m.received_at]));
  const posts = messages
    .filter((m) => !m.outgoing && m.sender_timestamp !== null)
    .sort((a, b) => a.received_at - b.received_at || a.id - b.id);

  const batches: Message[][] = [];
  posts.forEach((post, i) => {
    if (i > 0 && post.received_at - posts[i - 1].received_at <= BATCH_SECONDS) {
      batches[batches.length - 1].push(post);
    } else {
      batches.push([post]);
    }
  });
  const smallestLag = batches.map((batch) =>
    batch.reduce((lag, m) => Math.min(lag, lagOf(m)), Infinity)
  );
  const isReplay = (post: Message, batch: number) =>
    lagOf(post) > smallestLag[batch] + BATCH_SECONDS;
  const allLive = batches.map((batch, i) => !batch.some((post) => isReplay(post, i)));

  let newest: Message | null = null; // the latest stamp among the posts so far
  batches.forEach((batch, i) => {
    let clockError = 0;
    for (let distance = 1; distance < batches.length; distance++) {
      const near = [i - distance, i + distance].find((n) => allLive[n]);
      if (near !== undefined) {
        clockError = smallestLag[near];
        break;
      }
    }
    clockError = Math.min(clockError, smallestLag[i]);

    for (const post of batch) {
      const stamp = post.sender_timestamp as number;
      const follows = newest !== null && stamp >= (newest.sender_timestamp as number);
      if (isReplay(post, i)) {
        const after = follows ? (keys.get(newest as Message) as number) : -Infinity;
        keys.set(post, Math.max(stamp + clockError, after));
      }
      if (newest === null || follows) newest = post;
    }
  });
  return keys;
}

/** Messages of a room in reading order; other conversations are left as they are. */
export function useRoomOrderedMessages(
  activeConversation: Conversation | null,
  contacts: Contact[],
  messages: Message[]
) {
  const activeContactIsRoom =
    activeConversation?.type === 'contact' &&
    contacts.find((c) => c.public_key === activeConversation.id)?.type === CONTACT_TYPE_ROOM;
  const sortedMessages = useMemo(() => {
    if (!activeContactIsRoom || messages.length === 0) return messages;
    const keys = sortKeys(messages);
    return [...messages].sort(
      (a, b) => (keys.get(a) as number) - (keys.get(b) as number) || a.id - b.id
    );
  }, [activeContactIsRoom, messages]);

  return { activeContactIsRoom, sortedMessages };
}
