/**
 * What the packet filter of an observer dropped, as it reported over MQTT. The same
 * repeater can be polled over SNMP too: that shows on its SNMP page, and the two are
 * never put together.
 */
import { useMemo } from 'react';

import { api } from '../../api';
import { useLocale, useT } from '../../i18n';
import type { LanFilter, LanFilterRate, LanFilterTotals, LanObserver } from '../../types';
import { addRates, filterDrops, mixedTotals, rateLine } from '../../utils/lanObserverStats';
import { formatNumber } from '../../utils/localeFormat';
import { FilterRules } from '../filterRules/FilterRules';
import { formatDuration } from '../repeater/repeaterPaneShared';
import { StatTile } from '../ui/stat-tile';
import { ago } from './LanObserverTitle';
import { CHART } from '../charts/chartTheme';
import { LanTimeChart } from './LanTimeChart';
import { useRefreshed } from './useRefreshed';

/** Without "drops": what they stand under says whether something was dropped. */
const RULE_LABELS: Record<Exclude<keyof LanFilterTotals, 'allow'>, string> = {
  hops: 'filter_rule_hop_limit',
  rate: 'filter_rule_rate_limit',
  channel: 'filter_rule_channel',
  hash: 'filter_rule_path_hash',
  malformed: 'filter_rule_malformed',
  advert: 'filter_rule_advert',
  path: 'filter_rule_path_prefix',
  sender: 'filter_rule_sender',
  text: 'filter_rule_text',
  age: 'filter_rule_age',
  snr: 'filter_rule_snr',
  loop: 'filter_rule_loop',
  whitelist: 'filter_rule_whitelist',
  unscoped: 'filter_rule_unscoped',
  multipart: 'filter_rule_multipart',
  advert_time: 'filter_rule_advert_time',
  flow: 'filter_rule_flow',
  key: 'filter_rule_key',
  sweep: 'filter_rule_sweep',
  dead: 'filter_rule_dead',
  forged: 'filter_rule_forged',
  forged_dm: 'filter_rule_forged_dm',
  air_gate: 'filter_rule_air_gate',
};
const RULES = Object.keys(RULE_LABELS) as (keyof typeof RULE_LABELS)[];

const CHARTS = [
  {
    key: 'dropped',
    title: 'lan_obs_filter_rate_all',
    dryTitle: 'lan_obs_filter_would_rate_all',
    color: CHART.sky,
  },
  {
    key: 'forged',
    title: 'lan_obs_filter_rate_forged',
    dryTitle: 'lan_obs_filter_would_rate_forged',
    color: CHART.violet,
  },
  {
    key: 'forged_dm',
    title: 'lan_obs_filter_rate_forged_dm',
    dryTitle: 'lan_obs_filter_would_rate_forged_dm',
    color: CHART.rose,
  },
  {
    key: 'air_gate',
    title: 'lan_obs_filter_rate_air_gate',
    dryTitle: 'lan_obs_filter_would_rate_air_gate',
    color: CHART.amber,
  },
] as const;

export function LanFilterStats({
  observer,
  hours,
  historyDays,
  nowSec,
}: {
  observer: LanObserver;
  hours: number;
  historyDays: number;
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
          label={t(data.dryrun ? 'lan_obs_filter_would_drop' : 'lan_obs_filter_dropped')}
          value={dropped === null ? unknown : formatNumber(locale, dropped)}
          sub={t('lan_obs_filter_since')}
        />
        {data.air_ms !== null && (
          <StatTile
            label={t(data.dryrun ? 'lan_obs_filter_would_save' : 'lan_obs_filter_air_saved')}
            value={formatDuration(Math.round(data.air_ms / 1000))}
            sub={t('lan_obs_filter_estimate')}
          />
        )}
      </div>
      <MixedTotals observer={observer} historyDays={historyDays} />
      <FilterRules
        idPrefix="lan-filter"
        filterOn={data.enabled}
        dryRun={data.dryrun}
        forged={{
          ...data.forged,
          drops: data.totals.forged,
          dmDrops: data.totals.forged_dm,
        }}
        airGate={{
          enabled: data.air_gate.enabled,
          limit: noLimit ? 'none' : limit,
          over: data.air_gate.over,
          drops: data.totals.air_gate,
        }}
      />
      <RuleCounts rules={data.rules} />
      <Drops totals={data.totals} dryRun={!!data.dryrun} />
      <Rates publicKey={observer.public_key} hours={hours} />
      <p className="text-micro text-muted-foreground">
        {t('lan_obs_filter_caption', { ago: ago(t, report.received_at, nowSec) })}
      </p>
    </div>
  );
}

/** Nothing at all for firmware that does not say how many rules there are. */
function RuleCounts({ rules }: { rules: LanFilter['rules'] }) {
  const t = useT();
  const { locale } = useLocale();
  const { senders, senders_max: sendersMax, texts, texts_max: textsMax, cut } = rules;
  const counts = [
    ['lan_obs_filter_sender_rules', senders, sendersMax],
    ['lan_obs_filter_text_rules', texts, textsMax],
  ] as const;
  const known = counts.flatMap(([key, count, max]) =>
    count === null || max === null ? [] : [t(key, { count, max })]
  );
  if (known.length === 0 && !cut) return null;
  return (
    <div data-testid="lan-filter-rule-counts" className="text-xs text-muted-foreground">
      {known.length > 0 && <p>{known.join(' · ')}</p>}
      {!!cut && (
        <p className="text-warning-text">
          {t('lan_obs_filter_cut', { count: formatNumber(locale, cut) })}
        </p>
      )}
    </div>
  );
}

/** Over the whole history, not the chosen period: the totals go back further than that. */
function MixedTotals({ observer, historyDays }: { observer: LanObserver; historyDays: number }) {
  const t = useT();
  const { value: rates } = useFilterRates(observer.public_key, historyDays * 24);
  const report = observer.filter;
  const mixed = report && rates && mixedTotals(rates, report.data, report.received_at);
  if (!mixed) return null;
  const dry = report.data.dryrun;
  return (
    <p data-testid="lan-filter-mixed" className="text-xs text-muted-foreground">
      {mixed === 'sure'
        ? t(dry ? 'lan_obs_filter_mixed_dry' : 'lan_obs_filter_mixed')
        : t(dry ? 'lan_obs_filter_maybe_mixed_dry' : 'lan_obs_filter_maybe_mixed')}
    </p>
  );
}

function Drops({ totals, dryRun }: { totals: LanFilter['totals']; dryRun: boolean }) {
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
      <h4 className="font-medium text-muted-foreground">
        {t(dryRun ? 'filter_would_by_rule' : 'lan_obs_filter_by_rule')}
      </h4>
      <ul data-testid="lan-filter-drops" className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {some.map(({ rule, count }) => (
          <li key={rule} className="flex min-w-0 justify-between gap-3">
            <span className="min-w-0 break-words text-muted-foreground">
              {t(RULE_LABELS[rule])}
            </span>
            <span className="font-mono tabular-nums">{formatNumber(locale, count)}</span>
          </li>
        ))}
      </ul>
      {none > 0 && (
        <p className="text-tiny text-muted-foreground">
          {some.length > 0
            ? t(dryRun ? 'lan_obs_filter_would_zero' : 'lan_obs_filter_zero', { count: none })
            : t(dryRun ? 'lan_obs_filter_would_all_zero' : 'lan_obs_filter_all_zero')}
        </p>
      )}
      {!!totals.allow && (
        <p className="text-tiny text-muted-foreground">
          {t(dryRun ? 'lan_obs_filter_would_allow' : 'lan_obs_filter_allow', {
            count: formatNumber(locale, totals.allow),
          })}
        </p>
      )}
    </div>
  );
}

function useFilterRates(publicKey: string, hours: number) {
  // Asked again it only fetches what is new; `known` starts empty with another period.
  const load = useMemo(() => {
    let known: LanFilterRate[] = [];
    return async (signal: AbortSignal) => {
      const after = known[known.length - 1]?.bucket;
      const newer = await api.lanFilterHistory(publicKey, hours, signal, after);
      const since = Date.now() / 1000 - hours * 3600;
      known = after === undefined ? newer : addRates(known, newer, after, since);
      return known;
    };
  }, [publicKey, hours]);
  return useRefreshed(load);
}

function Rates({ publicKey, hours }: { publicKey: string; hours: number }) {
  const t = useT();
  const { locale } = useLocale();
  const { value: rates, error } = useFilterRates(publicKey, hours);
  const charts = useMemo(
    () =>
      CHARTS.map((chart) => ({ ...chart, ...rateLine(rates ?? [], chart.key) })).filter(
        // Any but the total only once it dropped something, as on the SNMP page.
        ({ key, points }) =>
          points.filter(({ value }) => value !== null).length > 1 &&
          (key === 'dropped' || points.some(({ value }) => !!value))
      ),
    [rates]
  );
  const allDry = !!rates?.length && rates.every((rate) => rate.dry_run);
  if (error !== null) {
    return (
      <p className="text-xs text-destructive" role="alert">
        {t('lan_obs_history_failed')}
      </p>
    );
  }
  if (rates === null) return null;
  if (charts.length === 0) {
    return <p className="text-xs text-muted-foreground">{t('lan_obs_history_empty')}</p>;
  }
  return (
    <div className="space-y-2">
      <div className="grid gap-4 md:grid-cols-2">
        {charts.map(({ key, title, dryTitle, color, points, shaded }) => {
          const label = t(allDry ? dryTitle : title);
          return (
            <div key={key} className="min-w-0">
              <h4 className="mb-1 text-xs font-medium text-muted-foreground">{label}</h4>
              <LanTimeChart
                publicKey={publicKey}
                points={points}
                shaded={shaded}
                label={label}
                color={color}
                format={(value) => formatNumber(locale, value)}
              />
            </div>
          );
        })}
      </div>
      {charts.some(({ shaded }) => shaded.length > 0) && (
        <p className="text-tiny text-muted-foreground">{t('filter_dry_stretch')}</p>
      )}
    </div>
  );
}
