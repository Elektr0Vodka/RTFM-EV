import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

import { api } from '../api';
import { useT } from '../i18n';
import type { Contact, RoomClockStatus } from '../types';
import { formatDateTime } from '../utils/dateTimeFormat';
import { cn } from '../lib/utils';
import { Button } from './ui/button';

const dismissedKey = (publicKey: string) => `remoteterm-room-clock-dismissed:${publicKey}`;

function readDismissed(publicKey: string): string | null {
  try {
    return localStorage.getItem(dismissedKey(publicKey));
  } catch {
    return null;
  }
}

function writeDismissed(publicKey: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(dismissedKey(publicKey));
    else localStorage.setItem(dismissedKey(publicKey), value);
  } catch {
    // Without storage the dismissal lasts until the room is reopened.
  }
}

// The year is shown because a room that was never set reads years behind.
function formatStamp(timestamp: number): string {
  return formatDateTime(new Date(timestamp * 1000), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface RoomClockNoticeProps {
  contact: Contact;
  /** Change it to read the status again. */
  refreshKey?: number;
  /** The room conversation's resync button. Without it the notice only informs. */
  resync?: { label: string; disabled: boolean; confirming: boolean; onClick: () => void };
  className?: string;
}

/**
 * Warns that a room's clock went back behind its own posts. Reads stored data
 * only; nothing here transmits except the resync button the caller passes in.
 */
export function RoomClockNotice({
  contact,
  refreshKey = 0,
  resync,
  className,
}: RoomClockNoticeProps) {
  const t = useT();
  const publicKey = contact.public_key;
  const [loaded, setLoaded] = useState<{ publicKey: string; status: RoomClockStatus } | null>(null);
  const [dismissed, setDismissed] = useState(() => readDismissed(publicKey));

  useEffect(() => {
    let cancelled = false;
    setDismissed(readDismissed(publicKey));
    api
      .roomClock(publicKey)
      .then((status) => {
        if (cancelled) return;
        setLoaded({ publicKey, status });
        // The condition ended, so a later one is new and shows again.
        if (!status.behind) {
          writeDismissed(publicKey, null);
          setDismissed(null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [publicKey, contact.last_advert, contact.last_seen, refreshKey]);

  const status = loaded?.publicKey === publicKey ? loaded.status : null;
  if (!status?.behind || status.advert_timestamp === null) return null;
  if (status.newest_post_timestamp === null) return null;
  const condition = String(status.newest_post_timestamp);
  if (resync && dismissed === condition) return null;

  return (
    <div
      role="status"
      className={cn('rounded-md border border-warning bg-warning/10 px-3 py-2 text-sm', className)}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0 space-y-2">
          <div>
            <p className="font-semibold">{t('room_clock_notice_title')}</p>
            <p className="text-xs text-muted-foreground">
              {t('room_clock_notice_body', {
                advert: formatStamp(status.advert_timestamp),
                post: formatStamp(status.newest_post_timestamp),
              })}
            </p>
          </div>
          {resync && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={resync.confirming ? 'destructive' : 'outline'}
                size="sm"
                disabled={resync.disabled}
                onClick={resync.onClick}
              >
                {resync.label}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  writeDismissed(publicKey, condition);
                  setDismissed(condition);
                }}
              >
                {t('room_clock_notice_dismiss')}
              </Button>
              <span className="text-xs text-muted-foreground">{t('room_clock_notice_cost')}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
