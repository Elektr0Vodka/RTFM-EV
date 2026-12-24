import { useState } from 'react';

import { api } from '../api';
import { BUDDY_ANCHORS } from '../buddy/buddyAnchors';
import { useT, type TFn } from '../i18n';
import type { Contact } from '../types';
import { formatTime } from '../utils/messageParser';
import { getDirectContactRoute, hasRoutingOverride } from '../utils/pathUtils';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { toast } from './ui/sonner';

function learnedSource(contact: Contact, t: TFn): string | null {
  if (!contact.direct_path_source || !contact.direct_path_updated_at) return null;
  return t(
    contact.direct_path_source === 'reply'
      ? 'contact_route_source_reply'
      : 'contact_route_source_discovery',
    { time: formatTime(contact.direct_path_updated_at) }
  );
}

/** "Keep this route" and "Forget route" for a contact that has a route. */
export function ContactKeepRoute({ contact }: { contact: Contact }) {
  const t = useT();
  const [busy, setBusy] = useState(false);

  const overridden = hasRoutingOverride(contact);
  const hasLearnedRoute = getDirectContactRoute(contact) !== null;
  if (!overridden && !hasLearnedRoute) return null;

  const learned = hasLearnedRoute ? learnedSource(contact, t) : null;
  const source = overridden
    ? contact.route_override_set_at
      ? t('contact_route_source_user_at', { time: formatTime(contact.route_override_set_at) })
      : t('contact_route_source_user')
    : (learned ?? t('contact_route_source_unknown'));

  const run = async (action: () => Promise<Contact>, done?: string) => {
    setBusy(true);
    try {
      await action();
      if (done) toast.success(done);
    } catch (err) {
      toast.error(t('contact_route_action_error'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="mt-3 space-y-2 rounded-md border border-border p-3 text-sm"
      data-buddy-anchor={BUDDY_ANCHORS.keepRoute}
      data-testid="contact-keep-route"
    >
      <label className="flex items-center gap-2 font-medium">
        <Checkbox
          checked={contact.route_keep ?? false}
          disabled={busy || !overridden}
          onCheckedChange={(keep) =>
            void run(() => api.setContactKeepRoute(contact.public_key, keep))
          }
        />
        {t('contact_keep_route_label')}
      </label>
      <div className="space-y-0.5 text-xs text-muted-foreground">
        <p>{t(overridden ? 'contact_keep_route_hint' : 'contact_keep_route_needs_override')}</p>
        {overridden && contact.route_replaced_at != null && (
          <p>{t('contact_route_replaced_at', { time: formatTime(contact.route_replaced_at) })}</p>
        )}
        {overridden && contact.route_written_back_at != null && (
          <p>
            {t('contact_route_written_back_at', {
              time: formatTime(contact.route_written_back_at),
            })}
          </p>
        )}
        <p>{t('contact_route_came_from', { source })}</p>
        {overridden && learned && (
          <p>{t('contact_learned_route_came_from', { source: learned })}</p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={busy}
          onClick={() =>
            void run(
              () => api.forgetContactRoute(contact.public_key),
              t('contact_forget_route_done')
            )
          }
        >
          {t('contact_forget_route')}
        </Button>
        <span className="text-xs text-muted-foreground">{t('contact_forget_route_hint')}</span>
      </div>
    </div>
  );
}
