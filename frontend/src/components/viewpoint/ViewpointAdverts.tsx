/**
 * Mesh Health > Adverts, for an observer or for Merged: how often each node sent an
 * advert, each counted once. From the stored packets of the observers.
 */
import { useCallback, useMemo, useState } from 'react';

import { api } from '../../api';
import { useT } from '../../i18n';
import { useViewpoint } from '../../stores/viewpointStore';
import type { Contact, RadioConfig } from '../../types';
import { formatTime } from '../../utils/messageParser';
import {
  HIGH_ADVERTS,
  MEDIUM_ADVERTS,
  mergeAdverts,
  type ViewpointAdverts as Row,
} from '../../utils/viewpointReports';
import { HOUR } from '../../utils/viewpointTraffic';
import { useRefreshed } from '../lanObservers/useRefreshed';
import { DistBars, StatTile } from '../meshHealthShared';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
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
const HEADING = 'mb-2 text-micro font-medium uppercase tracking-wide text-muted-foreground';
const HOP_COLORS = ['--success', '--primary', '--info', '--warning'];

export function ViewpointAdverts({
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
  const { nodes } = useViewpointNodes(contacts, config, refreshKey);
  const { nameOf, sourceName } = useViewpointNames(nodes);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(STEP);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const endTs = Math.floor(Date.now() / 1000);
      const startTs = endTs - hours * HOUR;
      // Ours first, as with the packet counts: an advert that comes in between is then
      // missing for a moment, not counted twice.
      const own = ownRadio ? await api.getMeshHealth(startTs, endTs, signal) : null;
      const lan =
        shown.length === 0
          ? null
          : await api.lanAdverts(
              {
                observers: shown.map((observer) => observer.public_key),
                startTs,
                endTs,
                extra: ownRadio,
              },
              signal
            );
      return { startTs, own, lan };
    },
    [hours, ownRadio, shown]
  );
  const { value, error } = useRefreshed(load, refreshKey);
  const rows = useMemo(
    () =>
      value
        ? mergeAdverts(
            value.lan?.nodes ?? [],
            value.own?.contacts ?? [],
            value.lan?.also_heard ?? []
          )
        : [],
    [value]
  );
  const { sorted, head } = useColumnSort<
    Row,
    'name' | 'total' | 'flood' | 'direct' | 'hops' | 'seen'
  >(
    {
      name: ({ node_key }) => nameOf(node_key),
      total: ({ adverts }) => adverts,
      flood: ({ flood }) => flood,
      direct: ({ direct }) => direct,
      hops: ({ hops }) => hops,
      seen: ({ last_seen }) => last_seen,
    },
    'flood'
  );
  const text = query.trim().toLowerCase();
  const found = sorted(
    rows.filter(
      ({ node_key: key }) =>
        !text || nameOf(key).toLowerCase().includes(text) || key.startsWith(text)
    )
  );
  const sum = (count: (row: Row) => number) => rows.reduce((total, row) => total + count(row), 0);
  const hopRows = [0, 1, 2, 3].map((hops) => ({
    label:
      hops === 0
        ? t('mesh_health_hop_direct')
        : hops === 3
          ? t('mesh_health_hop_three_plus')
          : t('contact_hop_count', { count: hops }),
    count: rows.filter((row) => row.hops !== null && Math.min(row.hops, 3) === hops).length,
    color: `hsl(var(${HOP_COLORS[hops]}))`,
  }));

  return (
    <>
      <p className="text-xs text-muted-foreground">{t('viewpoint_adverts_caption')}</p>
      <ViewpointNotes
        error={error}
        notes={[
          value?.lan?.filling && t('viewpoint_filling'),
          value?.lan && sinceNote(value.lan.since, value.startTs, t),
          !!value?.lan?.unknown && t('viewpoint_adverts_unknown', { count: value.lan.unknown }),
          value?.lan?.more && t('viewpoint_adverts_more'),
        ]}
      />
      {!value && error == null && <Loading />}
      {value && rows.length === 0 && (
        <p className="text-compact text-muted-foreground">{t('viewpoint_adverts_empty')}</p>
      )}
      {value && rows.length > 0 && (
        <>
          <div
            data-slot="stat-strip"
            data-testid="viewpoint-advert-tiles"
            className="grid grid-cols-2 gap-2 md:grid-cols-4"
          >
            <StatTile label={t('viewpoint_adverts_nodes')} value={rows.length} />
            <StatTile label={t('viewpoint_adverts_total')} value={sum((row) => row.adverts)} />
            <StatTile
              label={t('mesh_health_stat_high_alerts_label')}
              value={sum((row) => Number(row.level === 'high'))}
              sub={t('mesh_health_stat_sub_threshold_adverts', { threshold: HIGH_ADVERTS })}
            />
            <StatTile
              label={t('mesh_health_stat_medium_alerts_label')}
              value={sum((row) => Number(row.level === 'medium'))}
              sub={t('mesh_health_stat_sub_threshold_adverts', { threshold: MEDIUM_ADVERTS })}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded border border-border bg-background p-2.5">
              <h3 className={HEADING}>{t('mesh_health_direct_flood_heading')}</h3>
              <DistBars
                items={[
                  {
                    label: t('mesh_health_col_direct'),
                    count: sum((row) => row.direct),
                    color: 'hsl(var(--success))',
                  },
                  {
                    label: t('mesh_health_col_flood'),
                    count: sum((row) => row.flood),
                    color: 'hsl(var(--warning))',
                  },
                ]}
              />
            </div>
            <div className="rounded border border-border bg-background p-2.5">
              <h3 className={HEADING}>{t('mesh_health_hop_distance_heading')}</h3>
              <DistBars items={hopRows} />
            </div>
          </div>
          <Input
            type="search"
            className="h-9 w-full sm:w-64"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('viewpoint_nodes_search')}
            aria-label={t('viewpoint_nodes_search')}
          />
          <TableScroll>
            <Table data-testid="viewpoint-adverts">
              <TableHeader>
                <TableRow className="text-left text-muted-foreground">
                  {head('name', t('clocks_col_node'))}
                  {head('flood', t('mesh_health_col_flood'))}
                  {head('direct', t('mesh_health_col_direct'))}
                  {head('total', t('mesh_health_col_total'))}
                  {head('hops', t('mesh_health_col_hops'))}
                  <TableHead title={t('mesh_health_col_mode_title')}>
                    {t('mesh_health_col_mode')}
                  </TableHead>
                  {head('seen', t('mesh_health_col_last_heard'))}
                  <TableHead>{t('viewpoint_heard_by')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {found.slice(0, limit).map((row) => (
                  <TableRow key={row.node_key} className="border-t border-border">
                    <TableCell>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="min-w-0 break-words font-medium">
                          {nameOf(row.node_key)}
                        </span>
                        {row.level && (
                          <Badge
                            className={
                              row.level === 'high'
                                ? 'bg-destructive/15 text-destructive'
                                : 'bg-warning/15 text-warning-text'
                            }
                          >
                            {t(`mesh_health_level_${row.level}`)}
                          </Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="tabular-nums">{row.flood}</TableCell>
                    <TableCell className="tabular-nums">{row.direct}</TableCell>
                    <TableCell className="tabular-nums">{row.adverts}</TableCell>
                    <TableCell className="tabular-nums">{row.hops ?? '-'}</TableCell>
                    <TableCell className="tabular-nums">
                      {row.hash_size === null ? '-' : `${row.hash_size}B`}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{formatTime(row.last_seen)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {[...(row.own ? [null] : []), ...row.observers].map(sourceName).join(', ')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableScroll>
          {found.length > limit && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLimit(limit + STEP)}
            >
              {t('viewpoint_nodes_show_more')}
            </Button>
          )}
        </>
      )}
    </>
  );
}
