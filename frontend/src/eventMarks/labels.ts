import type { TFn } from '../i18n';
import type { EventCategory, EventMark } from '../types';
import { formatDateTime } from '../utils/dateTimeFormat';

/** Name of a category: a built-in one in the user's language. */
export function categoryName(category: EventCategory, t: TFn): string {
  return category.builtin ? t(`event_category_${category.builtin}`) : category.name;
}

const formatWhen = (seconds: number): string =>
  formatDateTime(seconds * 1000, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** "25 Dec 2026, 10:00", or both ends of a period. */
export function eventWhen(event: Pick<EventMark, 'starts_at' | 'ends_at'>, t: TFn): string {
  return event.ends_at === null
    ? formatWhen(event.starts_at)
    : t('event_period', { start: formatWhen(event.starts_at), end: formatWhen(event.ends_at) });
}

/** What the event is about: "Whole install", or the name (else the start of the key). */
export function eventSubject(event: EventMark, t: TFn): string {
  if (event.subject_type === 'install') return t('event_subject_install');
  return event.subject_name || (event.subject_key ?? '').slice(0, 12);
}
