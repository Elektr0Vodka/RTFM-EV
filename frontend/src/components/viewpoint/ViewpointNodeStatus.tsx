/**
 * The values of one node in a viewpoint: what its MQTT status said (LAN data, observers
 * only) beside what SNMP polls of it stored (our own data, asked from the regular API by
 * the browser). Both are shown with their source and age; nothing is merged. Reads only:
 * no poll, nothing sent, nothing to share or export.
 */
import { useCallback, useEffect, useState } from 'react';

import { api } from '../../api';
import { useT } from '../../i18n';
import type { LanObserver, SnmpNodeOverview, SnmpValues } from '../../types';
import { setVisibleInterval } from '../../utils/visibleInterval';
import {
  FILTER_SHARED_KEYS,
  SHARED_KEYS,
  mqttAsSnmp,
  mqttFilterAsSnmp,
  snmpNodeFor,
} from '../../utils/viewpointSnmp';
import { FilterRules } from '../filterRules/FilterRules';
import { ago } from '../lanObservers/LanObserverTitle';
import { useRefreshed } from '../lanObservers/useRefreshed';
import { SnmpClockState, ntpSyncedFromValues } from '../snmp/SnmpClockState';
import { SnmpValueGroups } from '../snmp/SnmpValueGroups';
import {
  SNMP_FIELDS,
  formatSnmpValue,
  isFilterDryRun,
  isSnmpSentinel,
  snmpLabelKey,
  snmpValueServed,
} from '../snmp/snmpFields';
import { Loading } from '../ui/loading';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from '../ui/table';

const REFRESH_MS = 30_000;
const nowSec = () => Math.floor(Date.now() / 1000);

/** A counter that goes up twice a minute, for asking again and for the ages. */
function useTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => setVisibleInterval(() => setTick((n) => n + 1), REFRESH_MS), []);
  return tick;
}

export interface ObserverSources {
  observers: LanObserver[] | null;
  snmp: SnmpNodeOverview[] | null;
  /** The first request failed, so there is nothing; or a later one, so it is older. */
  lanFailed: boolean;
  lanStale: boolean;
  snmpFailed: boolean;
  snmpStale: boolean;
}

/** The observers' latest status and the SNMP nodes, each from its own API. */
export function useObserverSources(): ObserverSources {
  const tick = useTick();
  const loadLan = useCallback(async (signal: AbortSignal) => {
    return (await api.lanObservers(signal)).observers;
  }, []);
  const loadSnmp = useCallback((signal: AbortSignal) => api.snmpNodes(signal), []);
  const lan = useRefreshed(loadLan, tick);
  const snmp = useRefreshed(loadSnmp, tick);
  return {
    observers: lan.value,
    snmp: snmp.value,
    lanFailed: lan.error !== null,
    lanStale: lan.stale,
    snmpFailed: snmp.error !== null,
    snmpStale: snmp.stale,
  };
}

/** A request of the browser failed. Not the same as a value nobody reported. */
function ReadError({ text }: { text: string }) {
  const t = useT();
  return (
    <p className="text-xs text-destructive" role="alert">
      {t(text)}
    </p>
  );
}

/** When the last poll was, and why the newest one failed. */
function PollNotes({ node }: { node: SnmpNodeOverview }) {
  const t = useT();
  return (
    <>
      {node.last_error && (
        <p className="text-xs text-destructive" data-testid="viewpoint-snmp-error">
          {t('viewpoint_snmp_failed', {
            when: node.last_error_at === null ? '' : ago(t, node.last_error_at, nowSec()),
            error: node.last_error,
          })}
        </p>
      )}
      <SnmpClockState synced={ntpSyncedFromValues(node.latest?.values)} />
    </>
  );
}

/** "SNMP, 5 min ago", or "SNMP, unknown" when nothing was stored. */
function useSourceLabel() {
  const t = useT();
  return (source: 'MQTT' | 'SNMP', at: number | null | undefined) =>
    `${source} · ${at == null ? t('viewpoint_unknown_value') : ago(t, at, nowSec())}`;
}

/** Every SNMP value of the node, marked as SNMP with its age. */
function SnmpAll({ node }: { node: SnmpNodeOverview }) {
  const t = useT();
  const label = useSourceLabel();
  return (
    <div data-testid="viewpoint-snmp-values" className="space-y-2">
      <h4 className="text-xs font-medium text-muted-foreground">
        {label('SNMP', node.latest?.timestamp)}
      </h4>
      {node.latest ? (
        <>
          <SnmpValueGroups
            values={node.latest.values}
            unknown={t('viewpoint_unknown_value')}
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          />
          {snmpValueServed(
            SNMP_FIELDS.find((field) => field.key === 'neighbour_count')!,
            node.latest.values
          ) && <p className="text-micro text-muted-foreground">{t('viewpoint_snmp_neighbours')}</p>}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">{t('viewpoint_snmp_no_poll')}</p>
      )}
    </div>
  );
}

/** What both sources report, side by side. A row neither has is left out. */
function Comparison({
  keys,
  mqtt,
  snmp,
  mqttAt,
  snmpAt,
  testId,
}: {
  keys: readonly string[];
  mqtt: SnmpValues;
  snmp: SnmpValues;
  mqttAt: number | undefined;
  snmpAt: number | undefined;
  testId: string;
}) {
  const t = useT();
  const label = useSourceLabel();
  // In a dry run of either source a row is named by its rule, not as a count of drops.
  const dry: SnmpValues = isFilterDryRun(mqtt) || isFilterDryRun(snmp) ? { filter_dry_run: 1 } : {};
  const rows = keys.flatMap((key) => {
    const field = SNMP_FIELDS.find((candidate) => candidate.key === key)!;
    if (!snmpValueServed(field, mqtt) && !snmpValueServed(field, snmp)) return [];
    const text = (values: SnmpValues) =>
      snmpValueServed(field, values) && !isSnmpSentinel(field, values[key])
        ? formatSnmpValue(field, values, t)
        : t('viewpoint_unknown_value');
    return [{ key, label: t(snmpLabelKey(field, dry)), mqtt: text(mqtt), snmp: text(snmp) }];
  });
  if (rows.length === 0) return null;
  return (
    <TableScroll data-testid={testId}>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow className="text-muted-foreground">
            <TableHead className="w-2/5 px-0" />
            <TableHead className="text-right" data-testid="viewpoint-source-mqtt">
              {label('MQTT', mqttAt)}
            </TableHead>
            <TableHead className="text-right" data-testid="viewpoint-source-snmp">
              {label('SNMP', snmpAt)}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key} data-testid={`viewpoint-row-${row.key}`}>
              <TableHead scope="row" className="px-0 text-left font-normal text-muted-foreground">
                {row.label}
              </TableHead>
              <TableCell className="break-words text-right font-mono">{row.mqtt}</TableCell>
              <TableCell className="break-words text-right font-mono">{row.snmp}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableScroll>
  );
}

/** One observer: its MQTT status beside SNMP. Nothing when it has no SNMP set up. */
export function ViewpointNodeStatus({
  publicKey,
  sources,
}: {
  publicKey: string;
  sources: ObserverSources;
}) {
  const t = useT();
  const label = useSourceLabel();
  // Without an answer it is not known whether this node has SNMP at all.
  if (sources.snmpFailed) return <ReadError text="viewpoint_snmp_load_failed" />;
  const node = sources.snmp ? snmpNodeFor(publicKey, sources.snmp) : undefined;
  if (!node) return null;
  const observer = sources.observers?.find((o) => o.public_key === publicKey);
  const status = observer?.status;
  const filter = observer?.filter;
  const snmp = node.latest?.values ?? {};
  const at = { mqttAt: status?.received_at, snmpAt: node.latest?.timestamp };

  return (
    <div className="mb-3 space-y-3" data-testid="viewpoint-node-status">
      {sources.lanFailed && <ReadError text="viewpoint_mqtt_load_failed" />}
      {sources.lanStale && <ReadError text="viewpoint_mqtt_stale" />}
      {sources.snmpStale && <ReadError text="viewpoint_snmp_stale" />}
      <PollNotes node={node} />
      <Comparison
        testId="viewpoint-compare-status"
        keys={SHARED_KEYS}
        mqtt={mqttAsSnmp(status?.data)}
        snmp={snmp}
        {...at}
      />
      {filter && (
        <div className="space-y-2" data-testid="viewpoint-filter">
          <h4 className="text-xs font-medium text-muted-foreground">{t('snmp_group_filter')}</h4>
          <Comparison
            testId="viewpoint-compare-filter"
            keys={FILTER_SHARED_KEYS}
            mqtt={mqttFilterAsSnmp(filter.data)}
            snmp={snmp}
            mqttAt={filter.received_at}
            snmpAt={at.snmpAt}
          />
          {/* The block of the MQTT report; that of SNMP is with its values below. */}
          <p className="text-xs font-medium text-muted-foreground">
            {label('MQTT', filter.received_at)}
          </p>
          <FilterRules
            idPrefix="viewpoint-mqtt"
            filterOn={filter.data.enabled}
            dryRun={filter.data.dryrun}
            forged={{
              ...filter.data.forged,
              drops: filter.data.totals.forged,
              dmDrops: filter.data.totals.forged_dm,
            }}
            airGate={{
              enabled: filter.data.air_gate.enabled,
              limit: filter.data.air_gate.no_limit ? 'none' : filter.data.air_gate.limit,
              over: filter.data.air_gate.over,
              drops: filter.data.totals.air_gate,
            }}
          />
        </div>
      )}
      <SnmpAll node={node} />
    </div>
  );
}

/** The limited viewpoint of a node that only answers SNMP. */
export function ViewpointSnmpView({ publicKey }: { publicKey: string }) {
  const t = useT();
  const tick = useTick();
  const load = useCallback((signal: AbortSignal) => api.snmpNodes(signal), []);
  const { value, error, stale } = useRefreshed(load, tick);
  if (error !== null) return <ReadError text="viewpoint_snmp_load_failed" />;
  if (value === null) return <Loading />;
  const node = snmpNodeFor(publicKey, value);
  return (
    <div className="space-y-3" data-testid="viewpoint-snmp-view">
      <p className="text-xs text-muted-foreground">{t('viewpoint_snmp_caption')}</p>
      {stale && <ReadError text="viewpoint_snmp_stale" />}
      {node ? (
        <>
          <PollNotes node={node} />
          <SnmpAll node={node} />
        </>
      ) : (
        <p className="text-xs text-muted-foreground">{t('viewpoint_snmp_no_poll')}</p>
      )}
    </div>
  );
}
