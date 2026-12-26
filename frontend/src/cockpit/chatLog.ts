import { subscribeLiveMessageEvents } from '../utils/messageEvents';
import type { ChatMessageLike } from './data/chatModel';

/**
 * The last few messages, kept so a screensaver that starts after minutes of
 * quiet has lines to show. It only keeps anything while the user has set the
 * cockpit's chat level to names and text: at "off" and "counts only" no
 * message text is held for the cockpit at all.
 */

export interface LoggedMessage {
  message: ChatMessageLike;
  hidden: boolean;
}

const KEEP = 12;
let log: LoggedMessage[] = [];
let stop: (() => void) | null = null;

export function recentCockpitMessages(): readonly LoggedMessage[] {
  return log;
}

/** Start or stop keeping messages. Stopping forgets what was kept. */
export function setCockpitChatLog(on: boolean): void {
  if (on === (stop !== null)) return;
  if (!on) {
    stop?.();
    stop = null;
    log = [];
    return;
  }
  stop = subscribeLiveMessageEvents((event) => {
    if (event.kind === 'message') {
      const { message } = event;
      log = [
        ...log,
        {
          // Only what a line needs: not the paths, not the signature.
          message: {
            id: message.id,
            type: message.type,
            conversation_key: message.conversation_key,
            text: message.text,
            received_at: message.received_at,
            outgoing: message.outgoing,
            sender_key: message.sender_key,
            sender_name: message.sender_name,
            channel_name: message.channel_name,
            spam: message.spam,
            name_filtered: message.name_filtered,
            malformed: message.malformed,
          },
          hidden: event.hidden === true,
        },
      ].slice(-KEEP);
    } else if (event.kind === 'deleted') {
      log = log.filter((entry) => entry.message.id !== event.messageId);
    } else if (event.kind === 'spam' && event.spam) {
      const gone = new Set(event.messageIds);
      log = log.filter((entry) => !gone.has(entry.message.id));
    }
  });
}

/** For tests. */
export function resetCockpitChatLog(): void {
  stop?.();
  stop = null;
  log = [];
}
