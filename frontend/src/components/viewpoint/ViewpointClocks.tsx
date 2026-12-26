/**
 * Mesh Health > Clocks, for an observer or for Merged: how far the clock of each node was
 * off in its newest advert. Only shows it: setting a clock is for our own radio.
 */
import { useCallback, useMemo, useState } from 'react';

import { api } from '../../api';
import { useT } from '../../i18n';
import { useViewpoint } from '../../stores/viewpointStore';
import type { Contact, RadioConfig } from '../../types';
import { IN_SYNC_SECONDS, clockOffsetText, type ClockState } from '../../utils/clockOffset';
import { contactTypeLabel } from '../../utils/contactTypeLabel';
import { viewpointClocks, type ViewpointClock } from '../../utils/viewpointReports';
import { ClockHistogram } from '../ClockHistogram';
import { useRefreshed } from '../lanObservers/useRefreshed';
import { StatTile, relTime } from '../meshHealthShared';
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
import { ToggleChip } from '../ui/toggle-chip';
import { useViewpointNodes } from './useViewpointMesh';
import { useViewpointNames } from './useViewpointNames';
import { ViewpointNotes, useColumnSort } from './viewpointTable';

const DAYS = 7;
const STEP = 100;
const REPEATER = 2;
const TONE: Record<ClockState, string> = {
  behind: 'text-info',
  in_sync: 'text-success-text',
  ahead: 'text-warning',
};

export function ViewpointClocks({
  refreshKey,
  contacts,
  config,
}: {
  refreshKey: number;
  contacts: Contact[];
  config: RadioConfig | null;
}) {
  const t = useT();
  const { ownRadio, historyDays } = useViewpoint();
  const days = Math.min(DAYS, historyDays);
  const mesh = useViewpointNodes(contacts, config, refreshKey);
  const { nameOf, sourceName } = useViewpointNames(mesh.nodes);
  const [repeatersOnly, setRepeatersOnly] = useState(false);
  const [limit, setLimit] = useState(STEP);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const since = Math.floor(Date.now() / 1000) - days * 86400;
      const own = ownRadio ? (await api.getClockReport(since, signal)).nodes : [];
      return { since, own };
    },
    [days, ownRadio]
  );
  const { value, error } = useRefreshed(load, refreshKey);
  const clocks = useMemo(
    () => (value && mesh.loaded ? viewpointClocks(mesh.nodes, value.own, value.since) : null),
    [value, mesh.loaded, mesh.nodes]
  );
  const { sorted, head } = useColumnSort<ViewpointClock, 'name' | 'type' | 'offset' | 'read'>(
    {
      name: ({ node_key, name }) => name ?? nameOf(node_key),
      type: ({ role }) => contactTypeLabel(role, t),
      offset: ({ offset }) => Math.abs(offset),
      read: ({ read_at }) => read_at,
    },
    'offset'
  );
  const inState = (state: ClockState) => (clocks ?? []).filter((clock) => clock.state === state);
  const largest = (state: 'behind' | 'ahead') => {
    const offsets = inState(state).map(({ offset }) => offset);
    if (offsets.length === 0) return undefined;
    const farthest = state === 'ahead' ? Math.max(...offsets) : Math.min(...offsets);
    return t('clocks_tile_largest', { offset: clockOffsetText(farthest, state, t) });
  };
  const off = sorted(
    (clocks ?? []).filter(
      ({ state, role }) => state !== 'in_sync' && (!repeatersOnly || role === REPEATER)
    )
  );
  const failed = mesh.error ?? error;

  return (
    <>
      <p className="text-xs text-muted-foreground">{t('viewpoint_clocks_caption')}</p>
      <ViewpointNotes
        error={failed}
        notes={[mesh.filling && t('viewpoint_mesh_filling'), mesh.more && t('viewpoint_mesh_more')]}
      />
      {!clocks && failed == null && <Loading />}
      {clocks && (
        <>
          <div
            data-slot="stat-strip"
            data-testid="viewpoint-clock-tiles"
            className="grid grid-cols-2 gap-3 sm:grid-cols-4"
          >
            <StatTile
              label={t('clocks_tile_total')}
              value={clocks.length}
              sub={t('clocks_tile_total_sub', { count: days })}
            />
            <StatTile
              label={t('contact_clock_in_sync')}
              value={inState('in_sync').length}
              sub={t('clocks_tile_in_sync_sub', { count: IN_SYNC_SECONDS / 60 })}
            />
            <StatTile
              label={t('clocks_tile_behind')}
              value={inState('behind').length}
              sub={largest('behind')}
            />
            <StatTile
              label={t('clocks_tile_ahead')}
              value={inState('ahead').length}
              sub={largest('ahead')}
            />
          </div>
          {clocks.length > 0 && <ClockHistogram offsets={clocks.map(({ offset }) => offset)} />}
          <section className="rounded border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-micro font-medium uppercase tracking-wide text-muted-foreground">
                {t('viewpoint_clocks_off', { count: off.length })}
              </h3>
              <ToggleChip pressed={repeatersOnly} onClick={() => setRepeatersOnly((v) => !v)}>
                {t('clocks_repeaters_only')}
              </ToggleChip>
            </div>
            {off.length === 0 ? (
              <p className="mt-2 text-compact text-muted-foreground">
                {t('viewpoint_clocks_none_off')}
              </p>
            ) : (
              <TableScroll outerClassName="mt-2">
                <Table data-testid="viewpoint-clocks">
                  <TableHeader>
                    <TableRow className="text-left text-muted-foreground">
                      {head('name', t('clocks_col_node'))}
                      {head('type', t('clocks_col_type'))}
                      {head('offset', t('clocks_col_offset'))}
                      {head('read', t('clocks_col_last_advert'))}
                      <TableHead>{t('viewpoint_heard_by')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {off.slice(0, limit).map((clock) => {
                      const text = clockOffsetText(clock.offset, clock.state, t);
                      return (
                        <TableRow key={clock.node_key} className="border-t border-border">
                          <TableCell className="font-medium">
                            {clock.name ?? nameOf(clock.node_key)}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {contactTypeLabel(clock.role, t)}
                          </TableCell>
                          <TableCell
                            className={clock.never_set ? 'text-destructive' : TONE[clock.state]}
                          >
                            {clock.never_set ? t('clocks_never_set', { offset: text }) : text}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {relTime(clock.read_at, t)}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {sourceName(clock.observer)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableScroll>
            )}
            {off.length > limit && (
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
        </>
      )}
    </>
  );
}
