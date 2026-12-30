import type { TFn } from '../i18n';
import type { EventCategory, EventMark } from '../types';
import { formatDateTime } from '../utils/dateTimeFormat';

/** Name of a category: a built-in one in the user's language. */
export function categoryName(category: EventCategory, t: TFn): string {
  return category.builtin ? t(`event_category_${category.builtin}`) : category.name;
}

export const momentText = (seconds: number): string =>
  formatDateTime(seconds * 1000, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** "25 Dec 2026, 10:00", both ends of a period, or "since" for one still going on. */
export function eventWhen(
  event: Pick<EventMark, 'starts_at' | 'ends_at' | 'ongoing'>,
  t: TFn
): string {
  if (event.ongoing) return t('event_ongoing', { start: momentText(event.starts_at) });
  return event.ends_at === null
    ? momentText(event.starts_at)
    : t('event_period', { start: momentText(event.starts_at), end: momentText(event.ends_at) });
}

/** What the event is about: "Whole install", or the name (else the start of the key). */
export function eventSubject(
  event: Pick<EventMark, 'subject_type' | 'subject_key' | 'subject_name'>,
  t: TFn
): string {
  if (event.subject_type === 'install') return t('event_subject_install');
  // The only region there is: the one the spam site importer writes.
  if (event.subject_type === 'region' && event.subject_key === 'nl') {
    return t('event_subject_spam_site');
  }
  return event.subject_name || (event.subject_key ?? '').slice(0, 12);
}
