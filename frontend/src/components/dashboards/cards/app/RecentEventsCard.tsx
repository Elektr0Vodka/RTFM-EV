import { useEffect, useId, useState } from 'react';

import { api, isAbortError } from '../../../../api';
import { categoryName, eventSubject, eventWhen } from '../../../../eventMarks/labels';
import { MarkShape, useMarkColour } from '../../../../eventMarks/MarkShape';
import { useT } from '../../../../i18n';
import type { EventMark } from '../../../../types';
import { subscribeEventMarksChanged } from '../../../../utils/eventMarkEvents';
import { useEventCategories } from '../../../charts/useEventMarks';
import { Label } from '../../../ui/label';
import { Select } from '../../../ui/select';
import type { CardRenderProps, CardSettingsProps } from '../../cardTypes';
import { CardEmpty, CardError, CardLoading } from './CardState';

const COUNTS = [5, 10, 20];

export interface RecentEventsConfig {
  count: number;
}

export function parseRecentEventsConfig(v: unknown): RecentEventsConfig {
  const count = (v as { count?: unknown } | null)?.count;
  return { count: COUNTS.includes(count as number) ? (count as number) : COUNTS[0] };
}

/** The latest entries of the Event log. Read-only. */
export function RecentEventsCard({ card }: CardRenderProps<RecentEventsConfig>) {
  const t = useT();
  const { count } = parseRecentEventsConfig(card.config);
  const categories = useEventCategories();
  const markColour = useMarkColour();
  const [events, setEvents] = useState<EventMark[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const read = () =>
      api.getEventMarks({ includeHidden: false, limit: count }, controller.signal).then(
        (page) => {
          setEvents(page.items);
          setFailed(false);
        },
        (err) => {
          if (!isAbortError(err)) setFailed(true);
        }
      );
    void read();
    const stop = subscribeEventMarksChanged(() => void read());
    return () => {
      stop();
      controller.abort();
    };
  }, [count]);

  if (!events) return failed ? <CardError /> : <CardLoading />;
  if (events.length === 0) return <CardEmpty text={t('dashboards_app_events_none')} />;
  const byId = new Map(categories?.map((c) => [c.id, c]));
  return (
    <div className="space-y-1.5 text-sm">
      <ul className="space-y-1.5">
        {events.map((event) => {
          const category = byId.get(event.category_id);
          return (
            <li key={event.id} className="flex items-start gap-2">
              <MarkShape
                shape={category?.shape ?? 'flag'}
                colour={category ? markColour(category) : 'var(--cat-slate)'}
                className="mt-1"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{event.title}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[
                    category && categoryName(category, t),
                    eventWhen(event, t),
                    event.subject_type !== 'install' && eventSubject(event, t),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <a href="#event-log" className="block text-xs text-muted-foreground underline">
        {t('event_marks_open_log')}
      </a>
    </div>
  );
}

export function RecentEventsSettings({ config, onChange }: CardSettingsProps<RecentEventsConfig>) {
  const t = useT();
  const id = useId();
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{t('dashboards_app_events_count')}</Label>
      <Select
        id={id}
        fieldSize="sm"
        value={parseRecentEventsConfig(config).count}
        onChange={(e) => onChange({ count: Number(e.target.value) })}
      >
        {COUNTS.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </Select>
    </div>
  );
}
