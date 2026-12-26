import { useT } from '../../i18n';
import type { SnmpValues } from '../../types';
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
  if (!servesPacketFilter(values)) return null;

  const unknown = t('snmp_filter_rules_unknown');
  const listed = numberOf(values, 'filter_forged_listed');
  const run = numberOf(values, 'filter_forged_run');
  const gate = numberOf(values, 'filter_air_gate_enabled');
  const limit = numberOf(values, 'filter_air_gate_limit_percent');
  const over = numberOf(values, 'filter_air_gate_over');

  const forged =
    listed === null
      ? unknown
      : listed === 0
        ? t('snmp_filter_rules_off')
        : t('snmp_filter_rules_forged_on', { listed, run: run ?? unknown });
  const limitText =
    limit === null
      ? t('snmp_filter_rules_limit_unknown')
      : limit === 0
        ? t('snmp_filter_rules_no_limit')
        : t('snmp_filter_rules_limit', { limit });
  const airGate =
    gate === null
      ? unknown
      : t(gate ? 'snmp_filter_rules_gate_on' : 'snmp_filter_rules_gate_off', { limit: limitText });

  const rules = [
    {
      id: 'forged',
      label: t('snmp_filter_rules_forged'),
      state: forged,
      drops: numberOf(values, 'filter_forged_drops'),
      // Nothing known about the rule: one "unknown" says it all.
      showDrops: listed !== null,
      extra: null,
    },
    {
      id: 'air_gate',
      label: t('snmp_filter_rules_air_gate'),
      state: airGate,
      drops: numberOf(values, 'filter_air_gate_drops'),
      showDrops: gate !== null,
      extra: gate === null ? null : t('snmp_filter_rules_over', { count: over ?? unknown }),
    },
  ];

  return (
    <div className="mt-2 border-t border-border pt-2 text-xs">
      <dl className="space-y-1.5">
        {rules.map((rule) => (
          <div key={rule.id} data-testid={`snmp-rule-${rule.id}`}>
            <dt className="inline text-muted-foreground">{rule.label}: </dt>
            <dd className="inline">{rule.state}</dd>
            {(rule.showDrops || rule.extra) && (
              <dd className="text-tiny text-muted-foreground">
                {[
                  rule.showDrops
                    ? t('snmp_filter_rules_dropped', { count: rule.drops ?? unknown })
                    : null,
                  rule.extra,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </dd>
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
