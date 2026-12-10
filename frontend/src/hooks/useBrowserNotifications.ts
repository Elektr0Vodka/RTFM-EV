import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '../components/ui/sonner';
import type { Message } from '../types';
import { getStateKey } from '../utils/conversationState';
import { radioKey, radioTag } from '../gateway/context';
import { showPageNotification } from '../utils/pageNotification';
import { plainMessageText } from '../utils/chatMarkup';
import { getSavedChatMarkup } from '../utils/chatMarkupPreference';
import { parseSenderFromText } from '../utils/messageParser';
import { useT, type TFn } from '../i18n';

// Message text for a notification: chat markup markers removed (unless the
// user turned chat formatting off), the "Sender: " prefix of a channel message kept.
function notificationBody(message: Message): string {
  if (!getSavedChatMarkup()) return message.text;
  if (message.type !== 'CHAN') return plainMessageText(message.text);
  const { sender, content } = parseSenderFromText(message.text);
  return sender ? `${sender}: ${plainMessageText(content)}` : plainMessageText(message.text);
}

const STORAGE_KEY = 'meshcore_browser_notifications_enabled_by_conversation';
const NOTIFICATION_ICON_PATH = './favicon-256x256.png';

type NotificationPermissionState = NotificationPermission | 'unsupported';
type ConversationNotificationMap = Record<string, boolean>;

interface NotificationEnableToastInfo {
  level: 'success' | 'warning';
  title: string;
  description?: string;
}

interface NotificationEnvironment {
  protocol: string;
  isSecureContext: boolean;
}

function getConversationNotificationKey(type: 'channel' | 'contact', id: string): string {
  return getStateKey(type, id);
}

function readStoredEnabledMap(): ConversationNotificationMap {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(radioKey(STORAGE_KEY));
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed).filter(([key, value]) => typeof key === 'string' && value === true)
    );
  } catch {
    return {};
  }
}

function writeStoredEnabledMap(enabledByConversation: ConversationNotificationMap) {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.setItem(radioKey(STORAGE_KEY), JSON.stringify(enabledByConversation));
}

function getInitialPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

function shouldShowDesktopNotification(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  return document.visibilityState !== 'visible' || !document.hasFocus();
}

function getMessageConversationNotificationKey(message: Message): string | null {
  if (message.type === 'PRIV' && message.conversation_key) {
    return getConversationNotificationKey('contact', message.conversation_key);
  }
  if (message.type === 'CHAN' && message.conversation_key) {
    return getConversationNotificationKey('channel', message.conversation_key);
  }
  return null;
}

function buildNotificationTitle(t: TFn, message: Message): string {
  if (message.type === 'PRIV') {
    return t('notifications_message_title_contact', {
      label: message.sender_name || message.conversation_key.slice(0, 12),
    });
  }

  const roomName = message.channel_name || message.conversation_key.slice(0, 8);
  return t('notifications_message_title_channel', { label: roomName });
}

function buildPreviewNotificationTitle(t: TFn, type: 'channel' | 'contact', label: string): string {
  return type === 'contact'
    ? t('notifications_preview_title_contact', { label })
    : t('notifications_preview_title_channel', { label });
}

function buildMessageNotificationHash(message: Message): string | null {
  if (message.type === 'PRIV' && message.conversation_key) {
    const label = message.sender_name || message.conversation_key.slice(0, 12);
    return `#contact/${encodeURIComponent(message.conversation_key)}/${encodeURIComponent(label)}`;
  }
  if (message.type === 'CHAN' && message.conversation_key) {
    const label = message.channel_name || message.conversation_key.slice(0, 8);
    return `#channel/${encodeURIComponent(message.conversation_key)}/${encodeURIComponent(label)}`;
  }
  return null;
}

export function getNotificationEnableToastInfo(
  t: TFn,
  environment?: Partial<NotificationEnvironment>
): NotificationEnableToastInfo {
  if (typeof window === 'undefined') {
    return { level: 'success', title: t('toast_notifications_enabled_title') };
  }

  const protocol = environment?.protocol ?? window.location.protocol;
  const isSecureContext = environment?.isSecureContext ?? window.isSecureContext;

  if (protocol === 'http:') {
    return {
      level: 'warning',
      title: t('toast_notifications_enabled_warning_title'),
      description: t('toast_notifications_http_desc'),
    };
  }

  // Best-effort heuristic only. Browsers do not expose certificate trust details
  // directly to page JS, so an HTTPS page that is not a secure context is the
  // closest signal we have for an untrusted/self-signed setup.
  if (protocol === 'https:' && !isSecureContext) {
    return {
      level: 'warning',
      title: t('toast_notifications_enabled_warning_title'),
      description: t('toast_notifications_untrusted_desc'),
    };
  }

  return { level: 'success', title: t('toast_notifications_enabled_title') };
}

export function useBrowserNotifications() {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;
  const [permission, setPermission] = useState<NotificationPermissionState>(getInitialPermission);
  const [enabledByConversation, setEnabledByConversation] =
    useState<ConversationNotificationMap>(readStoredEnabledMap);

  useEffect(() => {
    setPermission(getInitialPermission());
  }, []);

  const isConversationNotificationsEnabled = useCallback(
    (type: 'channel' | 'contact', id: string) =>
      permission === 'granted' &&
      enabledByConversation[getConversationNotificationKey(type, id)] === true,
    [enabledByConversation, permission]
  );

  const toggleConversationNotifications = useCallback(
    async (type: 'channel' | 'contact', id: string, label: string) => {
      const conversationKey = getConversationNotificationKey(type, id);
      if (enabledByConversation[conversationKey]) {
        setEnabledByConversation((prev) => {
          const next = { ...prev };
          delete next[conversationKey];
          writeStoredEnabledMap(next);
          return next;
        });
        toast.success(tRef.current('toast_notifications_disabled_title'), {
          description: tRef.current('toast_notifications_disabled_desc', { label }),
        });
        return;
      }

      if (permission === 'unsupported') {
        toast.error(tRef.current('toast_new_node_notifications_unsupported_title'), {
          description: tRef.current('toast_new_node_notifications_unsupported_desc'),
        });
        return;
      }

      if (permission === 'denied') {
        toast.error(tRef.current('toast_new_node_notifications_denied_title'), {
          description: tRef.current('toast_notifications_blocked_desc'),
        });
        return;
      }

      const nextPermission = await window.Notification.requestPermission();
      setPermission(nextPermission);

      if (nextPermission === 'granted') {
        setEnabledByConversation((prev) => {
          const next = {
            ...prev,
            [conversationKey]: true,
          };
          writeStoredEnabledMap(next);
          return next;
        });
        showPageNotification(buildPreviewNotificationTitle(tRef.current, type, label), {
          body: tRef.current('notifications_preview_body'),
          icon: NOTIFICATION_ICON_PATH,
          tag: radioTag(`meshcore-notification-preview-${conversationKey}`),
        });
        const toastInfo = getNotificationEnableToastInfo(tRef.current);
        if (toastInfo.level === 'warning') {
          toast.warning(toastInfo.title, {
            description: toastInfo.description,
          });
        } else {
          toast.success(toastInfo.title, {
            description: tRef.current('toast_notifications_enabled_desc', { label }),
          });
        }
        return;
      }

      toast.error(tRef.current('toast_new_node_notifications_not_enabled_title'), {
        description:
          nextPermission === 'denied'
            ? tRef.current('toast_notifications_denied_desc')
            : tRef.current('toast_new_node_notifications_dismissed_desc'),
      });
    },
    [enabledByConversation, permission]
  );

  const notifyIncomingMessage = useCallback(
    (message: Message) => {
      const conversationKey = getMessageConversationNotificationKey(message);
      if (
        permission !== 'granted' ||
        !conversationKey ||
        enabledByConversation[conversationKey] !== true ||
        !shouldShowDesktopNotification()
      ) {
        return;
      }

      showPageNotification(
        buildNotificationTitle(tRef.current, message),
        {
          body: notificationBody(message),
          icon: NOTIFICATION_ICON_PATH,
          tag: radioTag(`meshcore-message-${message.id}`),
        },
        buildMessageNotificationHash(message)
      );
    },
    [enabledByConversation, permission]
  );

  return {
    notificationsSupported: permission !== 'unsupported',
    notificationsPermission: permission,
    isConversationNotificationsEnabled,
    toggleConversationNotifications,
    notifyIncomingMessage,
  };
}
