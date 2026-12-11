import { useEffect, type RefObject } from 'react';

import type { MessageInputHandle } from '../components/MessageInput';
import { CONTACT_TYPE_REPEATER, type Contact, type Conversation } from '../types';
import { shouldAutoFocusInput } from '../utils/autoFocusInput';

/** Auto-focus the message input on conversation change (desktop only by default). */
export function useAutoFocusMessageInput(
  activeConversation: Conversation | null,
  contacts: Contact[],
  messageInputRef: RefObject<MessageInputHandle | null>
): void {
  useEffect(() => {
    if (!activeConversation) return;
    if (activeConversation.type !== 'channel' && activeConversation.type !== 'contact') return;
    // Repeaters show a login form, not a message input
    if (activeConversation.type === 'contact') {
      const contact = contacts.find((c) => c.public_key === activeConversation.id);
      if (contact?.type === CONTACT_TYPE_REPEATER) return;
    }
    if (!shouldAutoFocusInput()) return;
    // Defer to let the input mount/render first
    const raf = requestAnimationFrame(() => messageInputRef.current?.focus?.());
    return () => cancelAnimationFrame(raf);
  }, [activeConversation?.id]); // eslint-disable-line react-hooks/exhaustive-deps
}
