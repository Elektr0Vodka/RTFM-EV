import type { TFn } from '../i18n';
import type { DmOutboxItem } from '../types';
import { formatDateTime, formatShortDateTime } from './dateTimeFormat';

/** "18:30" for a moment today, "Dec 9, 18:30" for another day. */
export function outboxTime(unixSeconds: number, nowMs: number): string {
  const at = new Date(unixSeconds * 1000);
  const now = new Date(nowMs);
  const sameDay =
    at.getFullYear() === now.getFullYear() &&
    at.getMonth() === now.getMonth() &&
    at.getDate() === now.getDate();
  return sameDay
    ? formatDateTime(at.getTime(), { hour: '2-digit', minute: '2-digit' })
    : formatShortDateTime(unixSeconds);
}

function waitText(seconds: number, t: TFn): string {
  if (seconds < 60) return t('dm_outbox_wait_under_minute');
  return t('dm_outbox_wait_minutes', { n: Math.ceil(seconds / 60) });
}

/** What an outbox message is waiting for: "at 18:30 · try 2 of 5, next in 4 min". */
export function outboxStateText(item: DmOutboxItem, nowMs: number, t: TFn): string {
  const max = item.max_attempts;
  if (item.state === 'sending') {
    return t('dm_outbox_state_sending', { n: item.attempt_count, max });
  }
  if (item.state === 'failed') {
    return t('dm_outbox_state_failed', { count: item.attempt_count, n: item.attempt_count });
  }
  if (item.forced) return t('dm_outbox_state_now');

  const base =
    item.mode === 'at_time' && item.send_at !== null
      ? t('dm_outbox_state_at', { time: outboxTime(item.send_at, nowMs) })
      : t('dm_outbox_state_when_heard');
  if (item.attempt_count === 0) return base;

  const n = item.attempt_count + 1;
  const waitSeconds =
    item.next_attempt_at !== null ? item.next_attempt_at - Math.floor(nowMs / 1000) : 0;
  let retry: string;
  if (waitSeconds <= 0) {
    retry = t('dm_outbox_state_retry', { n, max });
  } else if (item.mode === 'when_heard') {
    retry = t('dm_outbox_state_retry_earliest', { n, max, wait: waitText(waitSeconds, t) });
  } else {
    retry = t('dm_outbox_state_retry_in', { n, max, wait: waitText(waitSeconds, t) });
  }
  return `${base} · ${retry}`;
}

/** Value for a `datetime-local` input, in the browser's own time zone. */
export function toDateTimeLocalValue(date: Date): string {
  const pad = (v: number) => String(v).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}
