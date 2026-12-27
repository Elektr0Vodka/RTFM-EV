/**
 * The values of one node in a viewpoint: what its MQTT status said (LAN data, observers
 * only) beside what SNMP polls of it stored (our own data, asked from the regular API by
 * the browser). Both are shown with their source and age; nothing is merged. Reads only:
 * no poll, nothing sent, nothing to share or export.
 */
import { useCallback, useEffect, useState } from 'react';

import { api } from '../../api';
import { useT } from '../../i18n';
import type { LanObserver, SnmpNodeOverview } from '../../types';
import { setVisibleInterval } from '../../utils/visibleInterval';
import { SHARED_KEYS, mqttAsSnmp, snmpNodeFor } from '../../utils/viewpointSnmp';
import { ago } from '../lanObservers/LanObserverTitle';
import { useRefreshed } from '../lanObservers/useRefreshed';
import { SnmpClockState, ntpSyncedFromValues } from '../snmp/SnmpClockState';
import { SnmpValueGroups } from '../snmp/SnmpValueGroups';
import { SNMP_FIELDS, formatSnmpValue, isSnmpSentinel, snmpValueServed } from '../snmp/snmpFields';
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
  /** Null until answered; a failed question leaves it so, and the panel says unknown. */
  snmp: SnmpNodeOverview[] | null;
  snmpFailed: boolean;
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
  return { observers: lan.value, snmp: snmp.value, snmpFailed: snmp.error !== null };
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
  const node = sources.snmp ? snmpNodeFor(publicKey, sources.snmp) : undefined;
  if (!node) return null;
  const status = sources.observers?.find((o) => o.public_key === publicKey)?.status;
  const mqtt = mqttAsSnmp(status?.data);
  const snmp = node.latest?.values ?? {};
  const rows = SHARED_KEYS.flatMap((key) => {
    const field = SNMP_FIELDS.find((candidate) => candidate.key === key)!;
    if (!snmpValueServed(field, mqtt) && !snmpValueServed(field, snmp)) return [];
    const text = (values: typeof mqtt) =>
      snmpValueServed(field, values) && !isSnmpSentinel(field, values[key])
        ? formatSnmpValue(field, values, t)
        : t('viewpoint_unknown_value');
    return [{ key, label: t(field.labelKey), mqtt: text(mqtt), snmp: text(snmp) }];
  });

  return (
    <div className="mb-3 space-y-3" data-testid="viewpoint-node-status">
      <PollNotes node={node} />
      {rows.length > 0 && (
        <TableScroll>
          <Table className="table-fixed">
            <TableHeader>
              <TableRow className="text-muted-foreground">
                <TableHead className="w-2/5 px-0" />
                <TableHead className="text-right" data-testid="viewpoint-source-mqtt">
                  {label('MQTT', status?.received_at)}
                </TableHead>
                <TableHead className="text-right" data-testid="viewpoint-source-snmp">
                  {label('SNMP', node.latest?.timestamp)}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.key} data-testid={`viewpoint-row-${row.key}`}>
                  <TableHead
                    scope="row"
                    className="px-0 text-left font-normal text-muted-foreground"
                  >
                    {row.label}
                  </TableHead>
                  <TableCell className="break-words text-right font-mono">{row.mqtt}</TableCell>
                  <TableCell className="break-words text-right font-mono">{row.snmp}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableScroll>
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
  const { value, error } = useRefreshed(load, tick);
  if (error !== null) {
    return (
      <p className="text-xs text-destructive" role="alert">
        {t('viewpoint_snmp_load_failed')}
      </p>
    );
  }
  if (value === null) return <Loading />;
  const node = snmpNodeFor(publicKey, value);
  return (
    <div className="space-y-3" data-testid="viewpoint-snmp-view">
      <p className="text-xs text-muted-foreground">{t('viewpoint_snmp_caption')}</p>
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
