import { useEffect, useMemo, useState } from 'react';
import { Clock } from 'lucide-react';

import { api } from '../api';
import { useMinuteNow } from '../hooks/useMinuteNow';
import { useT } from '../i18n';
import { loadDmOutbox, useDmOutboxItems } from '../stores/dmOutboxStore';
import type { DmOutboxItem } from '../types';
import { outboxStateText, toDateTimeLocalValue } from '../utils/dmOutboxText';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { toast } from './ui/sonner';

type SendLaterMode = DmOutboxItem['mode'];

function nameOf(item: DmOutboxItem): string {
  return item.contact_name || item.contact_key.slice(0, 12);
}

/** One waiting message: its text, what it waits for, Send now and Cancel. */
function OutboxRow({ item, showContact }: { item: DmOutboxItem; showContact: boolean }) {
  const t = useT();
  const nowMs = useMinuteNow();
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      await loadDmOutbox();
    } catch (err) {
      toast.error(t('dm_outbox_action_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <li
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-2"
      data-testid="dm-outbox-row"
    >
      <div className="min-w-0 flex-1 basis-40">
        {showContact && (
          <div className="truncate text-xs text-muted-foreground">{nameOf(item)}</div>
        )}
        <div className="truncate text-sm" title={item.text}>
          {item.text}
        </div>
      </div>
      <span
        className={
          item.state === 'failed' ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'
        }
        title={item.last_error ?? undefined}
      >
        {outboxStateText(item, nowMs, t)}
      </span>
      <div className="flex shrink-0 gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || item.state === 'sending' || item.forced}
          onClick={() => run(() => api.sendDmOutboxNow(item.id))}
        >
          {item.state === 'failed' ? t('dm_outbox_try_again') : t('dm_outbox_send_now')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="text-destructive"
          disabled={busy}
          onClick={() => run(() => api.cancelDmOutbox(item.id))}
        >
          {item.state === 'failed' ? t('dm_outbox_remove') : t('common_cancel')}
        </Button>
      </div>
    </li>
  );
}

/** Every waiting message, for all contacts. */
export function DmOutboxDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const items = useDmOutboxItems();

  useEffect(() => {
    if (open) void loadDmOutbox();
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>{t('dm_outbox_all_title')}</DialogTitle>
          <DialogDescription>{t('dm_outbox_all_desc')}</DialogDescription>
        </DialogHeader>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('dm_outbox_all_empty')}</p>
        ) : (
          <ul className="max-h-[60vh] overflow-y-auto rounded-md border border-border [&>li:first-child]:border-t-0">
            {items.map((item) => (
              <OutboxRow key={item.id} item={item} showContact />
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The waiting messages of one contact, shown above the composer. Nothing when there are none. */
export function DmOutboxStrip({
  contactKey,
  contactName,
}: {
  contactKey: string;
  contactName: string;
}) {
  const t = useT();
  const all = useDmOutboxItems();
  const [allOpen, setAllOpen] = useState(false);
  const key = contactKey.toLowerCase();
  const mine = useMemo(() => all.filter((item) => item.contact_key === key), [all, key]);

  useEffect(() => {
    void loadDmOutbox();
  }, [key]);

  if (mine.length === 0) return null;
  return (
    <section
      className="mx-4 mt-2 rounded-md border border-border bg-card"
      aria-label={t('dm_outbox_title')}
      data-testid="dm-outbox-strip"
    >
      <div className="flex items-center gap-2 px-3 py-2 text-sm">
        <span className="font-semibold">{t('dm_outbox_title')}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {t('dm_outbox_waiting_for', { count: mine.length, n: mine.length, name: contactName })}
        </span>
        {all.length > mine.length && (
          <Button type="button" variant="link" size="inline" onClick={() => setAllOpen(true)}>
            {t('dm_outbox_show_all', { n: all.length })}
          </Button>
        )}
      </div>
      <ul className="max-h-40 overflow-y-auto">
        {mine.map((item) => (
          <OutboxRow key={item.id} item={item} showContact={false} />
        ))}
      </ul>
      {allOpen && <DmOutboxDialog open onClose={() => setAllOpen(false)} />}
    </section>
  );
}

/**
 * "Send later" next to Send: queue the typed message until the contact is heard
 * again or until a set time, and open the whole outbox.
 */
export function SendLaterControl({
  contactName,
  canQueue,
  busy,
  onQueue,
}: {
  contactName: string;
  /** False while there is nothing to queue (empty box, text too long). */
  canQueue: boolean;
  busy: boolean;
  onQueue: (mode: SendLaterMode, sendAt: number | null) => void;
}) {
  const t = useT();
  const total = useDmOutboxItems().length;
  const [open, setOpen] = useState(false);
  const [pickTime, setPickTime] = useState(false);
  const [timeValue, setTimeValue] = useState('');
  const [allOpen, setAllOpen] = useState(false);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) setPickTime(false);
  };

  const sendAt = timeValue ? Math.floor(new Date(timeValue).getTime() / 1000) : NaN;
  const timeOk = Number.isFinite(sendAt) && sendAt * 1000 > Date.now();
  const itemClass =
    'h-auto w-full justify-start whitespace-normal rounded px-3 py-2 text-left text-sm font-normal';

  return (
    <Popover open={open} onOpenChange={handleOpenChange} className="relative shrink-0">
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          aria-label={t('dm_outbox_send_later')}
          title={t('dm_outbox_send_later')}
          className="gap-2 px-3"
        >
          <Clock className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">{t('dm_outbox_send_later')}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={t('dm_outbox_send_later')}
        className="bottom-full right-0 mb-2 w-64 max-w-[calc(100vw-2rem)] p-1"
      >
        {!canQueue && (
          <p className="px-3 py-1.5 text-xs text-muted-foreground">{t('dm_outbox_type_first')}</p>
        )}
        <Button
          type="button"
          variant="ghost"
          className={itemClass}
          disabled={!canQueue}
          onClick={() => {
            handleOpenChange(false);
            onQueue('when_heard', null);
          }}
        >
          {t('dm_outbox_when_heard_choice', { name: contactName })}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={itemClass}
          disabled={!canQueue}
          aria-expanded={pickTime}
          onClick={() => {
            if (!timeValue) {
              // Default: one hour from now, on the minute.
              setTimeValue(toDateTimeLocalValue(new Date(Date.now() + 3_600_000)));
            }
            setPickTime((prev) => !prev);
          }}
        >
          {t('dm_outbox_at_time_choice')}
        </Button>
        {pickTime && canQueue && (
          <div className="flex flex-col gap-2 px-3 pb-2 pt-1">
            <Input
              type="datetime-local"
              aria-label={t('dm_outbox_time_label')}
              value={timeValue}
              min={toDateTimeLocalValue(new Date())}
              onChange={(e) => setTimeValue(e.target.value)}
            />
            {!timeOk && <p className="text-xs text-warning">{t('dm_outbox_time_past')}</p>}
            <Button
              type="button"
              size="sm"
              disabled={!timeOk}
              onClick={() => {
                handleOpenChange(false);
                onQueue('at_time', sendAt);
              }}
            >
              {t('dm_outbox_queue')}
            </Button>
          </div>
        )}
        <Button
          type="button"
          variant="ghost"
          className={`${itemClass} border-t border-border text-muted-foreground`}
          onClick={() => {
            handleOpenChange(false);
            setAllOpen(true);
          }}
        >
          {t('dm_outbox_show_all', { n: total })}
        </Button>
      </PopoverContent>
      {allOpen && <DmOutboxDialog open onClose={() => setAllOpen(false)} />}
    </Popover>
  );
}
