import { useCallback } from 'react';

import { api } from '../api';
import { toast } from '../components/ui/sonner';
import { useT } from '../i18n';
import type { Message } from '../types';

// "This is spam" / "Not spam" on a chat message. The answer feeds the
// detector (a text block, or a trusted name) and sets the message's flag,
// which comes back to every browser as a `message_spam` event.
export function useSpamFeedback(): (message: Message, spam: boolean) => Promise<void> {
  const t = useT();
  return useCallback(
    async (message: Message, spam: boolean) => {
      const sender = message.sender_name ?? '';
      const prefix = sender ? `${sender}: ` : '';
      const text = message.text.startsWith(prefix)
        ? message.text.slice(prefix.length)
        : message.text;
      try {
        if (spam) {
          await api.spamGuardAction(
            'mark_spam',
            { text, channel: message.conversation_key },
            message.id
          );
        } else {
          await api.spamGuardAction('not_spam', { sender }, message.id);
        }
      } catch (err) {
        toast.error(t('common_action_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [t]
  );
}
