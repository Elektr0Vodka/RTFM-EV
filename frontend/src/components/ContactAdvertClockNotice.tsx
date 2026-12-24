import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';

import { api } from '../api';
import { useT } from '../i18n';
import type { Contact } from '../types';
import { formatDateTime } from '../utils/dateTimeFormat';
import { Button } from './ui/button';
import { toast } from './ui/sonner';

// The year is shown because a node whose clock was never set reads years behind.
function formatStamp(timestamp: number): string {
  return formatDateTime(new Date(timestamp * 1000), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Shown while adverts of a contact are left out because they carry an older
 * time than one received before. The button forgets the stored time in the
 * app's database; nothing is sent.
 */
export function ContactAdvertClockNotice({ contact }: { contact: Contact }) {
  const t = useT();
  const [busy, setBusy] = useState(false);

  const count = contact.advert_stale_count ?? 0;
  if (count <= 0 || contact.advert_stale_at == null) return null;

  const reset = async () => {
    setBusy(true);
    try {
      await api.resetContactAdvertClock(contact.public_key);
      toast.success(t('contact_advert_clock_reset_done'));
    } catch (err) {
      toast.error(t('contact_advert_clock_reset_error'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="mx-5 mt-4 space-y-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-sm"
      data-testid="contact-advert-clock-notice"
    >
      <p className="flex items-center gap-2 font-medium text-warning">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        {t('contact_advert_clock_title')}
      </p>
      <p className="text-xs text-muted-foreground">
        {t('contact_advert_clock_desc', {
          stale:
            contact.advert_stale_timestamp != null
              ? formatStamp(contact.advert_stale_timestamp)
              : '?',
          newest: contact.advert_timestamp != null ? formatStamp(contact.advert_timestamp) : '?',
          count,
          when: formatStamp(contact.advert_stale_at),
        })}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={busy}
          onClick={() => void reset()}
        >
          {t('contact_advert_clock_reset')}
        </Button>
        <span className="text-xs text-muted-foreground">
          {t('contact_advert_clock_reset_hint')}
        </span>
      </div>
    </div>
  );
}
