/**
 * Mesh Health > Relay reception, for an observer or for Merged: which relay delivered the
 * flood packets, a row per relay and per radio that heard it.
 */
import { useCallback, useMemo, useState } from 'react';

import { api } from '../../api';
import { useT } from '../../i18n';
import { useViewpoint } from '../../stores/viewpointStore';
import type { Contact, RadioConfig } from '../../types';
import { formatTime } from '../../utils/messageParser';
import { relayRows, type ViewpointRelay } from '../../utils/viewpointReports';
import { HOUR } from '../../utils/viewpointTraffic';
import { useRefreshed } from '../lanObservers/useRefreshed';
import { Button } from '../ui/button';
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
import { useViewpointNodes } from './useViewpointMesh';
import { useViewpointNames } from './useViewpointNames';
import { ViewpointNotes, sinceNote, useColumnSort } from './viewpointTable';

const STEP = 100;
const HEADING = 'mb-2 text-sm font-semibold';

export function ViewpointRelays({
  hours,
  refreshKey,
  contacts,
  config,
}: {
  hours: number;
  refreshKey: number;
  contacts: Contact[];
  config: RadioConfig | null;
}) {
  const t = useT();
  const { ownRadio, shown } = useViewpoint();
  const mesh = useViewpointNodes(contacts, config, refreshKey);
  const { resolve } = mesh;
  const { nameOf, sourceName } = useViewpointNames(mesh.nodes);
  const [limit, setLimit] = useState(STEP);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const endTs = Math.floor(Date.now() / 1000);
      const startTs = endTs - hours * HOUR;
      const [own, lan] = await Promise.all([
        ownRadio ? api.getRelayReception(startTs, endTs, 1, signal) : null,
        shown.length === 0
          ? null
          : api.lanRelays(
              { observers: shown.map((observer) => observer.public_key), startTs, endTs },
              signal
            ),
      ]);
      return { startTs, own, lan };
    },
    [hours, ownRadio, shown]
  );
  const { value, error } = useRefreshed(load, refreshKey);
  const rows = useMemo(
    () => (value ? relayRows(value.lan?.relays ?? [], value.own?.relays ?? [], resolve) : []),
    [value, resolve]
  );
  const relayName = (relay: string | null) =>
    relay === null ? t('viewpoint_relays_sender') : nameOf(resolve(relay) ?? relay);
  const { sorted, head } = useColumnSort<
    ViewpointRelay,
    'name' | 'by' | 'receptions' | 'first' | 'only' | 'best' | 'average' | 'seen'
  >(
    {
      name: ({ relay }) => relayName(relay),
      by: ({ observer }) => sourceName(observer),
      receptions: ({ receptions }) => receptions,
      first: ({ first_arrivals }) => first_arrivals,
      only: ({ only_way }) => only_way,
      best: ({ best_snr }) => best_snr,
      average: ({ avg_snr }) => avg_snr,
      seen: ({ last_seen }) => last_seen,
    },
    'receptions'
  );
  const failed = error ?? mesh.error;
  const packets = value?.lan?.packets ?? [];
  const db = (snr: number | null) => (snr === null ? '-' : snr.toFixed(1));

  return (
    <>
      <p className="text-xs text-muted-foreground">{t('viewpoint_relays_caption')}</p>
      <ViewpointNotes
        error={failed}
        notes={[value?.lan && sinceNote(value.lan.since, value.startTs, t)]}
      />
      {(!value || !mesh.loaded) && failed == null && <Loading />}
      {value && mesh.loaded && rows.length === 0 && (
        <p className="text-compact text-muted-foreground">{t('relay_reception_empty')}</p>
      )}
      {value && mesh.loaded && rows.length > 0 && (
        <section>
          <h3 className={HEADING}>{t('relay_reception_summary_heading')}</h3>
          <TableScroll>
            <Table data-testid="viewpoint-relays">
              <TableHeader>
                <TableRow className="text-left text-muted-foreground">
                  {head('name', t('relay_reception_col_relay'))}
                  {head('by', t('viewpoint_heard_by'))}
                  {head('receptions', t('relay_reception_col_receptions'))}
                  {head(
                    'first',
                    t('relay_reception_col_first'),
                    t('relay_reception_col_first_title')
                  )}
                  {head(
                    'only',
                    t('relay_reception_col_unique'),
                    t('relay_reception_col_unique_title')
                  )}
                  {head('best', t('relay_reception_col_best_snr'))}
                  {head('average', t('relay_reception_col_avg_snr'))}
                  {head('seen', t('relay_reception_col_last_seen'))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted(rows)
                  .slice(0, limit)
                  .map((row) => (
                    <TableRow key={row.id} className="border-t border-border">
                      <TableCell className="font-medium">{relayName(row.relay)}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {sourceName(row.observer)}
                      </TableCell>
                      <TableCell className="tabular-nums">{row.receptions}</TableCell>
                      <TableCell className="tabular-nums">{row.first_arrivals}</TableCell>
                      <TableCell className="tabular-nums">{row.only_way}</TableCell>
                      <TableCell className="tabular-nums">{db(row.best_snr)}</TableCell>
                      <TableCell className="tabular-nums">{db(row.avg_snr)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatTime(row.last_seen)}
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </TableScroll>
          {rows.length > limit && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => setLimit(limit + STEP)}
            >
              {t('viewpoint_nodes_show_more')}
            </Button>
          )}
        </section>
      )}
      {mesh.loaded && packets.length > 0 && (
        <section>
          <h3 className={HEADING}>{t('viewpoint_relays_packets')}</h3>
          <p className="mb-2 text-xs text-muted-foreground">
            {t('viewpoint_relays_packets_caption')}
          </p>
          <TableScroll>
            <Table data-testid="viewpoint-relay-packets">
              <TableHeader>
                <TableRow className="text-left text-muted-foreground">
                  <TableHead>{t('relay_reception_col_packet')}</TableHead>
                  <TableHead>{t('relay_reception_col_copies')}</TableHead>
                  <TableHead>{t('viewpoint_relays_ways')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {packets.map((packet) => (
                  <TableRow key={packet.hash} className="border-t border-border align-top">
                    <TableCell className="whitespace-nowrap">
                      {packet.payload_type}
                      <span className="block text-tiny text-muted-foreground">
                        {formatTime(packet.first_seen)}
                      </span>
                    </TableCell>
                    <TableCell className="tabular-nums">{packet.reports}</TableCell>
                    <TableCell>
                      <ul className="space-y-0.5 text-xs">
                        {packet.copies.map((copy, index) => (
                          <li key={index}>
                            {t('viewpoint_relays_way', {
                              relay: relayName(copy.relay_id),
                              name: sourceName(copy.observer),
                            })}
                            {copy.snr !== null &&
                              ` · ${t('viewpoint_snr', { value: copy.snr.toFixed(1) })}`}
                          </li>
                        ))}
                        {packet.reports > packet.copies.length && (
                          <li className="text-muted-foreground">
                            {t('relay_reception_more_relays', {
                              count: packet.reports - packet.copies.length,
                            })}
                          </li>
                        )}
                      </ul>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableScroll>
        </section>
      )}
    </>
  );
}
