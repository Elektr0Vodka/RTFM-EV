/**
 * What the packet filter of an observer dropped, as it reported over MQTT. The same
 * repeater can be polled over SNMP too: that shows on its SNMP page, and the two are
 * never put together.
 */
import { useCallback, useMemo } from 'react';

import { api } from '../../api';
import { useLocale, useT } from '../../i18n';
import type { LanFilter, LanFilterSample, LanFilterTotals, LanObserver } from '../../types';
import { dropRates, filterDrops } from '../../utils/lanObserverStats';
import { formatNumber } from '../../utils/localeFormat';
import { FilterRules } from '../filterRules/FilterRules';
import { formatDuration } from '../repeater/repeaterPaneShared';
import { StatTile } from '../ui/stat-tile';
import { ago } from './LanObserverTitle';
import { LanTimeChart } from './LanTimeChart';
import { useRefreshed } from './useRefreshed';

/** The words of the SNMP page where it has the same counter. */
const DROP_LABELS: Record<Exclude<keyof LanFilterTotals, 'allow'>, string> = {
  hops: 'snmp_field_filter_hop_limit_drops',
  rate: 'snmp_field_filter_rate_limit_drops',
  channel: 'snmp_field_filter_channel_drops',
  hash: 'snmp_field_filter_path_hash_drops',
  malformed: 'snmp_field_filter_malformed_drops',
  advert: 'snmp_field_filter_advert_drops',
  path: 'snmp_field_filter_path_prefix_drops',
  sender: 'snmp_field_filter_sender_drops',
  text: 'snmp_field_filter_text_drops',
  age: 'snmp_field_filter_age_drops',
  snr: 'lan_obs_drops_snr',
  loop: 'lan_obs_drops_loop',
  whitelist: 'lan_obs_drops_whitelist',
  unscoped: 'lan_obs_drops_unscoped',
  multipart: 'lan_obs_drops_multipart',
  advert_time: 'lan_obs_drops_advert_time',
  flow: 'lan_obs_drops_flow',
  key: 'lan_obs_drops_key',
  sweep: 'lan_obs_drops_sweep',
  dead: 'lan_obs_drops_dead',
  forged: 'snmp_field_filter_forged_drops',
  air_gate: 'snmp_field_filter_air_gate_drops',
};
const RULES = Object.keys(DROP_LABELS) as (keyof typeof DROP_LABELS)[];

const CHARTS = [
  { key: 'dropped', title: 'lan_obs_filter_rate_all', color: 'var(--cat-sky)' },
  { key: 'forged', title: 'lan_obs_filter_rate_forged', color: 'var(--cat-violet)' },
  { key: 'air_gate', title: 'lan_obs_filter_rate_air_gate', color: 'var(--cat-amber)' },
] as const;

export function LanFilterStats({
  observer,
  hours,
  nowSec,
}: {
  observer: LanObserver;
  hours: number;
  nowSec: number;
}) {
  const t = useT();
  const { locale } = useLocale();
  const report = observer.filter;
  if (!report) {
    return <p className="text-xs text-muted-foreground">{t('lan_obs_filter_none')}</p>;
  }
  const { data } = report;
  const dropped = filterDrops(data.totals);
  const unknown = t('snmp_filter_rules_unknown');
  const { limit, no_limit: noLimit } = data.air_gate;
  return (
    <div className="space-y-3">
      <div data-slot="stat-strip" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <StatTile
          label={t('lan_obs_filter_state')}
          value={data.enabled === null ? unknown : t(data.enabled ? 'lan_obs_on' : 'lan_obs_off')}
          sub={data.dryrun ? t('lan_obs_filter_dry_run') : undefined}
        />
        <StatTile
          label={t('lan_obs_filter_dropped')}
          value={dropped === null ? unknown : formatNumber(locale, dropped)}
          sub={t('lan_obs_filter_since')}
        />
        {data.air_ms !== null && (
          <StatTile
            label={t('lan_obs_filter_air_saved')}
            value={formatDuration(Math.round(data.air_ms / 1000))}
            sub={t('lan_obs_filter_estimate')}
          />
        )}
      </div>
      <FilterRules
        idPrefix="lan-filter"
        filterOn={data.enabled}
        dryRun={data.dryrun}
        forged={{ ...data.forged, drops: data.totals.forged }}
        airGate={{
          enabled: data.air_gate.enabled,
          limit: noLimit ? 'none' : limit,
          over: data.air_gate.over,
          drops: data.totals.air_gate,
        }}
      />
      <Drops totals={data.totals} />
      <Rates publicKey={observer.public_key} hours={hours} />
      <p className="text-micro text-muted-foreground">
        {t('lan_obs_filter_caption', { ago: ago(t, report.received_at, nowSec) })}
      </p>
    </div>
  );
}

function Drops({ totals }: { totals: LanFilter['totals'] }) {
  const t = useT();
  const { locale } = useLocale();
  const reported = RULES.flatMap((rule) => {
    const count = totals[rule];
    return count === null ? [] : [{ rule, count }];
  }).sort((a, b) => b.count - a.count);
  const some = reported.filter(({ count }) => count > 0);
  const none = reported.length - some.length;
  return (
    <div className="space-y-1 text-xs">
      <h4 className="font-medium text-muted-foreground">{t('lan_obs_filter_by_rule')}</h4>
      <ul data-testid="lan-filter-drops" className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {some.map(({ rule, count }) => (
          <li key={rule} className="flex min-w-0 justify-between gap-3">
            <span className="min-w-0 break-words text-muted-foreground">
              {t(DROP_LABELS[rule])}
            </span>
            <span className="font-mono tabular-nums">{formatNumber(locale, count)}</span>
          </li>
        ))}
      </ul>
      {none > 0 && (
        <p className="text-tiny text-muted-foreground">
          {some.length > 0
            ? t('lan_obs_filter_zero', { count: none })
            : t('lan_obs_filter_all_zero')}
        </p>
      )}
      {!!totals.allow && (
        <p className="text-tiny text-muted-foreground">
          {t('lan_obs_filter_allow', { count: formatNumber(locale, totals.allow) })}
        </p>
      )}
    </div>
  );
}

function Rates({ publicKey, hours }: { publicKey: string; hours: number }) {
  const t = useT();
  const { locale } = useLocale();
  const load = useCallback(
    (signal: AbortSignal): Promise<LanFilterSample[]> =>
      api.lanFilterHistory(publicKey, hours, signal),
    [publicKey, hours]
  );
  const { value: samples, error } = useRefreshed(load);
  const charts = useMemo(
    () =>
      CHARTS.map((chart) => ({ ...chart, points: dropRates(samples ?? [], chart.key) })).filter(
        // One of the two rules only once it dropped something, as on the SNMP page.
        ({ key, points }) =>
          points.length > 1 && (key === 'dropped' || points.some(({ value }) => value > 0))
      ),
    [samples]
  );
  if (error !== null) {
    return (
      <p className="text-xs text-destructive" role="alert">
        {t('lan_obs_history_failed')}
      </p>
    );
  }
  if (samples === null) return null;
  if (charts.length === 0) {
    return <p className="text-xs text-muted-foreground">{t('lan_obs_history_empty')}</p>;
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {charts.map(({ key, title, color, points }) => (
        <div key={key} className="min-w-0">
          <h4 className="mb-1 text-xs font-medium text-muted-foreground">{t(title)}</h4>
          <LanTimeChart
            publicKey={publicKey}
            points={points}
            label={t(title)}
            color={color}
            format={(value) => formatNumber(locale, value)}
          />
        </div>
      ))}
    </div>
  );
}
