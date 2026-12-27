import { useEffect, useId, useMemo, useState } from 'react';

import { api, isAbortError } from '../../api';
import {
  impactDifference,
  impactLabel,
  impactLength,
  impactValue,
} from '../../eventMarks/impactLabels';
import { eventSubject, eventWhen } from '../../eventMarks/labels';
import { contactSubject, INSTALL, type MarkSubject } from '../../eventMarks/subject';
import { useSeriesColor } from '../../hooks/useCvdColors';
import { useT } from '../../i18n';
import type { EventImpact, EventMark, ImpactMetric, ImpactResult, ImpactSide } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { CAT } from '../charts/chartTheme';
import { SnmpSeriesChart, type SnmpChartSeries } from '../snmp/SnmpSeriesChart';
import { Checkbox } from '../ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Loading } from '../ui/loading';
import { Select } from '../ui/select';

const WINDOWS = [1, 3, 7];
const SIDES = ['before', 'during', 'after'] as const;
type SideName = (typeof SIDES)[number];
const SIDE_COLOURS: Record<SideName, string> = {
  before: CAT.sky,
  during: CAT.amber,
  after: CAT.emerald,
};

const when = (seconds: number): string =>
  formatDateTime(seconds * 1000, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

function subjectOf(event: EventMark): MarkSubject {
  const key = event.subject_key;
  if (key && event.subject_type === 'contact') return contactSubject(key);
  if (key && (event.subject_type === 'channel' || event.subject_type === 'radio')) {
    return { type: event.subject_type, keys: [key] };
  }
  return INSTALL;
}

/** Times where an hourly line must not be drawn through: the hours without a point. */
function gaps(series: SnmpChartSeries[]): number[] {
  return series.flatMap(({ points }) =>
    points.slice(1).flatMap((point, i) => {
      const before = points[i].time;
      return point.time - before > 5400 ? [Math.round((before + point.time) / 2)] : [];
    })
  );
}

function SideCard({
  name,
  side,
  metric,
  colour,
}: {
  name: SideName;
  side: ImpactSide | null;
  metric: ImpactMetric;
  colour: string;
}) {
  const t = useT();
  return (
    <div className="min-w-0 rounded-md border border-border p-2" data-testid={`impact-${name}`}>
      <p className="flex items-center gap-1.5 text-xs font-medium">
        <span
          aria-hidden
          className="h-2.5 w-2.5 shrink-0 rounded-sm"
          style={{ backgroundColor: colour }}
        />
        {t(`event_impact_${name}`)}
      </p>
      {!side ? (
        <p className="mt-1 text-xs text-muted-foreground">{t('event_impact_no_data')}</p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            {t('event_period', { start: when(side.start), end: when(side.end) })}
          </p>
          <p className="text-xs text-muted-foreground">
            {t('event_impact_length', { length: impactLength(side.end - side.start, t) })}
          </p>
          <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-sm">
            <dt className="text-muted-foreground">{t('event_impact_median')}</dt>
            <dd className="font-medium">
              {side.median === null ? t('event_impact_no_data') : impactValue(metric, side.median)}
            </dd>
            <dt className="text-muted-foreground">{t('event_impact_middle')}</dt>
            <dd>
              {side.q1 === null || side.q3 === null
                ? t('event_impact_no_data')
                : t('event_impact_range', {
                    low: impactValue(metric, side.q1),
                    high: impactValue(metric, side.q3),
                  })}
            </dd>
            <dt className="text-muted-foreground">{t(`event_impact_points_${metric.kind}`)}</dt>
            <dd>{side.count}</dd>
          </dl>
        </>
      )}
    </div>
  );
}

function MetricResult({
  metric,
  result,
  event,
}: {
  metric: ImpactMetric;
  result: ImpactResult;
  event: EventMark;
}) {
  const t = useT();
  const seriesColor = useSeriesColor();
  const colour = (name: SideName) => seriesColor(SIDES.indexOf(name), SIDE_COLOURS[name]);
  const label = impactLabel(metric, t);
  const series = SIDES.flatMap((name): SnmpChartSeries[] => {
    const side = result[name];
    if (!side?.points.length) return [];
    return [
      {
        key: name,
        label: t(`event_impact_${name}`),
        color: colour(name),
        points: side.points.map(([time, value]) => ({ time, value })),
      },
    ];
  });
  const sides = [result.before, result.during, result.after].filter((s) => s !== null);
  const marks = useMemo(() => ({ graph: 'event-impact', subject: subjectOf(event) }), [event]);
  const shown = SIDES.filter((name) => name !== 'during' || result.during !== null);
  const { before, after, difference, reason } = result;
  const length = before && after && reason !== 'no_window' ? before.end - before.start : null;

  return (
    <section
      className="space-y-2 border-t border-border pt-3"
      aria-label={label}
      data-testid="impact-result"
    >
      <h3 className="text-sm font-semibold">{label}</h3>
      {difference === null ? (
        <p className="text-sm" data-testid="impact-no-difference">
          {t(`event_impact_${reason ?? 'no_window'}`, { count: result.min_points })}
        </p>
      ) : (
        <p className="text-sm" data-testid="impact-difference">
          {t('event_impact_difference')}:{' '}
          <span className="font-semibold">{impactDifference(metric, difference, t)}</span>
        </p>
      )}
      <div className={`grid gap-2 ${shown.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        {shown.map((name) => (
          <SideCard
            key={name}
            name={name}
            side={result[name]}
            metric={metric}
            colour={colour(name)}
          />
        ))}
      </div>
      <ul className="space-y-0.5 text-xs text-muted-foreground">
        {result.cut.map((cut) => (
          <li key={cut}>{t(`event_impact_cut_${cut}`)}</li>
        ))}
        {length !== null && length < 86400 && <li>{t('event_impact_part_day')}</li>}
        <li>{t(`event_impact_how_${metric.kind}`)}</li>
      </ul>
      {series.length > 0 && (
        <SnmpSeriesChart
          series={series}
          marks={marks}
          format={(value) => impactValue(metric, value)}
          ariaLabel={t('event_impact_graph', { name: label })}
          full={[sides[0].start, sides[sides.length - 1].end]}
          // A break at the event keeps a lone point visible. Half a second early:
          // a reading of the event's own second belongs to the line after it.
          breaks={[...(metric.kind === 'hour' ? gaps(series) : []), event.starts_at - 0.5]}
          shaded={result.during ? [[result.during.start, result.during.end] as const] : undefined}
          height={140}
        />
      )}
    </section>
  );
}

/**
 * The stored values before and after one event, side by side. Reads only, and
 * only what the user ticks; it reports a difference, never a cause.
 */
export function ImpactDialog({ event, onClose }: { event: EventMark; onClose: () => void }) {
  const t = useT();
  const id = useId();
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const [days, setDays] = useState(3);
  const [picked, setPicked] = useState<string[]>([]);
  const [data, setData] = useState<EventImpact | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api.getEventImpact(event.id, days, picked, controller.signal).then(
      (answer) => {
        if (controller.signal.aborted) return;
        setData(answer);
        setError(null);
        setLoading(false);
      },
      (err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      }
    );
    return () => controller.abort();
  }, [event.id, days, picked]);

  // An answer for another window is not shown under this one.
  const shown = data && data.days === days ? data : null;
  const results = shown
    ? shown.metrics.flatMap((metric) => {
        const result = shown.results.find(
          (r) => r.metric === metric.id && picked.includes(metric.id)
        );
        return result ? [{ metric, result }] : [];
      })
    : [];
  const more = shown ? shown.other_total - shown.other_events.length : 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        size="2xl"
        data-testid="impact-dialog"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (opener?.isConnected) opener.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('event_impact_title')}</DialogTitle>
          <DialogDescription className="break-words text-xs">
            {event.title} · {eventSubject(event, t)} · {eventWhen(event, t)}
          </DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-3">
          <p className="text-sm">{t('event_impact_caveat')}</p>
          <div className="space-y-1">
            <label htmlFor={`${id}-window`} className="block text-xs text-muted-foreground">
              {t('event_impact_window')}
            </label>
            <Select
              id={`${id}-window`}
              fieldSize="sm"
              className="w-40"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              {WINDOWS.map((window) => (
                <option key={window} value={window}>
                  {t(`event_impact_window_${window}`)}
                </option>
              ))}
            </Select>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {shown && shown.metrics.length === 0 && (
            <p className="text-sm text-muted-foreground">{t('event_impact_none_stored')}</p>
          )}
          {shown && shown.metrics.length > 0 && (
            <fieldset className="space-y-1">
              <legend className="text-xs text-muted-foreground">{t('event_impact_metrics')}</legend>
              <div className="grid gap-x-3 sm:grid-cols-2">
                {shown.metrics.map((metric) => (
                  <label
                    key={metric.id}
                    className="flex min-h-8 cursor-pointer items-center gap-2 text-sm"
                  >
                    <Checkbox
                      checked={picked.includes(metric.id)}
                      onCheckedChange={(checked) =>
                        setPicked((list) =>
                          checked
                            ? [...list, metric.id]
                            : list.filter((other) => other !== metric.id)
                        )
                      }
                    />
                    <span className="min-w-0 break-words">{impactLabel(metric, t)}</span>
                  </label>
                ))}
              </div>
              {picked.length === 0 && (
                <p className="text-xs text-muted-foreground">{t('event_impact_pick')}</p>
              )}
            </fieldset>
          )}
          {shown?.radios_differ && <p className="text-sm">{t('event_impact_radios')}</p>}
          {loading && <Loading />}
          {results.map(({ metric, result }) => (
            <MetricResult key={metric.id} metric={metric} result={result} event={shown!.event} />
          ))}
          {shown && (
            <section className="space-y-1 border-t border-border pt-3" data-testid="impact-others">
              <h3 className="text-sm font-semibold">{t('event_impact_others')}</h3>
              {shown.other_events.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('event_impact_others_none')}</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {shown.other_events.map((other) => (
                    <li key={other.id} className="break-words">
                      <span className="font-medium">{other.title}</span>
                      <span className="text-muted-foreground">
                        {' '}
                        · {eventSubject(other, t)} · {eventWhen(other, t)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {more > 0 && (
                <p className="text-xs text-muted-foreground">
                  {t('event_impact_others_more', { count: more })}
                </p>
              )}
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
