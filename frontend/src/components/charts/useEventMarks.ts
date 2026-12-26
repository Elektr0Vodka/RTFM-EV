import { useEffect, useMemo, useSyncExternalStore } from 'react';

import {
  ensureCategories,
  ensureEventsFrom,
  getCategories,
  getEvents,
  subscribeEventStore,
} from '../../eventMarks/store';
import { eventFitsSubject, subjectId, type MarkSubject } from '../../eventMarks/subject';
import type { EventCategory, EventMark } from '../../types';

export interface EventMarksRequest {
  /** Unix seconds. */
  from: number;
  to: number;
  subject: MarkSubject;
  /** Only these categories; all of them without it. */
  categories?: ReadonlySet<number>;
}

const NONE: EventMark[] = [];

/**
 * The events that belong on a graph of `subject` between `from` and `to`, by
 * start time. Null: nothing is wanted and nothing is asked. All graphs of the
 * page share one request (eventMarks/store).
 */
export function useEventMarks(request: EventMarksRequest | null): EventMark[] {
  const events = useSyncExternalStore(subscribeEventStore, getEvents);
  const from = request?.from ?? null;
  const to = request?.to ?? null;
  const categories = request?.categories;
  const subject = request?.subject;
  const id = subject ? subjectId(subject) : '';
  useEffect(() => {
    if (from !== null) ensureEventsFrom(from);
  }, [from]);
  return useMemo(() => {
    if (!subject || from === null || to === null || events.length === 0) return NONE;
    const found = events.filter(
      (e) =>
        e.starts_at <= to &&
        (e.ongoing || (e.ends_at ?? e.starts_at) >= from) &&
        (!categories || categories.has(e.category_id)) &&
        eventFitsSubject(e, subject)
    );
    return found.length > 0 ? found : NONE;
    // `id` stands for the subject, which callers build anew on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, from, to, categories, id]);
}

/** Every category with its number of events; null until read. */
export function useEventCategories(wanted = true): EventCategory[] | null {
  const categories = useSyncExternalStore(subscribeEventStore, getCategories);
  useEffect(() => {
    if (wanted) ensureCategories();
  }, [wanted, categories]);
  return categories;
}
