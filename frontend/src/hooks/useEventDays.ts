import { useEffect, useState } from 'react';

import { api, isAbortError, type EventQuery } from '../api';
import type { EventDay } from '../types';
import { subscribeEventMarksChanged } from '../utils/eventMarkEvents';

/**
 * The days of the events a filter leaves, for the Event log's jump rail. `query`
 * is that filter as JSON, or null while there is no rail. Null until the days of
 * this filter are there, and when they cannot be read. Read again when an event
 * changes.
 */
export function useEventDays(query: string | null): EventDay[] | null {
  const [state, setState] = useState<{ query: string; days: EventDay[] } | null>(null);
  useEffect(() => {
    if (query === null) return;
    let controller = new AbortController();
    const read = () => {
      controller.abort();
      controller = new AbortController();
      const { signal } = controller;
      api
        .getEventDays(JSON.parse(query) as EventQuery, signal)
        .then((response) => {
          if (!signal.aborted) setState({ query, days: response.days });
        })
        .catch((err) => {
          if (isAbortError(err)) return;
          console.debug('Event days failed:', err);
          setState(null);
        });
    };
    read();
    const stop = subscribeEventMarksChanged(read);
    return () => {
      stop();
      controller.abort();
    };
  }, [query]);
  return state && state.query === query ? state.days : null;
}
