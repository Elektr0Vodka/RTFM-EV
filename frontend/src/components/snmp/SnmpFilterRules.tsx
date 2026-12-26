import { useLocale, useT } from '../../i18n';
import type { SnmpValues } from '../../types';
import { formatNumber } from '../../utils/localeFormat';
import { SNMP_FIELDS, snmpValueServed } from './snmpFields';

/** Whether the node serves anything of the packet filter group (.7). */
export function servesPacketFilter(values: SnmpValues): boolean {
  return SNMP_FIELDS.some((field) => field.group === 'filter' && snmpValueServed(field, values));
}

function numberOf(values: SnmpValues, key: string): number | null {
  const value = values[key];
  return typeof value === 'number' ? value : null;
}

/**
 * The made-up hops and airtime gate rules of a DMC repeater: settings and what
 * each one dropped. A value the node does not serve reads "unknown", never 0.
 */
export function SnmpFilterRules({ values }: { values: SnmpValues }) {
  const t = useT();
  const { locale } = useLocale();
  if (!servesPacketFilter(values)) return null;

  const unknown = t('snmp_filter_rules_unknown');
  const shown = (n: number | null) => (n === null ? unknown : formatNumber(locale, n));
  const listed = numberOf(values, 'filter_forged_listed');
  const run = numberOf(values, 'filter_forged_run');
  const forgedDrops = numberOf(values, 'filter_forged_drops');
  const gate = numberOf(values, 'filter_air_gate_enabled');
  const limit = numberOf(values, 'filter_air_gate_limit_percent');
  const over = numberOf(values, 'filter_air_gate_over');
  const gateDrops = numberOf(values, 'filter_air_gate_drops');
  const known = (...list: (number | null)[]) => list.some((n) => n !== null);

  // A rule that reads "on" drops nothing while the filter is off or in dry run.
  const qualified = (state: string) => {
    if (numberOf(values, 'filter_enabled') === 0) {
      return t('snmp_filter_rules_filter_off', { state });
    }
    if (numberOf(values, 'filter_dry_run') === 1) return t('snmp_filter_rules_dry_run', { state });
    return state;
  };

  let forged = unknown;
  if (listed === 0) forged = t('snmp_filter_rules_off');
  else if (listed !== null) {
    forged = qualified(
      t('snmp_filter_rules_forged_on', { listed: shown(listed), run: shown(run) })
    );
  } else if (run !== null) forged = t('snmp_filter_rules_forged_run', { run: shown(run) });

  const limitText =
    limit === null
      ? t('snmp_filter_rules_limit_unknown')
      : limit === 0
        ? t('snmp_filter_rules_no_limit')
        : t('snmp_filter_rules_limit', { limit: shown(limit) });
  let airGate = unknown;
  if (gate === 0) airGate = t('snmp_filter_rules_gate_off', { limit: limitText });
  else if (gate !== null) {
    airGate = qualified(t('snmp_filter_rules_gate_on', { limit: limitText }));
  } else if (limit !== null) {
    airGate = t('snmp_filter_rules_gate_unknown', { limit: limitText });
  }

  // Nothing known about a rule: one "unknown" says it all.
  const rules = [
    {
      id: 'forged',
      label: t('snmp_filter_rules_forged'),
      state: forged,
      details: known(listed, run, forgedDrops)
        ? [t('snmp_filter_rules_dropped', { count: shown(forgedDrops) })]
        : [],
    },
    {
      id: 'air_gate',
      label: t('snmp_filter_rules_air_gate'),
      state: airGate,
      details: known(gate, limit, over, gateDrops)
        ? [
            t('snmp_filter_rules_dropped', { count: shown(gateDrops) }),
            t('snmp_filter_rules_over', { count: shown(over) }),
          ]
        : [],
    },
  ];

  return (
    <div className="mt-2 border-t border-border pt-2 text-xs">
      <dl className="space-y-1.5">
        {rules.map((rule) => (
          <div key={rule.id} data-testid={`snmp-rule-${rule.id}`}>
            <dt className="inline text-muted-foreground">{rule.label}: </dt>
            <dd className="inline">{rule.state}</dd>
            {rule.details.length > 0 && (
              <dd className="text-tiny text-muted-foreground">{rule.details.join(' · ')}</dd>
            )}
          </div>
        ))}
      </dl>
      <p data-testid="snmp-filter-rules-help" className="mt-2 text-tiny text-muted-foreground">
        {t('snmp_filter_rules_help')}
      </p>
    </div>
  );
}
