/**
 * Settings of an entity card: node (or own radio), metric, label and the
 * fields of its presentation. Finding which metrics a node has reads stored
 * history once while this dialog is open; nothing is asked of the radio.
 */
import { useEffect, useId, useRef, type ComponentType } from 'react';
import { api } from '../../../../api';
import { useT } from '../../../../i18n';
import type { Contact } from '../../../../types';
import { BASE_TIME_RANGES } from '../../../../utils/timeRanges';
import type { CardSettingsProps } from '../../cardTypes';
import { useSharedQuery } from '../../data/sharedQuery';
import {
  ENTITY_SOURCES,
  LABEL_MAX,
  parseEntityConfig,
  type EntityConfig,
  type EntityMetricRef,
  type EntityPresentation,
} from './entityConfig';
import { discoverMetrics, metricId, metricLabel, staticMetrics } from './metrics';
import { NodePicker } from '../../NodePicker';
import { useEntityContacts } from './useEntityData';
import { Select } from '../../../ui/select';

const DISCOVER_SNMP_HOURS = 24 * 30;
const CONTACT_TYPE_REPEATER = 2;
const inputClass = 'w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm';

type Config = Record<string, unknown>;

function useDiscoveredMetrics(contact: Contact | null): EntityMetricRef[] {
  const pk = contact?.public_key ?? '';
  const ct = useSharedQuery(contact ? `entity:discover:ct:${pk}` : null, () =>
    api.contactTelemetryHistory(pk)
  );
  const rt = useSharedQuery(
    contact?.type === CONTACT_TYPE_REPEATER ? `entity:discover:rt:${pk}` : null,
    () => api.repeaterTelemetryHistory(pk)
  );
  const snmp = useSharedQuery(contact ? `entity:discover:snmp:${pk}` : null, (signal) =>
    api.snmpHistory(pk, DISCOVER_SNMP_HOURS, signal)
  );
  return discoverMetrics({
    contactTelemetry: ct.data,
    repeaterTelemetry: rt.data,
    snmp: snmp.data,
  });
}

function NumberField({
  label,
  value,
  onChange,
  min,
}: {
  label: string;
  value: number | null;
  onChange: (next: number | null) => void;
  min?: number;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        type="number"
        step="any"
        min={min}
        value={value ?? ''}
        onChange={(e) => {
          const next = e.target.value === '' ? null : Number(e.target.value);
          onChange(next !== null && Number.isFinite(next) ? next : null);
        }}
        className={inputClass}
      />
    </div>
  );
}

function makeSettings(kind: EntityPresentation): ComponentType<CardSettingsProps<Config>> {
  function EntitySettings({ config: raw, onChange }: CardSettingsProps<Config>) {
    const t = useT();
    const metricSelectId = useId();
    const labelId = useId();
    const rangeId = useId();
    const config = parseEntityConfig(raw, kind);
    const { data: contacts, error: contactsError } = useEntityContacts();
    const contact = config.node
      ? (contacts?.find((c) => c.public_key === config.node!.public_key) ?? null)
      : null;
    const own = config.node === null && config.metric?.source === 'own_radio';
    const discovered = useDiscoveredMetrics(contact);

    /** Every change also refreshes the name hint to the node's current name. */
    const emit = (next: EntityConfig) => {
      const known = next.node
        ? contacts?.find((c) => c.public_key === next.node!.public_key)
        : undefined;
      const node = next.node && known ? { ...next.node, name_hint: known.name ?? '' } : next.node;
      onChange({ ...next, node });
    };

    // A node renamed since the card was made: put its current name in the draft
    // at once, so Apply without an edit stores it too (Cancel still drops it).
    // The hint is what an import on another install shows for an unknown key.
    const freshHint = contact ? (contact.name ?? '') : null;
    const staleHint = freshHint !== null && config.node?.name_hint !== freshHint;
    const emitRef = useRef(emit);
    emitRef.current = emit;
    useEffect(() => {
      if (staleHint) emitRef.current(config);
      // Runs when the hint turns stale (the contact list loaded), not on every render.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [staleHint]);

    const options: EntityMetricRef[] = own
      ? staticMetrics('own')
      : contact
        ? [...staticMetrics(contact), ...discovered]
        : [];
    const unique = new Map(options.map((m) => [metricId(m), m]));
    if (config.metric && !unique.has(metricId(config.metric))) {
      unique.set(metricId(config.metric), config.metric);
    }
    const grouped = ENTITY_SOURCES.map((source) => ({
      source,
      metrics: [...unique.values()].filter((m) => m.source === source),
    })).filter((group) => group.metrics.length > 0);

    const pickNode = (picked: Contact | 'own') => {
      if (picked === 'own') {
        // The own radio is a metric source, so it needs a metric to be picked.
        emit({
          ...config,
          node: null,
          metric: config.metric?.source === 'own_radio' ? config.metric : staticMetrics('own')[0],
        });
        return;
      }
      const keep =
        config.metric !== null &&
        staticMetrics(picked).some((m) => metricId(m) === metricId(config.metric!));
      emit({
        ...config,
        node: { public_key: picked.public_key, name_hint: picked.name ?? '' },
        metric: keep ? config.metric : null,
      });
    };

    return (
      <div className="space-y-4">
        <NodePicker
          nodes={contacts}
          error={Boolean(contactsError)}
          value={config.node?.public_key ?? null}
          nameHint={config.node?.name_hint}
          own={{ selected: config.node === null && own, onSelect: () => pickNode('own') }}
          onChange={pickNode}
        />
        <div className="space-y-1">
          <label htmlFor={metricSelectId} className="text-sm font-medium">
            {t('dashboards_entity_metric')}
          </label>
          <Select
            fieldSize="sm"
            id={metricSelectId}
            value={config.metric ? metricId(config.metric) : ''}
            disabled={grouped.length === 0}
            onChange={(e) => emit({ ...config, metric: unique.get(e.target.value) ?? null })}
            className="px-3"
          >
            <option value="">{t('dashboards_entity_metric_choose')}</option>
            {grouped.map((group) => (
              <optgroup key={group.source} label={t(`dashboards_entity_source_${group.source}`)}>
                {group.metrics.map((m) => (
                  <option key={metricId(m)} value={metricId(m)}>
                    {metricLabel(m, t)}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <label htmlFor={labelId} className="text-sm font-medium">
            {t('dashboards_entity_label')}
          </label>
          <input
            id={labelId}
            value={config.label}
            maxLength={LABEL_MAX}
            placeholder={t('dashboards_entity_label_placeholder')}
            onChange={(e) => emit({ ...config, label: e.target.value.slice(0, LABEL_MAX) })}
            className={inputClass}
          />
        </div>
        {kind === 'gauge' && (
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label={t('dashboards_entity_min')}
              value={config.min as number | null}
              onChange={(min) => emit({ ...config, min })}
            />
            <NumberField
              label={t('dashboards_entity_max')}
              value={config.max as number | null}
              onChange={(max) => emit({ ...config, max })}
            />
          </div>
        )}
        {(kind === 'gauge' || kind === 'status') && (
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label={t('dashboards_entity_warn_below')}
              value={config.warn_below as number | null}
              onChange={(warn_below) => emit({ ...config, warn_below })}
            />
            <NumberField
              label={t('dashboards_entity_warn_above')}
              value={config.warn_above as number | null}
              onChange={(warn_above) => emit({ ...config, warn_above })}
            />
          </div>
        )}
        {kind === 'status' && (
          <NumberField
            label={t('dashboards_entity_stale_after')}
            value={config.stale_after_minutes as number}
            min={1}
            onChange={(minutes) =>
              emit({ ...config, stale_after_minutes: minutes ?? config.stale_after_minutes })
            }
          />
        )}
        {kind === 'graph' && (
          <div className="space-y-1">
            <label htmlFor={rangeId} className="text-sm font-medium">
              {t('dashboards_entity_time_range')}
            </label>
            <Select
              fieldSize="sm"
              id={rangeId}
              value={(config.time_range as string | null) ?? ''}
              onChange={(e) => emit({ ...config, time_range: e.target.value || null })}
              className="px-3"
            >
              <option value="">{t('dashboards_entity_time_range_follow')}</option>
              {BASE_TIME_RANGES.map((range) => (
                <option key={range.id} value={range.id}>
                  {t(range.labelKey)}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>
    );
  }
  return EntitySettings;
}

export const EntityValueSettings = makeSettings('value');
export const EntityGaugeSettings = makeSettings('gauge');
export const EntityGraphSettings = makeSettings('graph');
export const EntityStatusSettings = makeSettings('status');
