import { useCallback, useState } from 'react';

import { usePush } from '../contexts/PushSubscriptionContext';
import { isConversationSoundMuted, toggleConversationSoundMuted } from '../lib/mentionSoundMute';
import type { Conversation } from '../types';
import { getStateKey } from '../utils/conversationState';
import type { useBrowserNotifications } from './useBrowserNotifications';

type BrowserNotifications = ReturnType<typeof useBrowserNotifications>;

/** Notifications, sound and Web Push of the open chat: their state and toggles. */
export function useConversationAlertToggles(
  activeConversation: Conversation | null,
  isConversationNotificationsEnabled: BrowserNotifications['isConversationNotificationsEnabled'],
  toggleConversationNotifications: BrowserNotifications['toggleConversationNotifications']
) {
  const pushSubscription = usePush();
  const [soundMuteVersion, setSoundMuteVersion] = useState(0);

  const handleToggleNotifications = useCallback(() => {
    if (activeConversation?.type === 'contact' || activeConversation?.type === 'channel') {
      void toggleConversationNotifications(
        activeConversation.type,
        activeConversation.id,
        activeConversation.name
      );
    }
  }, [activeConversation, toggleConversationNotifications]);
  const handleToggleSoundMute = useCallback(() => {
    if (activeConversation?.type === 'contact' || activeConversation?.type === 'channel') {
      toggleConversationSoundMuted(activeConversation.type, activeConversation.id);
      setSoundMuteVersion((v) => v + 1);
    }
  }, [activeConversation]);
  const handleTogglePush = useCallback(async () => {
    if (
      !activeConversation ||
      (activeConversation.type !== 'contact' && activeConversation.type !== 'channel')
    )
      return;
    const key = getStateKey(activeConversation.type, activeConversation.id);
    const pushEnabled = pushSubscription.isConversationPushEnabled(key);

    if (!pushEnabled && !pushSubscription.isSubscribed) {
      const subscriptionId = await pushSubscription.subscribe();
      if (!subscriptionId) {
        return;
      }
    }

    await pushSubscription.toggleConversation(key);
  }, [activeConversation, pushSubscription]);

  return {
    notificationsEnabled:
      activeConversation?.type === 'contact' || activeConversation?.type === 'channel'
        ? isConversationNotificationsEnabled(activeConversation.type, activeConversation.id)
        : false,
    handleToggleNotifications,
    soundMuted:
      (activeConversation?.type === 'contact' || activeConversation?.type === 'channel') &&
      // soundMuteVersion forces recompute after a toggle (localStorage read).
      soundMuteVersion >= 0 &&
      isConversationSoundMuted(activeConversation.type, activeConversation.id),
    handleToggleSoundMute,
    pushSupported: pushSubscription.isSupported,
    pushSubscribed: pushSubscription.isSubscribed,
    pushEnabledForConversation:
      activeConversation?.type === 'contact' || activeConversation?.type === 'channel'
        ? pushSubscription.isConversationPushEnabled(
            getStateKey(activeConversation.type, activeConversation.id)
          )
        : false,
    handleTogglePush,
  };
}
