import { useT } from '../../i18n';
import type { SnmpValues } from '../../types';
import { SnmpFilterRules, servesPacketFilter } from './SnmpFilterRules';
import {
  FILTER_RULE_KEYS,
  SNMP_FIELDS,
  SNMP_GROUPS,
  formatSnmpValue,
  isFilterDryRun,
  isSnmpSentinel,
  snmpLabelKey,
  snmpValueServed,
} from './snmpFields';

/**
 * The SNMP values of one poll, grouped as in `snmpFields.ts`. A field added
 * after the first firmware release is left out when the node did not serve it,
 * and so is a group with nothing left. `className` lays the groups out:
 * stacked on the contact card, a grid on the SNMP page. `unknown` is the word
 * for a value the node gave no reading of, instead of '-' and 'n/a'.
 */
export function SnmpValueGroups({
  values,
  className,
  unknown,
}: {
  values: SnmpValues;
  className?: string;
  unknown?: string;
}) {
  const t = useT();
  return (
    <div className={className} data-testid="snmp-values">
      {SNMP_GROUPS.map(({ group, labelKey }) => {
        const fields = SNMP_FIELDS.filter(
          (field) =>
            field.group === group &&
            !FILTER_RULE_KEYS.includes(field.key) &&
            (!field.optional || snmpValueServed(field, values))
        );
        if (fields.length === 0 && !(group === 'filter' && servesPacketFilter(values))) return null;
        return (
          <div key={group} data-testid={`snmp-group-${group}`}>
            <div className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
              {t(labelKey)}
            </div>
            {group === 'filter' && isFilterDryRun(values) && (
              <p className="text-xs text-muted-foreground">{t('filter_would_by_rule')}</p>
            )}
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 text-xs">
              {fields.map((field) => (
                <div key={field.key} className="contents" data-testid={`snmp-row-${field.key}`}>
                  <dt className="text-muted-foreground">{t(snmpLabelKey(field, values))}</dt>
                  <dd className="text-right font-mono">
                    {unknown &&
                    (!snmpValueServed(field, values) || isSnmpSentinel(field, values[field.key]))
                      ? unknown
                      : formatSnmpValue(field, values, t)}
                  </dd>
                </div>
              ))}
            </dl>
            {group === 'filter' && <SnmpFilterRules values={values} />}
          </div>
        );
      })}
    </div>
  );
}
