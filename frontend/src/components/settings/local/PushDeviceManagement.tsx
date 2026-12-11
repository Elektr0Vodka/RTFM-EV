import { useEffect } from 'react';
import { X } from 'lucide-react';
import { toast } from '../../ui/sonner';
import { useT } from '../../../i18n';
import { usePush } from '../../../contexts/PushSubscriptionContext';
import type { Channel, Contact } from '../../../types';
import { getContactDisplayName } from '../../../utils/pubkey';
import { formatDateTime } from '../../../utils/dateTimeFormat';
import { Button } from '../../ui/button';

function resolveConversationName(
  stateKey: string,
  contacts: Contact[],
  channels: Channel[]
): string {
  if (stateKey.startsWith('contact-')) {
    const pubkey = stateKey.slice('contact-'.length);
    const contact = contacts.find((c) => c.public_key === pubkey);
    return contact ? getContactDisplayName(contact.name, contact.public_key) : pubkey.slice(0, 12);
  }
  if (stateKey.startsWith('channel-')) {
    const key = stateKey.slice('channel-'.length);
    const channel = channels.find((c) => c.key === key);
    if (channel?.name) return channel.name.startsWith('#') ? channel.name : `#${channel.name}`;
    return `#${key.slice(0, 12)}`;
  }
  return stateKey;
}

export function PushDeviceManagement({
  contacts = [],
  channels = [],
}: {
  contacts?: Contact[];
  channels?: Channel[];
}) {
  const t = useT();
  const {
    isSupported,
    allSubscriptions,
    pushConversations,
    loading,
    subscribe,
    currentSubscriptionId,
    toggleConversation,
    deleteSubscription,
    testPush,
    refreshSubscriptions,
  } = usePush();

  useEffect(() => {
    refreshSubscriptions();
  }, [refreshSubscriptions]);

  if (!isSupported) {
    return (
      <div className="space-y-3">
        <h3 className="text-base font-semibold tracking-tight">{t('settings_push_heading')}</h3>
        <p className="text-compact text-muted-foreground">
          {window.isSecureContext
            ? t('settings_push_not_supported')
            : t('settings_push_requires_https')}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="text-base font-semibold tracking-tight">{t('settings_push_heading')}</h3>
        <p className="text-compact text-muted-foreground">{t('settings_push_description_1')}</p>
        <p className="text-compact text-muted-foreground">{t('settings_push_description_2')}</p>
      </div>

      {!currentSubscriptionId && (
        <Button variant="outline" size="sm" onClick={() => void subscribe()} disabled={loading}>
          {loading ? t('settings_push_subscribing') : t('settings_push_subscribe_browser')}
        </Button>
      )}

      {pushConversations.length > 0 && (
        <div className="space-y-2">
          <span className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
            {t('settings_push_enabled_conversations')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {pushConversations.map((key) => (
              <span
                key={key}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-sm"
              >
                {resolveConversationName(key, contacts, channels)}
                <Button
                  variant="ghost"
                  size="icon-xs"
                  type="button"
                  onClick={() => void toggleConversation(key)}
                  className="rounded-full"
                  title={t('settings_push_remove_title')}
                  aria-label={t('settings_push_remove_aria', {
                    name: resolveConversationName(key, contacts, channels),
                  })}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </span>
            ))}
          </div>
        </div>
      )}

      {allSubscriptions.length > 0 && (
        <div className="space-y-2">
          <span className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
            {t('settings_push_registered_devices')}
          </span>
          <div className="mt-2 space-y-2">
            {allSubscriptions.map((sub) => (
              <div
                key={sub.id}
                className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 overflow-hidden">
                    <span className="truncate text-sm font-medium">
                      {sub.label || t('settings_push_unknown_device')}
                    </span>
                    {sub.id === currentSubscriptionId && (
                      <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-micro font-medium text-primary">
                        {t('settings_push_current_device')}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {sub.last_success_at
                      ? t('settings_push_last_push', {
                          date: formatDateTime(new Date(sub.last_success_at * 1000), {
                            year: 'numeric',
                            month: 'numeric',
                            day: 'numeric',
                          }),
                        })
                      : t('settings_push_never_pushed')}
                    {sub.failure_count > 0 &&
                      ` · ${t('settings_push_failure_count', { count: sub.failure_count })}`}
                  </span>
                </div>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-sm"
                    onClick={() => void testPush(sub.id)}
                  >
                    {t('settings_push_test')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-sm text-destructive hover:text-destructive"
                    onClick={() => {
                      void deleteSubscription(sub.id).then(() =>
                        toast.success(t('toast_device_removed'))
                      );
                    }}
                  >
                    {t('settings_push_unsubscribe_device')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
