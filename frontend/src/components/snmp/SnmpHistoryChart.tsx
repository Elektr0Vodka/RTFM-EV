import { useEffect, useMemo, useState } from 'react';
import { api, isAbortError } from '../../api';
import { useT } from '../../i18n';
import type { SnmpHistoryEntry } from '../../types';
import { CHART } from '../charts/chartTheme';
import { SnmpSeriesChart } from './SnmpSeriesChart';
import {
  SNMP_FIELDS,
  formatSnmpValue,
  snmpLabelKey,
  snmpValueServed,
  type SnmpField,
} from './snmpFields';
import { dryRunStretches, toChartPoints } from './snmpSeries';
import { Select } from '../ui/select';
import { contactSubject } from '../../eventMarks/subject';

export { toChartPoints, type SnmpChartPoint } from './snmpSeries';

const CHART_COLOR = CHART.sky;

const RANGES: { hours: number; labelKey: string }[] = [
  { hours: 24, labelKey: 'snmp_range_24h' },
  { hours: 24 * 7, labelKey: 'snmp_range_7d' },
  { hours: 24 * 30, labelKey: 'snmp_range_30d' },
];

// Text, reset reason codes and error-flag bitmasks are not charted.
const CHART_FIELDS: SnmpField[] = SNMP_FIELDS.filter(
  (field) =>
    field.format !== 'text' && field.format !== 'reset_reason' && field.format !== 'error_flags'
);

/** A field added after the first release is offered once the history has it. */
function inHistory(field: SnmpField, history: SnmpHistoryEntry[] | null): boolean {
  return !field.optional || (history ?? []).some((entry) => snmpValueServed(field, entry.values));
}
const DEFAULT_METRIC = 'free_heap';

/**
 * Stored SNMP polls of one contact as a chart: pick a value and a range.
 * `version` changes after a poll, which reloads the history.
 */
export function SnmpHistoryChart({ publicKey, version }: { publicKey: string; version: number }) {
  const t = useT();
  const [hours, setHours] = useState(RANGES[0].hours);
  const [metric, setMetric] = useState(DEFAULT_METRIC);
  const [history, setHistory] = useState<SnmpHistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .snmpHistory(publicKey, hours, controller.signal)
      .then((rows) => {
        setHistory(rows);
        setError(null);
      })
      .catch((err) => {
        if (isAbortError(err)) return;
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => controller.abort();
  }, [publicKey, hours, version]);

  const options = useMemo(
    () => CHART_FIELDS.filter((f) => f.key === metric || inHistory(f, history)),
    [history, metric]
  );
  const field = options.find((f) => f.key === metric) ?? CHART_FIELDS[0];
  // As in the newest poll: in a dry run the filter only counts.
  const latest = history?.[history.length - 1]?.values ?? {};
  const label = t(snmpLabelKey(field, latest));
  const series = useMemo(
    () => [
      {
        key: field.key,
        label,
        color: CHART_COLOR,
        points: toChartPoints(history ?? [], field.key, field.sentinel),
      },
    ],
    [history, field.key, field.sentinel, label]
  );
  const pointCount = series[0].points.length;
  const dryRun = useMemo(
    () => (field.group === 'filter' ? dryRunStretches(history ?? []) : null),
    [history, field.group]
  );

  return (
    <div className="space-y-1" data-testid="snmp-history">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
          {t('snmp_history')}
        </span>
        <Select
          fieldSize="xs"
          aria-label={t('snmp_history_value')}
          value={field.key}
          onChange={(e) => setMetric(e.target.value)}
          className="h-7 w-auto"
        >
          {options.map((f) => (
            <option key={f.key} value={f.key}>
              {t(snmpLabelKey(f, latest))}
            </option>
          ))}
        </Select>
        <Select
          fieldSize="xs"
          aria-label={t('snmp_history_range')}
          value={hours}
          onChange={(e) => setHours(Number(e.target.value))}
          className="h-7 w-auto"
        >
          {RANGES.map((range) => (
            <option key={range.hours} value={range.hours}>
              {t(range.labelKey)}
            </option>
          ))}
        </Select>
      </div>

      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
      {history !== null && pointCount < 2 && !error && (
        <p className="text-tiny text-muted-foreground" data-testid="snmp-history-empty">
          {t('snmp_history_empty')}
        </p>
      )}
      {pointCount >= 2 && (
        <SnmpSeriesChart
          series={series}
          marks={{ graph: 'snmp', subject: contactSubject(publicKey) }}
          format={(value) => formatSnmpValue(field, { [field.key]: value }, t)}
          ariaLabel={t('snmp_history_chart_label', { value: label })}
          shaded={dryRun?.shaded}
          breaks={dryRun?.breaks}
        />
      )}
      {pointCount >= 2 && !!dryRun?.shaded.length && (
        <p className="text-tiny text-muted-foreground">{t('filter_dry_stretch')}</p>
      )}
    </div>
  );
}
