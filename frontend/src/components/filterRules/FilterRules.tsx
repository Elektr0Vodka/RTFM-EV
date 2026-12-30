import { useLocale, useT } from '../../i18n';
import { formatNumber } from '../../utils/localeFormat';

/** Settings and drops of the two rules. Null everywhere: not reported, which is not 0. */
export interface FilterRulesProps {
  /** Start of the test ids. */
  idPrefix: string;
  filterOn: boolean | null;
  dryRun: boolean | null;
  forged: {
    listed: number | null;
    run: number | null;
    /** Channel traffic only. */
    drops: number | null;
    /** The rule for direct messages too. Left out by a source that is not read for it. */
    dm?: boolean | null;
    dmDrops?: number | null;
  };
  airGate: {
    enabled: boolean | null;
    /** Percent of an hour. */
    limit: number | 'none' | null;
    over: number | null;
    drops: number | null;
  };
}

/**
 * The made-up hops and airtime gate rules of a DMC repeater: settings and what
 * each one dropped, in the same words whether it came over SNMP or MQTT. A value
 * the node does not report reads "unknown", never 0.
 */
export function FilterRules({ idPrefix, filterOn, dryRun, forged, airGate }: FilterRulesProps) {
  const t = useT();
  const { locale } = useLocale();
  const unknown = t('snmp_filter_rules_unknown');
  const shown = (n: number | null) => (n === null ? unknown : formatNumber(locale, n));
  const dropped = (count: number | null) =>
    t(dryRun ? 'snmp_filter_rules_would_drop' : 'snmp_filter_rules_dropped', {
      count: shown(count),
    });
  const known = (...list: unknown[]) => list.some((value) => value !== null);

  // A rule that reads "on" drops nothing while the filter is off or in dry run.
  const qualified = (state: string) => {
    if (filterOn === false) return t('snmp_filter_rules_filter_off', { state });
    if (dryRun) return t('snmp_filter_rules_dry_run', { state });
    return state;
  };

  const { listed, run } = forged;
  let forgedState = unknown;
  if (listed === 0) forgedState = t('snmp_filter_rules_off');
  else if (listed !== null) {
    forgedState = qualified(
      t('snmp_filter_rules_forged_on', { listed: shown(listed), run: shown(run) })
    );
  } else if (run !== null) forgedState = t('snmp_filter_rules_forged_run', { run: shown(run) });

  const { dm, dmDrops = null } = forged;
  const dmState = dm == null ? unknown : t(dm ? 'snmp_filter_rules_on' : 'snmp_filter_rules_off');
  const dmLine = [
    t('snmp_filter_rules_forged_dm', { state: dmState }),
    ...(dm == null && dmDrops === null ? [] : [dropped(dmDrops)]),
  ].join(' · ');

  const { limit } = airGate;
  const limitText =
    limit === null
      ? t('snmp_filter_rules_limit_unknown')
      : limit === 'none'
        ? t('snmp_filter_rules_no_limit')
        : t('snmp_filter_rules_limit', { limit: shown(limit) });
  let gateState = unknown;
  if (airGate.enabled === false) gateState = t('snmp_filter_rules_gate_off', { limit: limitText });
  else if (airGate.enabled) {
    gateState = qualified(t('snmp_filter_rules_gate_on', { limit: limitText }));
  } else if (limit !== null) {
    gateState = t('snmp_filter_rules_gate_unknown', { limit: limitText });
  }

  // Nothing known about a rule: one "unknown" says it all.
  const rules = [
    {
      id: 'forged',
      label: t('snmp_filter_rules_forged'),
      state: forgedState,
      details: known(listed, run, forged.drops) ? [dropped(forged.drops)] : [],
      more: dm !== undefined && known(listed, run, forged.drops, dm, dmDrops) ? dmLine : null,
    },
    {
      id: 'air_gate',
      label: t('snmp_filter_rules_air_gate'),
      state: gateState,
      details: known(airGate.enabled, limit, airGate.over, airGate.drops)
        ? [dropped(airGate.drops), t('snmp_filter_rules_over', { count: shown(airGate.over) })]
        : [],
      more: null,
    },
  ];

  // Only when a rule stops something now.
  const relaysLess = filterOn !== false && !dryRun && (!!listed || airGate.enabled === true);

  return (
    <div className="mt-2 border-t border-border pt-2 text-xs">
      <dl className="space-y-1.5">
        {rules.map((rule) => (
          <div key={rule.id} data-testid={`${idPrefix}-rule-${rule.id}`}>
            <dt className="inline text-muted-foreground">{rule.label}: </dt>
            <dd className="inline">{rule.state}</dd>
            {rule.details.length > 0 && (
              <dd className="text-tiny text-muted-foreground">{rule.details.join(' · ')}</dd>
            )}
            {rule.more && <dd className="text-tiny text-muted-foreground">{rule.more}</dd>}
          </div>
        ))}
      </dl>
      {relaysLess && (
        <p
          data-testid={`${idPrefix}-filter-rules-help`}
          className="mt-2 text-tiny text-muted-foreground"
        >
          {t('snmp_filter_rules_help')}
        </p>
      )}
    </div>
  );
}
