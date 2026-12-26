import type { SnmpValues } from '../../types';
import { FilterRules } from '../filterRules/FilterRules';
import { SNMP_FIELDS, snmpValueServed } from './snmpFields';

/** Whether the node serves anything of the packet filter group (.7). */
export function servesPacketFilter(values: SnmpValues): boolean {
  return SNMP_FIELDS.some((field) => field.group === 'filter' && snmpValueServed(field, values));
}

/** The made-up hops and airtime gate rules, from the SNMP values of the node. */
export function SnmpFilterRules({ values }: { values: SnmpValues }) {
  if (!servesPacketFilter(values)) return null;
  const numberOf = (key: string) => {
    const value = values[key];
    return typeof value === 'number' ? value : null;
  };
  const flag = (key: string) => {
    const value = numberOf(key);
    return value === null ? null : value !== 0;
  };
  const limit = numberOf('filter_air_gate_limit_percent');
  return (
    <FilterRules
      idPrefix="snmp"
      filterOn={flag('filter_enabled')}
      dryRun={flag('filter_dry_run')}
      forged={{
        listed: numberOf('filter_forged_listed'),
        run: numberOf('filter_forged_run'),
        drops: numberOf('filter_forged_drops'),
      }}
      airGate={{
        enabled: flag('filter_air_gate_enabled'),
        // Over SNMP 0 stands for no limit.
        limit: limit === 0 ? 'none' : limit,
        over: numberOf('filter_air_gate_over'),
        drops: numberOf('filter_air_gate_drops'),
      }}
    />
  );
}
